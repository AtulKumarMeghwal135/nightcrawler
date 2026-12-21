import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import {
  OmegaRuntime, ProviderRegistry, ToolRegistry, DurableRunController, DurableRunWorker,
  FileDurableRunStore, createProviderFromModel,
} from "@future-agi/omega-core";
import { functionModel } from "@future-agi/omega-core/testing";
import {
  log, queueSummary, stagesRun, reconcileTool, scoutTool, repairTool, publishTool, reportTool, queueStatusTool,
} from "./omega/stages.ts";

const MODEL = process.env.NJ_MODEL ?? "google:gemini-3.5-flash-lite";
const HOURS = Number(process.env.RUN_HOURS ?? 1);
const DELAY_MS = Number(process.env.DELAY_SECONDS ?? 90) * 1000; // pause between cycles (rate limits)
const IDLE_MS = Number(process.env.IDLE_SECONDS ?? 600) * 1000; // pause when the queue is empty
const STOP_WHEN_IDLE = process.env.NJ_STOP_WHEN_IDLE === "1";
const FALLBACK = process.env.NJ_FALLBACK_MODEL ?? "google:gemini-3.5-flash-lite"; // used on the last attempt when the main model is busy
const MAX_FAILURES = Number(process.env.NJ_MAX_FAILURES ?? 12); // failed cycles in a row before the shift gives up
const BUSY = /429|quota|RESOURCE_EXHAUSTED|503|UNAVAILABLE|high demand|overloaded/i;
const BACKOFF_S = Number(process.env.NJ_BACKOFF_SECONDS ?? 60); // wait this long (times the attempt number) when the model is busy or over quota
const STATE_FILE = "runs/shift.json";

// Four roles, each an Omega agent with only the tools its job needs.
// "proof" is the stage tool that must have really run for the role to count as done.
const ROLES = [
  { name: "scout", proof: "scout", stop: "queue_status", tools: [reconcileTool, scoutTool, queueStatusTool],
    job: "Call reconcile, then scout, then queue_status. Reply with one sentence: how many tasks are in the queue." },
  { name: "repairer", proof: "repair", stop: "repair", tools: [repairTool],
    job: "Call repair exactly once. Reply with one sentence saying whether it succeeded." },
  { name: "publisher", proof: "publish", stop: "publish", tools: [publishTool],
    job: "Call publish exactly once. Reply with one sentence saying whether it succeeded." },
  { name: "reporter", proof: "report", stop: "queue_status", tools: [reportTool, queueStatusTool],
    job: "Call report exactly once, then queue_status. Reply with a two-sentence shift summary." },
] as const;
type Role = (typeof ROLES)[number];

// ---- Omega wiring -------------------------------------------------------------------------
function buildModel(name: string, down = false) {
  if (process.env.NJ_FAKE_MODEL === "1") return fakeModel(name, down); // tests only: no key, no network
  return createProviderFromModel(name);
}
function fakeModel(name: string, down: boolean) {
  // Test double: calls every tool the agent has, in order, then answers.
  return functionModel({ id: name, respond: (req: any) => {
    if (down) throw new Error("503 UNAVAILABLE: This model is currently experiencing high demand (simulated outage)");
    const names: string[] = (req.tools ?? []).map((t: any) => t.name);
    const done = req.messages.filter((m: any) => m.role === "tool").length;
    if (done < names.length) return { toolCalls: [{ id: `c${done}`, name: names[done], arguments: {} }] };
    return "Done (fake model).";
  } });
}

mkdirSync("runs", { recursive: true });
const model = buildModel(MODEL, process.env.NJ_FAKE_PRIMARY_DOWN === "1");
const fallbackModel = FALLBACK && FALLBACK !== MODEL ? buildModel(FALLBACK) : undefined;
const providers = new ProviderRegistry().register(model);
if (fallbackModel) providers.register(fallbackModel);
// The main model, except on the last attempt after the provider was busy or over quota: then the fallback.
function pickModel(attempt: number, busySeen: boolean, role: string) {
  if (fallbackModel && attempt >= 3 && busySeen) {
    log(`role ${role}: ${MODEL} was busy; using fallback model ${FALLBACK} for this attempt`);
    return fallbackModel;
  }
  return model;
}
const registry = new ToolRegistry();
const allTools = [reconcileTool, scoutTool, repairTool, publishTool, reportTool, queueStatusTool];
for (const t of allTools) registry.register(t);
const runtime = new OmegaRuntime({ providers, tools: registry });
const store = new FileDurableRunStore("runs/omega-runs.json");
const controller = new DurableRunController({ runtime, store, heartbeatIntervalMs: 5000 });
const worker = () => new DurableRunWorker({ controller, recoverStaleAfterMs: 20000, idleTimeoutMs: 60000, pollIntervalMs: 500, maxRuns: 1 });

// ---- Persisted shift state (this is what makes a restart pick up where it stopped) -----------
type State = { deadline: number; cycle: number; next: number; runs: Record<string, string>; failures: number; finished?: boolean };
function loadState(): State {
  if (process.env.NJ_FRESH !== "1" && existsSync(STATE_FILE)) {
    const s = JSON.parse(readFileSync(STATE_FILE, "utf8")) as State;
    if (!s.finished) { log(`resuming shift: cycle ${s.cycle}, next role ${ROLES[s.next]?.name ?? "?"}`); return s; }
  }
  return { deadline: Date.now() + HOURS * 3_600_000, cycle: 1, next: 0, runs: {}, failures: 0 };
}
function saveState(s: State) {
  writeFileSync(STATE_FILE + ".tmp", JSON.stringify(s, null, 2));
  renameSync(STATE_FILE + ".tmp", STATE_FILE);
}

