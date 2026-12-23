// The page. It wires the model, the thread file, the device storage and the
// camera together, and renders the three views: the thread list, one thread,
// and the camera while a reply is being recorded.
//
// Everything it depends on is passed in, so the whole page runs in a test with
// a fake database, a fake camera and a fake download.

import * as model from "./thread.js";
import { archiveFilename, parseArchive, toArchive } from "./archive.js";
import { EXAMPLES as EXAMPLE_LIST, exampleById } from "./examples.js";

const NAME_KEY = "sahut-name";
import {
  detectSupport,
  missingNotice,
  permissionMessage,
} from "./capabilities.js";
import { Recorder } from "./recorder.js";
import { playInOrder } from "./player.js";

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
  const timers = deps.timers ?? {
    setTimeout: win.setTimeout.bind(win),
    setInterval: win.setInterval.bind(win),
    clearInterval: win.clearInterval.bind(win),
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
    myName: "",
    deviceName: "",
    pendingImport: null,
    recording: null,
    clock: null,
    playing: false,
    playingKey: "",
    stageKey: "",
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
   */
  function setNotice(text) {
    state.notice = text;
    byId("notice").hidden = text === "";
    byId("notice-text").textContent = text;
  }

  function currentThread() {
    return state.threads.find((thread) => thread.id === state.openId) ?? null;
  }

  function showNameAsk() {
    byId("name-ask").hidden = false;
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
      .filter((thread) => (thread.myName ?? "") === previous)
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
      if (thread.archived === true) {
        // Archive left the page on 23 Dec 2026 (issue 12). A thread archived on
        // a device before that comes back into the list instead of sitting in a
        // state nothing can open any more. Its own timestamp is left alone, so
        // it keeps its place.
        const live = { ...thread, archived: false };
        await store.putThread(live);
        state.threads.push(model.withPeople(live, random));
      } else {
        const live = model.withPeople(thread, random);
        if (live !== thread) {
          // a thread stored before threads had people: give it the list it
          // should have had, so every thread reads the same way
          await store.putThread(live);
        }
        state.threads.push(live);
      }
    }
    state.turns =
      state.openId === null ? [] : await store.turnsFor(state.openId);
  }

  function route() {
    const example = /^#\/e\/(.+)$/.exec(win.location.hash);
    const thread = /^#\/t\/(.+)$/.exec(win.location.hash);
    state.example =
      example === null ? null : exampleById(decodeURIComponent(example[1]));
    state.openId = thread === null ? null : decodeURIComponent(thread[1]);
    if (state.example !== null) {
      state.view = "example";
    } else if (state.openId === null) {
      state.view = "threads";
    } else if (state.view !== "record") {
      state.view = "thread";
    }
    if (state.playing && state.playingKey !== routeKey()) {
      stopPlaying();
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
   * One row: the title, what is in the thread, and what you can do to it. The
   * whole row opens the thread, and View says so for anyone who would rather
   * have a button than a guess.
   * @param {any} thread
   * @param {any[]} turns
   * @returns {any}
   */
  function threadRow(thread, turns) {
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
    ]);
    return node("li", { className: "thread", dataset: { open: thread.id } }, [
      open,
      meta,
      actions,
    ]);
  }

  function renderThreads() {
    const live = state.threads;
    const list = byId("thread-list");
    list.replaceChildren();
    for (const thread of live) {
      list.append(threadRow(thread, state.counts.get(thread.id)));
    }
    byId("threads-empty").hidden = live.length > 0;
    const examplesList = byId("examples-list");
    examplesList.replaceChildren();
    for (const example of examples) {
      const open = node("button", {
        type: "button",
        className: "open",
        textContent: example.title,
      });
      open.dataset.action = "example";
      open.dataset.id = example.id;
      examplesList.append(
        node("li", { className: "thread example" }, [
          open,
          node("p", {
            className: "meta",
            textContent: `${example.note} Generated example.`,
          }),
        ]),
      );
    }
    byId("examples-wrap").hidden = live.length > 0 || examples.length === 0;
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
    // unless it has something to say.
    byId("examples-line").hidden =
      live.length === 0 || links.childElementCount === 0;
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
    if (state.view === "example") {
      return model.sideLabel(
        { myName: state.myName, theirName: state.example.theirName },
        turn.author,
      );
    }
    return model.speakerName(currentThread(), turn);
  }

  function currentTurns() {
    return state.view === "example" ? state.example.turns : state.turns;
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
        node("span", {
          className: "side",
          // A thread with more than two people names the speaker on the reply;
          // a thread of two is just the two sides.
          textContent: speakerOf(turn),
        }),
        node("span", {
          className: "len",
          textContent: model.clock(turn.durationMs),
        }),
        node("span", {
          className: "when",
          textContent:
            state.view === "example" ? "generated" : stamp(turn.createdAt),
        }),
      );
      list.append(node("li", {}, [row]));
    }
    byId("turns-empty").hidden = turns.length > 0;
  }

  function renderThread(thread) {
    byId("thread-title").textContent = thread.title;
    byId("thread-meta").textContent = threadMeta(thread, state.turns);
    byId("play").textContent = state.playing ? "Stop" : "Play bonfire";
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
    byId("thread-meta").textContent =
      `Example bonfire · ${example.turns.length} replies from ${people} people · generated, not a recording of anyone`;
    byId("play").textContent = state.playing ? "Stop" : "Play bonfire";
    renderTurns();
  }

  function render() {
    const thread = state.view === "thread" ? currentThread() : null;
    const example = state.view === "example" ? state.example : null;
    if (state.view === "thread" && thread === null) {
      state.view = "threads";
    }
    const inThread = state.view === "thread" || state.view === "example";
    byId("threads-view").hidden = state.view !== "threads";
    byId("thread-view").hidden = !inThread;
    byId("record").hidden = state.view === "example";
    byId("export").hidden = state.view === "example";
    byId("example-note").hidden = state.view !== "example";
    byId("record-view").hidden = state.view !== "record";
    byId("notice").hidden = state.notice === "";
    byId("notice-text").textContent = state.notice;
    if (state.view === "threads") {
      renderThreads();
    }
    if (thread !== null) {
      renderThread(thread);
    }
    if (example !== null) {
      renderExample(example);
    }
    if (inThread) {
      primeStage(currentTurns());
    }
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

  async function newThread() {
    const thread = model.createThread(now(), random, state.myName);
    await store.putThread(thread);
    await goToThread(thread.id);
  }

  /**
   * @param {string} threadId
   */
  async function exportThread(threadId) {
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
   * @param {string} text
   * @param {string} filename
   * @param {string} theirName the name given for the other side, when the file
   *   does not carry one
   */
  async function importText(text, filename, theirName) {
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
    const existing =
      state.threads.find((thread) => thread.id === incoming.thread.id) ?? null;
    // a file that names nobody asks for the other side's name; once it has one,
    // the file's own replies are that person's
    const fromFile = {
      ...incoming.thread,
      myName: theirName ?? incoming.thread.myName,
    };
    const merged = model.importInto({
      local: existing,
      incoming: { thread: fromFile, turns: incoming.turns },
      myName: existing === null ? state.myName : existing.myName,
      now: now(),
      random,
    });
    const thread = merged.thread;
    const localTurns = await store.turnsFor(thread.id);
    const stored = merged.turns.map((turn) => {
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
    const added = stored.filter(
      (turn) => !localTurns.some((local) => local.id === turn.id),
    );
    await store.putThread(thread);
    await store.putTurns(added);
    await refresh();
    await goToThread(thread.id);
    setNotice(
      `${filename}: ${added.length} ${added.length === 1 ? "reply" : "replies"} imported into "${thread.title}".`,
    );
  }

  /**
   * @param {any} turn
   * @returns {Promise<void>}
   */
  /**
   * Put one reply on the stage, paused.
   * @param {any} turn
   */
  function setStageSource(turn) {
    const stage = byId("stage");
    if (turn.src !== undefined) {
      stage.src = turn.src;
      return;
    }
    if (stage.dataset.turnId === turn.id && stage.dataset.url !== undefined) {
      return;
    }
    if (stage.dataset.url !== undefined) {
      win.URL.revokeObjectURL(stage.dataset.url);
    }
    stage.dataset.turnId = turn.id;
    stage.dataset.url = win.URL.createObjectURL(turn.blob);
    stage.src = stage.dataset.url;
  }

  /**
   * Show the first reply of what is open, before anyone presses play, so the
   * video has its size from the moment the thread opens and the page below it
   * does not move on the first play.
   * @param {any[]} turns
   */
  function primeStage(turns) {
    const stage = byId("stage");
    const first = model.orderTurns(turns)[0];
    const key = `${routeKey()}:${first === undefined ? "" : first.id}`;
    if (state.stageKey === key) {
      return;
    }
    state.stageKey = key;
    if (first === undefined) {
      if (stage.dataset.url !== undefined) {
        win.URL.revokeObjectURL(stage.dataset.url);
      }
      delete stage.dataset.url;
      delete stage.dataset.turnId;
      stage.removeAttribute("src");
      return;
    }
    setStageSource(first);
  }

  function playTurn(turn) {
    const stage = byId("stage");
    setStageSource(turn);
    return new Promise((resolve) => {
      const done = () => {
        stage.removeEventListener("ended", done);
        stage.removeEventListener("error", done);
        resolve();
      };
      stage.addEventListener("ended", done);
      stage.addEventListener("error", done);
      const started = stage.play();
      if (started !== undefined && typeof started.catch === "function") {
        started.catch(done);
      }
    });
  }

  /**
   * Stop playback, and clear the line that says how far it got. Every way of
   * stopping goes through here, including walking out of a thread, so the line
   * can never keep saying "Playing 1 of 6" over a different thread.
   */
  function stopPlaying() {
    state.playing = false;
    byId("stage").pause();
    byId("playing").textContent = "";
    byId("play").textContent = "Play bonfire";
  }

  async function togglePlay() {
    if (state.playing) {
      stopPlaying();
      render();
      return;
    }
    const turns = model.orderTurns(currentTurns());
    if (turns.length === 0) {
      setNotice("This bonfire has no replies in it yet. Record one first.");
      return;
    }
    state.playing = true;
    state.playingKey = routeKey();
    byId("play").textContent = "Stop";
    const played = await playInOrder(turns, {
      play: playTurn,
      wait: (ms) => new Promise((resolve) => timers.setTimeout(resolve, ms)),
      onTurn: (index) => {
        byId("playing").textContent = `Playing ${index + 1} of ${turns.length}`;
      },
      stopped: () => !state.playing,
    });
    // The line keeps its space when it has nothing to say, so the controls
    // below it do not jump when playback stops.
    stopPlaying();
    if (played === turns.length) {
      setNotice("");
    }
  }

  async function startRecording() {
    const thread = currentThread();
    if (thread === null) {
      return;
    }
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

  async function stopRecording() {
    const recorder = state.recording;
    if (recorder === null) {
      return;
    }
    timers.clearInterval(state.clock);
    state.recording = null;
    state.view = "thread";
    const result = await recorder.stop();
    byId("preview").srcObject = null;
    const turn = model.createTurn({
      threadId: state.openId,
      author: model.ME,
      mimeType: result.mimeType,
      durationMs: result.durationMs,
      sizeBytes: result.sizeBytes,
      now: now(),
      random,
    });
    await store.putTurns([{ ...turn, blob: result.blob }]);
    const thread = currentThread();
    if (thread !== null) {
      await store.putThread({ ...thread, updatedAt: now() });
    }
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
    state.view = "thread";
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
      playTurn(turn);
    }
  }

  async function onImportChange(event) {
    const file = event.target.files[0];
    if (file === undefined) {
      return;
    }
    const text = await readText(file);
    await importText(text, file.name);
    event.target.value = "";
  }

  function bind() {
    byId("new-thread").addEventListener("click", newThread);
    byId("import-button").addEventListener("click", () =>
      byId("import-file").click(),
    );
    byId("import-file").addEventListener("change", onImportChange);
    byId("thread-list").addEventListener("click", onThreadListClick);
    byId("examples-list").addEventListener("click", onThreadListClick);
    byId("back").addEventListener("click", () => goToThread(null));
    byId("record").addEventListener("click", startRecording);
    byId("stop").addEventListener("click", stopRecording);
    byId("cancel").addEventListener("click", cancelRecording);
    byId("play").addEventListener("click", togglePlay);
    byId("export").addEventListener("click", () => exportThread(state.openId));
    byId("turns").addEventListener("click", onTurnsClick);
    byId("my-name").addEventListener("change", () =>
      saveName(byId("my-name").value),
    );
    byId("name-ask-save").addEventListener("click", answerName);
    byId("name-ask-cancel").addEventListener("click", () => {
      hideNameAsk();
      setNotice("Import cancelled: the other side needs a name first.");
    });
    win.addEventListener("hashchange", () => {
      route();
      refresh();
    });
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
    route();
    await refresh();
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
    goToExample,
    startRecording,
    stopRecording,
    cancelRecording,
    togglePlay,
    playTurn,
  };
}
