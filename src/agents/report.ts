import { readFile, writeFile } from "node:fs/promises";

type Task = {
  rule: string; file: string; line?: number; message: string; status: string;
  reason?: string; prUrl?: string; attempts?: number; updatedAt?: string;
};

const BOSS = "captain";
const tasksPath = process.env.NJ_TASKS || "runs/tasks.json";
const logPath = process.env.NJ_LOG || "runs/night.log";
const reportPath = process.env.NJ_REPORT || "runs/report.md";
const reportNote = process.env.NJ_REPORT_NOTE;

const tasks: Task[] = JSON.parse(await readFile(tasksPath, "utf8"));
const by = (...statuses: string[]) => tasks.filter((t) => statuses.includes(t.status));

let logContent = "";
let logExists = false;
try {
  logContent = await readFile(logPath, "utf8");
  logExists = true;
} catch {}

let out = `# Good morning, ${BOSS}. NightCrawler reporting 🫡\n\n`;
if (reportNote) {
  out += `> ${reportNote}\n\n`;
}
out += `Here is your morning tea, and the news from last night's shift.\n\n`;
out += `Generated: ${new Date().toISOString()}\n\n`;

const readyForReviewList = by("ready_for_review");
const rejectedList = by("rejected", "rejected_by_sonar");
const readyCount = readyForReviewList.length;
const rejectedCountVal = rejectedList.length;
// "Verdict: <N> fixes ready for your review, <M> rejected by my own tests, nothing merged. Merging is your job."
// (use the real counts; if there are no ready fixes say "nothing for you to merge this morning")
if (readyCount > 0) {
  out += `Verdict: ${readyCount} fixes ready for your review, ${rejectedCountVal} rejected by my own tests, nothing merged. Merging is your job.\n\n`;
} else {
  out += `Verdict: nothing for you to merge this morning.\n\n`;
}

// 2. Do this first -> Rename to "## First, the one thing you must do"
out += `## First, the one thing you must do\n\n`;
const reviewTasks = by("ready_for_review");
const uniquePrUrls = Array.from(new Set(reviewTasks.map(t => t.prUrl).filter(Boolean)));
if (uniquePrUrls.length > 0) {
  out += `1. Open the pull request. 2. Read the diff. 3. Merge it, or close it.\n\n`;
  for (const prUrl of uniquePrUrls) {
    const prTasks = reviewTasks.filter(t => t.prUrl === prUrl);
    const files = Array.from(new Set(prTasks.map(t => t.file)));
    out += `Review ${prUrl}: ${prTasks.length} fixes in ${files.length} files. Read the diff, then merge.\n`;
  }
} else {
  out += `Nothing is waiting for you.\n`;
}
out += `\n`;

// 3. The night -> "## The night in numbers"
out += `## The night in numbers\n\n`;
let providerBusy = 0;
let fallbackModel = 0;
let stageCrashes = 0;
let summariesUntrusted = 0;

