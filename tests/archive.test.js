import assert from "node:assert/strict";
import { test } from "node:test";

import {
  COPY_FORMAT,
  FORMAT,
  VERSION,
  archiveFilename,
  base64ToBytes,
  bytesToBase64,
  copyOf,
  parseArchive,
  toArchive,
  toCopy,
} from "../app/archive.js";

const T0 = Date.UTC(2026, 11, 23, 2, 0, 0);

function blobOf(text) {
  return new Blob([text], { type: "video/webm" });
}

function turnOf(overrides = {}) {
  return {
    id: "tn-1",
    author: "me",
    mimeType: "video/webm",
    durationMs: 1000,
    sizeBytes: 5,
    createdAt: T0,
    blob: blobOf("hello"),
    ...overrides,
  };
}

function archiveOf(overrides = {}) {
  return {
    format: FORMAT,
    version: VERSION,
    exportedAt: new Date(T0).toISOString(),
    thread: {
      id: "th-1",
      title: "Thread one",
      createdAt: T0,
      updatedAt: T0,
    },
    turns: [
      {
        id: "tn-1",
        author: "me",
        mimeType: "video/webm",
        durationMs: 1000,
        createdAt: T0,
        data: bytesToBase64(new TextEncoder().encode("hello")),
      },
    ],
    ...overrides,
  };
}

test("base64 round-trips bytes", () => {
  const bytes = new Uint8Array([0, 1, 2, 250, 255]);
  assert.deepEqual([...base64ToBytes(bytesToBase64(bytes))], [...bytes]);
});

test("toArchive writes one file with the videos inside", async () => {
  const thread = {
    id: "th-1",
    title: "Thread one",
    createdAt: T0,
    updatedAt: T0,
  };
  const archive = await toArchive(thread, [turnOf()], T0);
  assert.equal(archive.format, FORMAT);
  assert.equal(archive.version, VERSION);
  assert.equal(archive.exportedAt, new Date(T0).toISOString());
  assert.deepEqual(archive.thread, {
    id: "th-1",
    title: "Thread one",
    createdAt: T0,
    updatedAt: T0,
    myName: "",
    theirName: "",
    people: [],
  });
  assert.equal(archive.turns.length, 1);
  assert.equal(
    new TextDecoder().decode(base64ToBytes(archive.turns[0].data)),
    "hello",
  );
});

test("toArchive orders the turns and stamps itself now by default", async () => {
  const thread = {
    id: "th-1",
    title: "Thread one",
    createdAt: T0,
    updatedAt: T0,
  };
  const later = turnOf({ id: "tn-2", createdAt: T0 + 1000 });
  const archive = await toArchive(thread, [later, turnOf()]);
  assert.deepEqual(
    archive.turns.map((turn) => turn.id),
    ["tn-1", "tn-2"],
  );
  assert.match(archive.exportedAt, /^\d{4}-\d{2}-\d{2}T/);
});

test("parseArchive reads a thread back", () => {
  const read = parseArchive(JSON.stringify(archiveOf()));
  assert.equal(read.ok, true);
  assert.deepEqual(read.thread, {
    id: "th-1",
    title: "Thread one",
    createdAt: T0,
    updatedAt: T0,
    archived: false,
    myName: "",
    theirName: "",
    people: [{ id: "pp-0", name: "" }],
  });
  assert.equal(read.turns.length, 1);
  assert.equal(read.turns[0].author, "me");
  assert.equal(read.turns[0].sizeBytes, 5);
  assert.equal(new TextDecoder().decode(read.turns[0].bytes), "hello");
});

test("parseArchive fills what a file leaves out", () => {
  const raw = archiveOf();
  raw.thread = { id: "th-1", title: "Thread one" };
  raw.turns[0].id = "";
  delete raw.turns[0].durationMs;
  delete raw.turns[0].createdAt;
  const read = parseArchive(JSON.stringify(raw));
  assert.equal(read.ok, true);
  assert.equal(read.thread.createdAt, 0);
  assert.equal(read.thread.updatedAt, 0);
  assert.equal(read.turns[0].id, "imported-0");
  assert.equal(read.turns[0].durationMs, 0);
  assert.equal(read.turns[0].createdAt, 0);
});

test("parseArchive says what is wrong with a file, in words", () => {
  const cases = [
    ["not json at all", /not JSON/],
    [JSON.stringify([]), /not a sahut bonfire/],
    [JSON.stringify({ format: "something-else" }), /not a sahut bonfire/],
    [JSON.stringify(archiveOf({ version: "1" })), /no version/],
    [JSON.stringify(archiveOf({ version: 0 })), /no version/],
    [JSON.stringify(archiveOf({ version: VERSION + 1 })), /newer sahut/],
    [JSON.stringify(archiveOf({ thread: null })), /no bonfire in it/],
    [JSON.stringify(archiveOf({ thread: { id: "th-1" } })), /no bonfire in it/],
    [JSON.stringify(archiveOf({ turns: "no" })), /no list of replies/],
  ];
  for (const [text, pattern] of cases) {
    const read = parseArchive(text);
    assert.equal(read.ok, false, text);
    assert.match(read.message, pattern);
  }
});

