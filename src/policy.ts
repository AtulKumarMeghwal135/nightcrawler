export type Task = { status: string; attempts?: number };

const MAX_ATTEMPTS = 3;

export function isActionable(task: Task, _tasks?: Task[]): boolean {
  return task.status === "pending" && (task.attempts ?? 0) < MAX_ATTEMPTS;
}
