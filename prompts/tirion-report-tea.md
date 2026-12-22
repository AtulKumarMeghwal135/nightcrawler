Task: improve the voice and tidy src/agents/report.ts. Edit ONLY src/agents/report.ts. Keep the env variables, the inputs and output, the log parsing, all counting logic, and the final printed line "Report written to <path>".

Rules for you:
- node, npm and tests are NOT available in your sandbox. Do not run or look for anything. Read the file, then edit it.
- The script only READS the tasks file and the log. The only file it may write is the report output path.
- Before you finish, check EVERY const and let in the whole file and make sure each one is declared BEFORE its first use (an earlier version crashed with "Cannot access ... before initialization").
- No emojis. Never invent numbers or facts. Every joke line is a fixed sentence with real counts filled in. No randomness. A line appears only when its condition is true.

Changes:
1. Add at the top: const BOSS = "captain"; and use it everywhere the report addresses the reader.
2. Title: "# Good morning, captain. NightCrawler report" (use BOSS). Right after the optional note, add the line: "Here is your morning tea, and the news from last night's shift."
3. Under "## First, the one thing you must do", when there are ready fixes, add a short checklist: "1. Open the pull request. 2. Read the diff. 3. Merge it, or close it." Keep the existing review line.
4. Under the "The night in numbers" table add one sentence: "I clocked in at <start> and clocked out at <end>: <cycles> cycles in <duration>, about <M> minutes each." where M is duration in minutes divided by cycles, rounded. Add a table row "Slowest repair" = the largest N from log lines containing "stage repair finished: ok in <N>s" (only if at least one such line exists).
5. Add a new section "## What went right" before "## Confessions", with these lines, each only when its count is above zero: "<N> fixes made, checked and staged in one pull request." (fixes staged for review); "<N> issues were already covered by an earlier fix, so I skipped them without spending a repair." (already fixed); "<N> times a stage failed while the agent still sounded confident. My plain-code check caught it, I did not believe the summary, and I ran the stage again." (the count of "not trusting its summary" log lines).
6. In "## Confessions": say the stage-crash count ONCE only: "<N> stage(s) crashed." (count of "FAILED (exit" lines). Remove the extra sentence that repeated it. Keep the other confession lines. If nothing went wrong write "Nothing to confess tonight."
7. Hide a section entirely when it has nothing to show, including "## In progress" when its count is 0.
8. "## Ran out of night": write "I did not get to these. <N> issues are still waiting in the queue for the next shift." (only when N is above zero; otherwise hide the section).
9. Replace the final sign-off with: "Over to you, <BOSS>. My shift is over; the merge button is yours. - NightCrawler"