test("parseArchive names the turn it cannot read", () => {
  const cases = [
    [null, /turn 1 is not a turn/],
    [{ author: "nobody" }, /whose reply/],
    [{ author: "me", mimeType: "" }, /what kind of video/],
    [{ author: "me", mimeType: "video/webm" }, /no video in it/],
    [
      { author: "me", mimeType: "video/webm", data: "not base64!" },
      /not base64/,
    ],
    [{ author: "me", mimeType: "video/webm", data: " " }, /empty video/],
  ];
  for (const [turn, pattern] of cases) {
    const raw = archiveOf();
    raw.turns = [turn];
    const read = parseArchive(JSON.stringify(raw));
    assert.equal(read.ok, false, JSON.stringify(turn));
    assert.match(read.message, pattern);
  }
});

test("archiveFilename carries the title and the export day", () => {
  assert.equal(
    archiveFilename({ title: "Bonfire 23 Dec 2026, 09:00" }, T0),
    "sahut-bonfire-23-dec-2026-09-00-20261223.json",
  );
  assert.equal(
    archiveFilename({ title: "!!!" }, T0),
    "sahut-thread-20261223.json",
  );
  assert.equal(
    archiveFilename({ title: "x".repeat(60) }, T0).length,
    "sahut--20261223.json".length + 40,
  );
});

test("a thread of four travels with all four people in it", async () => {
  const thread = {
    id: "th-4",
    title: "Four of us",
    createdAt: T0,
    updatedAt: T0,
    myName: "Anon",
    theirName: "Baja",
    people: [
      { id: "pp-1", name: "Baja" },
      { id: "pp-2", name: "Kait" },
      { id: "pp-3", name: "Oceh" },
    ],
  };
  const turns = [
    turnOf({ id: "tn-1", author: "them", personId: "pp-1" }),
    turnOf({ id: "tn-2", author: "them", personId: "pp-2", createdAt: T0 + 1 }),
    turnOf({ id: "tn-3", author: "them", personId: "pp-3", createdAt: T0 + 2 }),
    turnOf({ id: "tn-4", author: "me", createdAt: T0 + 3 }),
  ];
  const archive = await toArchive(thread, turns, T0);
  assert.equal(archive.version, 3);
  assert.deepEqual(archive.thread.people, thread.people);
  assert.deepEqual(
    archive.turns.map((turn) => turn.personId ?? turn.author),
    ["pp-1", "pp-2", "pp-3", "me"],
  );

  const read = parseArchive(JSON.stringify(archive));
  assert.equal(read.ok, true);
  assert.deepEqual(read.thread.people, thread.people);
  assert.deepEqual(
    read.turns.map((turn) => turn.personId ?? turn.author),
    ["pp-1", "pp-2", "pp-3", "me"],
  );
});

test("a file from before people reads as one other person", () => {
  const raw = archiveOf({ version: 2 });
  raw.thread.theirName = "Baja";
  const read = parseArchive(JSON.stringify(raw));
  assert.equal(read.ok, true);
  assert.deepEqual(read.thread.people, [{ id: "pp-0", name: "Baja" }]);
  assert.equal(read.thread.theirName, "Baja");
});

test("a newer file is refused by name", () => {
  const read = parseArchive(JSON.stringify(archiveOf({ version: 9 })));
  assert.equal(read.ok, false);
  assert.match(read.message, /newer sahut/);
});

test("a file that names people badly still reads as a thread", () => {
  const raw = archiveOf();
  raw.thread.people = [null, { name: "Kait" }, { id: "pp-9", name: "Oceh" }];
  const read = parseArchive(JSON.stringify(raw));
  assert.equal(read.ok, true);
  assert.deepEqual(read.thread.people, [
    { id: "pp-1", name: "Kait" },
    { id: "pp-9", name: "Oceh" },
  ]);

  // a file that says it has no people, and names no other side, has none
  const empty = archiveOf();
  empty.thread.people = [];
  assert.deepEqual(parseArchive(JSON.stringify(empty)).thread.people, []);
});

test("a copy holds every bonfire and reads back as one file", async () => {
  const thread = { id: "th-1", title: "One", createdAt: T0, updatedAt: T0 };
  const copy = await toCopy(
    [
      { thread, turns: [turnOf()] },
      { thread: { ...thread, id: "th-2", title: "Two" }, turns: [] },
    ],
    T0,
  );
  assert.equal(copy.format, COPY_FORMAT);
  const read = copyOf(JSON.stringify(copy));
  assert.equal(read.ok, true);
  assert.deepEqual(
    read.archives.map((archive) => archive.thread.title),
    ["One", "Two"],
  );
});

test("a copy with no bonfires says so", () => {
  const read = copyOf(
    JSON.stringify({ format: COPY_FORMAT, version: 1, threads: [] }),
  );
  assert.equal(read.ok, false);
  assert.match(read.message, /no bonfires/);
});

test("a copy that carries a broken bonfire names the fault", () => {
  const read = copyOf(
    JSON.stringify({
      format: COPY_FORMAT,
      version: 1,
      threads: [{ format: "nope" }],
    }),
  );
  assert.equal(read.ok, false);
  assert.match(read.message, /not a sahut bonfire/);
});

test("a bonfire file is not mistaken for a copy", () => {
  assert.equal(copyOf(JSON.stringify(archiveOf())), null);
  assert.equal(copyOf("not json at all"), null);
});