// An unfinished Omega run that is not part of this shift (left behind by an earlier stop) would be picked up
// before ours and keep the shift one run behind forever. Clear those; keep our own, which may need recovery.
async function clearStrays(state: State) {
  const mine = new Set(Object.values(state.runs).filter(Boolean));
  for (const r of await store.list()) {
    if (!["queued", "running", "paused"].includes(r.status) || mine.has(r.id)) continue;
    await controller.fail(r.id, "abandoned: not part of the current shift");
    log(`cleared a leftover omega run ${r.id.slice(-8)} (${r.status})`);
  }
}

// ---- Run one role as a durable Omega run ----------------------------------------------------
async function runRole(state: State, role: Role): Promise<boolean> {
  let busySeen = false;
  for (let attempt = 1; attempt <= 3; attempt++) {
    await clearStrays(state);
    let rec = state.runs[role.name] ? await store.get(state.runs[role.name]) : undefined;
    if (!rec || ["succeeded", "failed", "cancelled"].includes(rec.status)) {
      const spec = {
        name: `nightcrawler-${role.name}`,
        instructions: `You are the ${role.name} on the NightCrawler night shift. ${role.job} Do not call any tool more than once. Never invent results.`,
        model: pickModel(attempt, busySeen, role.name).id,
        tools: role.tools.map((t) => t.name),
        // End the run when the role's main tool returns: no extra "summarise" model call (saves API requests)
        toolUseBehavior: { stopAtTools: [role.stop] },
      };
      rec = await controller.submit(spec as any, { input: `Cycle ${state.cycle}: do your job now.` });
      state.runs[role.name] = rec.id;
      saveState(state);
      log(`omega run ${rec.id.slice(-8)} submitted for role ${role.name}`);
    } else {
      log(`omega run ${rec.id.slice(-8)} for role ${role.name} is ${rec.status}; recovering it`);
    }
    await worker().run();
    rec = (await store.get(state.runs[role.name]))!;
    const created = rec.createdAt;
    const proven = stagesRun().some((s) => s.stage === role.proof && s.ok && s.at >= created);
    if (rec.status === "succeeded" && proven) {
      log(`role ${role.name}: done (verified: stage "${role.proof}" really ran)`);
      return true;
    }
    if (rec.status === "succeeded" && !proven) log(`role ${role.name}: the agent finished but stage "${role.proof}" did not run successfully; not trusting its summary`);
    else if (/indeterminate/i.test(rec.error ?? "")) log(`role ${role.name}: interrupted in the middle of stage "${role.proof}". Omega will not blindly repeat it. Stage scripts recover from the task file and git, so starting a fresh run`);
    else log(`role ${role.name}: run ${rec.status}: ${(rec.error ?? "").slice(0, 200)}`);
    if (BUSY.test(rec.error ?? "")) {
      busySeen = true;
      if (attempt < 3) { // no point waiting after the last attempt
        const wait = BACKOFF_S * attempt;
        log(`the model provider is busy or over quota; waiting ${wait}s before trying again`);
        await sleep(wait * 1000);
      }
    }
    state.runs[role.name] = ""; // force a new run on the next attempt
  }
  return false;
}

// ---- The shift ------------------------------------------------------------------------------
const state = loadState();
log(`night shift on Omega: model ${MODEL}, ${HOURS}h, deadline ${new Date(state.deadline).toISOString()}`);
saveState(state);

while (Date.now() < state.deadline && state.failures < MAX_FAILURES) {
  log(`--- cycle ${state.cycle} ---`);
  let ok = true;
  const scoutRole = ROLES[0], repairRole = ROLES[1], publishRole = ROLES[2], reportRole = ROLES[3];
  let actionable = true;

  if (state.next === 0) {
    ok = await runRole(state, scoutRole);
    if (ok) { state.next = 1; saveState(state); }
  }
  if (ok && state.next >= 1) {
    actionable = queueSummary().actionable;
    if (!actionable) {
      log(`queue: nothing left to attempt (${JSON.stringify(queueSummary().byStatus)}). Waiting on human review or new issues.`);
      state.next = 3; saveState(state);
    }
  }
  if (ok && state.next === 1) {
    ok = await runRole(state, repairRole);
    if (ok) { state.next = 2; saveState(state); }
  }
  if (ok && state.next === 2) {
    ok = await runRole(state, publishRole);
    if (ok) { state.next = 3; saveState(state); }
  }
  if (state.next === 3 || (!ok && state.next > 0)) {
    await runRole(state, reportRole); // a morning report is written even after a failure
  }
  state.failures = ok ? 0 : state.failures + 1;
  state.cycle += 1; state.next = 0; state.runs = {};
  saveState(state);
  if (!actionable && STOP_WHEN_IDLE) break;
  await sleep(Math.max(0, Math.min(actionable ? DELAY_MS : IDLE_MS, state.deadline - Date.now()))); // never sleep past the deadline
}
log(state.failures >= MAX_FAILURES ? `stopped after ${MAX_FAILURES} failed cycles in a row` : "shift over");
state.finished = true; saveState(state);
