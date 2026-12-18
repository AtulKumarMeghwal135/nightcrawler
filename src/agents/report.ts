import { readFile, writeFile } from "node:fs/promises";

type Task = {
  rule: string; file: string; line?: number; message: string; status: string;
  reason?: string; prUrl?: string; attempts?: number; updatedAt?: string;
};

const tasks: Task[] = JSON.parse(await readFile("runs/tasks.json", "utf8"));
const by = (...statuses: string[]) => tasks.filter((t) => statuses.includes(t.status));
const row = (t: Task) =>
  `- ${t.message} (${t.file}:${t.line ?? "?"}, ${t.rule})${t.prUrl ? ` - ${t.prUrl}` : ""}${t.reason ? ` - ${t.reason}` : ""}`;

const sections: [string, string, Task[]][] = [
  ["Ready for your review", "Checked by tests and SonarCloud. Read the diff, then merge.", by("ready_for_review")],
  ["Needs human review", "Not safe to automate, or SonarCloud found new issues.", by("needs_human_review")],
  ["Rejected", "Failed verification. Nothing was kept.", by("rejected", "rejected_by_sonar")],
  ["Deferred", "Could not be attempted. Try again later.", by("deferred")],
  ["Still in progress", "Waiting for tests, a PR, or the SonarCloud check.", by("pending", "repairing", "verified_locally", "pr_opened")],
  ["Already fixed by another commit", "An earlier fix on the staging branch also covered this issue.", by("already_fixed")],
  ["Closed without merging", "A human closed the PR.", by("closed")],
  ["Merged", "Merged by a human, or no longer reported by SonarQube.", by("merged", "resolved")],
];

let out = `# NightJanitor report\n\nGenerated: ${new Date().toISOString()}\n\n## Summary\n\n| Status | Count |\n|---|---|\n`;
for (const [title, , list] of sections) out += `| ${title} | ${list.length} |\n`;
out += `\nTotal tasks: ${tasks.length}\n`;
for (const [title, note, list] of sections) {
  if (list.length === 0) continue;
  out += `\n## ${title}\n\n${note}\n\n${list.map(row).join("\n")}\n`;
}
await writeFile("runs/report.md", out);
console.log("Report written to runs/report.md");
