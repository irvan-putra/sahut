import assert from "node:assert/strict";
import { test } from "node:test";

import { EXAMPLES, exampleById } from "../app/examples.js";

test("every example is a thread of replies, each with its own clip", () => {
  assert.equal(EXAMPLES.length, 5);
  for (const example of EXAMPLES) {
    assert.ok(example.turns.length >= 2);
    assert.ok(example.title.length > 0);
    // the compact line on the home has one word per example
    assert.ok(example.linkText.length > 0);
    assert.ok(example.linkText.length <= 14);
    assert.ok(example.note.length > 0);
    for (const turn of example.turns) {
      assert.match(turn.src, /^examples\/[a-z0-9-]+\.webm$/);
      assert.ok(turn.durationMs > 0);
      assert.ok(turn.author === "me" || turn.author === "them");
    }
    const ids = example.turns.map((turn) => turn.id);
    assert.equal(new Set(ids).size, ids.length);
  }
});

test("two examples have more than two people, and name every speaker", () => {
  const groups = EXAMPLES.filter((example) => example.speakers !== undefined);
  assert.equal(groups.length, 2);
  for (const example of groups) {
    assert.ok(example.turns.length >= 4);
    const speakers = new Set();
    for (const turn of example.turns) {
      const name = turn.speaker ?? "your side";
      assert.ok(name.length > 0);
      speakers.add(name);
    }
    // three characters and your own side: more than a pair, which is the point
    assert.ok(speakers.size >= 3);
  }
});

test("one of them is a thread you only listen to", () => {
  const listening = EXAMPLES.find((example) => example.id === "listen");
  assert.ok(listening.turns.every((turn) => turn.author === "them"));
  assert.ok(listening.turns.length >= 4);
});

test("the three characters are still the three characters", () => {
  assert.deepEqual(
    EXAMPLES.slice(0, 3).map((example) => example.theirName),
    ["Baja", "Kait", "Oceh"],
  );
  const names = EXAMPLES.flatMap((example) => example.speakers ?? []);
  for (const name of names) {
    assert.ok(["Baja", "Kait", "Oceh"].includes(name));
  }
});

test("exampleById finds one, and says so when there is none", () => {
  assert.equal(exampleById("baja").theirName, "Baja");
  assert.equal(exampleById("room").turns.length, 6);
  assert.equal(exampleById("nope"), null);
});
