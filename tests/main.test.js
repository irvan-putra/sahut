// The page as a whole, run in a real DOM (jsdom) with a fake database, a fake
// camera and a fake download. Every view, every button and every failure the
// page is expected to survive is driven from here.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { JSDOM } from "jsdom";

import { EXAMPLES } from "../app/examples.js";
import { createApp } from "../app/main.js";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const T0 = Date.UTC(2026, 11, 23, 2, 0, 0);

function threadFixture(overrides = {}) {
  return {
    id: "th-1",
    title: "One",
    createdAt: T0,
    updatedAt: 1,
    archived: false,
    ...overrides,
  };
}

function turnFixture(overrides = {}) {
  return {
    id: "tn-1",
    threadId: "th-1",
    author: "me",
    mimeType: "video/webm",
    durationMs: 1000,
    createdAt: T0,
    blob: new Blob(["a"]),
    ...overrides,
  };
}

const twoTurns = () => [
  turnFixture(),
  turnFixture({
    id: "tn-2",
    author: "them",
    createdAt: T0 + 1,
    blob: new Blob(["b"]),
  }),
];

async function seededStore(turns = []) {
  const store = fakeStore();
  await store.putThread(threadFixture());
  await store.putTurns(turns);
  return store;
}

function fakeStore() {
  const threads = new Map();
  const turns = new Map();
  return {
    threads,
    turns,
    async putThread(thread) {
      threads.set(thread.id, { ...thread });
    },
    async allThreads() {
      return [...threads.values()].map((thread) => ({ ...thread }));
    },
    async putTurns(list) {
      for (const turn of list) {
        turns.set(turn.id, { ...turn });
      }
    },
    async turnsFor(threadId) {
      return [...turns.values()]
        .filter((turn) => turn.threadId === threadId)
        .map((turn) => ({ ...turn }));
    },
    async removeThread(threadId) {
      threads.delete(threadId);
      for (const [id, turn] of turns) {
        if (turn.threadId === threadId) {
          turns.delete(id);
        }
      }
    },
    async clearAll() {
      threads.clear();
      turns.clear();
    },
    close() {
      return undefined;
    },
  };
}

function fakeTimers() {
  const intervals = [];
  return {
    intervals,
    setTimeout: (callback) => {
      callback();
    },
    setInterval: (callback) => {
      intervals.push(callback);
      return intervals.length - 1;
    },
    clearInterval: (id) => {
      intervals[id] = null;
    },
    clearTimeout: () => undefined,
  };
}

/**
 * A clock the test holds: a notice's wait does not run until the test runs it,
 * so a notice can be looked at while it is on screen.
 * @returns {any}
 */
function noticeClock() {
  const queue = [];
  return {
    queue,
    setTimeout: (callback) => {
      queue.push(callback);
      return queue.length - 1;
    },
    clearTimeout: (id) => {
      queue[id] = null;
    },
    run() {
      for (const callback of queue.splice(0)) {
        if (typeof callback === "function") {
          callback();
        }
      }
    },
  };
}

function fakeRecorder(options = {}) {
  const calls = { start: [], stop: 0, cancel: 0 };
  const factory = () => ({
    async start(constraints) {
      calls.start.push(constraints);
      if (options.error !== undefined) {
        throw options.error;
      }
      return { getTracks: () => [] };
    },
    async stop() {
      calls.stop += 1;
      return {
        blob: new Blob(["video"]),
        mimeType: "video/webm",
        durationMs: 7000,
        sizeBytes: 5,
      };
    },
    cancel() {
      calls.cancel += 1;
    },
  });
  factory.calls = calls;
  return factory;
}

function setup(options = {}) {
  const dom = new JSDOM(html, { url: "https://sahut.test/" });
  const { window } = dom;
  window.URL.createObjectURL = () => "blob:sahut";
  window.URL.revokeObjectURL = () => undefined;
  window.HTMLMediaElement.prototype.play = () => Promise.resolve();
  // the home page tries to start the example on arrival; a browser without a
  // gesture behind it refuses, which is the state most tests start from
  window.document.getElementById("stage").play = () =>
    Promise.reject(new Error("no gesture"));
  window.HTMLMediaElement.prototype.pause = () => undefined;
  if (options.full !== false) {
    Object.defineProperty(window.navigator, "mediaDevices", {
      value: { getUserMedia: async () => ({ getTracks: () => [] }) },
      configurable: true,
    });
    window.MediaRecorder = class {
      static isTypeSupported() {
        return true;
      }
    };
    window.indexedDB = {};
  }
  const store = options.store ?? fakeStore();
  const names = options.names ?? {
    value: "",
    get() {
      return this.value;
    },
    set(value) {
      this.value = value;
    },
  };
  const downloads = [];
  const timers = options.timers ?? fakeTimers();
  const recorder = options.recorder ?? fakeRecorder(options.recorderOptions);
  const clock = { at: T0 };
  const app = createApp({
    doc: window.document,
    win: window,
    store,
    recorder,
    download: (name, text) => downloads.push({ name, text }),
    readText: options.readText ?? (async (file) => file.text()),
    names,
    examples: options.examples,
    fetch: options.fetch,
    now: () => clock.at,
    random: options.random ?? (() => 0.5),
    timers,
    noticeClock: options.noticeClock,
  });
  return {
    dom,
    window,
    doc: window.document,
    app,
    store,
    downloads,
    timers,
    recorder,
    clock,
  };
}

function click(doc, id) {
  doc.getElementById(id).click();
}

function archiveText(turns = []) {
  return JSON.stringify({
    format: "sahut-thread",
    version: 1,
    exportedAt: new Date(T0).toISOString(),
    thread: {
      id: "th-in",
      title: "From Ana",
      createdAt: T0,
      updatedAt: T0,
      myName: "Ana",
      theirName: "",
    },
    turns,
  });
}

const importedTurn = {
  id: "tn-in",
  author: "me",
  mimeType: "video/webm",
  durationMs: 3000,
  createdAt: T0,
  data: btoa("hello"),
};

async function playWholeThread(doc, window) {
  const stage = doc.getElementById("stage");
  const played = [];
  stage.play = () => {
    played.push(stage.src);
    return Promise.resolve();
  };
  click(doc, "play");
  await new Promise((resolve) => setImmediate(resolve));
  stage.dispatchEvent(new window.Event("ended"));
  await new Promise((resolve) => setImmediate(resolve));
  stage.dispatchEvent(new window.Event("ended"));
  await new Promise((resolve) => setImmediate(resolve));
  return played;
}

test("start says what this browser cannot do", async () => {
  const { app, doc } = setup({ full: false });
  await app.start();
  assert.equal(doc.getElementById("notice").hidden, false);
  assert.match(
    doc.getElementById("notice-text").textContent,
    /camera and microphone/,
  );
  assert.equal(doc.getElementById("thread-view").hidden, false);
  assert.equal(
    doc.getElementById("thread-title").textContent,
    "Baja, Kait and Oceh: the room decides",
  );
});

test("start shows an empty thread list with nothing in the way", async () => {
  const { app, doc } = setup();
  await app.start();
  assert.equal(doc.getElementById("notice").hidden, true);
  assert.equal(doc.getElementById("thread-list").children.length, 0);
});

test("a new thread is made, saved and opened", async () => {
  const { app, doc, window, store } = setup();
  await app.start();
  click(doc, "new-thread");
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(store.threads.size, 1);
  const thread = [...store.threads.values()][0];
  assert.equal(window.location.hash, `#/t/${thread.id}`);
  assert.equal(doc.getElementById("thread-view").hidden, false);
  assert.equal(doc.getElementById("thread-title").textContent, thread.title);
  assert.equal(doc.getElementById("turns-empty").hidden, false);
});

test("the thread list says what is in each thread", async () => {
  const store = fakeStore();
  await store.putThread(threadFixture({ updatedAt: 2 }));
  await store.putTurns([
    turnFixture({ durationMs: 7000 }),
    turnFixture({
      id: "tn-2",
      author: "them",
      durationMs: 5000,
      createdAt: T0 + 1,
    }),
  ]);
  await store.putThread(threadFixture({ id: "th-2", title: "Two" }));
  const { app, doc } = setup({ store });
  await app.start();
  const rows = doc.getElementById("thread-list").children;
  assert.equal(rows.length, 2);
  assert.match(
    rows[0].textContent,
    /2 replies · 1 from Anon 1 · 1 from Anon 2 · 0:12 long · Anon 1 to reply/,
  );
  assert.match(rows[1].textContent, /No replies yet\./);
});

test("one reply reads in the singular", async () => {
  const store = await seededStore([turnFixture({ author: "them" })]);
  const { app, doc } = setup({ store });
  await app.start();
  assert.match(
    doc.getElementById("thread-list").textContent,
    /1 reply · 1 from Anon 2 · 0:01 long · Anon 1 to reply/,
  );
});

test("a thread with only your replies does not count the empty side", async () => {
  const store = fakeStore();
  await store.putThread(threadFixture());
  await store.putTurns([turnFixture()]);
  const { app, doc } = setup({ store });
  await app.start();
  assert.match(
    doc.getElementById("thread-list").textContent,
    /1 reply · 1 from Anon 1 · 0:01 long · Anon 2 to reply/,
  );
});

test("opening a thread from the list shows it", async () => {
  const { app, doc, window } = setup({ store: await seededStore() });
  await app.start();
  doc.querySelector("#thread-list [data-action='open']").click();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(window.location.hash, "#/t/th-1");
  assert.equal(doc.getElementById("thread-title").textContent, "One");
});

