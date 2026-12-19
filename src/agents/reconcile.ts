import { spawnSync } from "node:child_process";
import { readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

const TARGET = join(homedir(), "nightjanitor-demo");
const CHECKPOINT = "runs/tasks.json";
const STAGING = "nightcrawler/staging";

type Task = {
  message: string; status: string; branch?: string; prUrl?: string; attempts?: number; staged?: boolean;
  stagedSha?: string; reason?: string; updatedAt?: string;
};

const tasks: Task[] = JSON.parse(await readFile(CHECKPOINT, "utf8"));
// Rejected fixes were removed from staging, so a merge or close says nothing about them
const WAITING = new Set(["verified_locally", "pr_opened", "ready_for_review", "needs_human_review", "already_fixed"]);
const inTarget = (cmd: string, args: string[]) => spawnSync(cmd, args, { cwd: TARGET, encoding: "utf8", timeout: 60_000 });
let changed = false;
let cleanupStaging = false;

// The one PR that is open right now for the staging branch, if any. While it is open the branch must never be deleted.
const listed = inTarget("gh", ["pr", "list", "--head", STAGING, "--state", "open", "--json", "url", "--jq", ".[0].url // empty"]);
if (listed.status !== 0) { console.log("Could not list pull requests; leaving everything as it is."); process.exit(0); }
const openStaging = listed.stdout.trim();
const onStaging = (sha?: string) => !!sha && inTarget("git", ["merge-base", "--is-ancestor", sha, STAGING]).status === 0;

for (const task of tasks.filter((t) => t.prUrl && WAITING.has(t.status))) {
  const result = inTarget("gh", ["pr", "view", task.prUrl!, "--json", "state", "--jq", ".state"]);
  if (result.status !== 0) { console.log(`Could not check ${task.prUrl}; leaving it as is.`); continue; }
  const state = result.stdout.trim();
  if (state === "OPEN") continue;
  // A stale link to an old PR, while this task's commit is really on the open staging PR: just fix the link
  if (task.staged && openStaging && onStaging(task.stagedSha)) {
    task.prUrl = openStaging;
    task.updatedAt = new Date().toISOString();
    console.log(`[${task.status}] ${task.message} (re-linked to the open staging PR)`);
    changed = true;
    continue;
  }
  if (task.staged && !openStaging) cleanupStaging = true;

  const retry = state === "CLOSED" && ["verified_locally", "pr_opened", "ready_for_review", "already_fixed"].includes(task.status);
  if (state === "MERGED") Object.assign(task, { status: "merged", reason: "merged by a human" });
  else if (retry) {
    // A human closed the PR: forget the old work and try again from current main
    if (!task.staged && task.branch) inTarget("git", ["push", "origin", "--delete", task.branch]);
    Object.assign(task, {
      status: "pending", attempts: 0, prUrl: undefined, staged: undefined, stagedSha: undefined,
      reason: "PR was closed; retrying from current main",
    });
  } else Object.assign(task, { status: "closed", reason: "PR closed without merging" });

  task.updatedAt = new Date().toISOString();
  console.log(`[${task.status}] ${task.message} (${task.reason})`);
  changed = true;
}

// The night's staging branch is finished once its PR is merged or closed
if (cleanupStaging) {
  inTarget("git", ["push", "origin", "--delete", STAGING]);
  inTarget("git", ["branch", "-D", STAGING]);
}

if (changed) {
  await writeFile(`${CHECKPOINT}.tmp`, JSON.stringify(tasks, null, 2));
  await rename(`${CHECKPOINT}.tmp`, CHECKPOINT);
} else console.log("Reconcile: nothing changed.");
