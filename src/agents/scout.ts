import { mkdir, readFile, rename, writeFile } from "node:fs/promises";

const PROJECT = "AtulKumarMeghwal135_nightjanitor-demo";
const CHECKPOINT = "runs/tasks.json";

// Only rules listed here may be fixed automatically. Everything else goes to a human.
const SAFE_RULES = new Set(["typescript:S7773"]);

type SonarIssue = { key: string; rule: string; component: string; line?: number; message: string };
type Task = {
  issueKey: string; rule: string; file: string; line?: number; message: string; status: string;
  reason?: string; updatedAt?: string; attempts?: number; branch?: string;
};

// 1. Ask SonarQube for unresolved issues
const url = `https://sonarcloud.io/api/issues/search?componentKeys=${PROJECT}&resolved=false&ps=100`;
const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
if (!response.ok) throw new Error(`SonarQube returned HTTP ${response.status}`);
const issues = ((await response.json()) as { issues: SonarIssue[] }).issues;

// 2. Load what we already know, so earlier results are never overwritten
let tasks: Task[] = [];
try { tasks = JSON.parse(await readFile(CHECKPOINT, "utf8")); } catch { /* first run */ }
const known = new Map(tasks.map((t) => [t.issueKey, t]));
const now = new Date().toISOString();

for (const issue of issues) {
  const file = issue.component.split(":").at(-1)!;
  const existing = known.get(issue.key);
  if (existing) {
    // Line numbers move as other fixes land, so refresh them for work not yet started
    if (existing.status === "pending") Object.assign(existing, { file, line: issue.line, message: issue.message });
  } else {
    tasks.push({
      issueKey: issue.key, rule: issue.rule, file, line: issue.line, message: issue.message,
      status: SAFE_RULES.has(issue.rule) ? "pending" : "needs_human_review", updatedAt: now,
    });
  }
}

// 3. Issues SonarQube no longer reports are done (the fix was merged)
const open = new Set(issues.map((i) => i.key));
const inFlight = new Set(["repairing", "verified_locally", "pr_opened"]);
for (const task of tasks) {
  if (!open.has(task.issueKey) && !inFlight.has(task.status) && task.status !== "resolved") {
    Object.assign(task, { status: "resolved", reason: "no longer reported by SonarQube", updatedAt: now });
  }
}

// 4. Save
await mkdir("runs", { recursive: true });
await writeFile(`${CHECKPOINT}.tmp`, JSON.stringify(tasks, null, 2));
await rename(`${CHECKPOINT}.tmp`, CHECKPOINT);

const counts: Record<string, number> = {};
for (const t of tasks) counts[t.status] = (counts[t.status] ?? 0) + 1;
console.log(`Scout: ${Number(issues.length)} open issue(s) in SonarQube. Tasks by status: ${JSON.stringify(counts)}`);
