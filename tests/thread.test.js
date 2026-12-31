import assert from "node:assert/strict";
import { test } from "node:test";

import {
  ME,
  THEM,
  addPerson,
  archiveThread,
  clock,
  createThread,
  createTurn,
  defaultTitle,
  flipAuthors,
  importInto,
  makeId,
  mergeTurns,
  nextAuthor,
  orderTurns,
  renameThread,
  restoreThread,
  speakerName,
  summarize,
  upsertThread,
  withPeople,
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
    "Bonfire 23 Dec 2026, 09:00",
  );
});

test("createThread starts live, with a title and one timestamp", () => {
  const thread = createThread(T0, () => 0.5);
  assert.equal(thread.title.startsWith("Bonfire "), true);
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

test("a new thread carries one person to start with", () => {
  const thread = createThread(T0, () => 0.5, "Anon");
  assert.equal(thread.people.length, 1);
  assert.equal(thread.people[0].name, "");
  assert.match(thread.people[0].id, /^pp-/);
});

test("a thread stored before people gets the list it should have had", () => {
  const old = { id: "th-1", title: "One", createdAt: T0, theirName: "Baja" };
  const fixed = withPeople(old, () => 0.5);
  assert.deepEqual(
    fixed.people.map((person) => person.name),
    ["Baja"],
  );
  // a thread that already has people is left exactly as it is
  const kept = withPeople(fixed, () => 0.5);
  assert.equal(kept, fixed);
});

test("adding a person keeps the first one where it was", () => {
  const thread = createThread(T0, () => 0.5, "Anon");
  const named = {
    ...thread,
    theirName: "Baja",
    people: [{ id: "pp-1", name: "Baja" }],
  };
  const four = addPerson(addPerson(named, "Kait", T0 + 1), "Oceh", T0 + 2);
  assert.deepEqual(
    four.people.map((person) => person.name),
    ["Baja", "Kait", "Oceh"],
  );
  assert.equal(four.theirName, "Baja");
});

test("a reply is named after the person who recorded it", () => {
  const thread = {
    myName: "Anon",
    theirName: "Baja",
    people: [
      { id: "pp-1", name: "Baja" },
      { id: "pp-2", name: "Kait" },
    ],
  };
  assert.equal(speakerName(thread, { author: "me" }), "Anon");
  assert.equal(
    speakerName(thread, { author: "them", personId: "pp-2" }),
    "Kait",
  );
  assert.equal(speakerName(thread, { author: "them" }), "Baja");
  assert.equal(
    speakerName({ myName: "Anon", people: [] }, { author: "them" }),
    "Anon",
  );
});

test("a thread with an empty list of people gets one from the name it carries", () => {
  const fixed = withPeople(
    { id: "th-1", createdAt: T0, theirName: "Kait", people: [] },
    () => 0.5,
  );
  assert.deepEqual(fixed.people, [{ id: fixed.people[0].id, name: "Kait" }]);
});

test("adding the first person to a thread that has no list works", () => {
  const thread = { id: "th-1", createdAt: T0 };
  const one = addPerson(thread, "Baja", T0);
  assert.deepEqual(
    one.people.map((person) => person.name),
    ["Baja"],
  );
  assert.equal(one.theirName, "Baja");
});

test("a reply from a person with no name falls back to the side label", () => {
  const thread = {
    myName: "Anon",
    theirName: "",
    people: [{ id: "pp-1", name: "" }],
  };
  assert.equal(
    speakerName(thread, { author: "them", personId: "pp-1" }),
    "Anon",
  );
});

test("a thread with no created date still gets a person id", () => {
  const fixed = withPeople({ id: "th-1", theirName: "Baja" }, () => 0.5);
  assert.match(fixed.people[0].id, /^pp-0-/);
});

test("a thread that names nobody and lists nobody is still a thread of one", () => {
  const fixed = withPeople({ id: "th-1" }, () => 0.5);
  assert.deepEqual(
    fixed.people.map((person) => person.name),
    [""],
  );
  assert.equal(speakerName({ myName: "Anon" }, { author: "them" }), "Anon");
});

test("a file from one other person reads as one other person", () => {
  const incoming = {
    thread: {
      id: "th-1",
      title: "One",
      createdAt: T0,
      myName: "Baja",
      theirName: "Anon",
      people: [
        { id: "pp-a", name: "Baja" },
        { id: "pp-c", name: "Anon" },
      ],
    },
    turns: [
      { id: "tn-1", author: "me", createdAt: T0 },
      { id: "tn-2", author: "them", personId: "pp-c", createdAt: T0 + 1 },
    ],
  };
  const merged = importInto({
    local: null,
    incoming,
    myName: "Anon",
    now: T0 + 2,
    random: () => 0.5,
  });
  // you are not one of the people in your own thread
  assert.deepEqual(
    merged.thread.people.map((person) => person.name),
    ["Baja"],
  );
  assert.deepEqual(
    merged.turns.map((turn) => turn.author),
    ["them", "me"],
  );
  assert.equal(merged.turns[0].personId, merged.thread.people[0].id);
  assert.equal(merged.turns[1].personId, undefined);
});

test("a file of four people keeps all four apart, and your own reply is yours", () => {
  const local = {
    id: "th-4",
    title: "Four",
    createdAt: T0,
    myName: "Anon",
    theirName: "Baja",
    people: [{ id: "pp-1", name: "Baja" }],
  };
  const incoming = {
    thread: {
      id: "th-4",
      title: "Four",
      createdAt: T0,
      myName: "Kait",
      theirName: "Baja",
      people: [
        { id: "pp-a", name: "Baja" },
        { id: "pp-b", name: "Oceh" },
        { id: "pp-c", name: "Anon" },
      ],
    },
    turns: [
      { id: "tn-k", author: "me", createdAt: T0 + 1 },
      { id: "tn-b", author: "them", personId: "pp-a", createdAt: T0 + 2 },
      { id: "tn-o", author: "them", personId: "pp-b", createdAt: T0 + 3 },
      { id: "tn-a", author: "them", personId: "pp-c", createdAt: T0 + 4 },
    ],
  };
  const merged = importInto({
    local,
    incoming,
    myName: "Anon",
    now: T0 + 5,
    random: () => 0.5,
  });
  assert.deepEqual(
    merged.thread.people.map((person) => person.name),
    ["Baja", "Kait", "Oceh"],
  );
  assert.deepEqual(
    merged.turns.map((turn) => turn.author),
    ["them", "them", "them", "me"],
  );
  const byName = new Map(
    merged.thread.people.map((person) => [person.id, person.name]),
  );
  assert.deepEqual(
    merged.turns.slice(0, 3).map((turn) => byName.get(turn.personId)),
    ["Kait", "Baja", "Oceh"],
  );
  // the local thread keeps its own id, title and name
  assert.equal(merged.thread.id, "th-4");
  assert.equal(merged.thread.myName, "Anon");
  assert.equal(merged.thread.theirName, "Baja");
});

test("a file that names nobody still swaps the two sides", () => {
  const merged = importInto({
    local: null,
    incoming: {
      thread: {
        id: "th-1",
        title: "One",
        createdAt: T0,
        myName: "",
        theirName: "",
      },
      turns: [
        { id: "tn-1", author: "me", createdAt: T0 },
        { id: "tn-2", author: "them", createdAt: T0 + 1 },
      ],
    },
    myName: "Anon",
    now: T0 + 2,
    random: () => 0.5,
  });
  assert.deepEqual(
    merged.turns.map((turn) => turn.author),
    ["them", "me"],
  );
  assert.equal(merged.thread.people.length, 1);
});

test("a file from before people, which names one other side, reads the same way", () => {
  const merged = importInto({
    local: null,
    incoming: {
      thread: {
        id: "th-1",
        title: "One",
        createdAt: T0,
        myName: "Baja",
        theirName: "Anon",
        people: [{ id: "pp-0", name: "Anon" }],
      },
      turns: [
        { id: "tn-1", author: "me", createdAt: T0 },
        { id: "tn-2", author: "them", createdAt: T0 + 1 },
      ],
    },
    myName: "Anon",
    now: T0 + 2,
    random: () => 0.5,
  });
  assert.deepEqual(
    merged.thread.people.map((person) => person.name),
    ["Baja"],
  );
  assert.deepEqual(
    merged.turns.map((turn) => turn.author),
    ["them", "me"],
  );
});

test("a file with no names at all still imports, and leaves the thread nameless", () => {
  const merged = importInto({
    local: null,
    incoming: {
      thread: { id: "th-1", title: "One", createdAt: T0 },
      turns: [{ id: "tn-1", author: "them", createdAt: T0 }],
    },
    myName: "Anon",
    now: T0 + 1,
  });
  assert.equal(merged.thread.theirName, "");
  assert.deepEqual(merged.thread.people, []);
  assert.deepEqual(
    merged.turns.map((turn) => turn.author),
    ["me"],
  );
});

test("withPeople gives a record that has neither name the two empty ones", () => {
  const fixed = withPeople({ id: "th-1", createdAt: T0 }, () => 0.5);
  assert.equal(fixed.myName, "");
  assert.equal(fixed.theirName, "");
  assert.equal(fixed.people.length, 1);
  assert.equal(fixed.people[0].name, "");
});

test("withPeople keeps the name a record has and still gives it the one person", () => {
  const fixed = withPeople(
    { id: "th-1", createdAt: T0, theirName: "Baja" },
    () => 0.5,
  );
  assert.equal(fixed.myName, "");
  assert.equal(fixed.theirName, "Baja");
  assert.equal(fixed.people[0].name, "Baja");
});

test("withPeople fills the name a record with people left out", () => {
  const people = [{ id: "pp-1", name: "Baja" }];
  const fixed = withPeople(
    { id: "th-1", createdAt: T0, theirName: "Baja", people },
    () => 0.5,
  );
  assert.equal(fixed.myName, "");
  assert.equal(fixed.theirName, "Baja");
  assert.deepEqual(fixed.people, people);
});

test("withPeople hands back the same record when there is nothing to fill", () => {
  const whole = {
    id: "th-1",
    createdAt: T0,
    myName: "Anon",
    theirName: "Baja",
    people: [{ id: "pp-1", name: "Baja" }],
  };
  assert.equal(
    withPeople(whole, () => 0.5),
    whole,
  );
});

test("a file imported with no name of your own still brings its thread in", () => {
  // The name is what marks a reply as yours. A caller that has none passes nothing, and
  // the import still has to work: every reply stays the other side's.
  const incoming = {
    thread: {
      id: "t-1",
      title: "From a file",
      createdAt: 1,
      updatedAt: 1,
      people: [],
    },
    turns: [],
  };
  const out = importInto({ local: null, incoming, now: 5 });
  assert.equal(out.thread.title, "From a file");
  assert.deepEqual(out.turns, []);
});
