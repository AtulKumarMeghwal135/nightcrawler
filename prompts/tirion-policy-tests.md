Task: extend test/policy.test.ts with more unit tests for src/policy.ts. Edit ONLY test/policy.test.ts.

Rules for you:
- node, npm and tests are NOT available in your sandbox. Do not run or look for anything. Read src/policy.ts, then edit the test file. The tests are run outside your sandbox afterwards.
- Keep the 3 existing tests unchanged. Use node:test and node:assert, and import from "../src/policy.ts".
- Real SonarCloud message format (use exactly this style):
  "Prefer `Number.parseFloat` over `parseFloat`."

Add tests for these cases:
1. isActionable: a task with no attempts field counts as 0 attempts; a "pending" task with attempts 2 is actionable; non-pending statuses (e.g. "rejected", "needs_human_review") are never actionable.
2. stillFlagged: parseFloat, isNaN and isFinite variants with the real message format; a dotted call such as Number.isNaN(x) or window.parseInt(x) does NOT count as flagged; a name that appears only in a comment-free string with no call parentheses is not flagged.
3. patchHelps: a diff with ---/+++ header lines is not confused by them; a diff that removes one bare call and adds none returns true; a diff that removes none and adds a bare call returns false; a diff that only moves a call around (one removed, one added) returns false.
Only assert behaviour that src/policy.ts really has; read it carefully and do not guess.
