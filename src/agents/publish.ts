import { execFileSync, spawnSync } from "node:child_process";
import { readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const TARGET = join(homedir(), "nightjanitor-demo");
const CHECKPOINT = "runs/tasks.json";
const PROJECT = "AtulKumarMeghwal135_nightjanitor-demo";
const STAGING = "nightjanitor/staging";

type Task = {
  rule: string; file: string; line?: number; message: string; status: string; staged?: boolean;
  baselineSha?: string; stagedSha?: string; prUrl?: string; reason?: string; updatedAt?: string;
};

const run = (cmd: string, args: string[]) => execFileSync(cmd, args, { cwd: TARGET, encoding: "utf8", timeout: 60_000 }).trim();
const gh = (args: string[]) => spawnSync("gh", args, { cwd: TARGET, encoding: "utf8", timeout: 60_000 });
const tasks: Task[] = JSON.parse(await readFile(CHECKPOINT, "utf8"));

async function save(task: Task, status: string, reason?: string) {
  Object.assign(task, { status, reason, updatedAt: new Date().toISOString() });
  await writeFile(`${CHECKPOINT}.tmp`, JSON.stringify(tasks, null, 2));
  await rename(`${CHECKPOINT}.tmp`, CHECKPOINT);
  console.log(`[${status}] ${task.message}${reason ? ` (${reason})` : ""}`);
}

// There is one PR for the whole night. Reuse it if it is still open.
function findOrCreatePr(): string {
  const existing = gh(["pr", "view", STAGING, "--json", "url,state", "--jq", 'select(.state=="OPEN") | .url']);
  if (existing.status === 0 && existing.stdout.trim()) return existing.stdout.trim();
  const body = "Automated fixes, one commit per fix. Each was checked by tests and SonarCloud before being added. Review the commits, then merge.";
  return run("gh", ["pr", "create", "--base", "main", "--head", STAGING, "--title", "NightJanitor: verified fixes", "--body", body]);
}

// Wait up to 10 minutes for SonarCloud to check this exact commit
async function gate(prUrl: string, sha: string): Promise<"pass" | "fail" | "timeout"> {
  for (let i = 0; i < 40; i++) {
    const result = gh(["pr", "view", prUrl, "--json", "headRefOid,statusCheckRollup"]);
    if (result.status === 0) {
      const data = JSON.parse(result.stdout) as { headRefOid: string; statusCheckRollup: Record<string, string>[] };
      if (data.headRefOid === sha) {
        const check = data.statusCheckRollup.find((c) => `${c.name ?? c.context ?? ""}`.includes("SonarCloud"));
        const state = `${check?.conclusion || check?.state || ""}`.toUpperCase();
        if (state === "SUCCESS") return "pass";
        if (["FAILURE", "ERROR", "TIMED_OUT", "CANCELLED", "ACTION_REQUIRED", "STARTUP_FAILURE"].includes(state)) return "fail";
      }
    }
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

const waiting = tasks.filter((t) => t.staged && ["verified_locally", "pr_opened"].includes(t.status));
if (waiting.length === 0) {
  console.log("Nothing to publish.");
  process.exit(0);
}

// If the staging branch is gone (its PR was merged or closed), the work has to be redone from main
if (spawnSync("git", ["rev-parse", "--verify", "--quiet", STAGING], { cwd: TARGET }).status !== 0) {
  for (const task of waiting) {
    Object.assign(task, { staged: undefined, stagedSha: undefined, attempts: 0, prUrl: undefined });
    await save(task, "pending", "staging branch no longer exists; retrying from main");
  }
  process.exit(0);
}

const tip = run("git", ["rev-parse", STAGING]);
run("git", ["push", "-u", "origin", STAGING]);
const prUrl = findOrCreatePr();
for (const task of waiting) { task.prUrl = prUrl; await save(task, "pr_opened"); }
console.log(prUrl);

const result = await gate(prUrl, tip);
if (result === "timeout") {
  for (const task of waiting) await save(task, "pr_opened", "SonarCloud did not finish in time; will check again next run");
  process.exit(0);
}

let reason = "quality gate failed";
let passed = result === "pass";
if (passed) {
  const count = await newIssues(prUrl);
  if (count > 0) { passed = false; reason = `${count} new issue(s) on the PR`; }
}

if (passed) {
  for (const task of waiting) await save(task, "ready_for_review");
  const accepted = tasks.filter((t) => t.staged && t.status === "ready_for_review");
  const body = "Automated fixes, one commit per fix. Each was checked by tests and SonarCloud before being added.\n\n" +
    accepted.map((t) => `- ${t.message} (${t.file}:${t.line ?? "?"}, ${t.rule})`).join("\n");
  gh(["pr", "edit", prUrl, "--body", body]);
} else if (waiting.length === 1 && waiting[0].stagedSha === tip) {
  // Only the newest fix failed, so drop just that commit from staging
  const task = waiting[0];
  run("git", ["branch", "-f", STAGING, task.baselineSha!]);
  run("git", ["push", "--force-with-lease", "origin", STAGING]);
  Object.assign(task, { staged: false, prUrl: undefined });
  await save(task, "rejected_by_sonar", `${reason}; the fix was removed from staging`);
} else {
  for (const task of waiting) await save(task, "needs_human_review", `${reason}; several fixes were stacked, review the commits manually`);
}
