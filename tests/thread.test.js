import assert from "node:assert/strict";
import { test } from "node:test";

import {
  ME,
  THEM,
  archiveThread,
  clock,
  createThread,
  createTurn,
  defaultTitle,
  flipAuthors,
  makeId,
  mergeTurns,
  nextAuthor,
  orderTurns,
  renameThread,
  restoreThread,
  summarize,
  upsertThread,
} from "../app/thread.js";

const T0 = Date.UTC(2026, 11, 23, 2, 0, 0);

test("makeId pins its tail to the random it is given", () => {
  assert.equal(
    makeId("th", T0, () => 0),
    `th-${T0.toString(36)}-0000000`,
  );
  assert.equal(
    makeId("tn", T0, () => 0.9999999),
    `tn-${T0.toString(36)}-${Math.floor(0.9999999 * 0x100000000)
      .toString(36)
      .padStart(7, "0")}`,
  );
});

test("makeId uses Math.random when none is given", () => {
  assert.match(makeId("th", T0), /^th-[0-9a-z]+-[0-9a-z]{7}$/);
});

test("defaultTitle is the day and minute the thread was made", () => {
  assert.equal(
    defaultTitle(T0, { locale: "en-GB", timeZone: "Asia/Jakarta" }),
    "Thread 23 Dec 2026, 09:00",
  );
});

test("createThread starts live, with a title and one timestamp", () => {
  const thread = createThread(T0, () => 0.5);
  assert.equal(thread.title.startsWith("Thread "), true);
  assert.equal(thread.createdAt, T0);
  assert.equal(thread.updatedAt, T0);
  assert.equal(thread.archived, false);
  assert.equal(
    thread.id,
    makeId("th", T0, () => 0.5),
  );
});

test("createTurn refuses a side it does not know", () => {
  assert.throws(
    () =>
      createTurn({
        threadId: "th-1",
        author: "nobody",
        mimeType: "video/webm",
        durationMs: 1,
        sizeBytes: 1,
        now: T0,
      }),
    /unknown side: nobody/,
  );
});

test("createTurn carries the reply and its side", () => {
  const turn = createTurn({
    threadId: "th-1",
    author: ME,
    mimeType: "video/webm",
    durationMs: 4200,
    sizeBytes: 900,
    now: T0,
    random: () => 0.25,
  });
  assert.equal(turn.threadId, "th-1");
  assert.equal(turn.author, ME);
  assert.equal(turn.durationMs, 4200);
  assert.equal(turn.sizeBytes, 900);
  assert.equal(turn.createdAt, T0);
  assert.equal(
    turn.id,
    makeId("tn", T0, () => 0.25),
  );
});

test("createTurn falls back to Math.random", () => {
  const turn = createTurn({
    threadId: "th-1",
    author: THEM,
    mimeType: "video/webm",
    durationMs: 0,
    sizeBytes: 0,
    now: T0,
  });
  assert.match(turn.id, /^tn-/);
});

test("orderTurns sorts by time, then by id so the order is stable", () => {
  const early = { id: "b", createdAt: 1 };
  const late = { id: "a", createdAt: 2 };
  const sameOne = { id: "d", createdAt: 1 };
  const sameTwo = { id: "c", createdAt: 1 };
  assert.deepEqual(
    orderTurns([late, sameTwo, early, sameOne]).map((turn) => turn.id),
    ["b", "c", "d", "a"],
  );
});

test("nextAuthor starts with you and then alternates", () => {
  assert.equal(nextAuthor([]), ME);
  assert.equal(nextAuthor([{ author: ME }]), THEM);
  assert.equal(nextAuthor([{ author: THEM }]), ME);
});

test("summarize counts both sides and adds the length up", () => {
  const empty = summarize([]);
  assert.deepEqual(empty, {
    turns: 0,
    mine: 0,
    theirs: 0,
    totalMs: 0,
    lastAt: null,
  });
  const mixed = summarize([
    { author: ME, durationMs: 1000, createdAt: 1 },
    { author: THEM, durationMs: 2000, createdAt: 2 },
    { author: ME, durationMs: 500, createdAt: 3 },
  ]);
  assert.deepEqual(mixed, {
    turns: 3,
    mine: 2,
    theirs: 1,
    totalMs: 3500,
    lastAt: 3,
  });
});

test("flipAuthors swaps the sides a thread file uses", () => {
  assert.deepEqual(
    flipAuthors([{ author: ME }, { author: THEM }]).map((turn) => turn.author),
    [THEM, ME],
  );
});

test("mergeTurns keeps the copy already on the device", () => {
  const local = [{ id: "a", createdAt: 1, durationMs: 1 }];
  const incoming = [
    { id: "a", createdAt: 1, durationMs: 99 },
    { id: "b", createdAt: 2, durationMs: 2 },
  ];
  const merged = mergeTurns(local, incoming);
  assert.deepEqual(
    merged.map((turn) => [turn.id, turn.durationMs]),
    [
      ["a", 1],
      ["b", 2],
    ],
  );
});

test("upsertThread replaces in place and keeps the newest first", () => {
  const older = { id: "a", updatedAt: 1 };
  const newer = { id: "b", updatedAt: 3 };
  const replaced = { id: "a", updatedAt: 5 };
  assert.deepEqual(
    upsertThread([older, newer], replaced).map((thread) => thread.id),
    ["a", "b"],
  );
});

test("archive and restore flip the flag and stamp the change", () => {
  const thread = { id: "a", updatedAt: 1, archived: false };
  const archived = archiveThread(thread, 9);
  assert.equal(archived.archived, true);
  assert.equal(archived.updatedAt, 9);
  const restored = restoreThread(archived, 11);
  assert.equal(restored.archived, false);
  assert.equal(restored.updatedAt, 11);
});

test("renameThread trims, and a blank name keeps the old one", () => {
  const thread = { id: "a", title: "Thread one", updatedAt: 1 };
  assert.equal(renameThread(thread, "  Plans  ", 2).title, "Plans");
  assert.equal(renameThread(thread, "   ", 2).title, "Thread one");
  assert.equal(renameThread(thread, "Plans", 2).updatedAt, 2);
});

test("clock reads as minutes and seconds", () => {
  assert.equal(clock(0), "0:00");
  assert.equal(clock(7200), "0:07");
  assert.equal(clock(72000), "1:12");
});
