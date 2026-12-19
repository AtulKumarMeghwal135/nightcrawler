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

await edit("src/agents/repair.ts", [
  ['import { isActionable } from "../policy.ts";', 'import { isActionable, patchHelps, stillFlagged } from "../policy.ts";'],
  ['if (!hasBranch(STAGING)) git("branch", STAGING, "main");\n',
   `if (!hasBranch(STAGING)) git("branch", STAGING, "main");

// An earlier stacked fix may already have covered this issue
if (stillFlagged(task.rule, task.message, git("show", \`\${STAGING}:\${task.file}\`)) === false) {
  const prUrl = tasks.find((t) => t.staged && t.prUrl)?.prUrl;
  Object.assign(task, { staged: true, prUrl });
  await save(task, "already_fixed", "an earlier commit on staging already covers this");
  process.exit(0);
}
`],
  ['} else if (spawnSync("npm", ["test"], { cwd: TARGET, stdio: "inherit", timeout: 5 * 60_000 }).status !== 0) {',
   `} else if (patchHelps(task.rule, git("diff", "HEAD", "-U0", "--", task.file)) === false) {
  abandon(task.branch);
  await save(task, "rejected", "the patch does not remove the flagged call (it may have undone an earlier fix)");
} else if (spawnSync("npm", ["test"], { cwd: TARGET, stdio: "inherit", timeout: 5 * 60_000 }).status !== 0) {`],
]);
await edit("src/agents/reconcile.ts", [
  ['const WAITING = new Set(["verified_locally", "pr_opened", "ready_for_review", "needs_human_review"]);',
   'const WAITING = new Set(["verified_locally", "pr_opened", "ready_for_review", "needs_human_review", "already_fixed"]);'],
  ['const retry = state === "CLOSED" && ["verified_locally", "pr_opened", "ready_for_review"].includes(task.status);',
   'const retry = state === "CLOSED" && ["verified_locally", "pr_opened", "ready_for_review", "already_fixed"].includes(task.status);'],
]);
await edit("src/agents/report.ts", [
  ['  ["Closed without merging", "A human closed the PR.", by("closed")],',
   '  ["Already fixed by another commit", "An earlier fix on the staging branch also covered this issue.", by("already_fixed")],\n  ["Closed without merging", "A human closed the PR.", by("closed")],'],
]);