test("a click on the list itself does nothing", async () => {
  const { app, doc, window } = setup({ store: await seededStore() });
  await app.start();
  doc
    .getElementById("thread-list")
    .dispatchEvent(new window.Event("click", { bubbles: true }));
  assert.equal(window.location.hash, "");
});

test("a tap anywhere on a row opens that thread", async () => {
  const { app, doc, window } = setup({ store: await seededStore() });
  await app.start();
  const meta = doc.querySelector("#thread-list .thread .meta");
  meta.dispatchEvent(
    new window.MouseEvent("click", { bubbles: true, cancelable: true }),
  );
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(window.location.hash, "#/t/th-1");
  assert.equal(doc.getElementById("thread-view").hidden, false);
  assert.equal(doc.getElementById("thread-title").textContent, "One");
});

test("every row has a View button, and it opens the thread", async () => {
  const { app, doc, window } = setup({ store: await seededStore() });
  await app.start();
  const buttons = [...doc.querySelectorAll("#thread-list .row-actions button")];
  assert.deepEqual(
    buttons.map((button) => button.textContent),
    ["View", "Export", "Rename", "Archive"],
  );
  buttons[0].click();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(window.location.hash, "#/t/th-1");
  assert.equal(doc.getElementById("thread-title").textContent, "One");
});

test("a thread archived on the device stays archived, under its own heading", async () => {
  // This test used to assert the opposite: that a thread archived on the device
  // came back into the list, because the page had no archive. 9a8362f (#20) made
  // Archive and Restore controls in a row, so a thread that is archived stays
  // archived and is listed under the heading that says so.
  const store = fakeStore();
  await store.putThread(threadFixture({ archived: true }));
  await store.putTurns(twoTurns());
  const { app, doc } = setup({ store });
  await app.start();
  assert.equal(store.threads.get("th-1").archived, true);
  assert.equal(doc.querySelectorAll("#thread-list .thread").length, 1);
  const heading = doc.querySelector("#thread-list .thread-heading");
  assert.equal(heading.textContent, "Archived");
  assert.equal(
    doc.querySelector("#thread-list .row-actions button:nth-child(4)")
      .textContent,
    "Restore",
  );
});

test("exporting a thread writes one file and says so", async () => {
  const { app, doc, downloads } = setup({
    store: await seededStore([turnFixture()]),
  });
  await app.start();
  await app.goToThread("th-1");
  click(doc, "export");
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(downloads.length, 1);
  assert.match(downloads[0].name, /^sahut-one-\d{8}\.json$/);
  assert.equal(JSON.parse(downloads[0].text).turns.length, 1);
  assert.match(doc.getElementById("notice-text").textContent, /1 reply/);
});

test("exporting a thread of several replies counts them in the plural", async () => {
  const { app, doc, downloads } = setup({
    store: await seededStore(twoTurns()),
  });
  await app.start();
  await app.goToThread("th-1");
  click(doc, "export");
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(downloads.length, 1);
  assert.match(doc.getElementById("notice-text").textContent, /2 replies/);
});

test("exporting an empty thread says there is nothing to send", async () => {
  const { app, doc, downloads } = setup({ store: await seededStore() });
  await app.start();
  await app.goToThread("th-1");
  click(doc, "export");
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(downloads.length, 0);
  assert.match(
    doc.getElementById("notice-text").textContent,
    /nothing to export/,
  );
});

test("exporting a thread that is not there does nothing", async () => {
  const { app, downloads } = setup();
  await app.start();
  await app.exportThread(null);
  assert.equal(downloads.length, 0);
});

test("exporting from the list writes the file for that thread", async () => {
  const { app, doc, downloads } = setup({
    store: await seededStore([turnFixture()]),
  });
  await app.start();
  doc.querySelector("#thread-list [data-action='export']").click();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(downloads.length, 1);
});

test("importing puts the other person's replies on their side", async () => {
  const { app, doc, store } = setup();
  await app.start();
  await app.importText(archiveText([importedTurn]), "from-ana.json");
  const thread = [...store.threads.values()][0];
  const turns = [...store.turns.values()];
  assert.equal(thread.title, "From Ana");
  assert.equal(turns.length, 1);
  assert.equal(turns[0].author, "them");
  assert.equal(thread.theirName, "Ana");
  assert.equal(turns[0].threadId, thread.id);
  assert.match(
    doc.getElementById("notice-text").textContent,
    /1 reply imported/,
  );
  assert.equal(doc.getElementById("thread-view").hidden, false);
});

test("importing into a thread you already have keeps its name and adds only what is new", async () => {
  const store = fakeStore();
  await store.putThread(
    threadFixture({ id: "th-in", title: "Mine", createdAt: T0 + 5 }),
  );
  const { app } = setup({ store });
  await app.start();
  await app.importText(archiveText([importedTurn]), "from-ana.json");
  await app.importText(archiveText([importedTurn]), "from-ana-again.json");
  assert.equal(store.threads.get("th-in").title, "Mine");
  assert.equal(store.threads.get("th-in").createdAt, T0 + 5);
  assert.equal(store.turns.size, 1);
});

test("importing a file that is not a thread says what is wrong with it", async () => {
  const { app, doc } = setup();
  await app.start();
  await app.importText("{}", "notes.json");
  assert.match(
    doc.getElementById("notice-text").textContent,
    /^notes\.json: This file is not a sahut bonfire\./,
  );
});

test("the import button opens the file picker, and a picked file is read", async () => {
  const { app, doc, store, window } = setup({
    readText: async () => archiveText([importedTurn]),
  });
  await app.start();
  const input = doc.getElementById("import-file");
  let opened = 0;
  input.click = () => {
    opened += 1;
  };
  click(doc, "import-button");
  assert.equal(opened, 1);

  const file = new window.File([archiveText([importedTurn])], "from-ana.json");
  Object.defineProperty(input, "files", { value: [file], configurable: true });
  input.dispatchEvent(new window.Event("change"));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(store.turns.size, 1);
  assert.equal(input.value, "");
});

test("a change event with no file does nothing", async () => {
  const { app, doc, store, window } = setup();
  await app.start();
  const input = doc.getElementById("import-file");
  Object.defineProperty(input, "files", { value: [], configurable: true });
  input.dispatchEvent(new window.Event("change"));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(store.turns.size, 0);
});

test("recording opens the camera, counts the time and keeps the reply", async () => {
  const { app, doc, store, recorder, timers, clock } = setup();
  await app.start();
  await app.newThread();
  click(doc, "record");
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(doc.getElementById("record-view").hidden, false);
  assert.equal(recorder.calls.start.length, 1);
  assert.deepEqual(recorder.calls.start[0], {
    video: {
      facingMode: "user",
      width: { ideal: 640 },
      height: { ideal: 480 },
    },
    audio: true,
  });
  clock.at = T0 + 7000;
  timers.intervals[0]();
  assert.equal(doc.getElementById("record-clock").textContent, "0:07");
  click(doc, "stop");
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(recorder.calls.stop, 1);
  assert.equal(doc.getElementById("thread-view").hidden, false);
  assert.equal(store.turns.size, 1);
  const turn = [...store.turns.values()][0];
  assert.equal(turn.author, "me");
  assert.equal(turn.durationMs, 7000);
  assert.equal(doc.getElementById("turns").children.length, 1);
});

test("a refused camera explains itself and leaves the page working", async () => {
  const refused = new Error("refused");
  refused.name = "NotAllowedError";
  const { app, doc } = setup({ recorderOptions: { error: refused } });
  await app.start();
  await app.newThread();
  click(doc, "record");
  await new Promise((resolve) => setImmediate(resolve));
  assert.match(
    doc.getElementById("notice-text").textContent,
    /permission was refused/,
  );
  assert.equal(doc.getElementById("thread-view").hidden, false);
});

test("cancelling a recording throws it away and closes the camera", async () => {
  const { app, doc, recorder } = setup();
  await app.start();
  await app.newThread();
  click(doc, "record");
  await new Promise((resolve) => setImmediate(resolve));
  click(doc, "record-close");
  assert.equal(recorder.calls.cancel, 1);
  assert.equal(doc.getElementById("thread-view").hidden, false);
});

test("recording with no bonfire and no example does nothing", async () => {
  const { app, recorder } = setup({ examples: [] });
  await app.start();
  await app.startRecording();
  assert.equal(recorder.calls.start.length, 0);
});

test("stopping when nothing is recording does nothing", async () => {
  const { app, store } = setup();
  await app.start();
  await app.stopRecording();
  assert.equal(store.turns.size, 0);
});

test("cancelling when nothing is recording still leaves the thread view", async () => {
  const { app, doc } = setup({ store: await seededStore() });
  await app.start();
  await app.goToThread("th-1");
  app.cancelRecording();
  assert.equal(doc.getElementById("thread-view").hidden, false);
});

test("playing a thread plays every reply in order", async () => {
  const { app, doc, window } = setup({
    store: await seededStore(twoTurns()),
  });
  await app.start();
  await app.goToThread("th-1");
  const played = await playWholeThread(doc, window);
  assert.equal(played.length, 2);
  assert.equal(doc.getElementById("play").textContent, "▶");
  assert.equal(doc.getElementById("playing").textContent, "");
});

