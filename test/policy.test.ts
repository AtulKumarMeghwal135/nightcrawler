import test from "node:test";
import assert from "node:assert";
import { isActionable, stillFlagged, patchHelps } from "../src/policy.ts";

test("isActionable", () => {
  assert.strictEqual(isActionable({ status: "pending", attempts: 1 }), true);
  assert.strictEqual(isActionable({ status: "pending", attempts: 3 }), false);
  assert.strictEqual(isActionable({ status: "done", attempts: 1 }), false);
  // 1. Task with no attempts field counts as 0 attempts; pending task with attempts 2 is actionable; non-pending statuses are never actionable.
  assert.strictEqual(isActionable({ status: "pending" }), true);
  assert.strictEqual(isActionable({ status: "pending", attempts: 2 }), true);
  assert.strictEqual(isActionable({ status: "rejected", attempts: 0 }), false);
  assert.strictEqual(isActionable({ status: "needs_human_review", attempts: 0 }), false);
});

test("stillFlagged", () => {
  const msg = "Prefer `Number.parseInt` over `parseInt`.";
  assert.strictEqual(stillFlagged("typescript:S7773", msg, "const x = parseInt('10');"), true);
  assert.strictEqual(stillFlagged("typescript:S7773", msg, "const x = Number.parseInt('10');"), false);
  assert.strictEqual(stillFlagged("other-rule", msg, "const x = parseInt('10');"), undefined);
  // 2. parseFloat, isNaN and isFinite variants with real message format; dotted call Number.isNaN or window.parseInt does not count; name in comment-free string with no call parens is not flagged.
  const msgFloat = 'Prefer `Number.parseFloat` over `parseFloat`.';
  assert.strictEqual(stillFlagged("typescript:S7773", msgFloat, "const f = parseFloat('1.5');"), true);
  const msgIsNaN = 'Prefer `Number.isNaN` over `isNaN`.';
  assert.strictEqual(stillFlagged("typescript:S7773", msgIsNaN, "if (isNaN(x)) {}"), true);
  const msgIsFinite = 'Prefer `Number.isFinite` over `isFinite`.';
  assert.strictEqual(stillFlagged("typescript:S7773", msgIsFinite, "if (isFinite(x)) {}"), true);

  assert.strictEqual(stillFlagged("typescript:S7773", msg, "const x = Number.isNaN(10);"), false);
  assert.strictEqual(stillFlagged("typescript:S7773", msg, "const x = window.parseInt('10');"), false);
  assert.strictEqual(stillFlagged("typescript:S7773", msg, "const parseInt = 10;"), false);
});

test("patchHelps", () => {
  const diffGood = "+ const x = Number.parseInt('10');\n- const x = parseInt('10');";
  const diffBad = "+ const x = parseInt('10');\n- const x = Number.parseInt('10');";
  assert.strictEqual(patchHelps("typescript:S7773", diffGood), true);
  assert.strictEqual(patchHelps("typescript:S7773", diffBad), false);
  assert.strictEqual(patchHelps("other-rule", diffGood), undefined);
  // 3. Diff with ---/+++ header lines not confused; removes one bare call and adds none returns true; removes none and adds bare call returns false; moves call around (one removed, one added) returns false.
  const diffWithHeaders = "--- a/file.ts\n+++ b/file.ts\n- const x = parseInt('10');";
  assert.strictEqual(patchHelps("typescript:S7773", diffWithHeaders), true);

  const diffRemovesOneAddsNone = "- const x = parseInt('10');";
  assert.strictEqual(patchHelps("typescript:S7773", diffRemovesOneAddsNone), true);

  const diffRemovesNoneAddsOne = "+ const x = parseInt('10');";
  assert.strictEqual(patchHelps("typescript:S7773", diffRemovesNoneAddsOne), false);

  const diffMovesCall = "- const x = parseInt('10');\n+ const x = parseInt('10');";
  assert.strictEqual(patchHelps("typescript:S7773", diffMovesCall), false);
});
