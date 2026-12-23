import assert from "node:assert/strict";
import { test } from "node:test";

import { playInOrder } from "../app/player.js";

test("plays every reply in order, with a beat between them", async () => {
  const played = [];
  const waits = [];
  const turns = [{ id: "a" }, { id: "b" }, { id: "c" }];
  const count = await playInOrder(turns, {
    play: async (turn) => {
      played.push(turn.id);
    },
    wait: async (ms) => {
      waits.push(ms);
    },
    gapMs: 400,
    onTurn: () => undefined,
    stopped: () => false,
  });
  assert.equal(count, 3);
  assert.deepEqual(played, ["a", "b", "c"]);
  assert.deepEqual(waits, [400, 400]);
});

test("the defaults are a short gap, no callbacks and nothing stopped", async () => {
  const played = [];
  const count = await playInOrder([{ id: "a" }, { id: "b" }], {
    play: async (turn) => {
      played.push(turn.id);
    },
    wait: async () => undefined,
  });
  assert.equal(count, 2);
  assert.deepEqual(played, ["a", "b"]);
});

test("stopping before the first reply plays nothing", async () => {
  let asked = 0;
  const count = await playInOrder([{ id: "a" }], {
    play: async () => undefined,
    wait: async () => undefined,
    stopped: () => {
      asked += 1;
      return true;
    },
  });
  assert.equal(count, 0);
  assert.equal(asked, 1);
});

test("stopping mid-thread plays no more and waits no more", async () => {
  const played = [];
  let stop = false;
  const waits = [];
  const count = await playInOrder([{ id: "a" }, { id: "b" }, { id: "c" }], {
    play: async (turn) => {
      played.push(turn.id);
      stop = true;
    },
    wait: async () => {
      waits.push(1);
    },
    stopped: () => stop,
  });
  assert.equal(count, 1);
  assert.deepEqual(played, ["a"]);
  assert.deepEqual(waits, []);
});

test("the last reply is not followed by a gap", async () => {
  const waits = [];
  const count = await playInOrder([{ id: "a" }], {
    play: async () => undefined,
    wait: async () => {
      waits.push(1);
    },
  });
  assert.equal(count, 1);
  assert.deepEqual(waits, []);
});
