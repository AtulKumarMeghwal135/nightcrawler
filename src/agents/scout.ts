import { mkdir, writeFile } from "node:fs/promises";

const PROJECT = "AtulKumarMeghwal135_nightjanitor-demo";

// Only rules listed here may be fixed automatically. Everything else goes to a human.
const SAFE_RULES = new Set(["typescript:S7773"]);

type SonarIssue = { key: string; rule: string; component: string; line?: number; message: string };

// 1. Ask SonarQube for unresolved issues
const url = `https://sonarcloud.io/api/issues/search?componentKeys=${PROJECT}&resolved=false&ps=100`;
const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
if (!response.ok) throw new Error(`SonarQube returned HTTP ${response.status}`);
const data = (await response.json()) as { issues: SonarIssue[] };

// 2. Decide what is safe to attempt
const tasks = data.issues.map((issue) => ({
  issueKey: issue.key,
  rule: issue.rule,
  file: issue.component.split(":").at(-1),
  line: issue.line,
  message: issue.message,
  status: SAFE_RULES.has(issue.rule) ? "pending" : "needs_human_review",
}));

// 3. Save the task list
await mkdir("runs", { recursive: true });
await writeFile("runs/tasks.json", JSON.stringify(tasks, null, 2));

for (const task of tasks) console.log(`${task.status}  ${task.file}:${task.line}  ${task.message}`);
console.log(`Saved ${tasks.length} task(s) to runs/tasks.json`);
