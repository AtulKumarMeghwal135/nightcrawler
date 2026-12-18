import { spawnSync } from "node:child_process";
import { readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

const TARGET = join(homedir(), "nightjanitor-demo");
const CHECKPOINT = "runs/tasks.json";
const STAGING = "nightjanitor/staging";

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

for (const task of tasks.filter((t) => t.prUrl && WAITING.has(t.status))) {
  const result = inTarget("gh", ["pr", "view", task.prUrl!, "--json", "state", "--jq", ".state"]);
  if (result.status !== 0) { console.log(`Could not check ${task.prUrl}; leaving it as is.`); continue; }
  const state = result.stdout.trim();
  if (state === "OPEN") continue;
  if (task.staged) cleanupStaging = true;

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
