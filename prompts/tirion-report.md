Task: rewrite src/agents/report.ts so the morning report is more useful. Edit ONLY src/agents/report.ts.

Rules for you:
- node, npm and tests are NOT available in your sandbox. Do not run or look for anything. Read src/agents/report.ts, then rewrite it. It is checked outside your sandbox afterwards.
- Plain TypeScript for Node 22 type stripping: no enums, no namespaces, no parameter properties. Only node:fs/promises. No network, no models, no new dependencies. About 120 lines at most.
- The script only READS the task file and the log, and writes the report. It must never change the task file or the log.
- Inputs and output, with these defaults: tasks file env NJ_TASKS (default "runs/tasks.json"), log file env NJ_LOG (default "runs/night.log"), output env NJ_REPORT (default "runs/report.md"). Optional env NJ_REPORT_NOTE: if set, print it as a markdown blockquote ("> ...") right under the title.
- After writing, print exactly: Report written to <output path>   (the pipeline reads this last line)
- If the log file does not exist, skip the "The night" section and say "No log found." instead.

Report structure, in this order:
1. "# NightCrawler morning report", the optional note, and "Generated: <ISO time>".
2. "## Do this first": if there are tasks with status ready_for_review, list each distinct prUrl once as: "Review <url>: N fixes in M files. Read the diff, then merge." If there are none, write "Nothing is waiting for you."
3. "## The night" (from the log; every log line starts with an ISO timestamp, then a space). Show: start (first line's timestamp), end (last line's), duration as "Xh Ym", and counts of log lines containing each of these exact texts: "--- cycle" (cycles), "repair said: [verified_locally]" (fixes verified), "publish said: [ready_for_review]" (fixes staged for review), "repair said: [already_fixed]" (already fixed by an earlier fix), "repair said: [rejected]" (rejected), "the model provider is busy" (provider busy or over quota), "using fallback model" (fallback model used), "FAILED (exit" (stage crashes), "not trusting its summary" (agent summaries not trusted). Present it as a small markdown table.
4. "## Summary": a table of status counts with these rows: Ready for your review (ready_for_review); Needs human review (needs_human_review); Rejected (rejected, rejected_by_sonar); Deferred (deferred); Not attempted yet (pending); In progress (repairing, verified_locally, pr_opened); Already fixed by another commit (already_fixed); Closed without merging (closed); Merged in earlier pull requests or no longer reported (merged, resolved). Then "Total tasks: N".
5. "## Ready for your review": note "Checked by tests and SonarCloud. Read the diff, then merge.", then the tasks grouped by file: "### <file> (<count>)" followed by lines "- <message> (line <line>, <rule>)", sorted by line. Do not repeat the PR link on every line.
6. "## Rejected": note "Failed verification. Nothing was kept.", one line per task with file, line, message and the reason.
7. "## Needs human review" and "## Deferred": only if not empty, one line per task with the reason.
8. "## Not attempted yet": note "The shift did not get to these." and ONLY the count, no list. Same for "## In progress": note "Started but not finished." with a list if there are fewer than 15, otherwise only the count.
9. "## Scope": write "Safe list: typescript:S7773 only. Tasks on other rules: N (these go to human review, never to automatic repair)." where N counts tasks whose rule is not typescript:S7773.
Do not list the merged tasks. Keep wording plain and factual; never invent numbers.
