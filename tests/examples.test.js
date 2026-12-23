import assert from "node:assert/strict";
import { test } from "node:test";

import { EXAMPLES, exampleById } from "../app/examples.js";

test("every example is a real call and response", () => {
  assert.equal(EXAMPLES.length, 2);
  for (const example of EXAMPLES) {
    assert.equal(example.turns.length, 2);
    assert.deepEqual(
      example.turns.map((turn) => turn.author),
      ["them", "me"],
    );
    for (const turn of example.turns) {
      assert.match(turn.src, /^examples\/[a-z0-9-]+\.webm$/);
      assert.ok(turn.durationMs > 0);
    }
  }
});

test("exampleById finds one, and says so when there is none", () => {
  assert.equal(exampleById("move-the-call").title, "Moving a call");
  assert.equal(exampleById("nope"), null);
});
