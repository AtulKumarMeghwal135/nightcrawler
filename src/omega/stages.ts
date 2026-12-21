import { spawn } from "node:child_process";
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { tool } from "@future-agi/omega-core";
import { isActionable, type Task } from "../policy.ts";

// Where the stage scripts live. Tests point this at stubs; normally it is src/agents.
const AGENT_DIR = process.env.NJ_AGENT_DIR ?? "src/agents";
const STAGE_LOG = "runs/stages.jsonl"; // evidence: one line per stage that really ran
const NIGHT_LOG = "runs/night.log";
const STAGE_TIMEOUT_MS = 20 * 60_000;

export function log(line: string) {
  // One log entry is exactly one line: control characters (newlines included) cannot forge extra entries.
  const clean = String(line).replace(/[\u0000-\u001f\u007f]/g, " ");
  const text = `${new Date().toISOString()} ${clean}`;
  console.log(text);
  mkdirSync("runs", { recursive: true });
  appendFileSync(NIGHT_LOG, text + "\n");
}

export function readTasks(): Task[] {
  try { return JSON.parse(readFileSync("runs/tasks.json", "utf8")); } catch { return []; }
}

export function queueSummary() {
  const tasks = readTasks();
  const byStatus: Record<string, number> = {};
  for (const t of tasks) byStatus[t.status] = (byStatus[t.status] ?? 0) + 1;
  const inFlight = tasks.some((t) => ["repairing", "verified_locally", "pr_opened"].includes(t.status));
  const actionable = inFlight || tasks.some((t) => isActionable(t, tasks));
  return { total: tasks.length, byStatus, actionable };
}

// If the shift is stopped (Ctrl+C or kill), take the running stage script down with it so no orphan keeps editing files.
const liveChildren = new Set<import("node:child_process").ChildProcess>();
for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, () => {
    for (const c of liveChildren) c.kill("SIGKILL");
    log(`shift stopped by ${sig}; the next start resumes from the saved state`);
    process.exit(130);
  });
}

// Run one stage script without blocking the event loop (Omega heartbeats must keep ticking).
function runScript(name: string): Promise<{ code: number | null; output: string }> {
  return new Promise((resolve) => {
    const child = spawn("node", [`${AGENT_DIR}/${name}.ts`], { stdio: ["ignore", "pipe", "pipe"] });
    liveChildren.add(child);
    let output = "";
    const keep = (d: Buffer) => { output += d.toString(); if (output.length > 20000) output = output.slice(-20000); };
    child.stdout.on("data", keep);
    child.stderr.on("data", keep);
    const timer = setTimeout(() => child.kill("SIGKILL"), STAGE_TIMEOUT_MS);
    child.on("close", (code) => { liveChildren.delete(child); clearTimeout(timer); resolve({ code, output }); });
    child.on("error", (e) => { clearTimeout(timer); resolve({ code: -1, output: String(e) }); });
  });
}

const noInput = { type: "object", properties: {}, additionalProperties: false } as const;

function stageTool(stage: string, description: string) {
  return tool({
    name: stage,
    description,
    inputSchema: noInput,
    annotations: { idempotent: true, timeoutMs: STAGE_TIMEOUT_MS },
    execute: async () => {
      const started = Date.now();
      log(`stage ${stage} started`);
      const { code, output } = await runScript(stage);
      const seconds = Math.round((Date.now() - started) / 1000);
      appendFileSync(STAGE_LOG, JSON.stringify({ stage, ok: code === 0, code, at: new Date().toISOString() }) + "\n");
      log(`stage ${stage} finished: ${code === 0 ? "ok" : `FAILED (exit ${code})`} in ${seconds}s`);
      const tail = output.trim().split("\n").slice(-12).join("\n");
      if (code === 0) log(`  ${stage} said: ${tail.split("\n").pop()}`);
      else for (const line of tail.split("\n").filter(Boolean)) log(`  ${stage} output: ${line}`);
      return { stage, ok: code === 0, exitCode: code, seconds, output: tail };
    },
  });
}

export const reconcileTool = stageTool("reconcile", "Check GitHub for pull requests that were merged or closed by a human and update the task queue to match.");
export const scoutTool = stageTool("scout", "Fetch the current open issues from SonarQube Cloud and add new ones to the task queue.");
export const repairTool = stageTool("repair", "Fix the next safe task on an isolated branch using Tirion, verify the patch, and stage it. Handles one task per call.");
export const publishTool = stageTool("publish", "Push staged fixes, open or update the single pull request, and wait for the SonarQube Cloud quality gate. Never merges.");
export const reportTool = stageTool("report", "Write the morning report (runs/report.md) from the task queue.");
export const queueStatusTool = tool({
  name: "queue_status",
  description: "Read-only: count the tasks in the queue by status and say whether anything is left to attempt.",
  inputSchema: noInput,
  annotations: { readOnly: true, idempotent: true },
  execute: async () => queueSummary(),
});

export function stagesRun(): { stage: string; ok: boolean; at: string }[] {
  try {
    return readFileSync(STAGE_LOG, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
  } catch { return []; }
}
