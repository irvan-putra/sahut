// The page. It wires the model, the thread file, the device storage and the
// camera together, and renders the three views: the thread list, one thread,
// and the camera while a reply is being recorded.
//
// Everything it depends on is passed in, so the whole page runs in a test with
// a fake database, a fake camera and a fake download.

import * as model from "./thread.js";
import {
  archiveFilename,
  copyOf,
  parseArchive,
  toArchive,
  toCopy,
} from "./archive.js";
import { EXAMPLES as EXAMPLE_LIST, exampleById } from "./examples.js";

const NAME_KEY = "sahut-name";

// A notice is the result of something that just happened, so it holds long
// enough to read and then fades: the slot it sits in keeps its height, so
// nothing below it moves.
const NOTICE_MS = 6000;
const NOTICE_FADE_MS = 300;

// The words the clear confirm asks for, two at a time: fire and night, short,
// one spelling each, so they can be typed on a phone without a second look.
const CLEAR_WORDS = [
  "ember",
  "ash",
  "spark",
  "flame",
  "glow",
  "dusk",
  "moon",
  "star",
  "log",
  "smoke",
];

// Every sheet in the page: each one covers the fire, and each one is blurred
// the same way, so a new sheet only has to be added here.
const SHEETS = [
  "threads-view",
  "replies-sheet",
  "clear-sheet",
  "name-ask",
  "record-view",
];
import {
  detectSupport,
  missingNotice,
  permissionMessage,
} from "./capabilities.js";
import { Recorder } from "./recorder.js";
import { playInOrder } from "./player.js";
import { layoutStage, stagePeople } from "./stage.js";

/** The example the home page opens on: four people, so the strip shows what a
 * bonfire with more than two sides looks like before anyone has one. */
const LANDING_EXAMPLE = "room";
/** The address of the list of your own bonfires. */
const LIST_HASH = "#/list";
/** How tall a clip is taken to be until it says otherwise. */
const DEFAULT_RATIO = 4 / 3;

const CONSTRAINTS = {
  video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
  audio: true,
};

/**
 * @param {any} win
 * @param {string} name
 * @param {any} blob
 * @returns {void}
 */
function saveFile(win, name, blob) {
  const url = win.URL.createObjectURL(blob);
  const link = win.document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  win.URL.revokeObjectURL(url);
}

/**
 * @param {{doc: any, win: any, store: any, recorder?: Function,
 *   download?: Function, readText?: Function, now?: () => number,
 *   random?: () => number, timers?: any}} deps
 * @returns {any}
 */
