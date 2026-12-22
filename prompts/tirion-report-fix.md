Task: fix a crash in src/agents/report.ts. Edit ONLY src/agents/report.ts.

Running it fails with:
ReferenceError: Cannot access 'rejectedAllCount' before initialization
    at src/agents/report.ts:118   (the line is: if (rejectedAllCount > 0) { // rejectedAll )

A const or let is used before the line that declares it. Fix the order so every variable is declared before its first use. Then go through the WHOLE file and check every const and let for the same mistake, not only this one. Change nothing else: keep the same output, wording, structure and behaviour.

Rules for you: node, npm and tests are NOT available in your sandbox. Do not run or look for anything. Read the file, then edit it. The script must still only read the tasks file and the log, and write only the report output path.
