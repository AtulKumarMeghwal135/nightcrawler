export type Task = { status: string; attempts?: number };

const MAX_ATTEMPTS = 3;

export function isActionable(task: Task, _tasks?: Task[]): boolean {
  return task.status === "pending" && (task.attempts ?? 0) < MAX_ATTEMPTS;
}

// Calls to a global like parseInt( that are not already written Number.parseInt(
const BARE_CALL = /(?<![.\w])(parseInt|parseFloat|isNaN|isFinite)\s*\(/g;
const countBare = (lines: string[]) => lines.reduce((n, line) => n + (line.match(BARE_CALL)?.length ?? 0), 0);

// Does the file still contain the call this issue complains about?
// Returns undefined for rules we have no check for.
export function stillFlagged(rule: string, message: string, fileText: string): boolean | undefined {
  if (rule !== "typescript:S7773") return undefined;
  const name = message.match(/over `(\w+)`/)?.[1];
  if (!name) return undefined;
  return new RegExp(`(?<![.\\w])${name}\\s*\\(`).test(fileText);
}

// Does the patch move in the right direction? An edit that puts bare calls back (a revert) is not a fix.
export function patchHelps(rule: string, diff: string): boolean | undefined {
  if (rule !== "typescript:S7773") return undefined;
  const lines = diff.split("\n");
  const added = lines.filter((l) => l.startsWith("+") && !l.startsWith("+++"));
  const removed = lines.filter((l) => l.startsWith("-") && !l.startsWith("---"));
  return countBare(removed) > countBare(added);
}
