import { readFile, writeFile } from "node:fs/promises";

async function edit(file, pairs) {
  let text = await readFile(file, "utf8");
  for (const [from, to] of pairs) {
    if (!text.includes(from)) throw new Error(`${file}: expected text not found:\n${from}`);
    text = text.replace(from, () => to);
  }
  await writeFile(file, text);
  console.log(`patched ${file}`);
}

const statusCheck = 'if (git("status", "--porcelain")) throw new Error("Target repo has uncommitted changes. Stopping.");\ngit("switch", "main");';

await edit("src/agents/repair.ts", [
  ['import { join } from "node:path";\n', 'import { join } from "node:path";\nimport { isActionable } from "../policy.ts";\n'],
  ['const task = tasks.find((t) => t.status === "pending" && (t.attempts ?? 0) < MAX_ATTEMPTS);', 'const task = tasks.find((t) => isActionable(t, tasks));'],
  [statusCheck, statusCheck + '\ngit("pull", "--ff-only", "origin", "main"); // humans merge on GitHub, so refresh local main first'],
]);
await edit("src/agents/publish.ts", [
  ['["pr", "view", task.branch!, "--json", "url", "--jq", ".url"]', '["pr", "view", task.branch!, "--json", "url,state", "--jq", \'select(.state=="OPEN") | .url\']'],
  ["if (existing.status === 0) return existing.stdout.trim();", "if (existing.status === 0 && existing.stdout.trim()) return existing.stdout.trim();"],
]);
await edit("src/agents/report.ts", [
  ['  ["Resolved", "No longer reported by SonarQube.", by("resolved")],',
   '  ["Closed without merging", "A human closed the PR.", by("closed")],\n  ["Merged", "Merged by a human, or no longer reported by SonarQube.", by("merged", "resolved")],'],
]);