if (!logExists) {
  out += `No log found.\n\n`;
} else {
  const lines = logContent.split("\n").filter(l => l.trim().length > 0);
  let startTime = "N/A";
  let endTime = "N/A";
  let duration = "0h 0m";
  let durationMinutes = 0;

  if (lines.length > 0) {
    const firstMatch = lines[0].match(/^(\S+) /);
    const lastMatch = lines[lines.length - 1].match(/^(\S+) /);
    if (firstMatch) startTime = firstMatch[1];
    if (lastMatch) endTime = lastMatch[1];

    if (firstMatch && lastMatch) {
      const startMs = Date.parse(startTime);
      const endMs = Date.parse(endTime);
      if (!isNaN(startMs) && !isNaN(endMs) && endMs >= startMs) {
        const diffMin = Math.floor((endMs - startMs) / 60000);
        durationMinutes = diffMin;
        const hours = Math.floor(diffMin / 60);
        const mins = diffMin % 60;
        duration = `${hours}h ${mins}m`;
      }
    }
  }

  const countPattern = (pat: string) => lines.filter(l => l.includes(pat)).length;
  const cycles = countPattern("--- cycle");
  const fixesVerified = countPattern("repair said: [verified_locally]");
  const fixesStaged = countPattern("publish said: [ready_for_review]");
  const alreadyFixed = countPattern("repair said: [already_fixed]");
  const rejectedCount = countPattern("repair said: [rejected]");
  providerBusy = countPattern("the model provider is busy");
  fallbackModel = countPattern("using fallback model");
  stageCrashes = countPattern("FAILED (exit");
  summariesUntrusted = countPattern("not trusting its summary");

  let slowestRepairN = 0;
  for (const l of lines) {
    const match = l.match(/stage repair finished: ok in (\d+)s/);
    if (match) {
      const n = parseInt(match[1], 10);
      if (n > slowestRepairN) {
        slowestRepairN = n;
      }
    }
  }

  const avgMinutes = cycles > 0 ? Math.round(durationMinutes / cycles) : 0;
  out += `I clocked in at ${startTime} and clocked out at ${endTime}: ${cycles} cycles in ${duration}, about ${avgMinutes} minutes each.\n\n`;

  out += `| Metric | Value |\n|---|---|\n`;
  out += `| Start | ${startTime} |\n`;
  out += `| End | ${endTime} |\n`;
  out += `| Duration | ${duration} |\n`;
  out += `| Cycles | ${cycles} |\n`;
  out += `| Fixes verified | ${fixesVerified} |\n`;
  out += `| Fixes staged for review | ${fixesStaged} |\n`;
  out += `| Already fixed | ${alreadyFixed} |\n`;
  out += `| Rejected | ${rejectedCount} |\n`;
  out += `| Provider busy | ${providerBusy} |\n`;
  out += `| Fallback model used | ${fallbackModel} |\n`;
  out += `| Stage crashes | ${stageCrashes} |\n`;
  out += `| Agent summaries not trusted | ${summariesUntrusted} |\n`;
  if (slowestRepairN > 0) {
    const slowText = slowestRepairN >= 60 ? `${Math.floor(slowestRepairN / 60)}m ${slowestRepairN % 60}s` : `${slowestRepairN}s`;
    out += `| Slowest repair | ${slowText} |\n`;
  }
  out += `\n`;
}

// 4. "What went right" and "Confessions". The log is read again here, because the log block above has its own scope.
const logLinesAll = (logContent ?? "").split("\n");
const countLog = (pat: string) => logLinesAll.filter((l) => l.includes(pat)).length;
const stagedCount = countLog("publish said: [ready_for_review]");
const alreadyCount = countLog("repair said: [already_fixed]");

const wentRight: string[] = [];
if (stagedCount > 0) wentRight.push(`${stagedCount} fixes made, checked and staged in one pull request.`);
if (alreadyCount > 0) wentRight.push(`${alreadyCount} issues were already covered by an earlier fix, so I skipped them without spending a repair.`);
if (summariesUntrusted > 0) wentRight.push(`${summariesUntrusted} times a stage failed while the agent still sounded confident. My plain-code check caught it, I did not believe the summary, and I ran the stage again.`);
if (wentRight.length > 0) out += `## What went right\n\n${wentRight.map((w) => `- ${w}`).join("\n")}\n\n`;

const confessions: string[] = [];
for (const t of tasks.filter((x) => x.status === "rejected" || x.status === "rejected_by_sonar")) {
  confessions.push(`I rejected ${t.file}:${t.line ?? "?"} (${t.message}) ${t.reason ? `Reason: ${t.reason}. ` : ""}I threw it away; better embarrassed than wrong.`);
}
if (providerBusy > 0) confessions.push(`The model provider told me it was too busy ${providerBusy} times; I waited and retried.`);
if (fallbackModel > 0) confessions.push(`${fallbackModel} times I borrowed a second model to get the job done.`);
if (stageCrashes > 0) confessions.push(`${stageCrashes} stage(s) crashed.`);
out += `## Confessions\n\n`;
out += confessions.length > 0 ? confessions.map((c) => `- ${c}`).join("\n") + "\n\n" : `Nothing to confess tonight.\n\n`;

