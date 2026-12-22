Task: give the morning report in src/agents/report.ts a friendly, funny, first-person voice. Edit ONLY src/agents/report.ts. Keep everything that already works: the env variables, the inputs and output, the "Report written to <path>" last line, the log parsing, the counts and the grouping.

Rules for you:
- node, npm and tests are NOT available in your sandbox. Do not run or look for anything. Read the file, then edit it.
- The script only READS the task file and log. The only file it may write is the report output path.
- The voice is NightCrawler (the night crew) talking to its boss, who is the person reading the report. Plain, dry, warm humor. No emojis. No jokes about the reader. Never invent numbers or facts: every number comes from the tasks or the log, and every joke line is a fixed sentence with those numbers filled in. No randomness.
- A joke or comment appears only when its condition is true (for example only when the count is above zero). A quiet night must produce a quiet, still-friendly report.

Changes:
1. Title: "# Good morning, boss. NightCrawler report". Under it, right after the optional note and "Generated" line, add a one-line verdict built from counts: "Verdict: <N> fixes ready for your review, <M> rejected by my own tests, nothing merged. Merging is your job." (use the real counts; if there are no ready fixes say "nothing for you to merge this morning").
2. Rename the section "Do this first" to "## First, the one thing you must do" and keep its content.
3. Rename "The night" to "## The night in numbers". Keep the table.
4. Add a new section "## Confessions" right after the night table, written in first person ("I"), listing only what went wrong, each as one short sentence with the real count: rejected fixes (name each one with file and line, and say "my tests said no, so I threw it away; better embarrassed than wrong"), provider busy or over quota events ("the model provider told me it was too busy N times; I waited and retried"), fallback model uses ("N times I borrowed a second model to get the job done"), stage crashes ("N stage(s) crashed; I did not believe the agent's cheerful summary and ran the stage again" - use this wording only for the count of "not trusting its summary" lines, and report crashes separately by their own count). If nothing went wrong, write "Nothing to confess tonight."
5. Rename "Not attempted yet" to "## Ran out of night" with the note "I did not get to these." and the count only.
6. End the report with a sign-off line: "I did not merge anything. That part is yours, boss. - NightCrawler".
Keep the plain "## Summary" status table and the grouped "Ready for your review" and "Rejected" sections as they are.
