import { execFileSync, spawnSync } from "node:child_process";
import { readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { isActionable, patchHelps, stillFlagged } from "../policy.ts";

const TARGET = join(homedir(), "nightjanitor-demo");
const CHECKPOINT = "runs/tasks.json";
const MODEL = process.env.TIRION_MODEL ?? "gemini-3.5-flash-lite";
const MAX_ATTEMPTS = 3;
const STAGING = "nightcrawler/staging"; // every verified fix is stacked here, one commit each

type Task = {
  issueKey: string; rule: string; file: string; line: number; message: string; status: string;
  branch?: string; baselineSha?: string; stagedSha?: string; staged?: boolean;
  attempts?: number; reason?: string; updatedAt?: string; prUrl?: string;
};

const git = (...args: string[]) => execFileSync("git", args, { cwd: TARGET, encoding: "utf8" }).trim();
const hasBranch = (name: string) => git("branch", "--list", name) !== "";
const tasks: Task[] = JSON.parse(await readFile(CHECKPOINT, "utf8"));

// Write to a temp file first, so a crash cannot leave a half-written checkpoint
async function save(task: Task, status: string, reason?: string) {
  Object.assign(task, { status, reason, updatedAt: new Date().toISOString() });
  await writeFile(`${CHECKPOINT}.tmp`, JSON.stringify(tasks, null, 2));
  await rename(`${CHECKPOINT}.tmp`, CHECKPOINT);
  console.log(`[${status}] ${task.message}${reason ? ` (${reason})` : ""}`);
}

// Throw away uncommitted work on the fix branch and go back to main
function abandon(branch: string) {
  if (git("branch", "--show-current") === branch) {
    git("reset", "--hard");
    git("clean", "-fd");
    git("switch", "main");
  }
  if (hasBranch(branch)) git("branch", "-D", branch);
}

// 1. Recovery: a task still marked "repairing" means the last run was interrupted
for (const task of tasks.filter((t) => t.status === "repairing")) {
  abandon(task.branch!);
  const landed = hasBranch(STAGING)
    ? git("log", STAGING, "--fixed-strings", `--grep=[issue:${task.issueKey}]`, "--format=%H", "-n", "1")
    : "";
  if (landed) {
    Object.assign(task, { stagedSha: landed, staged: true });
    await save(task, "verified_locally", "recovered: the fix had already reached staging");
  } else await save(task, "pending", "recovered after interruption");
}

const task = tasks.find((t) => isActionable(t, tasks));
if (!task) {
  console.log("Nothing to repair.");
  process.exit(0);
}

// 2. Start from a clean, up-to-date main, and make sure the staging branch exists
if (git("status", "--porcelain")) throw new Error("Target repo has uncommitted changes. Stopping.");
git("switch", "main");
git("pull", "--ff-only", "origin", "main"); // humans merge on GitHub, so refresh local main first
if (!hasBranch(STAGING)) git("branch", STAGING, "main");

// An earlier stacked fix may already have covered this issue
if (stillFlagged(task.rule, task.message, git("show", `${STAGING}:${task.file}`)) === false) {
  const prUrl = tasks.find((t) => t.staged && t.prUrl && ["verified_locally", "pr_opened", "ready_for_review"].includes(t.status))?.prUrl;
  Object.assign(task, { staged: true, prUrl });
  await save(task, "already_fixed", "an earlier commit on staging already covers this");
  process.exit(0);
}

// 3. Each fix is built on top of the previous ones, so they never conflict
task.branch = `fix/${task.issueKey}`;
task.baselineSha = git("rev-parse", STAGING);
task.attempts = (task.attempts ?? 0) + 1;
await save(task, "repairing");
if (hasBranch(task.branch)) git("branch", "-D", task.branch);
git("switch", "-c", task.branch, STAGING);

// 4. Ask Tirion to fix it. Its exit code is only a hint; the diff and tests decide.
// Line numbers come from main, so earlier stacked fixes may have shifted them: say "near".
const prompt = `In ${task.file}, fix this issue near line ${task.line}: ${task.message} Change nothing else. Do not commit.`;
const agent = spawnSync(
  process.env.NJ_TIRION_BIN ?? "tirion",
  ["--build-provider-profile", "google", "--build-base-model", MODEL, "--access", "workspace", "--prompt", prompt],
  { cwd: TARGET, stdio: "inherit", timeout: 10 * 60_000 },
);
if (agent.error) console.log(`Tirion problem: ${agent.error.message}`);

// 5. Verify
const changed = [
  ...git("diff", "--name-only", "HEAD").split("\n"),
  ...git("ls-files", "--others", "--exclude-standard").split("\n"),
].filter(Boolean);
const committed = git("rev-parse", "HEAD") !== task.baselineSha;

if (changed.length === 0 && !committed) {
  abandon(task.branch);
  await save(task, task.attempts < MAX_ATTEMPTS ? "pending" : "deferred", "no change was made");
} else if (committed || changed.length !== 1 || changed[0] !== task.file) {
  abandon(task.branch);
  await save(task, "rejected", "changed more than the one allowed file, or committed");
} else if (patchHelps(task.rule, git("diff", "HEAD", "-U0", "--", task.file)) === false) {
  abandon(task.branch);
  await save(task, "rejected", "the patch does not remove the flagged call (it may have undone an earlier fix)");
} else if (spawnSync("npm", ["test"], { cwd: TARGET, stdio: "inherit", timeout: 5 * 60_000 }).status !== 0) {
  abandon(task.branch);
  await save(task, "rejected", "tests failed");
} else {
  git("add", task.file);
  git("commit", "-m", `fix: ${task.message} (${task.rule}) [issue:${task.issueKey}]`);
  task.stagedSha = git("rev-parse", "HEAD");
  git("switch", STAGING);
  git("merge", "--ff-only", task.branch);
  git("branch", "-D", task.branch);
  git("switch", "main");
  task.staged = true;
  await save(task, "verified_locally");
}
