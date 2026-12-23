import assert from "node:assert/strict";
import { test } from "node:test";

import { EXAMPLES, exampleById } from "../app/examples.js";

test("every example is a real call and response", () => {
  assert.equal(EXAMPLES.length, 3);
  for (const example of EXAMPLES) {
    assert.equal(example.turns.length, 2);
    assert.deepEqual(
      example.turns.map((turn) => turn.author),
      ["them", "me"],
    );
    assert.ok(example.title.includes(example.theirName));
    for (const turn of example.turns) {
      assert.match(turn.src, /^examples\/[a-z0-9-]+\.webm$/);
      assert.ok(turn.durationMs > 0);
    }
  }
});

test("the three characters are the three examples", () => {
  assert.deepEqual(
    EXAMPLES.map((example) => example.theirName),
    ["Baja", "Kait", "Oceh"],
  );
});

test("exampleById finds one, and says so when there is none", () => {
  assert.equal(exampleById("baja").theirName, "Baja");
  assert.equal(exampleById("nope"), null);
});
