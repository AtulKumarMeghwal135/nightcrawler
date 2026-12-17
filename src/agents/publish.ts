import { execFileSync, spawnSync } from "node:child_process";
import { readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const TARGET = join(homedir(), "nightjanitor-demo");
const CHECKPOINT = "runs/tasks.json";
const PROJECT = "AtulKumarMeghwal135_nightjanitor-demo";

type Task = {
  rule: string; message: string; status: string;
  branch?: string; prUrl?: string; reason?: string; updatedAt?: string;
};

const run = (cmd: string, args: string[]) => execFileSync(cmd, args, { cwd: TARGET, encoding: "utf8", timeout: 60_000 }).trim();
const tasks: Task[] = JSON.parse(await readFile(CHECKPOINT, "utf8"));

async function save(task: Task, status: string, reason?: string) {
  Object.assign(task, { status, reason, updatedAt: new Date().toISOString() });
  await writeFile(`${CHECKPOINT}.tmp`, JSON.stringify(tasks, null, 2));
  await rename(`${CHECKPOINT}.tmp`, CHECKPOINT);
  console.log(`[${status}] ${task.message}${reason ? ` (${reason})` : ""}`);
}

// Reuse an existing PR, so running this twice never creates duplicates
function openPr(task: Task): string {
  const existing = spawnSync("gh", ["pr", "view", task.branch!, "--json", "url", "--jq", ".url"], { cwd: TARGET, encoding: "utf8", timeout: 60_000 });
  if (existing.status === 0) return existing.stdout.trim();
  const body = `Automated fix for ${task.rule}. Local tests passed. Needs human review before merging.`;
  return run("gh", ["pr", "create", "--base", "main", "--head", task.branch!, "--title", `fix: ${task.message}`, "--body", body]);
}

// Wait up to 10 minutes for the SonarCloud check
async function sonarCheck(branch: string): Promise<"pass" | "fail" | "timeout"> {
  for (let i = 0; i < 40; i++) {
    const result = spawnSync("gh", ["pr", "checks", branch], { cwd: TARGET, encoding: "utf8", timeout: 60_000 });
    const line = (result.stdout ?? "").split("\n").find((l) => l.startsWith("SonarCloud"));
    const state = line?.split("\t")[1];
    if (state === "pass" || state === "fail") return state;
    await sleep(15_000);
  }
  return "timeout";
}

// A passing gate can still allow small new issues, so count them
async function newIssues(prUrl: string): Promise<number> {
  const number = prUrl.split("/").at(-1);
  const url = `https://sonarcloud.io/api/issues/search?componentKeys=${PROJECT}&pullRequest=${number}&resolved=false`;
  const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`SonarQube returned HTTP ${response.status}`);
  return ((await response.json()) as { total: number }).total;
}

const ready = tasks.filter((t) => t.status === "verified_locally" || t.status === "pr_opened");
if (ready.length === 0) console.log("Nothing to publish.");

for (const task of ready) {
  run("git", ["push", "-u", "origin", task.branch!]);
  task.prUrl = openPr(task);
  await save(task, "pr_opened");
  console.log(task.prUrl);

  const check = await sonarCheck(task.branch!);
  if (check === "timeout") await save(task, "pr_opened", "SonarCloud did not finish in time");
  else if (check === "fail") await save(task, "rejected_by_sonar", "quality gate failed");
  else {
    const count = await newIssues(task.prUrl);
    if (count > 0) await save(task, "needs_human_review", `${count} new issue(s) on the PR`);
    else await save(task, "ready_for_review");
  }
}
