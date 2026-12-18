import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { isActionable, type Task } from "./policy.ts";

const HOURS = Number(process.env.RUN_HOURS ?? 1);
const DELAY_MS = Number(process.env.DELAY_SECONDS ?? 90) * 1000; // pause between tasks, for rate limits
const MAX_FAILURES = 5;
const deadline = Date.now() + HOURS * 3_600_000;

const step = (name: string) => {
  console.log(`\n=== ${name} @ ${new Date().toLocaleTimeString()} ===`);
  return spawnSync("node", [`src/agents/${name}.ts`], { stdio: "inherit" }).status === 0;
};

async function state() {
  const tasks = JSON.parse(await readFile("runs/tasks.json", "utf8")) as Task[];
  const interrupted = tasks.some((t) => ["repairing", "verified_locally", "pr_opened"].includes(t.status));
  return { actionable: interrupted || tasks.some((t) => isActionable(t, tasks)), tasks };
}

let failures = 0;
while (Date.now() < deadline && failures < MAX_FAILURES) {
  step("reconcile"); // fine if it fails on a first run with no task file yet
  if (!step("scout")) { failures++; await sleep(DELAY_MS); continue; }
  const { actionable } = await state();
  if (!actionable) { console.log("Nothing left to attempt right now. Waiting on human review, or the queue is empty."); break; }
  const ok = step("repair") && step("publish");
  failures = ok ? 0 : failures + 1;
  step("report");
  await sleep(DELAY_MS);
}
if (failures >= MAX_FAILURES) console.log(`Stopped after ${MAX_FAILURES} failures in a row.`);
step("report");