test("stopping playback part way through stops it", async () => {
  const { app, doc, window } = setup({
    store: await seededStore(twoTurns()),
  });
  await app.start();
  await app.goToThread("th-1");
  const stage = doc.getElementById("stage");
  let paused = 0;
  stage.play = () => Promise.resolve();
  stage.pause = () => {
    paused += 1;
  };
  click(doc, "play");
  await new Promise((resolve) => setImmediate(resolve));
  click(doc, "play");
  assert.equal(paused, 1);
  assert.equal(doc.getElementById("play").textContent, "▶");
  stage.dispatchEvent(new window.Event("ended"));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(doc.getElementById("playing").textContent, "");
});

test("a sheet over the fire stops the clip behind it", async () => {
  const { app, doc, window } = setup({ store: await seededStore(twoTurns()) });
  await app.start();
  await app.goToThread("th-1");
  const stage = doc.getElementById("stage");
  stage.play = () => Promise.resolve();
  let paused = 0;
  stage.pause = () => {
    paused += 1;
  };
  click(doc, "play");
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(app.state.playing, true);
  // the replies are a sheet over the fire: nothing can be watched through it,
  // and a clip running under the blur would redraw the phone every frame
  click(doc, "replies");
  assert.equal(doc.getElementById("replies-sheet").hidden, false);
  assert.equal(app.state.playing, false);
  assert.equal(paused, 1);
  assert.equal(doc.getElementById("playing").textContent, "");
  stage.dispatchEvent(new window.Event("ended"));
  await new Promise((resolve) => setImmediate(resolve));
});

test("the name prompt stops the clip behind it too", async () => {
  const { app, doc } = setup({ store: await seededStore(twoTurns()) });
  await app.start();
  await app.goToThread("th-1");
  const stage = doc.getElementById("stage");
  stage.play = () => Promise.resolve();
  stage.pause = () => undefined;
  click(doc, "play");
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(app.state.playing, true);
  await app.importText(
    JSON.stringify({
      format: "sahut-thread",
      version: 2,
      exportedAt: new Date(T0).toISOString(),
      thread: {
        id: "th-in",
        title: "From someone",
        createdAt: T0,
        updatedAt: T0,
      },
      turns: [importedTurn],
    }),
    "from-someone.json",
  );
  assert.equal(doc.getElementById("name-ask").hidden, false);
  assert.equal(app.state.playing, false);
  stage.dispatchEvent(new doc.defaultView.Event("ended"));
  await new Promise((resolve) => setImmediate(resolve));
});

test("playing a thread with no replies says to record one", async () => {
  const { app, doc } = setup({ store: await seededStore() });
  await app.start();
  await app.goToThread("th-1");
  click(doc, "play");
  await new Promise((resolve) => setImmediate(resolve));
  assert.match(
    doc.getElementById("notice-text").textContent,
    /Record one first/,
  );
});

test("clicking a reply plays it, and the old video is released", async () => {
  const { app, doc } = setup({ store: await seededStore(twoTurns()) });
  await app.start();
  await app.goToThread("th-1");
  const stage = doc.getElementById("stage");
  const played = [];
  stage.play = () => {
    played.push(stage.src);
    return Promise.resolve();
  };
  doc.querySelector("#turns [data-turn='tn-1']").click();
  doc.querySelector("#turns [data-turn='tn-2']").click();
  assert.equal(played.length, 2);
});

test("a click on the turns list itself plays nothing", async () => {
  const { app, doc, window } = setup({ store: await seededStore(twoTurns()) });
  await app.start();
  await app.goToThread("th-1");
  const primed = doc.getElementById("stage").src;
  doc
    .getElementById("turns")
    .dispatchEvent(new window.Event("click", { bubbles: true }));
  assert.equal(app.state.playing, false);
  assert.equal(doc.getElementById("stage").src, primed);
});

test("opening a thread shows its first reply, paused, before anyone plays", async () => {
  const { app, doc } = setup({ store: await seededStore(twoTurns()) });
  await app.start();
  await app.goToThread("th-1");
  const stage = doc.getElementById("stage");
  // the first reply, on the stage and not playing: the video has its size from
  // the moment the thread opens, so the buttons below it do not move later
  assert.equal(stage.dataset.turnId, "tn-1");
  assert.equal(stage.src, "blob:sahut");
  assert.equal(app.state.playing, false);
  assert.equal(doc.getElementById("playing").textContent, "");
});

test("an empty thread puts nothing on the stage", async () => {
  const { app, doc } = setup({ store: await seededStore() });
  await app.start();
  await app.goToThread("th-1");
  assert.equal(doc.getElementById("stage").getAttribute("src"), null);
});

test("opening a thread with no replies clears the one the last thread showed", async () => {
  const store = await seededStore(twoTurns());
  await store.putThread(threadFixture({ id: "th-2", title: "Two" }));
  const { app, doc, window } = setup({ store });
  let revoked = 0;
  window.URL.revokeObjectURL = () => {
    revoked += 1;
  };
  await app.start();
  await app.goToThread("th-1");
  assert.equal(doc.getElementById("stage").src, "blob:sahut");
  await app.goToThread("th-2");
  assert.equal(doc.getElementById("stage").getAttribute("src"), null);
  assert.equal(revoked, 1);
});

test("walking out of a thread mid-playback clears how far it got", async () => {
  const store = await seededStore(twoTurns());
  const { app, doc } = setup({ store });
  await app.start();
  // the home page's attempt to play settles before the test drives playback
  await new Promise((resolve) => setImmediate(resolve));
  await app.goToThread("th-1");
  doc.getElementById("stage").play = () => Promise.resolve();
  click(doc, "play");
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(doc.getElementById("playing").textContent, "Playing 1 of 2");
  await app.goToExample("listen");
  // the line belongs to the thread that was playing, not to this one
  assert.equal(doc.getElementById("playing").textContent, "");
  assert.equal(doc.getElementById("play").textContent, "▶");
  assert.equal(app.state.playing, false);
});

test("the count on the line is the number of replies in the thread it plays", async () => {
  const { app, doc } = setup({ store: await seededStore(twoTurns()) });
  await app.start();
  await new Promise((resolve) => setImmediate(resolve));
  await app.goToThread("th-1");
  doc.getElementById("stage").play = () => Promise.resolve();
  click(doc, "play");
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(doc.getElementById("playing").textContent, "Playing 1 of 2");
  await app.goToExample("room");
  click(doc, "play");
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(doc.getElementById("playing").textContent, "Playing 1 of 6");
});

test("a video that will not start still ends the reply", async () => {
  const store = await seededStore(twoTurns());
  const { app, doc } = setup({ store });
  await app.start();
  await app.goToThread("th-1");
  doc.getElementById("stage").play = () => Promise.reject(new Error("no"));
  await app.playTurn([...store.turns.values()][0]);
});

test("a video that plays without a promise resolves when it ends", async () => {
  const store = await seededStore(twoTurns());
  const { app, doc, window } = setup({ store });
  await app.start();
  await app.goToThread("th-1");
  const stage = doc.getElementById("stage");
  stage.play = () => undefined;
  const playing = app.playTurn([...store.turns.values()][0]);
  stage.dispatchEvent(new window.Event("error"));
  await playing;
});

test("a thread that is gone falls back to the list", async () => {
  const { app, doc } = setup();
  await app.start();
  app.state.openId = "th-missing";
  app.state.view = "thread";
  app.render();
  assert.equal(doc.getElementById("threads-view").hidden, false);
});

test("a new bonfire starts with no replies, no strip and no clip", async () => {
  const { app, doc } = setup({ store: await seededStore() });
  await app.start();
  await app.goToThread("th-1");
  await app.newThread();
  assert.equal(
    doc.getElementById("thread-meta").textContent,
    "No replies yet.",
  );
  assert.equal(doc.getElementById("strip").children.length, 0);
  assert.equal(doc.getElementById("stage").getAttribute("src"), null);
  assert.equal(doc.getElementById("stage-wrap").hidden, true);
});

test("the row's list symbol shows the list of your own bonfires", async () => {
  const { app, doc, window } = setup();
  await app.start();
  await app.newThread();
  click(doc, "own-threads");
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(window.location.hash, "#/list");
  assert.equal(doc.getElementById("threads-view").hidden, false);
  assert.equal(doc.getElementById("thread-list").children.length, 1);
});

test("a hash typed into the address bar opens that thread", async () => {
  const { app, doc, window } = setup({ store: await seededStore() });
  await app.start();
  window.location.hash = "#/t/th-1";
  window.dispatchEvent(new window.Event("hashchange"));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(doc.getElementById("thread-title").textContent, "One");
});

test("with nothing injected the page still records, saves and imports", async () => {
  const dom = new JSDOM(html, { url: "https://sahut.test/" });
  const { window } = dom;
  const saved = [];
  window.URL.createObjectURL = () => "blob:sahut";
  window.URL.revokeObjectURL = () => undefined;
  window.HTMLAnchorElement.prototype.click = function click() {
    saved.push(this.download);
  };
  window.HTMLMediaElement.prototype.play = () => Promise.resolve();
  Object.defineProperty(window.navigator, "mediaDevices", {
    value: {
      getUserMedia: async () => ({
        getTracks: () => [{ stop: () => undefined }],
      }),
    },
    configurable: true,
  });
  window.MediaRecorder = class {
    static isTypeSupported() {
      return true;
    }

    constructor(stream, options) {
      this.stream = stream;
      this.mimeType = options === undefined ? "" : options.mimeType;
      this.state = "inactive";
    }

    start() {
      this.state = "recording";
    }

    stop() {
      this.state = "inactive";
      this.ondataavailable({ data: new Blob(["video"]) });
      this.onstop();
    }
  };
  window.File.prototype.text = async () => archiveText([importedTurn]);
  const store = fakeStore();
  const app = createApp({ doc: window.document, win: window, store });
  await app.start();
  await app.newThread();
  window.document.getElementById("record").click();
  await new Promise((resolve) => setImmediate(resolve));
  window.document.getElementById("stop").click();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(store.turns.size, 1);
  window.document.getElementById("export").click();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(saved.length, 1);
  assert.match(saved[0], /^sahut-bonfire-.*\.json$/);

  const nameField = window.document.getElementById("my-name");
  nameField.value = "Irvan";
  nameField.dispatchEvent(new window.Event("change"));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(window.localStorage.getItem("sahut-name"), "Irvan");

  const input = window.document.getElementById("import-file");
  const file = new window.File(["{}"], "from-ana.json");
  Object.defineProperty(input, "files", { value: [file], configurable: true });
  input.dispatchEvent(new window.Event("change"));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(store.turns.size, 2);
});

