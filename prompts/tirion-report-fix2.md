Task: fix a crash in src/agents/report.ts. Edit ONLY src/agents/report.ts.

Running it on a real log fails with:
ReferenceError: firstMatch is not defined
    at src/agents/report.ts:115   (the line is: if (firstMatch && lastMatch) { )

The variable firstMatch is used but never defined. Fix the log-parsing code that computes the start time, end time and duration so every variable it uses is defined. Every log line starts with an ISO timestamp followed by a space. Then go through the WHOLE file and check every identifier for undefined variables and for use before declaration, especially in the log-parsing part (the quiet-night test with no log does not run that part, so it was never checked).

Also: hide the "## What went right" section completely when it has no lines (do not print "Nothing went right.").

Change nothing else: same output, wording, structure and behaviour. Rules for you: node, npm and tests are NOT available in your sandbox. Do not run or look for anything. Read the file, then edit it. The script must still only read the tasks file and the log, and write only the report output path.
