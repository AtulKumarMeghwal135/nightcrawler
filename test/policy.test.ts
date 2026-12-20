import test from "node:test";
import assert from "node:assert";
import { isActionable, stillFlagged, patchHelps } from "../src/policy.ts";

test("isActionable", () => {
  assert.strictEqual(isActionable({ status: "pending", attempts: 1 }), true);
  assert.strictEqual(isActionable({ status: "pending", attempts: 3 }), false);
  assert.strictEqual(isActionable({ status: "done", attempts: 1 }), false);
});

test("stillFlagged", () => {
  const msg = "Prefer `Number.parseInt` over `parseInt`.";
  assert.strictEqual(stillFlagged("typescript:S7773", msg, "const x = parseInt('10');"), true);
  assert.strictEqual(stillFlagged("typescript:S7773", msg, "const x = Number.parseInt('10');"), false);
  assert.strictEqual(stillFlagged("other-rule", msg, "const x = parseInt('10');"), undefined);
});

test("patchHelps", () => {
  const diffGood = "+ const x = Number.parseInt('10');\n- const x = parseInt('10');";
  const diffBad = "+ const x = parseInt('10');\n- const x = Number.parseInt('10');";
  assert.strictEqual(patchHelps("typescript:S7773", diffGood), true);
  assert.strictEqual(patchHelps("typescript:S7773", diffBad), false);
  assert.strictEqual(patchHelps("other-rule", diffGood), undefined);
});