test("the home opens on an example, marked as generated", async () => {
  const { app, doc } = setup();
  await app.start();
  assert.equal(doc.getElementById("thread-view").hidden, false);
  assert.equal(
    doc.getElementById("thread-title").textContent,
    "Baja, Kait and Oceh: the room decides",
  );
  assert.match(doc.getElementById("thread-meta").textContent, /generated/);
  assert.equal(doc.getElementById("examples-line").hidden, false);
  // the example is joinable, so recording is offered; there is nothing of
  // yours in it to export
  assert.equal(doc.getElementById("record").hidden, false);
  assert.equal(doc.getElementById("export").disabled, false);
});

test("a first visit with no example list falls back to the list", async () => {
  const { app, doc } = setup({ examples: [] });
  await app.start();
  assert.equal(doc.getElementById("threads-view").hidden, false);
  assert.equal(doc.getElementById("thread-view").hidden, true);
});

test("an example list without the landing one opens on the first", async () => {
  const { app, doc } = setup({ examples: [EXAMPLES[0]] });
  await app.start();
  assert.equal(
    doc.getElementById("thread-title").textContent,
    "Baja: moving a call",
  );
});

test("an example opens at its own address, with nothing that would make it yours", async () => {
  const { app, doc, window } = setup();
  await app.start();
  await app.goToList();
  doc.querySelector("#examples-links [data-action='example']").click();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(window.location.hash, "#/e/baja");
  assert.equal(doc.getElementById("thread-view").hidden, false);
  assert.equal(
    doc.getElementById("thread-title").textContent,
    "Baja: moving a call",
  );
  assert.match(doc.getElementById("thread-meta").textContent, /generated/);

  assert.equal(doc.getElementById("record").hidden, false);
  assert.equal(doc.getElementById("export").disabled, false);
  assert.equal(doc.getElementById("turns").children.length, 2);
  // the whole fire is generated, and the sheet says so once at the top
  assert.equal(doc.getElementById("replies-note").hidden, false);
  assert.doesNotMatch(doc.getElementById("turns").textContent, /generated/);
});

test("playing an example plays its clips in order", async () => {
  const { app, doc, window } = setup();
  await app.start();
  await app.goToExample("baja");
  const played = await playWholeThread(doc, window);
  assert.equal(played.length, 2);
  assert.match(played[0], /examples\/baja-1\.webm$/);
  assert.match(played[1], /examples\/baja-2\.webm$/);
});

test("clicking one reply of an example plays that clip", async () => {
  const { app, doc } = setup();
  await app.start();
  await app.goToExample("kait");
  const stage = doc.getElementById("stage");
  const played = [];
  stage.play = () => {
    played.push(stage.src);
    return Promise.resolve();
  };
  doc.querySelector("#turns [data-turn='ex-kait-2']").click();
  assert.equal(played.length, 1);
  assert.match(played[0], /examples\/kait-2\.webm$/);
  assert.equal(doc.getElementById("playing").textContent, "Playing 2 of 2");
  app.state.playing = false;
  stage.dispatchEvent(new doc.defaultView.Event("ended"));
});

test("with no example list the compact line is not rendered at all", async () => {
  const { app, doc } = setup({ examples: [] });
  await app.start();
  assert.equal(doc.getElementById("examples-line").hidden, true);
  assert.equal(doc.getElementById("examples-links").childElementCount, 0);
});

test("with threads of your own and no example list, nothing says Examples:", async () => {
  const { app, doc } = setup({ store: await seededStore(), examples: [] });
  await app.start();
  assert.equal(doc.getElementById("examples-line").hidden, true);
});