export function createApp(deps) {
  const { doc, win, store } = deps;
  const now = deps.now ?? Date.now;
  const random = deps.random ?? Math.random;
  const download =
    deps.download ?? ((name, text) => saveFile(win, name, new Blob([text])));
  const readText = deps.readText ?? ((file) => file.text());
  const fetchClip = deps.fetch ?? win.fetch;
  const timers = deps.timers ?? {
    setTimeout: win.setTimeout.bind(win),
    clearTimeout: win.clearTimeout.bind(win),
    setInterval: win.setInterval.bind(win),
    clearInterval: win.clearInterval.bind(win),
  };
  // the notice waits on its own clock: the page uses the window's timers, and a
  // test can hold the wait and run it when it wants
  const noticeClock = deps.noticeClock ?? {
    setTimeout: (fn, ms) => win.setTimeout(fn, ms),
    clearTimeout: (handle) => win.clearTimeout(handle),
  };
  const names = deps.names ?? {
    get: () => win.localStorage.getItem(NAME_KEY) ?? "",
    set: (value) => win.localStorage.setItem(NAME_KEY, value),
  };
  const recorderFor =
    deps.recorder ??
    ((options) =>
      new Recorder({
        ...options,
        getUserMedia: win.navigator.mediaDevices.getUserMedia.bind(
          win.navigator.mediaDevices,
        ),
        RecorderClass: win.MediaRecorder,
        now,
      }));

  const byId = (id) => doc.getElementById(id);
  const support = detectSupport(win);
  const examples = deps.examples ?? EXAMPLE_LIST;
  const state = {
    threads: [],
    turns: [],
    counts: new Map(),
    openId: null,
    example: null,
    view: "threads",
    notice: "",
    noticeAction: "",
    myName: "",
    deviceName: "",
    pendingImport: null,
    recording: null,
    clock: null,
    playing: false,
    playingKey: "",
    finishTurn: null,
    routeKey: "",
    hash: "",
    lastFire: "",
    focused: "",
    focusTurn: "",
    people: [],
    ratios: new Map(),
    tiles: new Map(),
    recordBack: "thread",
    clearGate: "",
    autoplayed: false,
    noticeTimer: null,
  };

  /**
   * @param {string} tag
   * @param {any} props
   * @param {any[]} children
   * @returns {any}
   */
  function node(tag, props, children = []) {
    const element = doc.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
      if (key === "dataset") {
        for (const [name, data] of Object.entries(value)) {
          element.dataset[name] = data;
        }
      } else {
        element[key] = value;
      }
    }
    for (const child of children) {
      element.append(child);
    }
    return element;
  }

  /**
   * @param {string} text
   * @param {string} action
   */
  function setNotice(text, action = "") {
    state.notice = text;
    state.noticeAction = action;
    stopNoticeFade();
    const box = byId("notice");
    box.classList.remove("fading");
    box.hidden = text === "";
    byId("notice-text").textContent = text;
    byId("notice-action").hidden = action === "";
    byId("notice-close").hidden = text === "";
    if (text !== "") {
      state.noticeTimer = noticeClock.setTimeout(fadeNotice, NOTICE_MS);
    }
  }

  function stopNoticeFade() {
    if (state.noticeTimer !== null) {
      noticeClock.clearTimeout(state.noticeTimer);
      state.noticeTimer = null;
    }
  }

  /**
   * The words go, the slot stays: a notice never moves what is under it, and a
   * new one replaces the old and starts the wait again.
   * @returns {void}
   */
  function fadeNotice() {
    state.noticeTimer = null;
    byId("notice").classList.add("fading");
    state.noticeTimer = noticeClock.setTimeout(() => {
      state.noticeTimer = null;
      setNotice("");
    }, NOTICE_FADE_MS);
  }

  function currentThread() {
    return state.threads.find((thread) => thread.id === state.openId) ?? null;
  }

  function showNameAsk() {
    byId("name-ask").hidden = false;
    stopBehindSheet();
    byId("name-ask-input").value = "";
    byId("name-ask-input").focus();
  }

  function hideNameAsk() {
    state.pendingImport = null;
    byId("name-ask").hidden = true;
  }

  /**
   * The name typed for the other side of an import. Without one the import
   * waits: a label nobody chose is worse than asking.
   */
  function answerName() {
    const name = byId("name-ask-input").value.trim();
    if (name === "") {
      setNotice(
        "The other side needs a name before their replies can be imported.",
      );
      return;
    }
    const pending = state.pendingImport;
    hideNameAsk();
    if (pending !== null) {
      importText(pending.text, pending.filename, name);
    }
  }

  /**
   * Your own name, kept on this device and written onto the threads you made
   * while it was unset or set to the old one.
   * @param {string} value
   * @returns {Promise<void>}
   */
  async function saveName(value) {
    const name = value.trim();
    const previous = state.deviceName;
    state.myName = name;
    state.deviceName = name;
    names.set(name);
    byId("my-name").value = name;
    const changed = state.threads
      .filter((thread) => thread.myName === previous)
      .map((thread) => model.withMyName(thread, name, now()));
    for (const thread of changed) {
      await store.putThread(thread);
    }
    await refresh();
  }

  /**
   * @param {number} ms
   * @returns {string}
   */
  function stamp(ms) {
    return new Intl.DateTimeFormat("en-GB", {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(new Date(ms));
  }

  /**
   * @param {any} thread
   * @param {any[]} turns
   * @returns {string}
   */
  function threadMeta(thread, turns) {
    const summary = model.summarize(turns);
    if (summary.turns === 0) {
      return "No replies yet.";
    }
    const mine = model.sideLabel(thread, model.ME);
    const theirs = model.sideLabel(thread, model.THEM);
    const next = model.nextAuthor(turns) === model.ME ? mine : theirs;
    const parts = [
      `${summary.turns} ${summary.turns === 1 ? "reply" : "replies"}`,
    ];
    const people = (thread.people ?? []).length + 1;
    if (people > 2) {
      // a group thread: who is in it matters more than whose turn it is
      return [
        ...parts,
        `from ${people} people`,
        `${model.clock(summary.totalMs)} long`,
      ].join(" · ");
    }
    if (summary.mine > 0) {
      parts.push(`${summary.mine} from ${mine}`);
    }
    if (summary.theirs > 0) {
      parts.push(`${summary.theirs} from ${theirs}`);
    }
    parts.push(`${model.clock(summary.totalMs)} long`, `${next} to reply`);
    return parts.join(" · ");
  }

  async function reload() {
    const stored = await store.allThreads();
    state.threads = [];
    for (const thread of stored) {
      const live = model.withPeople(thread, random);
      if (live !== thread) {
        // a thread stored before threads had people: give it the list it
        // should have had, so every thread reads the same way
        await store.putThread(live);
      }
      // upsertThread puts it in the list, or replaces it, most recently touched
      // first, which is the order the list is read in
      state.threads = model.upsertThread(state.threads, live);
    }
    state.turns =
      state.openId === null ? [] : await store.turnsFor(state.openId);
  }

  /**
   * @returns {any} the example the home page opens on, or null when there are
   *   no examples to open on
   */
  function landingExample() {
    return (
      examples.find((item) => item.id === LANDING_EXAMPLE) ??
      examples[0] ??
      null
    );
  }

  function route() {
    byId("clear-sheet").hidden = true;
    const hash = win.location.hash;
    const example = /^#\/e\/(.+)$/.exec(hash);
    const thread = /^#\/t\/(.+)$/.exec(hash);
    const before = routeKey();
    if (hash === LIST_HASH && state.hash !== "" && state.hash !== LIST_HASH) {
      // the list remembers the fire it was opened from, so there is always a
      // way back to it
      state.lastFire = state.hash;
    }
    state.hash = hash;
    if (thread !== null) {
      state.openId = decodeURIComponent(thread[1]);
      state.example = null;
      if (state.view !== "record") {
        state.view = "thread";
      }
    } else if (example !== null) {
      state.openId = null;
      state.example = exampleById(decodeURIComponent(example[1]));
      state.view = state.example === null ? "threads" : "example";
    } else if (hash === LIST_HASH) {
      // the list is a sheet over the fire: the fire stays open behind it
      state.view = "threads";
    } else {
      // The home page opens on an example bonfire: what a bonfire is comes
      // before any list of them, and the example can be joined.
      state.openId = null;
      state.example = landingExample();
      state.view = state.example === null ? "threads" : "example";
    }
    if (state.playing && state.playingKey !== routeKey()) {
      stopPlaying();
    }
    if (before !== routeKey()) {
      // a different bonfire is on the stage: the first person to speak is the
      // one in focus, not whoever was in focus in the last one
      state.focused = "";
    }
  }

  /**
   * What is open, as one string: playback belongs to it, and moving to another
   * thread or example stops the playback instead of leaving it talking over
   * the new one.
   * @returns {string}
   */
  function routeKey() {
    if (state.example !== null) {
      return `e:${state.example.id}`;
    }
    return state.openId === null ? "" : `t:${state.openId}`;
  }

  /**
   * @param {string} exampleId
   */
  function goToExample(exampleId) {
    win.location.hash = `#/e/${exampleId}`;
    route();
    return refresh();
  }

  function goToThread(threadId) {
    win.location.hash = threadId === null ? "#/" : `#/t/${threadId}`;
    route();
    return refresh();
  }

  /**
   * Back to the fire the list was opened from, or to the home page when the
   * list was the first thing opened.
   */
  function goBack() {
    win.location.hash = state.lastFire;
    route();
    return refresh();
  }

  function goToList() {
    win.location.hash = LIST_HASH;
    route();
    return refresh();
  }

  /**
   * One row: the title, what is in the thread, and what you can do to it. The
   * whole row opens the thread, and View says so for anyone who would rather
   * have a button than a guess.
   * @param {any} thread
   * @param {any[]} turns
   * @returns {any}
   */
  function threadRow(thread, turns) {
    const faces = node("div", { className: "faces" });
    for (const turn of model.orderTurns(turns).slice(-3).reverse()) {
      faces.append(thumb(turn, "face"));
    }
    const open = node("button", {
      type: "button",
      className: "open",
      textContent: thread.title,
    });
    open.dataset.action = "open";
    open.dataset.id = thread.id;
    const meta = node("p", {
      className: "meta",
      textContent: threadMeta(thread, turns),
    });
    const actions = node("div", { className: "row-actions" }, [
      node("button", {
        type: "button",
        textContent: "View",
        dataset: { action: "open", id: thread.id },
      }),
      node("button", {
        type: "button",
        textContent: "Export",
        dataset: { action: "export", id: thread.id },
      }),
      node("button", {
        type: "button",
        textContent: "Rename",
        dataset: { action: "rename", id: thread.id },
      }),
      node("button", {
        type: "button",
        textContent: thread.archived === true ? "Restore" : "Archive",
        dataset: {
          action: thread.archived === true ? "restore" : "archive",
          id: thread.id,
        },
      }),
    ]);
    return node("li", { className: "thread", dataset: { open: thread.id } }, [
      faces,
      open,
      meta,
      actions,
    ]);
  }

  function renderThreads() {
    const live = state.threads.filter((thread) => thread.archived !== true);
    const archived = state.threads.filter((thread) => thread.archived === true);
    const list = byId("thread-list");
    list.replaceChildren();
    for (const thread of live) {
      list.append(threadRow(thread, state.counts.get(thread.id)));
    }
    if (archived.length > 0) {
      list.append(
        node("li", { className: "thread-heading", textContent: "Archived" }),
      );
      for (const thread of archived) {
        list.append(threadRow(thread, state.counts.get(thread.id)));
      }
    }
    byId("threads-empty").hidden = live.length + archived.length > 0;
    const links = byId("examples-links");
    links.replaceChildren();
    for (const [index, example] of examples.entries()) {
      if (index > 0) {
        links.append(" · ");
      }
      const link = node("a", {
        href: `#/e/${example.id}`,
        textContent: example.linkText,
      });
      link.dataset.action = "example";
      link.dataset.id = example.id;
      links.append(link);
    }
    // A label with nothing after it is worse than no label: hide the line
    // unless it has something to say. The examples are there to be seen in a
    // browser that holds no bonfire yet, so the line does not depend on how
    // many of your own there are.
    byId("examples-line").hidden = links.childElementCount === 0;
  }

  /**
   * What to call the person who recorded one reply: the example's speaker when
   * it names one, and otherwise the person the thread says recorded it.
   * @param {any} turn
   * @returns {string}
   */
  function speakerOf(turn) {
    if (turn.speaker !== undefined) {
      return turn.speaker;
    }
    if (state.example !== null) {
      return model.sideLabel(
        { myName: state.myName, theirName: state.example.theirName },
        turn.author,
      );
    }
    return model.speakerName(currentThread(), turn);
  }

  function currentTurns() {
    return state.example !== null ? state.example.turns : state.turns;
  }

  function renderTurns() {
    const turns = model.orderTurns(currentTurns());
    const list = byId("turns");
    list.replaceChildren();
    for (const turn of turns) {
      const row = node("button", {
        type: "button",
        className: `turn ${turn.author === model.ME ? "mine" : "theirs"}`,
      });
      row.dataset.turn = turn.id;
      row.append(
        thumb(turn, "turn-face"),
        node("span", {
          className: "side",
          // A thread with more than one other person names the speaker on the
          // reply; a thread of two is just the two sides.
          textContent: speakerOf(turn),
        }),
        node("span", {
          className: "len",
          textContent: model.clock(turn.durationMs),
        }),
        node("span", {
          className: "when",
          // an example's replies were never recorded, so they carry no time;
          // the sheet says once that the whole fire is generated
          textContent:
            typeof turn.createdAt === "number" ? stamp(turn.createdAt) : "",
        }),
      );
      list.append(node("li", {}, [row]));
    }
    byId("turns-empty").hidden = turns.length > 0;
    byId("replies-note").hidden = state.view !== "example";
  }

  function renderThread(thread) {
    byId("thread-title").textContent = thread.title;
    byId("thread-meta").textContent = threadMeta(thread, state.turns);
    setPlaySymbol(state.playing);
    renderTurns();
  }

  function renderExample(example) {
    byId("thread-title").textContent = example.title;
    const sides = { myName: state.myName, theirName: example.theirName };
    const people = new Set(
      example.turns.map(
        (turn) => turn.speaker ?? model.sideLabel(sides, turn.author),
      ),
    ).size;
    byId("thread-meta").textContent = `Example · ${people} people · generated`;
    setPlaySymbol(state.playing);
    renderTurns();
  }

  function render() {
    // the fire is open whatever sheet is over it
    const thread = currentThread();
    const example = state.example;
    if (state.view === "thread" && thread === null) {
      state.view = "threads";
    }
    if (state.view !== "thread" && state.view !== "example") {
      byId("replies-sheet").hidden = true;
    }
    byId("threads-view").hidden = state.view !== "threads";
    // the fire stays rendered behind every sheet, the camera included: closing
    // a sheet leaves the same fire where it was
    byId("thread-view").hidden = thread === null && example === null;

    byId("record-view").hidden = state.view !== "record";
    byId("notice").hidden = state.notice === "";
    byId("notice-text").textContent = state.notice;
    byId("notice-action").hidden = state.noticeAction === "";
    // The list is built whether or not it is on screen: it costs nothing and
    // the count of replies on each row is ready when the corner is pressed.
    renderThreads();
    if (thread !== null) {
      renderThread(thread);
    }
    if (example !== null) {
      renderExample(example);
    }
    if (thread !== null || example !== null) {
      renderStage(currentTurns());
    }
    stopBehindSheet();
  }

  /**
   * Count the turns of every thread, so the list can say what is in each one.
   * @returns {Promise<void>}
   */
  async function countTurns() {
    const counts = new Map();
    for (const thread of state.threads) {
      counts.set(thread.id, await store.turnsFor(thread.id));
    }
    state.counts = counts;
  }

  async function refresh() {
    await reload();
    await countTurns();
    render();
  }

  /**
   * Out of the list without being deleted: an archived bonfire keeps its replies, its file and its
   * place under the Archived heading.
   * @param {string} id
   */
  async function archiveOne(id) {
    const thread = state.threads.find((item) => item.id === id);
    if (thread === undefined) {
      return;
    }
    const archived = model.archiveThread(thread, now());
    await store.putThread(archived);
    await refresh();
    setNotice(
      `"${archived.title}" is archived. It is still here, under Archived.`,
    );
  }

  /**
   * @param {string} id
   */
  async function restoreOne(id) {
    const thread = state.threads.find((item) => item.id === id);
    if (thread === undefined) {
      return;
    }
    const restored = model.restoreThread(thread, now());
    await store.putThread(restored);
    await refresh();
    setNotice(`"${restored.title}" is back in the list.`);
  }

  /**
   * The title becomes a field: Enter or leaving it saves, Escape leaves it as it was. A blank name
   * keeps the old one, because a bonfire with no name cannot be found again.
   * @param {string} id
   */
  function beginRename(id) {
    const row = document.querySelector(`#thread-list [data-open="${id}"]`);
    const open = row === null ? null : row.querySelector("button.open");
    if (open === null) {
      return;
    }
    const field = node("input", {
      type: "text",
      className: "rename",
      maxLength: 80,
    });
    field.value = open.textContent;
    open.replaceWith(field);
    field.focus();
    field.select();
    let done = false;
    /** @param {boolean} save */
    const finish = async (save) => {
      if (done) {
        return;
      }
      done = true;
      field.replaceWith(open);
      if (!save) {
        return;
      }
      const thread = state.threads.find((item) => item.id === id);
      if (thread === undefined) {
        return;
      }
      const renamed = model.renameThread(thread, field.value, now());
      if (renamed.title === thread.title) {
        return;
      }
      await store.putThread(renamed);
      await refresh();
      setNotice(`Renamed to "${renamed.title}".`);
    };
    field.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        finish(true);
      }
      if (event.key === "Escape") {
        event.preventDefault();
        finish(false);
      }
    });
    field.addEventListener("blur", () => finish(true));
  }

  /**
   * One more person in this bonfire, so a reply can belong to someone other than the two sides.
   * The side label stays as it is: the first person in the list is the other side's name, and
   * adding someone does not rename them.
   */
  async function addPersonFromField() {
    const field = byId("person-name");
    const name = field.value.trim();
    if (name === "") {
      return;
    }
    const thread = currentThread();
    if (thread === null) {
      return;
    }
    const withPerson = model.addPerson(thread, name, now(), random);
    await store.putThread(withPerson);
    field.value = "";
    await refresh();
    setNotice(`${name} is in this bonfire now.`);
  }

  /**
   * Every reply to the other side, for a file that came from someone else and landed the wrong way
   * round. It asks first, because it changes who said what.
   */
  async function swapSides() {
    const thread = currentThread();
    if (thread === null) {
      return;
    }
    const turns = await store.turnsFor(thread.id);
    if (turns.length === 0) {
      setNotice("This bonfire has no replies to swap.");
      return;
    }
    if (
      !win.confirm(
        "Swap every reply to the other side? This changes who said what.",
      )
    ) {
      return;
    }
    await store.putTurns(model.flipAuthors(turns));
    await refresh();
    setNotice("The sides are swapped.");
  }

  async function newThread() {
    const thread = model.createThread(now(), random, state.myName);
    await store.putThread(thread);
    await goToThread(thread.id);
  }

  /**
   * @param {string} threadId
   */
  async function exportThread(threadId) {
    // the export control on an example is about the fire on screen; a row in
    // the list is about that row, wherever the page happens to be
    if (state.view === "example" && threadId === state.openId) {
      // nothing of yours is in an example yet, and a greyed button says
      // "disabled" when what it means is "record first"
      setNotice(
        "This example becomes your own fire when you record into it.",
        "record",
      );
      return;
    }
    const thread =
      state.threads.find((item) => item.id === threadId) ?? currentThread();
    if (thread === null) {
      return;
    }
    const turns = await store.turnsFor(thread.id);
    if (turns.length === 0) {
      setNotice(
        "This bonfire has no replies in it yet, so there is nothing to export.",
      );
      return;
    }
    const archive = await toArchive(thread, turns, now());
    download(archiveFilename(thread, now()), JSON.stringify(archive));
    setNotice(
      `Saved ${archiveFilename(thread, now())} (${turns.length} ${turns.length === 1 ? "reply" : "replies"}). Send that file to the other person; they import it in sahut.`,
    );
  }

  /**
   * Two words from the list, never the same one twice.
   * @returns {string}
   */
  function clearPhrase() {
    const first = Math.floor(random() * CLEAR_WORDS.length);
    const other = Math.floor(random() * (CLEAR_WORDS.length - 1));
    const second = other >= first ? other + 1 : other;
    return `${CLEAR_WORDS[first]} ${CLEAR_WORDS[second]}`;
  }

  /**
   * @param {number} n
   * @param {string} one
   * @param {string} many
   * @returns {string}
   */
  function counted(n, one, many) {
    return `${n} ${n === 1 ? one : many}`;
  }

  /**
   * Whether the typed words are the ones the confirm asked for. Case and the
   * spaces around them do not matter; the letters do.
   * @returns {boolean}
   */
  function clearMatch() {
    return (
      byId("clear-name").value.trim().toLowerCase() ===
      state.clearGate.toLowerCase()
    );
  }

  /**
   * Say exactly what goes, ask for two words, and leave the copy within reach.
   * @returns {void}
   */
  function openClear() {
    const replies = state.threads.reduce(
      (total, thread) => total + (state.counts.get(thread.id) ?? []).length,
      0,
    );
    const name = state.myName === "" ? "Anon" : state.myName;
    state.clearGate = clearPhrase();
    byId("clear-what").textContent =
      `This removes ${counted(state.threads.length, "bonfire", "bonfires")}, ` +
      `${counted(replies, "reply", "replies")} and the name ${name} from this browser. ` +
      "Download a copy first if you want to be able to put them back.";
    byId("clear-label").textContent = `Type ${state.clearGate} to confirm`;
    byId("clear-name").value = "";
    byId("clear-go").disabled = true;
    byId("clear-sheet").hidden = false;
    stopBehindSheet();
    byId("clear-name").focus();
  }

  function closeClear() {
    byId("clear-sheet").hidden = true;
    byId("clear-open").focus();
  }

  /**
   * Every bonfire in one file, so clearing is not the only way to keep them.
   * @returns {Promise<void>}
   */
  async function copyEverything() {
    if (state.threads.length === 0) {
      closeClear();
      setNotice("There is nothing here to copy yet.");
      return;
    }
    const entries = [];
    for (const thread of state.threads) {
      entries.push({ thread, turns: await store.turnsFor(thread.id) });
    }
    const copy = await toCopy(entries, now());
    const name = `sahut-copy-${new Date(now()).toISOString().slice(0, 10).replace(/-/g, "")}.json`;
    download(name, JSON.stringify(copy));
    closeClear();
    setNotice(`Saved ${name}. Import it in sahut to bring every bonfire back.`);
  }

  /**
   * Empty this browser and go back to the page as it was the first time.
   * @returns {Promise<void>}
   */
  async function clearEverything() {
    if (!clearMatch()) {
      return;
    }
    await store.clearAll();
    names.set("");
    state.threads = [];
    state.counts = new Map();
    state.turns = [];
    state.openId = null;
    state.example = null;
    state.pendingImport = null;
    state.myName = "";
    state.deviceName = "";
    state.lastFire = "";
    state.focused = "";
    state.focusTurn = "";
    state.people = [];
    state.autoplayed = false;
    byId("my-name").value = "";
    byId("clear-sheet").hidden = true;
    if (win.location.hash !== "") {
      win.location.hash = "";
    }
    route();
    setNotice("Everything this browser held is gone.");
    await refresh();
    autoplay();
  }

  /**
   * @param {string} text
   * @param {string} filename
   * @param {string} theirName the name given for the other side, when the file
   *   does not carry one
   */
  async function importText(text, filename, theirName) {
    const copy = copyOf(text);
    if (copy !== null) {
      if (!copy.ok) {
        setNotice(`${filename}: ${copy.message}`);
        return;
      }
      for (const archive of copy.archives) {
        await importOne(archive, filename, theirName, false);
      }
      setNotice(
        `${filename}: ${copy.archives.length} ${copy.archives.length === 1 ? "bonfire" : "bonfires"} back in sahut.`,
      );
      return;
    }
    const incoming = parseArchive(text);
    if (!incoming.ok) {
      setNotice(`${filename}: ${incoming.message}`);
      return;
    }
    if (incoming.thread.myName === "" && theirName === undefined) {
      state.pendingImport = { text, filename };
      setNotice(
        `${filename}: the file does not say whose replies these are. Name the other side to import it.`,
      );
      showNameAsk();
      return;
    }
    await importOne(incoming, filename, theirName, true);
  }

  /**
   * Put one archive into the store, merging it with what is already there.
   * @param {any} incoming a parsed archive
   * @param {string} filename
   * @param {string|undefined} theirName
   * @param {boolean} navigate whether to open the bonfire afterwards
   * @returns {Promise<void>}
   */
  async function importOne(incoming, filename, theirName, navigate) {
    const existing =
      state.threads.find((thread) => thread.id === incoming.thread.id) ?? null;
    // a file that names nobody asks for the other side's name; once it has one,
    // the file's own replies are that person's
    const fromFile = {
      ...incoming.thread,
      myName: theirName ?? incoming.thread.myName,
    };
    const localTurns = await store.turnsFor(incoming.thread.id);
    const merged = model.importInto({
      local: existing,
      localTurns,
      incoming: { thread: fromFile, turns: incoming.turns },
      myName: existing === null ? state.myName : existing.myName,
      now: now(),
      random,
    });
    const thread = merged.thread;
    const added = merged.turns.filter(
      (turn) => !localTurns.some((local) => local.id === turn.id),
    );
    const stored = added.map((turn) => {
      const record = {
        id: turn.id,
        threadId: thread.id,
        author: turn.author,
        mimeType: turn.mimeType,
        durationMs: turn.durationMs,
        sizeBytes: turn.sizeBytes,
        createdAt: turn.createdAt,
        blob: new Blob([turn.bytes], { type: turn.mimeType }),
      };
      if (turn.personId !== undefined) {
        record.personId = turn.personId;
      }
      return record;
    });
    await store.putThread(thread);
    // The stored records, not the model's turns: a row is played from its blob, and the model's
    // turn carries bytes. Passing the turns here stored replies this device could not play.
    await store.putTurns(stored);
    await refresh();
    if (navigate) {
      await goToThread(thread.id);
      setNotice(
        `${filename}: ${added.length} ${added.length === 1 ? "reply" : "replies"} imported into "${thread.title}".`,
      );
    }
  }

  /**
   * Put one reply into one video element, keeping the object URL it already
   * has: a re-render must not restart the clip that is playing.
   * @param {any} video
   * @param {any} turn
   */
  function setSource(video, turn) {
    if (turn.src !== undefined) {
      video.src = turn.src;
      return;
    }
    if (video.dataset.turnId === turn.id && video.dataset.url !== undefined) {
      return;
    }
    if (video.dataset.url !== undefined) {
      win.URL.revokeObjectURL(video.dataset.url);
    }
    video.dataset.turnId = turn.id;
    video.dataset.url = win.URL.createObjectURL(turn.blob);
    video.src = video.dataset.url;
  }

  /**
   * A face for a reply: the clip itself, small, muted and silent. A visitor's
   * own reply gets its own face this way, with nothing to transcribe.
   * @param {any} turn
   * @param {string} className
   * @returns {any}
   */
  function thumb(turn, className) {
    const video = doc.createElement("video");
    video.className = className;
    video.muted = true;
    video.playsInline = true;
    video.preload = "metadata";
    video.disableRemotePlayback = true;
    video.setAttribute("aria-hidden", "true");
    setSource(video, turn);
    return video;
  }

  /**
   * What to call the person who recorded one reply, and which person on the
   * stage it is: the example's speaker when it names one, and otherwise the
   * person the bonfire says recorded it.
   * @param {any} turn
   * @returns {{key: string, name: string}}
   */
  function describeTurn(turn) {
    if (state.example !== null) {
      const sides = {
        myName: state.myName,
        theirName: state.example.theirName,
      };
      const name = turn.speaker ?? model.sideLabel(sides, turn.author);
      return { key: `s:${name}`, name };
    }
    const thread = currentThread();
    if (thread === null) {
      // nothing is open any more: the page moved on while a reply was playing
      return { key: "gone", name: model.ANON };
    }
    if (turn.author === model.ME) {
      return { key: "me", name: model.sideLabel(thread, model.ME) };
    }
    const people = thread.people ?? [];
    const person =
      people.find((item) => item.id === turn.personId) ?? people[0] ?? null;
    const key = person === null ? "them" : `p:${person.id}`;
    return { key, name: model.speakerName(thread, turn) };
  }

  /**
   * @param {any} turn
   * @returns {boolean} whether this reply is a generated example, which keeps
   *   its tag even after it has been carried into someone's own bonfire
   */
  function isGenerated(turn) {
    return turn.generated === true || state.example !== null;
  }

  /**
   * One face in the strip. The element is kept between renders: the strip
   * shows the same people from one reply to the next, and rebuilding it would
   * reload every clip each time the person in focus changed.
   * @param {{key: string, name: string, turn: any}} person
   * @returns {any}
   */
  function tileFor(person) {
    let tile = state.tiles.get(person.key);
    if (tile === undefined) {
      const video = doc.createElement("video");
      video.muted = true;
      video.playsInline = true;
      // no cast or remote-playback overlay over a face
      video.disableRemotePlayback = true;
      video.preload = "metadata";
      video.setAttribute("aria-hidden", "true");
      tile = {
        video,
        who: node("span", { className: "who" }),
        button: node("button", { type: "button", className: "tile" }),
      };
      tile.button.dataset.focus = person.key;
      tile.button.append(tile.video, tile.who);
      video.addEventListener("loadedmetadata", () =>
        rememberRatio(video, person.key),
      );
      state.tiles.set(person.key, tile);
    }
    const generated = isGenerated(person.turn);
    tile.button.setAttribute(
      "aria-label",
      `Show ${person.name}${generated ? ", generated example" : ""}`,
    );
    tile.who.textContent = person.name;
    setSource(tile.video, person.turn);
    return tile.button;
  }

  /**
   * @param {any} video
   * @param {string} key
   */
  function rememberRatio(video, key) {
    if (video.videoHeight === 0) {
      return;
    }
    state.ratios.set(key, video.videoWidth / video.videoHeight);
    layoutNow();
  }

  /**
   * Size the stage from the box it was given: the strip is as tall as a row of
   * faces needs at this width, and the focus takes the rest of it.
   */
  function layoutNow() {
    const people = state.people;
    const strip = byId("strip");
    if (people.length === 0) {
      strip.style.height = "";
      return;
    }
    const box = byId("stage-wrap").getBoundingClientRect();
    // the room is the block the frame, the strip and the controls share: it is
    // the column's leftover height, so it does not change when the frame does
    const block = byId("thread-body").getBoundingClientRect();
    if (box.width <= 0 || block.height <= 0) {
      return;
    }
    const room =
      block.height -
      byId("thread-title").getBoundingClientRect().height -
      byId("thread-meta").getBoundingClientRect().height -
      byId("playing").getBoundingClientRect().height -
      byId("thread-view").querySelector(".controls").getBoundingClientRect()
        .height -
      // the column's four 6px gaps, plus 12px of air above and below the block
      // so a short window does not press it against the header and the bottom
      48;
    if (room <= 0) {
      return;
    }
    const ratios = people.map(
      (person) => state.ratios.get(person.key) ?? DEFAULT_RATIO,
    );
    const focused = Math.max(
      0,
      people.findIndex((person) => person.key === state.focused),
    );
    const size = layoutStage({
      width: box.width,
      height: room,
      ratios,
      focused,
    });
    const stage = byId("stage");
    stage.style.width = `${Math.round(size.focusWidth)}px`;
    stage.style.height = `${Math.round(size.focusHeight)}px`;
    strip.style.height = `${Math.round(size.strip)}px`;
    const tiles = [...strip.children];
    for (const [position, tile] of tiles.entries()) {
      tile.style.width = `${Math.round(size.tiles[position].width)}px`;
      tile.style.height = `${Math.round(size.tiles[position].height)}px`;
    }
  }

  /**
   * Put what is open on the stage: one reply in focus, everyone else in the
   * strip below it, and nothing at all when the bonfire has no replies.
   * @param {any[]} turns
   */
  function renderStage(turns) {
    const people = stagePeople(turns, describeTurn);
    state.people = people;
    const keys = people.map((person) => person.key);
    if (!keys.includes(state.focused)) {
      state.focused = keys.length === 0 ? "" : keys[0];
    }
    const strip = byId("strip");
    strip.replaceChildren();
    const focus = people.find((person) => person.key === state.focused);
    if (focus === undefined) {
      clearStage();
      // a fire with no replies has no frame and no strip: an empty box would
      // read as someone else's clip that failed to load
      byId("stage-wrap").hidden = true;
      layoutNow();
      return;
    }
    byId("stage-wrap").hidden = false;
    const ordered = model.orderTurns(turns);
    if (state.focusTurn === "" && ordered.length > 0) {
      // nothing picked yet: the fire starts where it started, and that reply
      // is the one on the frame
      state.focusTurn = ordered[0].id;
      state.focused = describeTurn(ordered[0]).key;
    }
    const frameTurn =
      ordered.find((turn) => turn.id === state.focusTurn) ?? focus.turn;
    setSource(byId("stage"), frameTurn);
    for (const person of people) {
      if (person.key !== state.focused) {
        strip.append(tileFor(person));
      }
    }
    layoutNow();
  }

  function clearStage() {
    const stage = byId("stage");
    if (stage.dataset.url !== undefined) {
      win.URL.revokeObjectURL(stage.dataset.url);
    }
    delete stage.dataset.url;
    delete stage.dataset.turnId;
    stage.removeAttribute("src");
    // dropping the source alone leaves the last painted frame on screen, so a
    // new bonfire would still show the reply of the fire before it
    stage.load();
  }

  function playTurn(turn) {
    const stage = byId("stage");
    setSource(stage, turn);
    return new Promise((resolve) => {
      const done = () => {
        stage.removeEventListener("ended", done);
        stage.removeEventListener("error", done);
        state.finishTurn = null;
        resolve();
      };
      // Stop settles the reply that is in flight. A paused video never fires "ended", so without
      // this the promise and its listeners outlive the fire (issue 19).
      state.finishTurn = done;
      stage.addEventListener("ended", done);
      stage.addEventListener("error", done);
      const started = stage.play();
      if (started !== undefined && typeof started.catch === "function") {
        started.catch(() => {
          // the browser refused to start the clip: nothing is playing any more,
          // and the frame stays where it is with the play symbol ready
          state.playing = false;
          done();
        });
      }
    });
  }

  /**
   * The play button is a symbol; the words live in its name and its hint.
   * @param {boolean} playing
   */
  function setPlaySymbol(playing) {
    const play = byId("play");
    play.textContent = playing ? "■" : "▶";
    play.setAttribute("aria-label", playing ? "Stop" : "Play bonfire");
    play.dataset.hint = playing ? "Stop" : "Play bonfire";
  }

  /**
   * A long press on a symbol says what it does in words, so a symbol is never
   * the only thing someone has to guess at.
   */
  function bindHints() {
    let timer = null;
    const stop = () => {
      if (timer !== null) {
        timers.clearTimeout(timer);
        timer = null;
      }
    };
    for (const button of doc.querySelectorAll("[data-hint]")) {
      button.addEventListener("pointerdown", () => {
        stop();
        timer = timers.setTimeout(() => {
          setNotice(`${button.dataset.hint}.`);
        }, 450);
      });
      button.addEventListener("pointerleave", stop);
    }
    // the pointer coming up anywhere ends the press: a tap that changes the
    // view takes the button off screen before its own pointerup can arrive
    doc.addEventListener("pointerup", stop);
    doc.addEventListener("pointercancel", stop);
  }

  /**
   * Stop playback, and clear the line that says how far it got. Every way of
   * stopping goes through here, including walking out of a thread, so the line
   * can never keep saying "Playing 1 of 6" over a different thread.
   */
  function stopPlaying() {
    const wasPlaying = state.playing;
    state.playing = false;
    if (state.finishTurn !== null) {
      state.finishTurn();
    }
    // Only pause what is playing. Every way of stopping goes through here, and
    // two of them can follow each other on one walk out of a thread - the route
    // guard, then the playback loop finishing - so the second paused an element
    // that was already paused, which is the second stop the test "leaving a
    // thread stops the playback that was running in it" counted.
    if (wasPlaying) {
      byId("stage").pause();
    }
    byId("playing").textContent = "";
    setPlaySymbol(false);
  }

  /**
   * Whether a sheet is over the fire.
   * @returns {boolean}
   */
  function sheetOpen() {
    return SHEETS.some((id) => byId(id).hidden === false);
  }

  /**
   * Nothing can be watched through a blurred scrim, and a clip left running
   * under one is the only thing that would keep a phone redrawing the blur
   * every frame. Any sheet opening over the fire stops the clip.
   * @returns {void}
   */
  function stopBehindSheet() {
    if (state.playing && sheetOpen()) {
      stopPlaying();
    }
  }

  async function togglePlay() {
    if (state.playing) {
      stopPlaying();
      render();
      return;
    }
    const all = model.orderTurns(currentTurns());
    if (all.length === 0) {
      setNotice("This bonfire has no replies in it yet. Record one first.");
      return;
    }
    // play starts at the reply in focus and carries on through the rest of the
    // fire in order, so the fire is what plays, not one video
    const from = all.findIndex((turn) => turn.id === state.focusTurn);
    const start = from < 0 ? 0 : from;
    const turns = all.slice(start);
    state.playing = true;
    state.playingKey = routeKey();
    setPlaySymbol(true);
    const played = await playInOrder(turns, {
      play: playTurn,
      wait: (ms) => new Promise((resolve) => timers.setTimeout(resolve, ms)),
      onTurn: (index) => {
        // the person speaking comes into focus, and everyone else is in the
        // strip under them
        const turn = turns[index];
        state.focused = describeTurn(turn).key;
        state.focusTurn = turn.id;
        renderStage(all);
        byId("playing").textContent =
          `Playing ${start + index + 1} of ${all.length}`;
      },
      stopped: () => !state.playing,
    });
    // The line keeps its space when it has nothing to say, so the controls
    // below it do not jump when playback stops.
    stopPlaying();
    if (played === turns.length) {
      setNotice("");
    }
    // the fire is over: the frame goes back to its first reply, so the play
    // symbol starts the fire again rather than replaying the last reply
    if (state.focusTurn !== all[0].id && state.playingKey === routeKey()) {
      state.focused = describeTurn(all[0]).key;
      state.focusTurn = all[0].id;
      renderStage(all);
    }
  }

  async function startRecording() {
    if (currentThread() === null && state.example === null) {
      return;
    }
    state.recordBack = state.view;
    const recorder = recorderFor({});
    try {
      const stream = await recorder.start(CONSTRAINTS);
      state.recording = recorder;
      state.startedAt = now();
      state.view = "record";
      byId("preview").srcObject = stream;
      await byId("preview").play();
      byId("record-clock").textContent = "0:00";
      state.clock = timers.setInterval(() => {
        byId("record-clock").textContent = model.clock(now() - state.startedAt);
      }, 1000);
      render();
    } catch (error) {
      setNotice(permissionMessage(error));
    }
  }

  /**
   * Where the reply goes: the bonfire on screen, or a new one forked from the
   * example on screen. An example is never written into.
   * @returns {Promise<any>} the thread the reply belongs to, or null when there
   *   is nowhere to put it
   */
  async function threadToRecordInto() {
    const thread = currentThread();
    if (thread !== null) {
      return thread;
    }
    if (state.example === null) {
      return null;
    }
    return forkExample(state.example);
  }

  /**
   * Fetch one of the example's clips, so it can live in a bonfire of your own.
   * @param {string} src
   * @returns {Promise<any>} the clip, or null when it cannot be read
   */
  async function copyClip(src) {
    if (fetchClip === undefined) {
      return null;
    }
    try {
      const response = await fetchClip(src);
      if (response.ok !== true) {
        return null;
      }
      return await response.blob();
    } catch {
      // a clip that cannot be read is simply not carried over
      return null;
    }
  }

  /**
   * Recording into an example forks it: the example stays exactly as it was,
   * and you get your own bonfire carrying the replies you were answering. The
   * generated replies keep their tag, so nobody mistakes them for recordings.
   * @param {any} example
   * @returns {Promise<any>} the new thread
   */
  async function forkExample(example) {
    const at = now();
    const base = model.createThread(at, random, state.myName);
    const thread = {
      ...base,
      title: `From the fire of ${example.theirName}`,
      theirName: example.theirName,
    };
    const theirs = model
      .orderTurns(example.turns)
      .filter((turn) => turn.author === model.THEM);
    const people = new Map();
    const copied = [];
    for (const [position, turn] of theirs.entries()) {
      const name = turn.speaker ?? example.theirName;
      if (!people.has(name)) {
        people.set(name, {
          id: `${thread.id}-p${people.size + 1}`,
          name,
        });
      }
      const blob = await copyClip(turn.src);
      if (blob === null) {
        continue;
      }
      copied.push({
        id: `${thread.id}-${turn.id}`,
        threadId: thread.id,
        author: model.THEM,
        personId: people.get(name).id,
        mimeType: "video/webm",
        durationMs: turn.durationMs,
        sizeBytes: blob.size,
        createdAt: at + position + 1,
        generated: true,
        blob,
      });
    }
    const forked = { ...thread, people: [...people.values()] };
    await store.putThread(forked);
    await store.putTurns(copied);
    await goToThread(forked.id);
    if (copied.length === 0) {
      setNotice(
        "The example's replies could not be copied, so this bonfire starts with yours.",
      );
    }
    return forked;
  }

  async function stopRecording() {
    const recorder = state.recording;
    if (recorder === null) {
      return;
    }
    timers.clearInterval(state.clock);
    state.recording = null;
    state.view = state.recordBack;
    const result = await recorder.stop();
    byId("preview").srcObject = null;
    const thread = await threadToRecordInto();
    if (thread === null) {
      // the bonfire this was recorded into is gone: the list is the only
      // place left to stand
      state.view = "threads";
      render();
      return;
    }
    const turn = model.createTurn({
      threadId: thread.id,
      author: model.ME,
      mimeType: result.mimeType,
      durationMs: result.durationMs,
      sizeBytes: result.sizeBytes,
      now: now(),
      random,
    });
    await store.putTurns([{ ...turn, blob: result.blob }]);
    await store.putThread({ ...thread, updatedAt: now() });
    await refresh();
    setNotice("");
  }

  function cancelRecording() {
    if (state.recording !== null) {
      timers.clearInterval(state.clock);
      state.recording.cancel();
      state.recording = null;
    }
    byId("preview").srcObject = null;
    state.view = state.recordBack;
    render();
  }

  function onThreadListClick(event) {
    const target = event.target.closest("[data-action]");
    if (target === null) {
      // A tap anywhere on the row opens the thread, not only on its title.
      const row = event.target.closest("[data-open]");
      if (row !== null) {
        goToThread(row.dataset.open);
      }
      return;
    }
    const { action, id } = target.dataset;
    if (action === "open") {
      goToThread(id);
    }
    if (action === "example") {
      goToExample(id);
    }
    if (action === "archive") {
      archiveOne(id);
      return;
    }
    if (action === "restore") {
      restoreOne(id);
      return;
    }
    if (action === "rename") {
      beginRename(id);
      return;
    }
    if (action === "export") {
      exportThread(id);
    }
  }

  function onTurnsClick(event) {
    const target = event.target.closest("[data-turn]");
    if (target === null) {
      return;
    }
    const turn = currentTurns().find((item) => item.id === target.dataset.turn);
    if (turn !== undefined) {
      byId("replies-sheet").hidden = true;
      focusTurn(turn);
    }
  }

  /**
   * Bring one person into focus and play their reply.
   * @param {any} turn
   */
  async function focusTurn(turn) {
    if (state.playing) {
      stopPlaying();
    }
    state.focused = describeTurn(turn).key;
    state.focusTurn = turn.id;
    renderStage(model.orderTurns(currentTurns()));
    // tapping a face starts the fire from that reply, not from the top
    await togglePlay();
  }

  function onStripClick(event) {
    const target = event.target.closest("[data-focus]");
    if (target === null) {
      return;
    }
    const person = state.people.find(
      (item) => item.key === target.dataset.focus,
    );
    if (person !== undefined) {
      focusTurn(person.turn);
    }
  }

  async function onImportChange(event) {
    const file = event.target.files[0];
    if (file === undefined) {
      return;
    }
    let text;
    try {
      text = await readText(file);
    } catch {
      // the file could not be read at all: the bar says so, like every other
      // import that did not happen
      setNotice(`${file.name}: this file could not be read.`);
      event.target.value = "";
      return;
    }
    await importText(text, file.name);
    event.target.value = "";
  }

  function bind() {
    byId("new-thread").addEventListener("click", newThread);
    byId("list-close").addEventListener("click", goBack);
    byId("import-button").addEventListener("click", () =>
      byId("import-file").click(),
    );
    byId("import-file").addEventListener("change", onImportChange);
    byId("thread-list").addEventListener("click", onThreadListClick);
    byId("examples-links").addEventListener("click", onThreadListClick);
    byId("record").addEventListener("click", startRecording);
    byId("stop").addEventListener("click", stopRecording);
    byId("record-close").addEventListener("click", cancelRecording);
    byId("play").addEventListener("click", togglePlay);
    byId("export").addEventListener("click", () => exportThread(state.openId));
    byId("upload").addEventListener("click", () => byId("import-file").click());
    byId("add-person").addEventListener("click", addPersonFromField);
    byId("swap-sides").addEventListener("click", swapSides);
    byId("notice-close").addEventListener("click", () => setNotice(""));
    byId("notice-action").addEventListener("click", () => {
      setNotice("");
      startRecording();
    });
    byId("turns").addEventListener("click", onTurnsClick);
    byId("own-threads").addEventListener("click", goToList);
    byId("replies").addEventListener("click", () => {
      byId("replies-sheet").hidden = false;
      stopBehindSheet();
      byId("replies-close").focus();
    });
    byId("replies-close").addEventListener("click", () => {
      byId("replies-sheet").hidden = true;
      byId("replies").focus();
    });
    byId("strip").addEventListener("click", onStripClick);
    byId("stage").addEventListener("loadedmetadata", () =>
      rememberRatio(byId("stage"), state.focused),
    );
    win.addEventListener("resize", layoutNow);
    byId("clear-open").addEventListener("click", openClear);
    byId("clear-close").addEventListener("click", closeClear);
    byId("clear-copy").addEventListener("click", copyEverything);
    byId("clear-name").addEventListener("input", () => {
      byId("clear-go").disabled = !clearMatch();
    });
    byId("clear-go").addEventListener("click", clearEverything);
    byId("my-name").addEventListener("change", () =>
      saveName(byId("my-name").value),
    );
    byId("name-ask-save").addEventListener("click", answerName);
    byId("name-ask-close").addEventListener("click", () => {
      hideNameAsk();
      setNotice("Import cancelled: the other side needs a name first.");
    });
    win.addEventListener("hashchange", () => {
      route();
      refresh();
    });
  }

  /**
   * The home page opens on an example, so try to start it. Chrome only allows
   * sound without a tap once the visitor has engaged with the domain, so this
   * is an attempt: if the promise is refused, the first reply stays on the
   * frame, paused, with the play symbol ready, and nothing else changes.
   * @returns {Promise<void>}
   */
  async function autoplay() {
    if (state.autoplayed || state.view !== "example") {
      return;
    }
    state.autoplayed = true;
    await togglePlay();
  }

  async function start() {
    state.myName = names.get();
    state.deviceName = state.myName;
    byId("my-name").value = state.myName;
    const missing = missingNotice(support);
    if (missing.length > 0) {
      setNotice(missing.join(" "));
    }
    bind();
    bindHints();
    route();
    await refresh();
    autoplay();
  }

  return {
    state,
    start,
    render,
    route,
    refresh,
    goToThread,
    newThread,
    importText,
    saveName,
    answerName,
    exportThread,
    openClear,
    clearEverything,
    copyEverything,
    goToExample,
    goToList,
    goBack,
    focusTurn,
    forkExample,
    startRecording,
    stopRecording,
    cancelRecording,
    togglePlay,
    playTurn,
  };
}