// 4. Summary (keep plain "## Summary" status table)
const needsHumanReviewList = by("needs_human_review");
const deferredList = by("deferred");
const pendingList = by("pending");
const alreadyFixedList = by("already_fixed");
const closedList = by("closed");
const mergedList = by("merged", "resolved");
const inProg = by("repairing", "verified_locally", "pr_opened");

const summaryCounts: [string, number][] = [
  ["Ready for your review", readyForReviewList.length],
  ["Needs human review", needsHumanReviewList.length],
  ["Rejected", rejectedList.length],
  ["Deferred", deferredList.length],
  ["Not attempted yet", pendingList.length],
  ["In progress", inProg.length],
  ["Already fixed by another commit", alreadyFixedList.length],
  ["Closed without merging", closedList.length],
  ["Merged in earlier pull requests or no longer reported", mergedList.length],
];

const activeSummaryCounts = summaryCounts.filter(([name, count]) => {
  if (name === "In progress") return count > 0;
  return true;
});

out += `## Summary\n\n| Status | Count |\n|---|---|\n`;
for (const [name, count] of activeSummaryCounts) {
  out += `| ${name} | ${count} |\n`;
}
out += `\nTotal tasks: ${tasks.length}\n\n`;

// 5. Ready for your review (hide if readyForReviewList.length === 0)
if (readyForReviewList.length > 0) {
  out += `## Ready for your review\n\nChecked by tests and SonarCloud. Read the diff, then merge.\n\n`;
  const filesGroup = new Map<string, Task[]>();
  for (const t of readyForReviewList) {
    const list = filesGroup.get(t.file) || [];
    list.push(t);
    filesGroup.set(t.file, list);
  }
  for (const [file, fTasks] of filesGroup.entries()) {
    fTasks.sort((a, b) => (a.line ?? 0) - (b.line ?? 0));
    out += `### ${file} (${fTasks.length})\n`;
    for (const t of fTasks) {
      out += `- ${t.message} (line ${t.line ?? "?"}, ${t.rule})\n`;
    }
    out += `\n`;
  }
}

// 6. Rejected (hide if rejectedAllList.length === 0)
const rejectedAllList = by("rejected", "rejected_by_sonar");
if (rejectedAllList.length > 0) {
  out += `## Rejected\n\nFailed verification. Nothing was kept.\n\n`;
  for (const t of rejectedAllList) {
    out += `- ${t.file}:${t.line ?? "?"} - ${t.message} (${t.rule}) - Reason: ${t.reason || "none"}\n`;
  }
  out += `\n`;
}

// 7. Needs human review and Deferred
if (needsHumanReviewList.length > 0) {
  out += `## Needs human review\n\n`;
  for (const t of needsHumanReviewList) {
    out += `- ${t.file}:${t.line ?? "?"} - ${t.message} (${t.rule})${t.reason ? ` - ${t.reason}` : ""}\n`;
  }
  out += `\n`;
}

if (deferredList.length > 0) {
  out += `## Deferred\n\n`;
  for (const t of deferredList) {
    out += `- ${t.file}:${t.line ?? "?"} - ${t.message} (${t.rule})${t.reason ? ` - ${t.reason}` : ""}\n`;
  }
  out += `\n`;
}

// 8. Ran out of night
if (pendingList.length > 0) {
  out += `## Ran out of night\n\nI did not get to these. ${pendingList.length} issues are still waiting in the queue for the next shift.\n\n`;
}

// 9. In progress
if (inProg.length > 0) {
  out += `## In progress\n\nStarted but not finished.\n\n`;
  if (inProg.length < 15) {
    for (const t of inProg) {
      out += `- ${t.file}:${t.line ?? "?"} - ${t.message} (${t.rule})\n`;
    }
    out += `\n`;
  } else {
    out += `${inProg.length}\n\n`;
  }
}

// 10. Scope
const nonS7773 = tasks.filter(t => t.rule !== "typescript:S7773").length;
out += `## Scope\n\nSafe list: typescript:S7773 only. Tasks on other rules: ${nonS7773} (these go to human review, never to automatic repair).\n\n`;

// Sign-off line
out += `Over to you, ${BOSS}. My shift is over; the merge button is yours. - NightCrawler\n`;

await writeFile(reportPath, out);
console.log(`Report written to ${reportPath}`);