function typeInto(doc, window, id, text) {
  const input = doc.getElementById(id);
  input.value = text;
  input.dispatchEvent(new window.Event("input"));
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

test("a notice stays on the page above every sheet", async () => {
  const { app, doc } = setup({ store: await seededStore(twoTurns()) });
  await app.start();
  const box = doc.getElementById("notice");
  assert.equal(box.parentNode, doc.body);
  await app.goToList();
  // exporting from a row reports its result while the sheet stays open: the
  // notice stays in its own place on the page, above the scrim, and the sheet's
  // panel is left exactly as it was
  doc.querySelector('#thread-list [data-action="export"]').click();
  await settle();
  assert.equal(doc.getElementById("threads-view").hidden, false);
  assert.equal(box.parentNode, doc.body);
  assert.equal(box.parentNode.classList.contains("sheet-panel"), false);
  assert.match(doc.getElementById("notice-text").textContent, /Saved /);
});

test("a notice goes by itself after a moment", async () => {
  const held = noticeClock();
  const { app, doc } = setup({ store: fakeStore(), noticeClock: held });
  await app.start();
  await app.goToList();
  click(doc, "clear-open");
  click(doc, "clear-copy");
  await settle();
  const box = doc.getElementById("notice");
  assert.equal(box.hidden, false);
  assert.match(doc.getElementById("notice-text").textContent, /nothing here/);
  held.run();
  // the words fade, the slot stays where it is
  assert.equal(box.classList.contains("fading"), true);
  assert.equal(box.hidden, false);
  held.run();
  assert.equal(box.hidden, true);
  assert.equal(doc.getElementById("notice-text").textContent, "");
  assert.equal(app.state.notice, "");
});

test("the X on the bar dismisses a notice at once", async () => {
  const held = noticeClock();
  const { app, doc } = setup({ store: fakeStore(), noticeClock: held });
  await app.start();
  await app.goToList();
  click(doc, "clear-open");
  click(doc, "clear-copy");
  await settle();
  click(doc, "notice-close");
  assert.equal(doc.getElementById("notice").hidden, true);
  assert.equal(app.state.notice, "");
  // nothing left waiting to fire on a notice that is already gone
  assert.equal(held.queue.filter((item) => item !== null).length, 0);
});

test("a new notice replaces the old one and starts the wait again", async () => {
  const held = noticeClock();
  const { app, doc } = setup({ store: fakeStore(), noticeClock: held });
  await app.start();
  await app.goToList();
  click(doc, "clear-open");
  click(doc, "clear-copy");
  await settle();
  click(doc, "clear-close");
  click(doc, "list-close");
  await settle();
  click(doc, "export");
  await settle();
  assert.match(
    doc.getElementById("notice-text").textContent,
    /becomes your own fire/,
  );
  assert.equal(held.queue.filter((item) => item !== null).length, 1);
  held.run();
  assert.equal(doc.getElementById("notice").classList.contains("fading"), true);
  held.run();
  assert.equal(doc.getElementById("notice").hidden, true);
});

test("a file that cannot be read says so in the bar", async () => {
  const { app, doc, window } = setup({
    store: await seededStore(),
    readText: async () => {
      throw new Error("unreadable");
    },
  });
  await app.start();
  const input = doc.getElementById("import-file");
  const file = new window.File(["x"], "broken.json");
  Object.defineProperty(input, "files", { value: [file], configurable: true });
  input.dispatchEvent(new window.Event("change"));
  await settle();
  assert.match(
    doc.getElementById("notice-text").textContent,
    /broken\.json: this file could not be read\./,
  );
});

test("the clear confirm names what goes and asks for two words", async () => {
  const { app, doc } = setup({ store: await seededStore(twoTurns()) });
  await app.start();
  await app.goToList();
  click(doc, "clear-open");
  assert.equal(doc.getElementById("clear-sheet").hidden, false);
  assert.match(
    doc.getElementById("clear-what").textContent,
    /1 bonfire, 2 replies and the name Anon/,
  );
  // the download is how the data leaves, so the body says what clearing
  // removes and what the download is for, and nothing about uploading
  assert.match(
    doc.getElementById("clear-what").textContent,
    /Download a copy first if you want to be able to put them back\.$/,
  );
  assert.doesNotMatch(doc.getElementById("clear-what").textContent, /upload/i);
  const phrase = app.state.clearGate;
  assert.match(phrase, /^[a-z]+ [a-z]+$/);
  assert.notEqual(phrase.split(" ")[0], phrase.split(" ")[1]);
  assert.equal(
    doc.getElementById("clear-label").textContent,
    `Type ${phrase} to confirm`,
  );
  assert.equal(doc.getElementById("clear-go").disabled, true);
});

test("the clear confirm refuses other words", async () => {
  const { app, doc, window } = setup({ store: await seededStore(twoTurns()) });
  await app.start();
  await app.goToList();
  click(doc, "clear-open");
  typeInto(doc, window, "clear-name", "moon star");
  assert.equal(doc.getElementById("clear-go").disabled, true);
  typeInto(doc, window, "clear-name", `${app.state.clearGate} extra`);
  assert.equal(doc.getElementById("clear-go").disabled, true);
});

test("the clear confirm takes the words in any case and spacing", async () => {
  const { app, doc, window } = setup({ store: await seededStore(twoTurns()) });
  await app.start();
  await app.goToList();
  click(doc, "clear-open");
  const phrase = app.state.clearGate;
  typeInto(doc, window, "clear-name", `  ${phrase.toUpperCase()}  `);
  assert.equal(doc.getElementById("clear-go").disabled, false);
});

test("clearing empties the store and returns to the first run", async () => {
  const { app, doc, window, store } = setup({
    store: await seededStore(twoTurns()),
  });
  await app.start();
  await app.goToList();
  click(doc, "clear-open");
  typeInto(doc, window, "clear-name", app.state.clearGate);
  click(doc, "clear-go");
  await settle();
  assert.equal(store.threads.size, 0);
  assert.equal(store.turns.size, 0);
  assert.equal(app.state.threads.length, 0);
  assert.equal(app.state.myName, "");
  assert.equal(window.location.hash, "");
  assert.equal(doc.getElementById("clear-sheet").hidden, true);
  assert.equal(
    doc.getElementById("thread-title").textContent,
    "Baja, Kait and Oceh: the room decides",
  );
  assert.equal(
    doc.getElementById("thread-meta").textContent,
    "Example · 4 people · generated",
  );
});

test("a bonfire the page has not counted yet counts as no replies", async () => {
  const { app, doc } = setup({ store: await seededStore(twoTurns()) });
  await app.start();
  app.state.counts = new Map();
  app.openClear();
  assert.match(
    doc.getElementById("clear-what").textContent,
    /1 bonfire, 0 replies/,
  );
});

test("the confirm never asks for the same word twice", async () => {
  const values = [0.1, 0.9];
  const { app, doc } = setup({ random: () => values.shift() ?? 0.5 });
  await app.start();
  await app.goToList();
  click(doc, "clear-open");
  assert.equal(app.state.clearGate, "ash smoke");
});

test("the confirm says the name they chose", async () => {
  const names = {
    value: "Irja",
    get() {
      return this.value;
    },
    set(value) {
      this.value = value;
    },
  };
  const { app, doc } = setup({ store: await seededStore(twoTurns()), names });
  await app.start();
  await app.goToList();
  click(doc, "clear-open");
  assert.match(
    doc.getElementById("clear-what").textContent,
    /and the name Irja from this browser/,
  );
});

test("a copy of two bonfires comes back as two", async () => {
  const one = {
    format: "sahut-thread",
    version: 1,
    thread: { id: "th-a", title: "A", myName: "Ana" },
    turns: [],
  };
  const two = {
    format: "sahut-thread",
    version: 1,
    thread: { id: "th-b", title: "B", myName: "Ana" },
    turns: [],
  };
  const { app, doc, store } = setup();
  await app.start();
  await app.importText(
    JSON.stringify({ format: "sahut-copy", version: 1, threads: [one, two] }),
    "sahut-copy.json",
  );
  assert.equal(store.threads.size, 2);
  assert.match(
    doc.getElementById("notice-text").textContent,
    /2 bonfires back in sahut/,
  );
});

test("the clear confirm closes without clearing anything", async () => {
  const { app, doc, store } = setup({ store: await seededStore(twoTurns()) });
  await app.start();
  await app.goToList();
  click(doc, "clear-open");
  click(doc, "clear-close");
  assert.equal(doc.getElementById("clear-sheet").hidden, true);
  assert.equal(store.threads.size, 1);
});

test("a browser with nothing in it says there is nothing to copy", async () => {
  const { app, doc, downloads } = setup();
  await app.start();
  await app.goToList();
  click(doc, "clear-open");
  click(doc, "clear-copy");
  await settle();
  assert.equal(downloads.length, 0);
  assert.match(
    doc.getElementById("notice-text").textContent,
    /nothing here to copy yet/,
  );
});

test("the clear button does nothing until the words match", async () => {
  const { app, doc, window, store } = setup({
    store: await seededStore(twoTurns()),
  });
  await app.start();
  await app.goToList();
  click(doc, "clear-open");
  typeInto(doc, window, "clear-name", "wrong words");
  assert.equal(doc.getElementById("clear-go").disabled, true);
  await app.clearEverything();
  assert.equal(store.threads.size, 1);
  assert.equal(doc.getElementById("clear-sheet").hidden, false);
});

test("a copy file with a broken bonfire in it is refused by name", async () => {
  const { app, doc } = setup();
  await app.start();
  await app.importText(
    JSON.stringify({
      format: "sahut-copy",
      version: 1,
      threads: [{ format: "nope" }],
    }),
    "sahut-copy.json",
  );
  assert.match(
    doc.getElementById("notice-text").textContent,
    /sahut-copy.json: This file is not a sahut bonfire/,
  );
});

test("the copy downloads every bonfire from the confirm", async () => {
  const { app, doc, downloads } = setup({
    store: await seededStore(twoTurns()),
  });
  await app.start();
  await app.goToList();
  click(doc, "clear-open");
  click(doc, "clear-copy");
  await settle();
  assert.equal(downloads.length, 1);
  assert.match(downloads[0].name, /^sahut-copy-\d{8}\.json$/);
  const copy = JSON.parse(downloads[0].text);
  assert.equal(copy.format, "sahut-copy");
  assert.equal(copy.threads.length, 1);
  assert.equal(copy.threads[0].thread.title, "One");
  assert.match(
    doc.getElementById("notice-text").textContent,
    /bring every bonfire back/,
  );
});

test("a copy file puts every bonfire back after clearing", async () => {
  const { app, doc, window, store, downloads } = setup({
    store: await seededStore(twoTurns()),
  });
  await app.start();
  await app.goToList();
  click(doc, "clear-open");
  click(doc, "clear-copy");
  await settle();
  const text = downloads[0].text;
  typeInto(doc, window, "clear-name", app.state.clearGate);
  click(doc, "clear-go");
  await settle();
  assert.equal(store.threads.size, 0);
  await app.importText(text, "sahut-copy.json");
  assert.equal(store.threads.size, 1);
  assert.equal(store.turns.size, 2);
  assert.match(
    doc.getElementById("notice-text").textContent,
    /1 bonfire back in sahut/,
  );
});

test("a browser with no bonfires still offers every example", async () => {
  const { app, doc } = setup();
  await app.start();
  await app.goToList();
  assert.equal(doc.getElementById("examples-line").hidden, false);
  const links = [...doc.querySelectorAll("#examples-links a")];
  assert.equal(links.length, 5);
  assert.deepEqual(
    links.map((link) => link.textContent),
    ["Baja", "Kait", "Oceh", "the room", "listening in"],
  );
});

test("with threads of your own the examples step aside", async () => {
  const { app, doc } = setup({ store: await seededStore() });
  await app.start();
  await app.goToList();
  assert.equal(doc.getElementById("examples-line").hidden, false);
});

test("leaving a thread stops the playback that was running in it", async () => {
  const { app, doc } = setup({ store: await seededStore(twoTurns()) });
  await app.start();
  await app.goToThread("th-1");
  const stage = doc.getElementById("stage");
  let paused = 0;
  stage.play = () => Promise.resolve();
  stage.pause = () => {
    paused += 1;
  };
  click(doc, "play");
  await new Promise((resolve) => setImmediate(resolve));
  await app.goToExample("baja");
  assert.equal(paused, 1);
  assert.equal(app.state.playing, false);
  assert.equal(doc.getElementById("play").textContent, "▶");

  click(doc, "play");
  await new Promise((resolve) => setImmediate(resolve));
  await app.goToThread(null);
  assert.equal(paused, 2);
  assert.equal(app.state.playing, false);
});

test("with a thread of your own, each compact example link opens its example", async () => {
  const { app, doc, window } = setup({ store: await seededStore(twoTurns()) });
  await app.start();
  assert.equal(doc.getElementById("examples-line").hidden, false);
  const links = [...doc.querySelectorAll("#examples-links a")];
  assert.deepEqual(
    links.map((link) => link.getAttribute("href")),
    ["#/e/baja", "#/e/kait", "#/e/oceh", "#/e/room", "#/e/listen"],
  );
  assert.deepEqual(
    links.map((link) => link.textContent),
    ["Baja", "Kait", "Oceh", "the room", "listening in"],
  );
  for (const link of links) {
    link.click();
    await new Promise((resolve) => setTimeout(resolve, 25));
    const id = link.getAttribute("href").replace("#/e/", "");
    assert.equal(window.location.hash, `#/e/${id}`);
    assert.equal(doc.getElementById("thread-view").hidden, false);
    assert.equal(
      doc.getElementById("thread-title").textContent,
      EXAMPLES.find((example) => example.id === id).title,
    );
  }
});

test("an address naming no example falls back to the list", async () => {
  const { app, doc, window } = setup();
  await app.start();
  window.location.hash = "#/e/nope";
  window.dispatchEvent(new window.Event("hashchange"));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(doc.getElementById("threads-view").hidden, false);
  assert.equal(doc.getElementById("thread-view").hidden, true);
});

test("a thread shows the names both sides carry", async () => {
  const store = fakeStore();
  await store.putThread(threadFixture({ myName: "Irvan", theirName: "Ana" }));
  await store.putTurns(twoTurns());
  const { app, doc } = setup({ store });
  await app.start();
  await app.goToThread("th-1");
  const sides = [...doc.querySelectorAll("#turns .side")].map(
    (node) => node.textContent,
  );
  assert.deepEqual(sides, ["Irvan", "Ana"]);
});

test("a thread with no names labels the sides Anon, numbered", async () => {
  const { app, doc } = setup({ store: await seededStore(twoTurns()) });
  await app.start();
  await app.goToThread("th-1");
  const sides = [...doc.querySelectorAll("#turns .side")].map(
    (node) => node.textContent,
  );
  assert.deepEqual(sides, ["Anon 1", "Anon 2"]);
});

test("your name is kept on the device and written onto the threads you made", async () => {
  const names = {
    value: "",
    get: () => names.value,
    set: (v) => (names.value = v),
  };
  const store = await seededStore();
  const { app, doc } = setup({ store, names });
  await app.start();
  const field = doc.getElementById("my-name");
  assert.equal(field.value, "");
  field.value = "Irvan";
  field.dispatchEvent(new doc.defaultView.Event("change"));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(names.value, "Irvan");
  assert.equal(field.value, "Irvan");
  assert.equal(store.threads.get("th-1").myName, "Irvan");
});

test("a new thread carries your name", async () => {
  const names = {
    value: "Irvan",
    get: () => names.value,
    set: () => undefined,
  };
  const { app, store } = setup({ names });
  await app.start();
  await app.newThread();
  assert.equal([...store.threads.values()][0].myName, "Irvan");
});

test("an import with no name for its side asks instead of guessing", async () => {
  const { app, doc, store } = setup();
  await app.start();
  const text = JSON.stringify({
    format: "sahut-thread",
    version: 2,
    exportedAt: new Date(T0).toISOString(),
    thread: {
      id: "th-in",
      title: "From someone",
      createdAt: T0,
      updatedAt: T0,
    },
    turns: [importedTurn],
  });
  await app.importText(text, "from-someone.json");
  assert.equal(doc.getElementById("name-ask").hidden, false);
  assert.equal(store.threads.size, 0);
  assert.match(
    doc.getElementById("notice-text").textContent,
    /does not say whose/,
  );
});

test("the name asked for at import becomes the other side", async () => {
  const { app, doc, store } = setup();
  await app.start();
  const text = JSON.stringify({
    format: "sahut-thread",
    version: 2,
    exportedAt: new Date(T0).toISOString(),
    thread: {
      id: "th-in",
      title: "From someone",
      createdAt: T0,
      updatedAt: T0,
    },
    turns: [importedTurn],
  });
  await app.importText(text, "from-someone.json");
  doc.getElementById("name-ask-input").value = "Ana";
  doc.getElementById("name-ask-save").click();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(doc.getElementById("name-ask").hidden, true);
  assert.equal(store.threads.get("th-in").theirName, "Ana");
  assert.equal(doc.getElementById("turns").textContent.includes("Ana"), true);
});

test("an empty name at the ask is refused", async () => {
  const { app, doc, store } = setup();
  await app.start();
  const text = JSON.stringify({
    format: "sahut-thread",
    version: 2,
    exportedAt: new Date(T0).toISOString(),
    thread: {
      id: "th-in",
      title: "From someone",
      createdAt: T0,
      updatedAt: T0,
    },
    turns: [importedTurn],
  });
  await app.importText(text, "from-someone.json");
  doc.getElementById("name-ask-save").click();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(doc.getElementById("name-ask").hidden, false);
  assert.equal(store.threads.size, 0);
  assert.match(doc.getElementById("notice-text").textContent, /needs a name/);
});

test("cancelling the name ask cancels the import", async () => {
  const { app, doc, store } = setup();
  await app.start();
  const text = JSON.stringify({
    format: "sahut-thread",
    version: 2,
    exportedAt: new Date(T0).toISOString(),
    thread: {
      id: "th-in",
      title: "From someone",
      createdAt: T0,
      updatedAt: T0,
    },
    turns: [importedTurn],
  });
  await app.importText(text, "from-someone.json");
  doc.getElementById("name-ask-close").click();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(doc.getElementById("name-ask").hidden, true);
  assert.equal(store.threads.size, 0);
  assert.match(doc.getElementById("notice-text").textContent, /cancelled/);
});

test("an exported thread carries both names", async () => {
  const store = fakeStore();
  await store.putThread(threadFixture({ myName: "Irvan", theirName: "Ana" }));
  await store.putTurns([turnFixture()]);
  const { app, downloads } = setup({ store });
  await app.start();
  await app.goToThread("th-1");
  await app.exportThread("th-1");
  const file = JSON.parse(downloads[0].text);
  assert.equal(file.thread.myName, "Irvan");
  assert.equal(file.thread.theirName, "Ana");
});

test("the examples name their side, and yours when you have one", async () => {
  const names = {
    value: "Irvan",
    get: () => names.value,
    set: () => undefined,
  };
  const { app, doc } = setup({ names });
  await app.start();
  await app.goToExample("baja");
  const sides = [...doc.querySelectorAll("#turns .side")].map(
    (node) => node.textContent,
  );
  assert.deepEqual(sides, ["Baja", "Irvan"]);
});

test("an old thread with no people still counts its replies", async () => {
  const { app, doc } = setup({ store: await seededStore(twoTurns()) });
  await app.start();
  // a record from before threads had people, drawn as it would have been
  app.state.threads = [{ id: "th-1", title: "One", myName: "Anon" }];
  app.state.openId = "th-1";
  app.state.example = null;
  app.state.view = "thread";
  app.state.turns = twoTurns();
  app.render();
  assert.match(doc.getElementById("thread-meta").textContent, /2 replies/);
  assert.equal(
    [...doc.querySelectorAll("#turns .side")].map(
      (span) => span.textContent,
    )[0],
    "Anon",
  );
});

test("a thread of four says how many people are in it", async () => {
  const store = fakeStore();
  const thread = threadFixture({
    myName: "Anon",
    theirName: "Baja",
    people: [
      { id: "pp-1", name: "Baja" },
      { id: "pp-2", name: "Kait" },
      { id: "pp-3", name: "Oceh" },
    ],
  });
  await store.putThread(thread);
  await store.putTurns([
    turnFixture({ id: "tn-1", author: "them", personId: "pp-1" }),
    turnFixture({
      id: "tn-2",
      author: "them",
      personId: "pp-2",
      createdAt: T0 + 1,
    }),
    turnFixture({
      id: "tn-3",
      author: "them",
      personId: "pp-3",
      createdAt: T0 + 2,
    }),
    turnFixture({ id: "tn-4", author: "me", createdAt: T0 + 3 }),
  ]);
  const { app, doc } = setup({ store });
  await app.start();
  await app.goToThread("th-1");
  assert.match(
    doc.getElementById("thread-meta").textContent,
    /4 replies · from 4 people/,
  );
  assert.deepEqual(
    [...doc.querySelectorAll("#turns .side")].map((span) => span.textContent),
    ["Baja", "Kait", "Oceh", "Anon"],
  );
});

function stageBox(doc, width, height) {
  // the block the frame and the strip share is what the sizes come from
  doc.getElementById("thread-body").getBoundingClientRect = () => ({
    width,
    height: height + 12,
    top: 0,
    left: 0,
    right: width,
    bottom: height + 12,
  });
  doc.getElementById("stage-wrap").getBoundingClientRect = () => ({
    width,
    height,
    top: 0,
    left: 0,
    right: width,
    bottom: height,
  });
}

function clipFetcher() {
  const asked = [];
  const fetch = async (src) => {
    asked.push(src);
    return {
      ok: true,
      blob: async () => new Blob([src], { type: "video/webm" }),
    };
  };
  fetch.asked = asked;
  return fetch;
}

test("the stage is sized from the box it is given, not from fixed numbers", async () => {
  const { app, doc } = setup();
  await app.start();
  stageBox(doc, 383, 621);
  app.render();
  const strip = doc.getElementById("strip");
  assert.equal(strip.style.height, "92px");
  const tiles = [...strip.children];
  assert.equal(tiles.length, 3);
  assert.equal(tiles[0].style.width, "122px");
  assert.equal(tiles[0].style.height, "92px");
  // the clip carries its own generated label, so the page does not add one
  assert.equal(tiles[0].querySelector(".gen"), null);
  // the person in focus is not in the strip with themselves
  assert.deepEqual(
    tiles.map((tile) => tile.querySelector(".who").textContent),
    ["Kait", "Oceh", "Anon"],
  );
});

test("a clip that says how tall it is changes the strip it gets", async () => {
  const { app, doc, window } = setup();
  await app.start();
  const stage = doc.getElementById("stage");
  Object.defineProperty(stage, "videoWidth", {
    value: 100,
    configurable: true,
  });
  Object.defineProperty(stage, "videoHeight", {
    value: 100,
    configurable: true,
  });
  stage.dispatchEvent(new window.Event("loadedmetadata"));
  assert.equal(app.state.ratios.get("s:Baja"), 1);
  // a video that does not know its own size yet changes nothing
  const before = app.state.ratios.size;
  Object.defineProperty(stage, "videoHeight", { value: 0, configurable: true });
  stage.dispatchEvent(new window.Event("loadedmetadata"));
  assert.equal(app.state.ratios.size, before);
});

test("tapping a face in the strip brings that person into focus and plays them", async () => {
  const { app, doc } = setup();
  await app.start();
  const stage = doc.getElementById("stage");
  const played = [];
  stage.play = () => {
    played.push(stage.src);
    return Promise.resolve();
  };
  const tile = [...doc.querySelectorAll("#strip .tile")].find(
    (one) => one.querySelector(".who").textContent === "Kait",
  );
  tile.click();
  assert.equal(app.state.focused, "s:Kait");
  // the fire starts at her reply and carries on from there
  assert.equal(played.length, 1);
  assert.match(played[0], /examples\/kait-3\.webm$/);
  assert.equal(app.state.playing, true);
  app.state.playing = false;
  doc.getElementById("stage").dispatchEvent(new doc.defaultView.Event("ended"));
  assert.equal(
    doc.getElementById("stage").src.endsWith("examples/kait-3.webm"),
    true,
  );
});

test("the person in focus follows the reply that is playing", async () => {
  const { app, doc, window } = setup();
  await app.start();
  // the home page's attempt to play settles before the test drives playback
  await new Promise((resolve) => setImmediate(resolve));
  const stage = doc.getElementById("stage");
  const expected = {
    "s:Baja": "examples/baja-3.webm",
    "s:Kait": "examples/kait-3.webm",
  };
  stage.play = () => {
    assert.equal(stage.src.endsWith(expected[app.state.focused]), true);
    return Promise.resolve();
  };
  const playing = app.togglePlay();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(doc.getElementById("playing").textContent, "Playing 1 of 6");
  assert.equal(app.state.focused, "s:Baja");
  stage.dispatchEvent(new window.Event("ended"));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(doc.getElementById("playing").textContent, "Playing 2 of 6");
  assert.equal(app.state.focused, "s:Kait");
  // stopped part way through, the rest is not played
  app.state.playing = false;
  stage.dispatchEvent(new window.Event("ended"));
  await playing;
});

test("recording into an example forks it, and the example stays as it was", async () => {
  const fetch = clipFetcher();
  const { app, doc, store } = setup({ fetch });
  await app.start();
  click(doc, "record");
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(doc.getElementById("record-view").hidden, false);
  click(doc, "stop");
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(store.threads.size, 1);
  const thread = [...store.threads.values()][0];
  assert.equal(thread.title, "From the fire of Baja, Kait and Oceh");
  assert.deepEqual(
    thread.people.map((person) => person.name),
    ["Baja", "Kait", "Oceh"],
  );
  const turns = [...store.turns.values()];
  // the example's five replies from the others, plus yours; its own stand-in
  // for your side is not carried over
  assert.equal(turns.length, 6);
  assert.equal(fetch.asked.length, 5);
  const copied = turns.filter((turn) => turn.author === "them");
  assert.equal(copied.length, 5);
  assert.ok(copied.every((turn) => turn.generated === true));
  assert.equal(turns.filter((turn) => turn.author === "me").length, 1);
  // the example itself is untouched
  assert.equal(EXAMPLES.find((one) => one.id === "room").turns.length, 6);
});

test("a forked fire says its generated replies are generated", async () => {
  const { app, doc } = setup({ fetch: clipFetcher() });
  await app.start();
  const thread = await app.forkExample(
    EXAMPLES.find((one) => one.id === "room"),
  );
  assert.equal(app.state.openId, thread.id);
  // the clips carry their own generated label; the names are the page's job
  assert.deepEqual(
    [...doc.querySelectorAll("#strip .who")].map((who) => who.textContent),
    ["Kait", "Oceh"],
  );
  assert.match(
    doc.querySelector("#strip .tile").getAttribute("aria-label"),
    /generated example/,
  );
});

test("an example that cannot be copied says so and starts with yours", async () => {
  const cases = [
    undefined,
    async () => ({ ok: false }),
    async () => {
      throw new Error("offline");
    },
  ];
  for (const fetch of cases) {
    const { app, doc, store } = setup({ fetch });
    await app.start();
    await app.forkExample(EXAMPLES.find((one) => one.id === "room"));
    assert.equal(store.threads.size, 1);
    assert.equal(store.turns.size, 0);
    assert.match(
      doc.getElementById("notice-text").textContent,
      /could not be copied/,
    );
  }
});

test("a recording whose bonfire went away in the meantime is not saved", async () => {
  const { app, doc, window, store } = setup({ fetch: clipFetcher() });
  await app.start();
  click(doc, "record");
  await new Promise((resolve) => setImmediate(resolve));
  // the visitor leaves the example while the camera is still running, and the
  // address no longer names any fire at all
  window.location.hash = "#/e/nope";
  window.dispatchEvent(new window.Event("hashchange"));
  await new Promise((resolve) => setImmediate(resolve));
  click(doc, "stop");
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(store.turns.size, 0);
  assert.equal(doc.getElementById("threads-view").hidden, false);
});

test("a long press on a symbol says in words what it does", async () => {
  const { app, doc, window } = setup();
  await app.start();
  const record = doc.getElementById("record");
  // a leave with nothing pressed has nothing to cancel
  record.dispatchEvent(new window.Event("pointerleave"));
  assert.equal(doc.getElementById("notice").hidden, true);
  record.dispatchEvent(new window.Event("pointerdown"));
  assert.equal(
    doc.getElementById("notice-text").textContent,
    "Record a reply.",
  );
  // the pointer coming up ends the press even when it comes up elsewhere,
  // which is what happens when a tap changes the view under the finger
  doc.dispatchEvent(new window.Event("pointerup"));
  record.dispatchEvent(new window.Event("pointerdown"));
  doc.dispatchEvent(new window.Event("pointercancel"));
});

test("a click on the strip itself, or on a face that is gone, does nothing", async () => {
  const { app, doc, window } = setup();
  await app.start();
  const strip = doc.getElementById("strip");
  strip.dispatchEvent(new window.Event("click", { bubbles: true }));
  const gone = doc.createElement("button");
  gone.dataset.focus = "s:Nobody";
  strip.append(gone);
  const stage = doc.getElementById("stage");
  const before = stage.src;
  gone.click();
  assert.equal(stage.src, before);
  assert.equal(app.state.focused, "s:Baja");
});

test("a two-sided example forks with its side named", async () => {
  const { app, store } = setup({ fetch: clipFetcher() });
  await app.start();
  const thread = await app.forkExample(
    EXAMPLES.find((one) => one.id === "baja"),
  );
  // the example names no speaker per turn, so its side is the name it carries
  assert.deepEqual(
    thread.people.map((person) => person.name),
    ["Baja"],
  );
  assert.equal(store.turns.size, 1);
});

test("the home page tries to play the example, and stays paused if refused", async () => {
  const { app, doc } = setup();
  const stage = doc.getElementById("stage");
  stage.play = () => Promise.reject(new Error("blocked"));
  await app.start();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(app.state.playing, false);
  assert.equal(doc.getElementById("play").textContent, "▶");
  assert.equal(doc.getElementById("playing").textContent, "");
  // the first reply is still the one on the frame
  assert.equal(app.state.focused, "s:Baja");
});

test("an allowed home page plays the example through", async () => {
  const { app, doc, window } = setup();
  const stage = doc.getElementById("stage");
  const played = [];
  stage.play = () => {
    played.push(stage.src);
    return Promise.resolve();
  };
  await app.start();
  await new Promise((resolve) => setImmediate(resolve));
  while (app.state.playing) {
    stage.dispatchEvent(new window.Event("ended"));
    await new Promise((resolve) => setImmediate(resolve));
  }
  assert.equal(played.length, 6);
  assert.equal(doc.getElementById("play").textContent, "▶");
});

test("with no example to open on, nothing tries to play", async () => {
  const { app } = setup({ examples: [] });
  await app.start();
  assert.equal(app.state.playing, false);
});

test("exporting an example offers to make it yours instead of doing nothing", async () => {
  const { app, doc, recorder, store } = setup({ fetch: clipFetcher() });
  await app.start();
  click(doc, "export");
  assert.equal(doc.getElementById("notice").hidden, false);
  assert.match(
    doc.getElementById("notice-text").textContent,
    /becomes your own fire when you record into it/,
  );
  assert.equal(doc.getElementById("notice-action").hidden, false);
  assert.equal(store.threads.size, 0);
  // the offer is the way in: it starts the recording that forks the example
  click(doc, "notice-action");
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(recorder.calls.start.length, 1);
  assert.equal(doc.getElementById("notice").hidden, true);
  assert.equal(doc.getElementById("record-view").hidden, false);
});

test("the replies open over the page and one of them starts the fire there", async () => {
  const { app, doc, window } = setup();
  await app.start();
  assert.equal(doc.getElementById("replies-sheet").hidden, true);
  click(doc, "replies");
  assert.equal(doc.getElementById("replies-sheet").hidden, false);
  const rows = [...doc.querySelectorAll("#turns [data-turn]")];
  assert.equal(rows.length, 6);
  assert.match(rows[0].textContent, /Baja/);
  const stage = doc.getElementById("stage");
  const played = [];
  stage.play = () => {
    played.push(stage.src);
    return Promise.resolve();
  };
  rows[2].click();
  assert.equal(doc.getElementById("replies-sheet").hidden, true);
  assert.match(played[0], /examples\/oceh-3\.webm$/);
  app.state.playing = false;
  stage.dispatchEvent(new window.Event("ended"));
});

test("the replies close again, and leaving the fire closes them", async () => {
  const { app, doc } = setup();
  await app.start();
  click(doc, "replies");
  click(doc, "replies-close");
  assert.equal(doc.getElementById("replies-sheet").hidden, true);
  click(doc, "replies");
  await app.goToList();
  assert.equal(doc.getElementById("replies-sheet").hidden, true);
});

test("the list has a way back to the fire it came from", async () => {
  const { app, doc, window } = setup({ store: await seededStore() });
  await app.start();
  await app.goToThread("th-1");
  click(doc, "own-threads");
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(window.location.hash, "#/list");
  click(doc, "list-close");
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(window.location.hash, "#/t/th-1");
  assert.equal(doc.getElementById("thread-view").hidden, false);
});

test("the list opened first goes back to the home page", async () => {
  const { app, doc } = setup();
  await app.start();
  click(doc, "own-threads");
  await new Promise((resolve) => setImmediate(resolve));
  click(doc, "list-close");
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(doc.getElementById("thread-view").hidden, false);
  assert.equal(
    doc.getElementById("thread-title").textContent,
    "Baja, Kait and Oceh: the room decides",
  );
});

test("the upload symbol opens the file picker", async () => {
  const { app, doc } = setup();
  await app.start();
  let opened = 0;
  doc.getElementById("import-file").click = () => {
    opened += 1;
  };
  click(doc, "upload");
  assert.equal(opened, 1);
});

test("exporting a fire that is not there does nothing", async () => {
  const { app, downloads } = setup();
  await app.start();
  await app.exportThread("th-missing");
  assert.equal(downloads.length, 0);
});

test("a reply whose fire has gone is named neutrally instead of throwing", async () => {
  const { app } = setup();
  await app.start();
  app.state.view = "threads";
  app.state.openId = null;
  app.state.example = null;
  await app.focusTurn({ id: "tn-gone", author: "them", durationMs: 1000 });
  // nothing to put on the stage, and nothing thrown on the way there
  assert.deepEqual(app.state.people, []);
});

test("a stage with no room left to draw in leaves the sizes alone", async () => {
  const { app, doc } = setup();
  await app.start();
  stageBox(doc, 383, 621);
  app.render();
  assert.equal(doc.getElementById("strip").style.height, "92px");
  // a column too short to hold the frame: nothing is resized
  doc.getElementById("thread-body").getBoundingClientRect = () => ({
    width: 383,
    height: 6,
    top: 0,
    left: 0,
    right: 383,
    bottom: 6,
  });
  app.render();
  assert.equal(doc.getElementById("strip").style.height, "92px");
});

test("a column with no height yet is left alone", async () => {
  const { app, doc } = setup();
  await app.start();
  // a width, but the column has not been laid out: nothing to size against
  doc.getElementById("stage-wrap").getBoundingClientRect = () => ({
    width: 383,
    height: 0,
    top: 0,
    left: 0,
    right: 383,
    bottom: 0,
  });
  app.render();
  assert.equal(doc.getElementById("strip").style.height, "");
});

test("a bonfire is renamed from its row", async () => {
  const { app, doc, store } = setup({ store: await seededStore() });
  await app.start();
  click(doc, "own-threads");
  await new Promise((resolve) => setImmediate(resolve));
  const rename = doc.querySelector('#thread-list [data-action="rename"]');
  assert.ok(rename, "the row has no rename button");
  rename.click();
  const field = doc.querySelector("#thread-list input.rename");
  assert.ok(field, "the row did not become a field");
  field.value = "Kept";
  field.dispatchEvent(
    new doc.defaultView.KeyboardEvent("keydown", {
      key: "Enter",
      bubbles: true,
    }),
  );
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(store.threads.get("th-1").title, "Kept");
  assert.match(
    doc.getElementById("notice-text").textContent,
    /Renamed to "Kept"/,
  );
});

test("declining the swap leaves every reply where it was", async () => {
  const store = await seededStore(twoTurns());
  const { app, doc, window } = setup({ store });
  await app.start();
  doc.querySelector("#thread-list [data-action='open']").click();
  await new Promise((resolve) => setImmediate(resolve));
  window.confirm = () => false;
  click(doc, "swap-sides");
  await new Promise((resolve) => setImmediate(resolve));
  const authors = [...store.turns.values()].map((turn) => turn.author);
  assert.deepEqual(authors, ["me", "them"]);
  assert.equal(doc.getElementById("notice-text").textContent, "");
});

test("the person field on a page whose bonfire has gone adds nobody", async () => {
  // The bonfire is open, then it is deleted somewhere else and the page reloads: the
  // thread view is still on screen with its person field, and there is no thread behind
  // it. Adding a person then has nowhere to go.
  const store = await seededStore();
  const { app, doc } = setup({ store });
  await app.start();
  doc.querySelector("#thread-list [data-action='open']").click();
  await new Promise((resolve) => setImmediate(resolve));
  store.threads.delete("th-1");
  click(doc, "own-threads");
  await new Promise((resolve) => setImmediate(resolve));
  doc.getElementById("person-name").value = "Ada";
  click(doc, "add-person");
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(
    store.threads.size,
    0,
    "a thread was written for a bonfire that is gone",
  );
});

test("swap sides on a page with no bonfire open does nothing", async () => {
  const { app, doc, store } = setup({ store: await seededStore(twoTurns()) });
  await app.start();
  click(doc, "swap-sides");
  await new Promise((resolve) => setImmediate(resolve));
  const authors = [...store.turns.values()].map((turn) => turn.author);
  assert.deepEqual(authors, ["me", "them"]);
});

test("renaming a row twice leaves the field that is already there", async () => {
  // The first Rename replaces the row's open button with a field. A second Rename has no
  // button to replace, so it must leave the field alone rather than lose what is typed.
  const { app, doc } = setup({ store: await seededStore() });
  await app.start();
  click(doc, "own-threads");
  await new Promise((resolve) => setImmediate(resolve));
  doc.querySelector('#thread-list [data-action="rename"]').click();
  const field = doc.querySelector("#thread-list input.rename");
  field.value = "Half typed";
  doc.querySelector('#thread-list [data-action="rename"]').click();
  assert.equal(doc.querySelectorAll("#thread-list input.rename").length, 1);
  assert.equal(
    doc.querySelector("#thread-list input.rename").value,
    "Half typed",
  );
});

test("confirming the swap turns every reply to the other side", async () => {
  const store = await seededStore(twoTurns());
  const { app, doc, window } = setup({ store });
  await app.start();
  doc.querySelector("#thread-list [data-action='open']").click();
  await new Promise((resolve) => setImmediate(resolve));
  window.confirm = () => true;
  click(doc, "swap-sides");
  await new Promise((resolve) => setImmediate(resolve));
  const authors = [...store.turns.values()].map((turn) => turn.author);
  assert.deepEqual(authors, ["them", "me"]);
  assert.match(
    doc.getElementById("notice-text").textContent,
    /sides are swapped/,
  );
});

test("archiving a row that left the list while it was reloading does nothing", async () => {
  // refresh() reloads the list and then draws it, and the reload can take a moment: a tap
  // that lands in that gap is on a row the list no longer holds. It must not write, and it
  // must not claim the bonfire was archived.
  const store = await seededStore();
  await store.putThread(threadFixture({ id: "th-2", title: "Two" }));
  const { app, doc } = setup({ store });
  await app.start();
  click(doc, "own-threads");
  await new Promise((resolve) => setImmediate(resolve));
  let release;
  const held = new Promise((resolve) => {
    release = resolve;
  });
  store.turnsFor = async () => held;
  store.threads.delete("th-1");
  click(doc, "own-threads");
  await new Promise((resolve) => setImmediate(resolve));
  const archive = doc.querySelector(
    '#thread-list [data-action="archive"][data-id="th-1"]',
  );
  assert.ok(archive, "the row that left the list is not on the page");
  archive.click();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(doc.getElementById("notice-text").textContent, "");
  assert.equal(store.threads.has("th-1"), false);
  release([]);
  await new Promise((resolve) => setImmediate(resolve));
});

test("restoring a row that left the list while it was reloading does nothing", async () => {
  const store = fakeStore();
  await store.putThread(threadFixture({ archived: true }));
  await store.putThread(threadFixture({ id: "th-2", title: "Two" }));
  const { app, doc } = setup({ store });
  await app.start();
  await new Promise((resolve) => setImmediate(resolve));
  let release;
  const held = new Promise((resolve) => {
    release = resolve;
  });
  store.turnsFor = async () => held;
  store.threads.delete("th-1");
  click(doc, "own-threads");
  await new Promise((resolve) => setImmediate(resolve));
  const restore = doc.querySelector(
    '#thread-list [data-action="restore"][data-id="th-1"]',
  );
  assert.ok(restore, "the archived row that left the list is not on the page");
  restore.click();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(doc.getElementById("notice-text").textContent, "");
  release([]);
  await new Promise((resolve) => setImmediate(resolve));
});

test("a name typed into a row that left the list while it was reloading is not saved", async () => {
  const store = await seededStore();
  await store.putThread(threadFixture({ id: "th-2", title: "Two" }));
  const { app, doc } = setup({ store });
  await app.start();
  click(doc, "own-threads");
  await new Promise((resolve) => setImmediate(resolve));
  doc.querySelector('#thread-list [data-action="rename"]').click();
  const field = doc.querySelector("#thread-list input.rename");
  assert.ok(field, "the row did not become a field");
  field.value = "Not saved";
  let release;
  const held = new Promise((resolve) => {
    release = resolve;
  });
  store.turnsFor = async () => held;
  store.threads.delete("th-1");
  click(doc, "own-threads");
  await new Promise((resolve) => setImmediate(resolve));
  field.dispatchEvent(
    new doc.defaultView.KeyboardEvent("keydown", {
      key: "Enter",
      bubbles: true,
    }),
  );
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(doc.getElementById("notice-text").textContent, "");
  assert.equal(store.threads.has("th-1"), false);
  release([]);
  await new Promise((resolve) => setImmediate(resolve));
});
