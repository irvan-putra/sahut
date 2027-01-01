// Real-browser coverage for the sahut page.
//
// The Node tests run the page in jsdom with a fake database, a fake camera and
// a fake download. That is the right place for the logic and those tests stay.
// This measures what only a browser does: the camera path (getUserMedia, the
// permission decision, the MediaStream lifecycle and the device-gone path),
// the MediaRecorder and the real layout.
//
// The page is plain ES modules, so a script's URL is its source file: there is
// no bundle and no source map between the browser and the figure.
//
// Usage: node tools/browser-coverage.cjs [--out coverage-browser.json]
//        node tools/browser-coverage.cjs --pass <drive|refused|missing|unnamed> --out <file>
//        node tools/browser-coverage.cjs --merge <file> <file>... --out coverage-browser.json
// Chrome is launched with a fake camera device and a pre-granted permission, so
// the camera path runs for real without a device. The drive pass reads back the
// stream the page was given: it fails when the stream carries no video track, no
// audio track, a track that is not live, a track that reports no size, or a
// preview with no picture in it. That proves the fake delivers a picture of the
// right shape. It does not prove the picture is of anything - the frames are
// Chrome's own test pattern, and only a real device would say otherwise (there
// is an issue for that run; it is not part of this harness).
"use strict";

const http = require("node:http");
const os = require("node:os");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { execFileSync } = require("node:child_process");
const { collect } = require("./v8-coverage.cjs");

const ROOT = path.join(__dirname, "..");
const TYPES = {
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".html": "text/html",
  ".json": "application/json",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
};

function serve(root) {
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent(req.url.split("?")[0]);
    let file = path.join(root, url === "/" ? "index.html" : url);
    if (!file.startsWith(root)) {
      res.statusCode = 403;
      return res.end("no");
    }
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.statusCode = 404;
      return res.end("not found");
    }
    res.setHeader(
      "content-type",
      TYPES[path.extname(file)] || "application/octet-stream",
    );
    res.end(fs.readFileSync(file));
  });
  return new Promise((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve(server)),
  );
}

// The camera steps the page offers, driven from the page itself so the harness
// does not need to know the DOM: grant, record a moment, stop, and let the
// device disappear.
/**
 * Wait for the page to stop changing, instead of for a number of milliseconds.
 *
 * The app is a render loop, so what a step waits for after a click is the DOM going quiet. A
 * fixed sleep is a guess about how fast the machine is, and a guess that is right on a laptop is
 * wrong under load, which is how one run of a pass reports a different figure from the next.
 *
 * @param {(expression: string) => Promise<any>} value the pass's own evaluate helper
 * @param {number} quietMs how long the page has to be still
 * @returns {Promise<boolean>} true when it went quiet, false when it never did
 */
const waitForQuiet = (value, quietMs = 150) =>
  value(`new Promise((resolve) => {
    let last = Date.now();
    const observer = new MutationObserver(() => {
      last = Date.now();
    });
    observer.observe(document.documentElement, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true,
    });
    const started = Date.now();
    const tick = () => {
      if (Date.now() - last >= ${quietMs}) {
        observer.disconnect();
        resolve(true);
        return;
      }
      if (Date.now() - started > 8000) {
        observer.disconnect();
        resolve(false);
        return;
      }
      setTimeout(tick, 25);
    };
    tick();
  })`);

async function drive({ cdp, sessionId, sleep }) {
  const evaluate = (expression) =>
    cdp.send("Runtime.evaluate", { expression, awaitPromise: true }, sessionId);
  const value = (expression) =>
    cdp
      .send(
        "Runtime.evaluate",
        { expression, awaitPromise: true, returnByValue: true },
        sessionId,
      )
      .then((r) => r.result.value);
  const click = async (id) => {
    const ok = await value(`(() => {
      const el = document.getElementById(${JSON.stringify(id)});
      if (!el) return false;
      el.click();
      return true;
    })()`);
    if (!ok) throw new Error(`sahut coverage: the page has no #${id} to click`);
    return true;
  };
  const importFile = async (file) => {
    const { root } = await cdp.send("DOM.getDocument", {}, sessionId);
    const { nodeId } = await cdp.send(
      "DOM.querySelector",
      { nodeId: root.nodeId, selector: "#import-file" },
      sessionId,
    );
    if (!nodeId) throw new Error("sahut coverage: the page has no file input");
    await cdp.send(
      "DOM.setFileInputFiles",
      { files: [file], nodeId },
      sessionId,
    );
  };
  await sleep(1500);
  // A browser nobody has used yet: the clear control has to say there is nothing to remove, name
  // the name it would take with it, and Download a copy has to say there is nothing to copy rather
  // than write an empty file. That is the first visit, before any bonfire exists.
  await value("globalThis.__resetSeed(); true");
  await click("clear-open");
  await waitForQuiet(value);
  const emptyClearSaid = await value(
    `document.getElementById("clear-what").textContent`,
  );
  if (!emptyClearSaid.includes("0 bonfires, 0 replies and the name Anon"))
    throw new Error(
      `sahut coverage: on a browser with nothing in it the clear sheet said ${JSON.stringify(emptyClearSaid)}`,
    );
  // The two words the sheet asks for are picked at random, so the label has to carry a phrase of two
  // words from the list - the sentence a person reads and then types.
  const clearLabel = await value(
    `document.getElementById("clear-label").textContent.trim()`,
  );
  if (!/^Type \S+ \S+ to confirm$/.test(clearLabel))
    throw new Error(
      "sahut coverage: the clear sheet asked for " + JSON.stringify(clearLabel),
    );
  await click("clear-copy");
  await waitForQuiet(value);
  const nothingToCopy = await value(
    `document.getElementById("notice-text").textContent.trim()`,
  );
  if (!nothingToCopy.includes("nothing here to copy"))
    throw new Error(
      `sahut coverage: Download a copy on an empty browser said ${JSON.stringify(nothingToCopy)}`,
    );
  await click("clear-close");
  await waitForQuiet(value);
  await evaluate(`(() => {
    const buttons = [...document.querySelectorAll('button')];
    const byText = (text) => buttons.find((b) => b.textContent.trim().toLowerCase().includes(text));
    const start = byText('record') || byText('start');
    if (start) start.click();
    return true;
  })()`);
  await sleep(2500);
  await evaluate(`(() => {
    const buttons = [...document.querySelectorAll('button')];
    const stop = buttons.find((b) => b.textContent.trim().toLowerCase().includes('stop'));
    if (stop) stop.click();
    return true;
  })()`);
  await sleep(1500);

  // A link to an example that is not there any more: a stale share, and the page has to land on the
  // list rather than a blank screen.
  await evaluate(`(() => { location.hash = "#/e/nosuch"; return true; })()`);
  await waitForQuiet(value);
  const staleExample = await value(`({
    list: !document.getElementById("threads-view").hidden,
    blank: document.body.innerText.trim().length === 0,
  })`);
  if (!staleExample.list || staleExample.blank)
    throw new Error(
      "sahut coverage: an example id that does not exist landed on " +
        JSON.stringify(staleExample),
    );

  // A bonfire of our own, exported to a file and imported back: the thread model and the thread
  // file both run, which is what a person does when they pass one on.
  await click("new-thread");
  await waitForQuiet(value);
  // A bonfire with nothing in it yet: swapping sides has nothing to swap, and the page has to say
  // so in words rather than do nothing.
  await click("swap-sides");
  await waitForQuiet(value);
  const nothingToSwap = await value(
    `document.getElementById("notice-text").textContent.trim()`,
  );
  if (nothingToSwap.indexOf("no replies to swap") === -1)
    throw new Error(
      `sahut coverage: swapping sides on an empty bonfire said ${JSON.stringify(nothingToSwap)}`,
    );
  await evaluate(`(() => {
    const close = document.getElementById("notice-close");
    if (close && !document.getElementById("notice").hidden) close.click();
    return true;
  })()`);
  await evaluate(`(() => {
    const name = document.getElementById("my-name");
    if (!name) return false;
    name.value = "Irvan";
    name.dispatchEvent(new Event("input", { bubbles: true }));
    name.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  })()`);
  await sleep(500);

  // Back to the list with the bonfire still empty: a row for a bonfire nobody has replied in reads
  // "0 replies" and asks the model whose turn it is with nothing to go on.
  await click("own-threads");
  await waitForQuiet(value);
  const emptyRow = await value(`(() => {
    const row = document.querySelector("#thread-list [data-open]");
    if (!row) return "no row for the empty bonfire";
    return row.querySelector(".meta").textContent.trim();
  })()`);
  if (!emptyRow.includes("No replies yet"))
    throw new Error(
      `sahut coverage: an empty bonfire's row reads ${JSON.stringify(emptyRow)}`,
    );
  await evaluate(`(() => {
    const row = document.querySelector("#thread-list [data-open]");
    row.querySelector("button.open").click();
    return true;
  })()`);
  await sleep(800);

  // Export with no replies in it first: the page refuses and says why, which is the guard a person
  // sees when they press Export on an empty bonfire.
  await click("export");
  await waitForQuiet(value);
  const refusedEmpty = await value(
    `document.getElementById("notice-text").textContent.trim()`,
  );
  if (!refusedEmpty.includes("no replies"))
    throw new Error(
      `sahut coverage: Export on an empty bonfire said ${JSON.stringify(refusedEmpty)}`,
    );

  // A reply in it, then the file it writes: the thread model, the archive writer and the download.
  let ready = false;
  for (let attempt = 0; attempt < 20 && !ready; attempt += 1) {
    ready = await value(`(() => {
      const b = document.getElementById("record");
      return !!b && !b.disabled;
    })()`);
    if (!ready) await sleep(250);
  }
  if (!ready)
    throw new Error("sahut coverage: the Record button never became clickable");
  await click("record");
  await sleep(2500);
  await click("stop");
  await sleep(1500);
  const replies = await value(
    `document.querySelectorAll("[data-turn]").length`,
  );
  if (!replies)
    throw new Error(
      "sahut coverage: the reply did not land in the new bonfire",
    );

  const downloads = fs.mkdtempSync(path.join(os.tmpdir(), "sahut-downloads-"));
  await cdp.send("Browser.setDownloadBehavior", {
    behavior: "allow",
    downloadPath: downloads,
    eventsEnabled: true,
  });
  await click("export");
  let exported = null;
  for (let attempt = 0; attempt < 40 && !exported; attempt += 1) {
    const written = fs
      .readdirSync(downloads)
      .filter((name) => !name.endsWith(".crdownload"));
    if (written.length) exported = path.join(downloads, written[0]);
    else await sleep(250);
  }
  if (!exported)
    throw new Error(
      `sahut coverage: Export wrote no file (the download directory holds ${JSON.stringify(
        fs.readdirSync(downloads),
      )})`,
    );
  const exportedText = fs.readFileSync(exported, "utf8");
  let exportedJson = null;
  try {
    exportedJson = JSON.parse(exportedText);
  } catch {
    throw new Error(
      `sahut coverage: Export wrote something that is not JSON: ${exportedText.slice(0, 80)}`,
    );
  }
  if (exportedJson.format !== "sahut-thread")
    throw new Error(
      `sahut coverage: Export wrote format ${JSON.stringify(exportedJson.format)}`,
    );

  // A file that is not a bonfire: the page has to say why rather than throw.
  const garbage = path.join(downloads, "not-a-bonfire.json");
  fs.writeFileSync(garbage, JSON.stringify({ hello: "this is not a thread" }));
  await importFile(garbage);
  await sleep(800);
  const refused = await value(
    `document.getElementById("notice-text").textContent.trim()`,
  );
  if (!refused)
    throw new Error(
      "sahut coverage: importing a file that is not a bonfire said nothing",
    );

  // A copy file whose item is not a bonfire: the page names the file and says what is wrong with it.
  const badCopy = path.join(downloads, "bad-copy.json");
  fs.writeFileSync(
    badCopy,
    JSON.stringify({ format: "sahut-copy", threads: [{ format: "nope" }] }),
  );
  await importFile(badCopy);
  await sleep(900);
  const badCopySaid = await value(
    `document.getElementById("notice-text").textContent.trim()`,
  );
  if (
    badCopySaid.indexOf("bad-copy.json") === -1 ||
    badCopySaid.indexOf("not a sahut bonfire") === -1
  )
    throw new Error(
      `sahut coverage: importing a copy file with a bad item said ${JSON.stringify(badCopySaid)}`,
    );

  // The file it exported, back in: the archive reader and the merge both run.
  await importFile(exported);
  await sleep(1200);
  const imported = await value(
    `document.getElementById("notice-text").textContent.trim()`,
  );
  if (!imported)
    throw new Error("sahut coverage: importing its own file said nothing");

  // Files broken in each way the reader has a message for. A file a person passes on can be old, cut
  // short, or not a bonfire at all, and each one has to come back as a sentence rather than a throw.
  const importText = async (name, text) => {
    const file = path.join(downloads, name);
    fs.writeFileSync(file, text);
    await evaluate(`(() => {
      const close = document.getElementById("notice-close");
      if (close && !document.getElementById("notice").hidden) close.click();
      return true;
    })()`);
    await sleep(200);
    await importFile(file);
    await sleep(700);
    return value(`document.getElementById("notice-text").textContent.trim()`);
  };
  // The base file has to pass every check before the one being tested: a thread with no title is
  // rejected as "no bonfire in it" and the reply checks never run.
  const threadFile = (extra) =>
    JSON.stringify({
      format: "sahut-thread",
      version: 3,
      thread: { id: "t-1", title: "A file", createdAt: 1 },
      turns: [],
      ...extra,
    });
  const broken = [
    ["not-json", "{ this is not json"],
    [
      "wrong-format",
      JSON.stringify({
        format: "not-sahut",
        version: 3,
        thread: {},
        turns: [],
      }),
    ],
    [
      "bad-version",
      JSON.stringify({
        format: "sahut-thread",
        version: 0,
        thread: {},
        turns: [],
      }),
    ],
    [
      "newer-version",
      JSON.stringify({
        format: "sahut-thread",
        version: 99,
        thread: {},
        turns: [],
      }),
    ],
    [
      "no-thread",
      JSON.stringify({ format: "sahut-thread", version: 3, turns: [] }),
    ],
    ["turns-not-a-list", threadFile({ turns: "nope" })],
    [
      "turn-no-author",
      threadFile({ turns: [{ mimeType: "video/webm", data: "AAAA" }] }),
    ],
    ["turn-no-mime", threadFile({ turns: [{ author: "me", data: "AAAA" }] })],
    [
      "turn-no-data",
      threadFile({ turns: [{ author: "me", mimeType: "video/webm" }] }),
    ],
    [
      "turn-bad-base64",
      threadFile({
        turns: [{ author: "me", mimeType: "video/webm", data: "!!!!" }],
      }),
    ],
    [
      "turn-empty-bytes",
      threadFile({
        turns: [{ author: "me", mimeType: "video/webm", data: "" }],
      }),
    ],
    [
      "people-not-objects",
      threadFile({ thread: { id: "t-1", people: [null, 7] } }),
    ],
    ["people-empty", threadFile({ thread: { id: "t-1", people: [] } })],
    ["turn-null", threadFile({ turns: [null] })],
    [
      "turn-no-id",
      threadFile({
        turns: [{ author: "me", mimeType: "video/webm", data: "AAAA" }],
      }),
    ],
    [
      "person-no-id",
      threadFile({
        thread: { id: "t-1", people: [{ name: "Ada" }] },
        turns: [
          {
            author: "them",
            mimeType: "video/webm",
            data: "AAAA",
            personId: "pp-1",
          },
        ],
      }),
    ],
  ];
  for (const [name, text] of broken) {
    const said = await importText(`${name}.json`, text);
    if (!said)
      throw new Error(`sahut coverage: importing ${name} said nothing`);
  }

  // The same file as the other side would send it back: every reply flipped, a name for them, and
  // the same thread id so it merges into the one on screen. Then a file for a bonfire that is not
  // here at all, which the list has to grow by.
  const threadsBefore = await value(
    `document.querySelectorAll("#thread-list [data-open]").length`,
  );
  const fromThem = JSON.parse(exportedText);
  // A file that names its people the way a group bonfire does: their name on the thread, a person
  // for each of their replies.
  fromThem.thread = {
    ...fromThem.thread,
    theirName: "Ada",
    title: "A bonfire from Ada",
    people: [{ id: "pp-ada", name: "Ada" }],
  };
  fromThem.turns = (fromThem.turns || []).map((turn) => ({
    ...turn,
    author: turn.author === "me" ? "them" : "me",
    personId: turn.author === "me" ? "pp-ada" : undefined,
  }));
  const saidThem = await importText("from-them.json", JSON.stringify(fromThem));
  if (!saidThem)
    throw new Error(
      "sahut coverage: importing the other side's file said nothing",
    );

  const other = JSON.parse(exportedText);
  other.thread = { ...other.thread, id: "t-other", title: "Another bonfire" };
  const saidOther = await importText(
    "other-thread.json",
    JSON.stringify(other),
  );
  if (!saidOther)
    throw new Error("sahut coverage: importing a second bonfire said nothing");
  const threadsAfter = await value(
    `document.querySelectorAll("#thread-list [data-open]").length`,
  );
  if (!(threadsAfter > threadsBefore))
    throw new Error(
      `sahut coverage: importing a second bonfire left the list at ${threadsAfter} from ${threadsBefore}`,
    );

  // An example forked by recording into it: an example is never written into, so the reply makes a
  // bonfire of its own, which is the path that gives a thread its people.
  await evaluate(`(() => {
    const link = document.querySelector("#examples-links a, #examples-links button");
    if (!link) return false;
    link.click();
    return true;
  })()`);
  await sleep(900);
  const onExample = await value(
    `!document.getElementById("thread-view").hidden`,
  );
  if (!onExample) throw new Error("sahut coverage: an example did not open");
  let canRecord = false;
  for (let attempt = 0; attempt < 20 && !canRecord; attempt += 1) {
    canRecord = await value(`(() => {
      const b = document.getElementById("record");
      return !!b && !b.disabled;
    })()`);
    if (!canRecord) await sleep(250);
  }
  if (!canRecord)
    throw new Error(
      "sahut coverage: Record never became clickable on an example",
    );
  // Exporting an example: there is nothing of yours in it yet, and the page says how to make it
  // yours rather than writing an empty file.
  await click("export");
  await waitForQuiet(value);
  const exampleExport = await value(
    `document.getElementById("notice-text").textContent.trim()`,
  );
  if (!exampleExport.includes("becomes your own fire"))
    throw new Error(
      `sahut coverage: exporting an example said ${JSON.stringify(exampleExport)}`,
    );
  await click("record");
  await sleep(2200);
  // The fake device is Chrome's, so what the page holds is a real MediaStream
  // from a real getUserMedia - and every check below would pass today on a
  // stream with nothing in it. Ask it what it carries while it is live.
  await checkCameraStream(value);
  await click("stop");
  await sleep(1500);
  const clip = await value(`(async () => {
    const urls = [...document.querySelectorAll("video[data-url]")].map(
      (element) => element.dataset.url,
    );
    if (urls.length === 0) return { clips: 0, bytes: 0, type: "" };
    const response = await fetch(urls[urls.length - 1]);
    const blob = await response.blob();
    return { clips: urls.length, bytes: blob.size, type: blob.type };
  })()`);
  if (!(clip.clips > 0))
    throw new Error(
      "sahut coverage: the reply the pass recorded left no clip on the page",
    );
  if (!(clip.bytes > 0))
    throw new Error(
      `sahut coverage: the recorded clip is empty (${clip.bytes} bytes, type ${JSON.stringify(clip.type)})`,
    );
  const forked = await value(
    `document.querySelectorAll("#thread-list [data-open]").length`,
  );
  if (!(forked > threadsAfter))
    throw new Error(
      `sahut coverage: recording into an example left the list at ${forked}`,
    );

  // A second reply in the same bonfire, so there is a gap between two replies to stop inside.
  await sleep(500);
  let again = false;
  for (let attempt = 0; attempt < 20 && !again; attempt += 1) {
    again = await value(`(() => {
      const b = document.getElementById("record");
      return !!b && !b.disabled && document.getElementById("thread-view").hidden === false;
    })()`);
    if (!again) await sleep(250);
  }
  if (!again)
    throw new Error(
      "sahut coverage: the forked bonfire is not open to record into",
    );
  await click("record");
  await sleep(2000);
  await click("stop");
  await sleep(1200);
  const repliesNow = await value(
    `document.querySelectorAll("[data-turn]").length`,
  );
  if (repliesNow < 2)
    throw new Error(
      `sahut coverage: the bonfire has ${repliesNow} replies, so a stop has no gap to land in`,
    );

  // Swap sides, declined: the page asks, the answer is no, and nothing changes.
  const declineClick = click("swap-sides").catch(() => null);
  let declined = false;
  for (let attempt = 0; attempt < 40 && !declined; attempt += 1) {
    const seen = cdp.events.find(
      (event) => event.method === "Page.javascriptDialogOpening",
    );
    if (seen) {
      cdp.events.splice(cdp.events.indexOf(seen), 1);
      await cdp.send(
        "Page.handleJavaScriptDialog",
        { accept: false },
        sessionId,
      );
      declined = true;
    } else {
      await sleep(100);
    }
  }
  if (!declined)
    throw new Error("sahut coverage: Swap sides asked nothing the second time");
  await declineClick;
  await sleep(600);

  // Who else is here?: one more person in this bonfire, and the page says so.
  const personSaid = await value(`(() => {
    const field = document.getElementById("person-name");
    if (!field) return "no person field";
    field.value = "Ada";
    field.dispatchEvent(new Event("input", { bubbles: true }));
    const add = document.getElementById("add-person");
    if (!add) return "no add control";
    add.click();
    return "clicked";
  })()`);
  if (personSaid !== "clicked")
    throw new Error(`sahut coverage: adding a person found ${personSaid}`);
  await sleep(900);
  const addedSaid = await value(
    `document.getElementById("notice-text").textContent.trim()`,
  );
  if (!addedSaid.includes("Ada"))
    throw new Error(
      `sahut coverage: adding a person said ${JSON.stringify(addedSaid)}`,
    );

  // Swap sides asks first, so the dialog is answered the way a person would: yes. The click cannot
  // be awaited while the dialog is open - the page is waiting on the answer - so it runs beside the
  // answer and is collected after.
  const swapClick = click("swap-sides").catch(() => null);
  let asked = false;
  for (let attempt = 0; attempt < 40 && !asked; attempt += 1) {
    const seen = cdp.events.find(
      (event) => event.method === "Page.javascriptDialogOpening",
    );
    if (seen) {
      await cdp.send(
        "Page.handleJavaScriptDialog",
        { accept: true },
        sessionId,
      );
      asked = true;
    } else {
      await sleep(100);
    }
  }
  if (!asked)
    throw new Error(
      "sahut coverage: Swap sides asked nothing before changing who said what",
    );
  await swapClick;
  await sleep(900);
  const swapSaid = await value(
    `document.getElementById("notice-text").textContent.trim()`,
  );
  if (!swapSaid.includes("swapped"))
    throw new Error(
      `sahut coverage: swapping sides said ${JSON.stringify(swapSaid)}`,
    );

  // Play it and stop it part-way: the player's stopped() guard is the only way back out of a fire
  // that is already playing, and it is only reached when a second reply follows the first.
  const playingBefore = await value(
    `document.getElementById("playing").textContent.trim()`,
  );
  await click("play");
  await waitForQuiet(value);
  const playingNow = await value(
    `document.getElementById("playing").textContent.trim()`,
  );
  if (!playingNow || playingNow === playingBefore)
    throw new Error("sahut coverage: pressing Play did not start the fire");
  // Stop inside a reply, which is what a person does. It settles the reply in flight (issue 19), so
  // the player comes round to its next turn and finds it was stopped.
  await click("play");
  await sleep(1200);
  const stoppedLine = await value(
    `document.getElementById("playing").textContent.trim()`,
  );
  if (stoppedLine !== "")
    throw new Error("sahut coverage: Stop left the fire still playing");

  // And a fire played to its end, which is the player's other way out: it returns how many replies
  // it played and the page clears the line it was writing on.
  await click("play");
  let finished = false;
  for (let attempt = 0; attempt < 120 && !finished; attempt += 1) {
    finished = await value(
      `document.getElementById("playing").textContent.trim() === ""`,
    );
    if (!finished) await sleep(250);
  }
  if (!finished)
    throw new Error("sahut coverage: the fire never played to its end");

  // A reply picked out of the list, and a face picked out of the strip: both bring that reply into
  // focus and start the fire from it rather than from the top, which is what a person does when they
  // want to hear one answer again.
  await click("replies");
  await waitForQuiet(value);
  // A tap on the sheet itself, not on a reply: nothing happens, and the sheet stays open. Both click
  // handlers start by looking for the thing that was tapped, and this is the arm where there is none.
  await value(`(() => {
    const turns = document.getElementById("turns");
    if (!turns) return 'no turns list';
    turns.click();
    return 'clicked';
  })()`);
  await sleep(400);
  const sheetStillUp = await value(
    `!document.getElementById("replies-sheet").hidden`,
  );
  if (!sheetStillUp)
    throw new Error(
      "sahut coverage: a tap on the turns list itself closed the sheet",
    );
  const stripTap = await value(`(() => {
    const strip = document.getElementById("strip");
    if (!strip) return 'no strip';
    strip.click();
    return 'clicked';
  })()`);
  if (stripTap !== "clicked") throw new Error("sahut coverage: " + stripTap);
  const sheetUp = await value(
    `!document.getElementById("replies-sheet").hidden`,
  );
  if (!sheetUp)
    throw new Error("sahut coverage: the replies sheet did not open");
  const picked = await value(`(() => {
    const row = document.querySelector('#replies-sheet [data-turn]');
    if (!row) return 'no reply to pick';
    row.click();
    return 'clicked';
  })()`);
  if (picked !== "clicked") throw new Error(`sahut coverage: ${picked}`);
  await sleep(900);
  const sheetDown = await value(
    `document.getElementById("replies-sheet").hidden`,
  );
  if (!sheetDown)
    throw new Error(
      "sahut coverage: picking a reply left the replies sheet open",
    );
  const pickedLine = await value(
    `document.getElementById("playing").textContent.trim()`,
  );
  if (!pickedLine)
    throw new Error(
      "sahut coverage: picking a reply did not start the fire from it",
    );
  // While the fire is already playing, picking a face stops it first and starts again from that
  // reply rather than layering a second playback on the first. The play control is a toggle, so a
  // blind click here is a race with the clip the reply pick just started: if it is still playing,
  // the click stops it and the wait below never sees a fire. Read the state first and click only
  // when nothing is playing.
  let facePlaying = await value(
    `document.getElementById("playing").textContent.trim() !== ""`,
  );
  if (!facePlaying) await click("play");
  // The fire has to be playing when the face is picked, or focusTurn's "stop what is playing first"
  // arm never runs: the clips are short, so this waits for the playing line rather than sleeping.
  for (let attempt = 0; attempt < 20 && !facePlaying; attempt += 1) {
    facePlaying = await value(
      `document.getElementById("playing").textContent.trim() !== ""`,
    );
    if (!facePlaying) await sleep(50);
  }
  if (!facePlaying)
    throw new Error(
      "sahut coverage: the fire never started, so a face could not be picked mid-play",
    );
  const facePicked = await value(`(() => {
    const face = document.querySelector('#strip [data-focus]');
    if (!face) return 'no face in the strip';
    face.click();
    return 'clicked';
  })()`);
  if (facePicked !== "clicked")
    throw new Error(`sahut coverage: ${facePicked}`);
  await sleep(900);
  const faceLine = await value(
    `document.getElementById("playing").textContent.trim()`,
  );
  if (!faceLine)
    throw new Error(
      "sahut coverage: picking a face in the strip did not start the fire from it",
    );
  await click("play");
  await waitForQuiet(value);

  // Exporting a bonfire that carries names and people: the file has to say who is in it, which is
  // what the other side needs to read the replies back.
  const peopleExport = path.join(downloads, "with-people.json");
  const beforePeople = fs.readdirSync(downloads).length;
  await click("export");
  let peopleFile = null;
  for (let attempt = 0; attempt < 40 && !peopleFile; attempt += 1) {
    const written = fs
      .readdirSync(downloads)
      .filter(
        (name) =>
          !name.endsWith(".crdownload") &&
          path.join(downloads, name) !== peopleExport,
      );
    if (written.length > beforePeople - 1 && written.length > 0) {
      const newest = written
        .map((name) => path.join(downloads, name))
        .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
      if (fs.statSync(newest).size > 0) peopleFile = newest;
    }
    if (!peopleFile) await sleep(250);
  }
  if (!peopleFile)
    throw new Error(
      "sahut coverage: exporting a bonfire with people wrote no file",
    );
  const peopleJson = JSON.parse(fs.readFileSync(peopleFile, "utf8"));
  const peopleOut = peopleJson.thread && peopleJson.thread.people;
  if (!Array.isArray(peopleOut) || peopleOut.length === 0)
    throw new Error(
      `sahut coverage: the exported file carries ${JSON.stringify(peopleOut)} for its people`,
    );

  // The list is a sheet over the fire: closing it puts you back on the bonfire you came from, and
  // doing that while the fire is playing stops it, because the stage is no longer showing it.
  await click("play");
  await waitForQuiet(value);
  await click("own-threads");
  await waitForQuiet(value);
  await click("list-close");
  await waitForQuiet(value);
  const backOnFire = await value(
    `document.getElementById("thread-view").hidden`,
  );
  if (backOnFire)
    throw new Error(
      "sahut coverage: closing the list did not put the bonfire back on screen",
    );
  const playingAfterBack = await value(
    `document.getElementById("playing").textContent.trim()`,
  );
  if (playingAfterBack !== "")
    throw new Error(
      `sahut coverage: the fire was still playing after the list closed over it: ${JSON.stringify(playingAfterBack)}`,
    );

  // Back to the list, where a row can be renamed, archived and restored.
  await click("own-threads");
  await waitForQuiet(value);
  // A name field left empty adds nobody, and Escape leaves the title as it was: both are things a
  // person does without meaning anything by it.
  const emptyAdd = await value(`(() => {
    const field = document.getElementById("person-name");
    field.value = "   ";
    const add = document.getElementById("add-person");
    add.click();
    return document.getElementById("notice-text").textContent.trim();
  })()`);
  if (emptyAdd.includes("is in this bonfire"))
    throw new Error("sahut coverage: an empty name added a person");

  const escapeSaid = await value(`(() => {
    const row = document.querySelector("#thread-list [data-open]");
    const rename = [...row.querySelectorAll("[data-action]")].find(
      (button) => button.dataset.action === "rename"
    );
    rename.click();
    const field = document.querySelector("#thread-list input.rename");
    if (!field) return "no rename field";
    const before = field.value;
    field.value = "A title nobody asked for";
    field.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    return before;
  })()`);
  await sleep(800);
  const titleAfterEscape = await value(
    `document.querySelector("#thread-list button.open").textContent.trim()`,
  );
  if (titleAfterEscape === "A title nobody asked for")
    throw new Error(
      "sahut coverage: Escape kept a title it should have thrown away",
    );

  const renameSaid = await value(`(() => {
    const row = document.querySelector("#thread-list [data-open]");
    if (!row) return "no row";
    const rename = [...row.querySelectorAll("[data-action]")].find(
      (button) => button.dataset.action === "rename"
    );
    if (!rename) return "no rename control";
    rename.click();
    const field = document.querySelector("#thread-list input.rename");
    if (!field) return "no rename field";
    field.value = "Renamed bonfire";
    field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    return "renamed";
  })()`);
  if (renameSaid !== "renamed")
    throw new Error(`sahut coverage: renaming found ${renameSaid}`);
  await sleep(1000);
  const titleNow = await value(
    `document.querySelector("#thread-list button.open").textContent.trim()`,
  );
  if (titleNow !== "Renamed bonfire")
    throw new Error(
      `sahut coverage: after renaming the first row reads ${JSON.stringify(titleNow)}`,
    );

  // Renaming to the title it already has changes nothing and says nothing.
  const sameName = await value(`(() => {
    const row = document.querySelector("#thread-list [data-open]");
    const rename = [...row.querySelectorAll("[data-action]")].find(
      (button) => button.dataset.action === "rename"
    );
    rename.click();
    const field = document.querySelector("#thread-list input.rename");
    if (!field) return "no rename field";
    field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    return "kept";
  })()`);
  if (sameName !== "kept")
    throw new Error(
      `sahut coverage: renaming to the same title found ${sameName}`,
    );
  await sleep(800);

  const archiveSaid = await value(`(() => {
    const row = document.querySelector("#thread-list [data-open]");
    const archive = [...row.querySelectorAll("[data-action]")].find(
      (button) => button.dataset.action === "archive"
    );
    if (!archive) return "no archive control";
    archive.click();
    return "archived";
  })()`);
  if (archiveSaid !== "archived")
    throw new Error(`sahut coverage: archiving found ${archiveSaid}`);
  await sleep(1000);
  const headings = await value(
    `[...document.querySelectorAll("#thread-list .thread-heading")].map((node) => node.textContent.trim()).join(",")`,
  );
  if (!headings.includes("Archived"))
    throw new Error(
      `sahut coverage: after archiving the list headings read ${JSON.stringify(headings)}`,
    );

  const restoreSaid = await value(`(() => {
    const heading = document.querySelector("#thread-list .thread-heading");
    const row = heading && heading.nextElementSibling;
    const restore = row && [...row.querySelectorAll("[data-action]")].find(
      (button) => button.dataset.action === "restore"
    );
    if (!restore) return "no restore control";
    restore.click();
    return "restored";
  })()`);
  if (restoreSaid !== "restored")
    throw new Error(`sahut coverage: restoring found ${restoreSaid}`);
  await sleep(1000);
  const headingsAfter = await value(
    `document.querySelectorAll("#thread-list .thread-heading").length`,
  );
  if (headingsAfter !== 0)
    throw new Error(
      `sahut coverage: after restoring, ${headingsAfter} archived headings remain`,
    );

  // A file that names nobody: the page has to ask whose replies these are before it files them
  // under a name it invented.
  const namelessFile = path.join(downloads, "nameless.json");
  fs.writeFileSync(
    namelessFile,
    threadFile({
      thread: { id: "t-nameless", title: "A file with no names", createdAt: 5 },
      turns: [{ author: "them", mimeType: "video/webm", data: "AAAA" }],
    }),
  );
  await importFile(namelessFile);
  await sleep(1000);
  const askedName = await value(`!document.getElementById("name-ask").hidden`);
  if (!askedName)
    throw new Error(
      "sahut coverage: a file that names nobody did not ask whose replies they are",
    );
  // Saving the name sheet with nothing typed: a label nobody chose is worse than asking, so the
  // import waits and the page says why.
  await evaluate(`(() => {
    const input = document.getElementById("name-ask-input");
    input.value = "";
    document.getElementById("name-ask-save").click();
    return true;
  })()`);
  await sleep(400);
  const namedNothing = await value(
    `document.getElementById("notice-text").textContent.trim()`,
  );
  if (namedNothing.indexOf("needs a name") === -1)
    throw new Error(
      `sahut coverage: saving the name sheet with nothing said ${JSON.stringify(namedNothing)}`,
    );
  await evaluate(`(() => {
    const input = document.getElementById("name-ask-input");
    input.value = "Ada";
    document.getElementById("name-ask-save").click();
    return true;
  })()`);
  await sleep(1200);
  const nameSheetClosed = await value(
    `document.getElementById("name-ask").hidden`,
  );
  if (!nameSheetClosed)
    throw new Error("sahut coverage: the name sheet stayed open after saving");

  // Clearing asks for a copy first, which writes every bonfire into one file.
  await evaluate(`(() => {
    const close = document.getElementById("notice-close");
    if (close && !document.getElementById("notice").hidden) close.click();
    return true;
  })()`);
  await value("globalThis.__resetSeed(); true");
  await click("clear-open");
  await waitForQuiet(value);
  const beforeCopy = fs.readdirSync(downloads).length;
  await click("clear-copy");
  let copied = false;
  for (let attempt = 0; attempt < 40 && !copied; attempt += 1) {
    if (
      fs.readdirSync(downloads).filter((n) => !n.endsWith(".crdownload"))
        .length > beforeCopy
    )
      copied = true;
    else await sleep(250);
  }
  if (!copied) throw new Error("sahut coverage: Download a copy wrote no file");
  await click("clear-close");
  await waitForQuiet(value);

  // What the page says when the browser lacks a piece, and when the camera will not open. These are
  // the pure functions in app/capabilities.js, imported from the page's own URL so the module that
  // runs is the one the page ships, and called with the flags detectSupport reports on a browser
  // that has none of the three, and with each error name a camera can fail with.
  const said = await value(`(async () => {
    const caps = await import("./app/capabilities.js");
    return {
      none: caps.missingNotice({ getUserMedia: false, mediaRecorder: false, indexedDb: false }),
      all: caps.missingNotice({ getUserMedia: true, mediaRecorder: true, indexedDb: true }),
      notFound: caps.permissionMessage({ name: "NotFoundError" }),
      over: caps.permissionMessage({ name: "OverconstrainedError" }),
      unreadable: caps.permissionMessage({ name: "NotReadableError" }),
      other: caps.permissionMessage({ name: "SomethingElse" }),
      blank: caps.permissionMessage({}),
      detected: caps.detectSupport({ navigator: {}, indexedDB: null }),
    };
  })()`);
  if (!said || !Array.isArray(said.none))
    throw new Error(
      `sahut coverage: app/capabilities.js did not answer: ${JSON.stringify(said)}`,
    );
  if (said.none.length !== 3)
    throw new Error(
      `sahut coverage: a browser with no camera, no recorder and no database is told ${said.none.length} thing(s), not 3`,
    );
  if (!said.none[0].includes("mediaDevices.getUserMedia is missing"))
    throw new Error(
      `sahut coverage: the missing-camera sentence reads ${JSON.stringify(said.none[0])}`,
    );
  if (!said.none[1].includes("MediaRecorder is missing"))
    throw new Error(
      `sahut coverage: the missing-recorder sentence reads ${JSON.stringify(said.none[1])}`,
    );
  if (!said.none[2].includes("IndexedDB"))
    throw new Error(
      `sahut coverage: the missing-database sentence reads ${JSON.stringify(said.none[2])}`,
    );
  if (said.all.length !== 0)
    throw new Error(
      `sahut coverage: a browser with all three is still told ${JSON.stringify(said.all)}`,
    );
  if (!said.notFound.startsWith("No camera or microphone was found"))
    throw new Error(
      `sahut coverage: a NotFoundError reads ${JSON.stringify(said.notFound)}`,
    );
  if (said.over !== said.notFound)
    throw new Error(
      `sahut coverage: an OverconstrainedError and a NotFoundError say different things`,
    );
  if (!said.unreadable.startsWith("The camera or microphone is already in use"))
    throw new Error(
      `sahut coverage: a NotReadableError reads ${JSON.stringify(said.unreadable)}`,
    );
  if (!said.other.includes("(SomethingElse)"))
    throw new Error(
      `sahut coverage: an unknown error name reads ${JSON.stringify(said.other)}`,
    );
  if (said.blank.includes("("))
    throw new Error(
      `sahut coverage: an error with no name still names one: ${JSON.stringify(said.blank)}`,
    );
  if (
    said.detected.getUserMedia !== false ||
    said.detected.mediaRecorder !== false ||
    said.detected.indexedDb !== false ||
    said.detected.mimeType !== ""
  )
    throw new Error(
      `sahut coverage: detectSupport on an empty browser reports ${JSON.stringify(said.detected)}`,
    );

  // The player with none of its optional callbacks: a caller that supplies only play and wait gets
  // the default beat, no turn callback and never stopped, and the defaults are the page's own code.
  const played = await value(`(async () => {
    const player = await import("./app/player.js");
    const waited = [];
    const count = await player.playInOrder([{ id: 1 }, { id: 2 }], {
      play: async () => {},
      wait: async (ms) => { waited.push(ms); },
    });
    return { count, waited };
  })()`);
  if (!played || played.count !== 2)
    throw new Error(
      `sahut coverage: the player with default callbacks played ${JSON.stringify(played)}`,
    );
  if (played.waited.length !== 1 || played.waited[0] !== 600)
    throw new Error(
      `sahut coverage: the default beat between replies was ${JSON.stringify(played.waited)}`,
    );

  // The stage in a box too small for its tiles: the strip has to stop at its shortest rather than
  // shrink to nothing, and then shrink a pixel at a time until the row fits. Both are the page's own
  // arithmetic in app/stage.js, called with the box a narrow phone gives it.
  const staged = await value(`(async () => {
    const stage = await import("./app/stage.js");
    const narrow = stage.layoutStage({ width: 120, height: 200, ratios: [1, 1, 1], focused: 0 });
    const roomy = stage.layoutStage({ width: 900, height: 600, ratios: [1, 1], focused: 0 });
    const between = stage.layoutStage({ width: 216, height: 400, ratios: [1, 1, 1], focused: 0 });
    return { narrow, roomy, between, floor: stage.STRIP_FLOOR, min: stage.STRIP_MIN, tap: stage.TAP_MIN };
  })()`);
  if (!staged || !staged.narrow)
    throw new Error(
      `sahut coverage: app/stage.js did not answer: ${JSON.stringify(staged)}`,
    );
  if (staged.narrow.strip < staged.floor)
    throw new Error(
      `sahut coverage: a narrow box gives a strip of ${staged.narrow.strip}, below the floor`,
    );
  if (staged.narrow.strip > staged.min)
    throw new Error(
      `sahut coverage: a narrow box gives a strip of ${staged.narrow.strip}, above the minimum`,
    );
  if (!staged.narrow.tiles.every((tile) => tile.width >= staged.tap))
    throw new Error(
      `sahut coverage: a tile in the narrow box is narrower than a tap: ${JSON.stringify(staged.narrow.tiles)}`,
    );
  if (staged.roomy.strip < staged.min || staged.roomy.strip > 140)
    throw new Error(
      `sahut coverage: a roomy box gives a strip of ${staged.roomy.strip}, outside its limits`,
    );
  // A box that asks for something between the two limits: the value is used as it came out, not
  // pushed to either end.
  // 216 wide, two tiles beside the focus, one 8px gap: (216 - 8) / 2 = 104, which is between the
  // minimum and the cap and has to come back as it is.
  if (staged.between.strip !== 104)
    throw new Error(
      `sahut coverage: a box asking for a strip between the limits got ${staged.between.strip}, not 104`,
    );

  // The recorder's own state, driven with a fake camera and a fake recorder class - the shape the
  // module is written for, since both are passed in. What is checked is the page's own decisions:
  // which constructor arguments a recording type gets, which type a finished recording is labelled
  // with, and whether cancel() stops a recorder that is running and leaves one that is not.
  const recorded = await value(`(async () => {
    const mod = await import("./app/recorder.js");
    const make = (options) => {
      const track = { stops: 0, stop() { this.stops += 1; } };
      const stream = { id: "stream", getTracks: () => [track] };
      const seen = { constructions: [], stops: 0, ondata: 0 };
      class Fake {
        constructor(theStream, ctorOptions) {
          seen.constructions.push({ stream: theStream === stream, options: ctorOptions ?? null });
          this.stream = theStream;
          this.state = "inactive";
          this.mimeType = (ctorOptions && ctorOptions.mimeType) || "";
          this.ondataavailable = null;
          this.onstop = null;
        }
        static isTypeSupported() { return false; }
        start() {
          this.state = "recording";
          if (this.ondataavailable) {
            seen.ondata += 1;
            this.ondataavailable({ data: new Blob(["chunk"], { type: "video/webm" }) });
          }
        }
        stop() {
          seen.stops += 1;
          this.state = "inactive";
          if (this.onstop) this.onstop();
        }
      }
      const recorder = new mod.Recorder(Object.assign({ getUserMedia: async () => stream, RecorderClass: Fake }, options));
      return { recorder, seen, Fake, track };
    };

    // No mimeType and no clock given: the defaults are the page's own.
    const plain = make({});
    await plain.recorder.start({ video: true });
    const plainMime = plain.recorder.mimeType;
    const plainClock = plain.recorder.now === Date.now;
    const started = plain.recorder.startedAt > 0;
    const stopped = await plain.recorder.stop();
    const labelledFromChunk = stopped.mimeType;

    // A type chosen by the page: the recorder is constructed with it and the recording is labelled
    // with the recorder's own type.
    const chosen = make({ mimeType: "video/mp4", now: () => 1000 });
    await chosen.recorder.start({ video: true });
    chosen.recorder.now = () => 1500;
    const chosenStopped = await chosen.recorder.stop();

    // No type anywhere: the label falls back to webm, and a running recorder is stopped by cancel().
    const bare = make({ mimeType: "video/webm" });
    bare.Fake.prototype.mimeType = "";
    await bare.recorder.start({ video: true });
    bare.recorder.recorder.mimeType = "";
    bare.recorder.chunks = [];
    const bareStopped = await bare.recorder.stop();

    const cancelling = make({ mimeType: "video/mp4" });
    await cancelling.recorder.start({ video: true });
    const beforeCancel = cancelling.seen.stops;
    cancelling.recorder.cancel();
    const afterCancel = cancelling.seen.stops;

    // cancel() on a recorder that is already stopped must not stop it again.
    const idle = make({ mimeType: "video/mp4" });
    await idle.recorder.start({ video: true });
    await idle.recorder.stop();
    const beforeIdle = idle.seen.stops;
    idle.recorder.cancel();
    const afterIdle = idle.seen.stops;

    return {
      plainMime, plainClock, started, labelledFromChunk,
      plainConstruction: plain.seen.constructions[0],
      chosenConstruction: chosen.seen.constructions[0],
      chosenStopped, bareStopped,
      beforeCancel, afterCancel, beforeIdle, afterIdle,
      // A recorder that never started has no stream, so release() has nothing to close.
      neverStarted: (() => {
        const never = make({});
        never.recorder.release();
        return never.track.stops;
      })(),
    };
  })()`);
  if (!recorded || !recorded.plainConstruction)
    throw new Error(
      `sahut coverage: app/recorder.js did not answer: ${JSON.stringify(recorded)}`,
    );
  if (recorded.plainMime !== "" || !recorded.plainClock || !recorded.started)
    throw new Error(
      `sahut coverage: a recorder with no options has mimeType ${JSON.stringify(recorded.plainMime)}, clock-is-Date.now ${recorded.plainClock}, started ${recorded.started}`,
    );
  if (recorded.plainConstruction.options !== null)
    throw new Error(
      `sahut coverage: a recorder with no type was constructed with ${JSON.stringify(recorded.plainConstruction.options)}`,
    );
  if (recorded.labelledFromChunk !== "video/webm")
    throw new Error(
      `sahut coverage: a recording with no type of its own was labelled ${JSON.stringify(recorded.labelledFromChunk)}`,
    );
  if (
    !recorded.chosenConstruction.options ||
    recorded.chosenConstruction.options.mimeType !== "video/mp4"
  )
    throw new Error(
      `sahut coverage: a chosen type reached the recorder as ${JSON.stringify(recorded.chosenConstruction.options)}`,
    );
  if (
    recorded.chosenStopped.mimeType !== "video/mp4" ||
    recorded.chosenStopped.durationMs !== 500
  )
    throw new Error(
      `sahut coverage: a chosen-type recording reported ${recorded.chosenStopped.mimeType} after ${recorded.chosenStopped.durationMs}ms`,
    );
  if (recorded.bareStopped.mimeType !== "video/webm")
    throw new Error(
      `sahut coverage: a recording with no type anywhere was labelled ${JSON.stringify(recorded.bareStopped.mimeType)}`,
    );
  if (recorded.afterCancel !== recorded.beforeCancel + 1)
    throw new Error(
      `sahut coverage: cancel() on a running recorder stopped it ${recorded.afterCancel - recorded.beforeCancel} time(s)`,
    );
  if (recorded.afterIdle !== recorded.beforeIdle)
    throw new Error(
      `sahut coverage: cancel() on a stopped recorder stopped it again`,
    );
  // Releasing twice: the second call has no stream left to close, and must say so rather than touch
  // the camera it already closed.
  // What the page calls each side of a thread, and what it refuses to build. These are the
  // labelling functions in app/thread.js, called with the sparse threads a page meets: nobody has
  // said who they are, one side has, or a person entry carries no name.
  const labelled = await value(`(async () => {
    const thread = await import("./app/thread.js");
    const unknown = (() => {
      try {
        thread.createTurn({ threadId: "t", author: "nobody", mimeType: "video/webm", durationMs: 1, sizeBytes: 1, now: 5 });
        return "accepted";
      } catch (err) {
        return err.message;
      }
    })();
    const made = thread.createTurn({ threadId: "t", author: "me", mimeType: "video/webm", durationMs: 1, sizeBytes: 1, now: 5 });
    return {
      neitherMe: thread.sideLabel({}, "me"),
      neitherThem: thread.sideLabel({}, "them"),
      onlyMineThem: thread.sideLabel({ myName: "Ada" }, "them"),
      namedThem: thread.sideLabel({ theirName: "Bo" }, "them"),
      namelessPerson: thread.speakerName({ people: [{ id: "p1", name: "" }] }, { author: "them", personId: "p1" }),
      noPeople: thread.speakerName({}, { author: "them" }),
      mine: thread.speakerName({}, { author: "me" }),
      nextAfterMe: thread.nextAuthor([{ author: "me" }]),
      unknown,
      made: { id: made.id, threadId: made.threadId, author: made.author },
    };
  })()`);
  if (!labelled || !labelled.made)
    throw new Error(
      `sahut coverage: app/thread.js did not answer: ${JSON.stringify(labelled)}`,
    );
  if (labelled.neitherMe !== "Anon 1" || labelled.neitherThem !== "Anon 2")
    throw new Error(
      `sahut coverage: a thread with no names labels its sides ${JSON.stringify([labelled.neitherMe, labelled.neitherThem])}`,
    );
  if (labelled.onlyMineThem !== "Anon" || labelled.namedThem !== "Bo")
    throw new Error(
      `sahut coverage: one named side reads ${JSON.stringify([labelled.onlyMineThem, labelled.namedThem])}`,
    );
  if (
    labelled.namelessPerson !== "Anon 2" ||
    labelled.noPeople !== "Anon 2" ||
    labelled.mine !== "Anon 1"
  )
    throw new Error(
      `sahut coverage: speakerName on sparse threads reads ${JSON.stringify([labelled.namelessPerson, labelled.noPeople, labelled.mine])}`,
    );
  if (labelled.nextAfterMe !== "them")
    throw new Error(
      `sahut coverage: the next author after mine is ${JSON.stringify(labelled.nextAfterMe)}`,
    );
  if (labelled.unknown.indexOf("unknown side") === -1)
    throw new Error(
      `sahut coverage: a turn with an unknown side was ${JSON.stringify(labelled.unknown)}`,
    );
  if (!labelled.made.id || labelled.made.author !== "me")
    throw new Error(
      `sahut coverage: a turn built with no random function came back ${JSON.stringify(labelled.made)}`,
    );

  // The archive module's own defaults and refusals, called from the page's URL. What is checked is
  // what a person sees: an export of a thread with no names and no people still writes empty fields
  // rather than crashing, a file whose turn carries no video is refused with that reason, a person
  // entry that is not an object is skipped while one with no id still gets one, a copy file with no
  // bonfires says so, and an untitled thread still gets a file name.
  const archived = await value(`(async () => {
    const archive = await import("./app/archive.js");
    const bare = {
      id: "t1", title: "A bonfire", createdAt: 1, updatedAt: 2,
    };
    const written = await archive.toArchive(bare, [], 1700000000000);
    const nameOfUntitled = archive.archiveFilename({ title: "" }, 1700000000000);
    const emptyVideo = archive.parseArchive(JSON.stringify({
      format: "sahut-thread", version: 3,
      thread: { id: "t1", title: "A bonfire", createdAt: 1, updatedAt: 2 },
      turns: [{ id: "x", author: "me", mimeType: "video/webm", durationMs: 1, createdAt: 1, data: " " }],
    }));
    const withPeople = archive.parseArchive(JSON.stringify({
      format: "sahut-thread", version: 3,
      thread: { id: "t1", title: "A bonfire", createdAt: 1, updatedAt: 2, people: [null, { name: "Ada" }] },
      turns: [],
    }));
    const noBonfires = archive.copyOf(JSON.stringify({ format: "sahut-copy", threads: [] }));
    const badItem = archive.copyOf(JSON.stringify({ format: "sahut-copy", threads: [{ format: "nope" }] }));
    return {
      written: { myName: written.thread.myName, theirName: written.thread.theirName, people: written.thread.people, format: written.format },
      nameOfUntitled,
      emptyVideo: emptyVideo.ok === false ? emptyVideo.message : "accepted",
      people: withPeople.ok ? withPeople.thread.people : "refused",
      noBonfires: noBonfires && noBonfires.ok === false ? noBonfires.message : "accepted",
      badItem: badItem && badItem.ok === false ? badItem.message : "accepted",
    };
  })()`);
  if (!archived || !archived.written)
    throw new Error(
      `sahut coverage: app/archive.js did not answer: ${JSON.stringify(archived)}`,
    );
  if (archived.written.myName !== "" || archived.written.theirName !== "")
    throw new Error(
      `sahut coverage: a thread with no names exported them as ${JSON.stringify(archived.written)}`,
    );
  if (
    !Array.isArray(archived.written.people) ||
    archived.written.people.length !== 0
  )
    throw new Error(
      `sahut coverage: a thread with no people exported ${JSON.stringify(archived.written.people)}`,
    );
  if (archived.nameOfUntitled !== "sahut-thread-20231114.json")
    throw new Error(
      `sahut coverage: an untitled thread was named ${JSON.stringify(archived.nameOfUntitled)}`,
    );
  if (archived.emptyVideo.indexOf("empty video") === -1)
    throw new Error(
      `sahut coverage: a turn with no video was answered ${JSON.stringify(archived.emptyVideo)}`,
    );
  if (
    !Array.isArray(archived.people) ||
    archived.people.length !== 1 ||
    archived.people[0].id !== "pp-1"
  )
    throw new Error(
      `sahut coverage: a people list with a bad entry and one nameless id came back ${JSON.stringify(archived.people)}`,
    );
  if (archived.noBonfires.indexOf("no bonfires") === -1)
    throw new Error(
      `sahut coverage: a copy file with no bonfires was answered ${JSON.stringify(archived.noBonfires)}`,
    );
  if (archived.badItem === "accepted")
    throw new Error(
      `sahut coverage: a copy file carrying a bad item was accepted`,
    );

  // A recorder that never started has no stream: release() returns without touching a track, which is
  // the state a page reaches when the camera was refused and the cleanup still runs.
  if (recorded.neverStarted !== 0)
    throw new Error(
      `sahut coverage: releasing a recorder that never started stopped ${recorded.neverStarted} track(s)`,
    );
}

// The camera refused. The main run launches Chrome with the permission auto-granted, so the one
// thing a person hits on a first visit - a browser that will not give the page a camera - never
// happens there. This run asks for it: the permission is set to denied before the page loads, and
// the page has to say what to do about it.
// The page picks things at random - the two words the clear sheet asks for, the order of an example's
// people - so a figure taken once is one sample of a distribution: two runs of the same tree read
// 520/664 and 522/665. A gate whose number depends on which words a sheet picked stops meaning
// anything between heads, so the run gives the page a seeded generator before its scripts load.
// The page's random, seeded so a run can be repeated. The reset is exposed on the window
// because the app captures `Math.random` when it is created (`deps.random ?? Math.random`), so
// replacing the property later leaves the app holding the function it took: only the same
// generator can be rewound. A pass that needs the same draws at a point in its own sequence
// calls window.__resetSeed() rather than reassigning Math.random, which does nothing.
const SEEDED_RANDOM = `
  (() => {
    let seed = 0x2f6e2b1;
    const random = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    Math.random = random;
    globalThis.__resetSeed = () => {
      seed = 0x2f6e2b1;
    };
  })();
`;

// A build that did not ship the example clips. Forking an example fetches its clips to carry them
// into a fire of your own, and one that cannot be read is simply not carried over - the state a
// person meets when a deploy is missing a file, and one the main run cannot reach because its clips
// are there. Its own browser, so nothing else in the run sees the blocked requests.
async function driveMissingClips({ cdp, sessionId, sleep }) {
  const value = (expression) =>
    cdp
      .send(
        "Runtime.evaluate",
        { expression, awaitPromise: true, returnByValue: true },
        sessionId,
      )
      .then((r) => r.result.value);
  await sleep(1500);
  await cdp.send("Network.enable", {}, sessionId);
  await cdp.send(
    "Network.setBlockedURLs",
    { urls: ["*baja-1.webm", "*baja-2.webm"] },
    sessionId,
  );
  const opened = await value(`(() => {
    const link = document.querySelector("#examples-links a, #examples-links button");
    if (!link) return 'no example link';
    link.click();
    return 'clicked';
  })()`);
  if (opened !== "clicked") throw new Error(`sahut coverage: ${opened}`);
  await sleep(1200);
  const before = await value(
    `document.querySelectorAll("#thread-list [data-open]").length`,
  );
  const recorded = await value(`(() => {
    const b = document.getElementById("record");
    if (!b) return 'no record control';
    b.click();
    return 'clicked';
  })()`);
  if (recorded !== "clicked") throw new Error(`sahut coverage: ${recorded}`);
  await sleep(2200);
  await value(`(() => {
    const b = document.getElementById("stop");
    if (!b) return 'no stop control';
    b.click();
    return 'clicked';
  })()`);
  await sleep(1800);
  await cdp.send("Network.setBlockedURLs", { urls: [] }, sessionId);
  const after = await value(
    `document.querySelectorAll("#thread-list [data-open]").length`,
  );
  if (!(after > before))
    throw new Error(
      `sahut coverage: forking an example with its clips missing left the list at ${after} from ${before}`,
    );
}

// A browser nobody has set a name in. The first reply there has no names to use, so both sides fall
// back to "Anon 1" and "Anon 2" - the only state that reaches those labels, and one a person meets
// the first time they use the page. It needs a browser of its own: any other run has named the
// person by the time it would get here.
async function driveUnnamed({ cdp, sessionId, sleep }) {
  const value = (expression) =>
    cdp
      .send(
        "Runtime.evaluate",
        { expression, awaitPromise: true, returnByValue: true },
        sessionId,
      )
      .then((r) => r.result.value);
  const click = async (id) => {
    const ok = await value(`(() => {
      const el = document.getElementById(${JSON.stringify(id)});
      if (!el) return false;
      el.click();
      return true;
    })()`);
    if (!ok) throw new Error(`sahut coverage: the page has no #${id} to click`);
  };
  await sleep(1500);
  await click("own-threads");
  await sleep(700);
  await click("new-thread");
  await sleep(900);
  // A bonfire with nothing in it yet: play and swap sides both have something to say about that
  // rather than doing nothing or opening a dialog.
  await click("play");
  await sleep(600);
  const emptyPlay = await value(
    `document.getElementById("notice-text").textContent.trim()`,
  );
  if (!/no replies in it yet/.test(emptyPlay))
    throw new Error(
      "sahut coverage: play on an empty fire said " + JSON.stringify(emptyPlay),
    );
  // The notice from the play is still up and covers the controls, so it is closed first: otherwise
  // the click lands on the notice and the sentence read afterwards is the one about playing.
  await click("notice-close");
  await sleep(300);
  const emptyMeta = await value(
    `document.getElementById("thread-meta").textContent.trim()`,
  );
  if (!/No replies yet/.test(emptyMeta))
    throw new Error(
      "sahut coverage: the new bonfire is not the one on screen before swapping: " +
        JSON.stringify(emptyMeta),
    );
  await click("swap-sides");
  await sleep(600);
  const emptySwap = await value(
    `document.getElementById("notice-text").textContent.trim()`,
  );
  if (!/no replies to swap/.test(emptySwap))
    throw new Error(
      "sahut coverage: swap sides on an empty fire said " +
        JSON.stringify(emptySwap),
    );
  await click("record");
  await sleep(2500);
  await click("stop");
  await sleep(2000);
  const meta = await value(
    `document.getElementById("thread-meta").textContent`,
  );
  if (!/Anon 1/.test(meta) || !/Anon 2/.test(meta))
    throw new Error(
      `sahut coverage: a bonfire nobody has named themselves in reads ${JSON.stringify(meta)}`,
    );
  // The import flows run here rather than in a pass of their own: a page load
  // costs more than the steps do, and the page is already open and unnamed.
  await driveImport({ cdp, sessionId, sleep });
}

async function driveDeniedCamera({ cdp, sessionId, sleep }) {
  const value = (expression) =>
    cdp
      .send(
        "Runtime.evaluate",
        { expression, awaitPromise: true, returnByValue: true },
        sessionId,
      )
      .then((r) => r.result.value);
  await sleep(1500);
  const clicked = await value(`(() => {
    const b = document.getElementById("record");
    if (!b) return "no record control";
    if (b.disabled) return "record is disabled";
    b.click();
    return "clicked";
  })()`);
  if (clicked !== "clicked")
    throw new Error(`sahut coverage: the refused-camera run found ${clicked}`);
  await sleep(1500);
  const said = await value(
    `document.getElementById("notice-text").textContent.trim()`,
  );
  if (!said.includes("permission was refused"))
    throw new Error(
      `sahut coverage: with the camera refused the page said ${JSON.stringify(said)}`,
    );
}

async function driveImport({ cdp, sessionId, sleep }) {
  const value = (expression) =>
    cdp
      .send(
        "Runtime.evaluate",
        { expression, awaitPromise: true, returnByValue: true },
        sessionId,
      )
      .then((r) => r.result.value);
  const click = async (id) => {
    const ok = await value(`(() => {
      const el = document.getElementById(${JSON.stringify(id)});
      if (!el) return false;
      el.click();
      return true;
    })()`);
    if (!ok) throw new Error(`sahut coverage: the page has no #${id} to click`);
  };
  const notice = () =>
    value(`document.getElementById("notice-text").textContent.trim()`);
  // A file picked from the picker: a real File in a real change event, which is
  // the only way into onImportChange.
  const pick = (filename, text) =>
    value(`(() => {
      const data = new DataTransfer();
      data.items.add(new File([${JSON.stringify(text)}], ${JSON.stringify(filename)}, { type: "application/json" }));
      const input = document.getElementById("import-file");
      input.files = data.files;
      input.dispatchEvent(new Event("change", { bubbles: true }));
      return input.files.length;
    })()`);
  const expect = async (what, pattern) => {
    const said = await notice();
    if (!pattern.test(said))
      throw new Error(`sahut coverage: ${what} said ${JSON.stringify(said)}`);
  };

  await click("own-threads");
  await sleep(700);

  // A file that names both sides comes straight in, and the page opens it.
  const named = JSON.stringify({
    format: "sahut-thread",
    version: 1,
    thread: {
      id: "th-brought",
      title: "Brought over",
      createdAt: 1,
      updatedAt: 2,
      myName: "Anon",
      theirName: "Baja",
    },
    turns: [
      {
        id: "tn-brought",
        author: "them",
        createdAt: 2,
        mimeType: "video/webm",
        data: "YQ==",
      },
    ],
  });
  await pick("brought-over.json", named);
  await sleep(900);
  await expect(
    "an import that names both sides",
    /brought-over\.json: 1 reply imported into "Brought over"\./,
  );

  // A file that names nobody asks for the other side's name, and takes it.
  await click("own-threads");
  await sleep(600);
  const unnamed = JSON.stringify({
    format: "sahut-thread",
    version: 1,
    thread: { id: "th-quiet", title: "No names", createdAt: 3, updatedAt: 4 },
    turns: [
      {
        id: "tn-quiet",
        author: "them",
        createdAt: 4,
        mimeType: "video/webm",
        data: "YQ==",
      },
    ],
  });
  await pick("no-names.json", unnamed);
  await sleep(900);
  const asked = await value(`document.getElementById("name-ask").hidden`);
  if (asked !== false)
    throw new Error(
      "sahut coverage: a file with no names did not ask for the other side's name",
    );
  await expect("a file with no names", /does not say whose replies these are/);
  // Save with the field still empty: the import waits rather than taking a name
  // nobody chose.
  await click("name-ask-save");
  await sleep(600);
  await expect(
    "saving the name ask empty",
    /The other side needs a name before their replies can be imported\./,
  );
  await value(`(() => {
    document.getElementById("name-ask-input").value = "Baja";
    document.getElementById("name-ask-save").click();
    return true;
  })()`);
  await sleep(1000);
  await expect(
    "answering the name",
    /no-names\.json: 1 reply imported into "No names"\./,
  );

  // A file that is not a bonfire says so, and names the file it came from.
  await click("own-threads");
  await sleep(600);
  await pick("notes.json", "not a bonfire at all");
  await sleep(900);
  await expect(
    "a file that is not JSON",
    /notes\.json: This file is not JSON, so it is not a sahut bonfire\./,
  );

  // A copy file brings every bonfire in it back.
  const copy = JSON.stringify({
    format: "sahut-copy",
    version: 1,
    exportedAt: "2026-12-23T02:00:00.000Z",
    threads: [JSON.parse(named)],
  });
  await pick("sahut-copy.json", copy);
  await sleep(1000);
  await expect("a copy file", /sahut-copy\.json: 1 bonfire back in sahut\./);

  // A copy file with one bonfire broken in it says which fault it found.
  const brokenCopy = JSON.stringify({
    format: "sahut-copy",
    version: 1,
    exportedAt: "2026-12-23T02:00:00.000Z",
    threads: [{ format: "sahut-thread", version: 1, thread: { id: "th-x" } }],
  });
  await pick("broken-copy.json", brokenCopy);
  await sleep(900);
  await expect(
    "a copy with a broken bonfire",
    /broken-copy\.json: This bonfire file has no bonfire in it\./,
  );

  // The two buttons that open the picker: a person clicks one, they do not set
  // files on the input behind it.
  await click("import-button");
  await sleep(200);
  await click("upload");
  await sleep(200);
}

async function driveCancel({ cdp, sessionId, sleep }) {
  const value = (expression) =>
    cdp
      .send(
        "Runtime.evaluate",
        { expression, awaitPromise: true, returnByValue: true },
        sessionId,
      )
      .then((r) => r.result.value);
  const click = async (id) => {
    const ok = await value(`(() => {
      const el = document.getElementById(${JSON.stringify(id)});
      if (!el) return false;
      el.click();
      return true;
    })()`);
    if (!ok) throw new Error(`sahut coverage: the page has no #${id} to click`);
  };
  const meta = () =>
    value(`document.getElementById("thread-meta").textContent.trim()`);

  await sleep(1500);
  await click("own-threads");
  await sleep(700);
  await click("new-thread");
  await sleep(900);

  // Recording, then closing the recorder instead of stopping it: the clip is
  // thrown away and nothing is written into the bonfire.
  await click("record");
  await sleep(2500);
  const recording = await value(`(() => {
    const preview = document.getElementById("preview");
    return { live: preview.srcObject !== null };
  })()`);
  if (recording.live !== true)
    throw new Error("sahut coverage: the recorder never opened its preview");
  await click("record-close");
  await sleep(1200);
  const after = await meta();
  if (!/No replies yet/.test(after))
    throw new Error(
      `sahut coverage: closing the recorder kept a reply: ${JSON.stringify(after)}`,
    );

  // A long press says what a symbol does in words; a quick tap ends the press
  // before the words arrive, which is the press a person makes all the time.
  const hint = await value(`(() => {
    const button = document.querySelector("[data-hint]");
    button.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    return button.dataset.hint;
  })()`);
  await sleep(150);
  await value(
    `document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }))`,
  );
  await sleep(600);
  const early = await value(
    `document.getElementById("notice-text").textContent.trim()`,
  );
  if (early === `${hint}.`)
    throw new Error(
      "sahut coverage: a quick tap still showed the long-press hint",
    );
  await value(`(() => {
    const button = document.querySelector("[data-hint]");
    button.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    return true;
  })()`);
  await sleep(800);
  const said = await value(
    `document.getElementById("notice-text").textContent.trim()`,
  );
  if (said !== `${hint}.`)
    throw new Error(
      `sahut coverage: a long press on ${JSON.stringify(hint)} said ${JSON.stringify(said)}`,
    );
  await value(
    `document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }))`,
  );
  await sleep(300);
}

async function driveClear({ cdp, sessionId, sleep }) {
  const value = (expression) =>
    cdp
      .send(
        "Runtime.evaluate",
        { expression, awaitPromise: true, returnByValue: true },
        sessionId,
      )
      .then((r) => r.result.value);
  const click = async (id) => {
    const ok = await value(`(() => {
      const el = document.getElementById(${JSON.stringify(id)});
      if (!el) return false;
      el.click();
      return true;
    })()`);
    if (!ok) throw new Error(`sahut coverage: the page has no #${id} to click`);
  };
  const text = (id) =>
    value(`document.getElementById(${JSON.stringify(id)}).textContent.trim()`);
  // What the browser actually kept, read from the database rather than the page.
  const stored = () =>
    value(`new Promise((resolve) => {
    const open = indexedDB.open("sahut");
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction(["threads", "turns"], "readonly");
      const threads = tx.objectStore("threads").count();
      const turns = tx.objectStore("turns").count();
      tx.oncomplete = () => resolve({ threads: threads.result, turns: turns.result });
    };
    open.onerror = () => resolve({ threads: -1, turns: -1 });
  })`);

  await sleep(1500);
  await click("own-threads");
  await sleep(700);
  await click("new-thread");
  await sleep(900);
  await click("record");
  await sleep(2500);
  await click("stop");
  await sleep(2500);

  const before = await stored();
  if (before.threads < 1 || before.turns < 1)
    throw new Error(
      `sahut coverage: nothing was stored before the clear: ${JSON.stringify(before)}`,
    );

  // The dialog says exactly what goes, and the button stays shut until the words
  // are the ones it asked for.
  await click("clear-open");
  await sleep(500);
  const what = await text("clear-what");
  if (!/removes 1 bonfire, 1 reply/.test(what))
    throw new Error(
      `sahut coverage: the clear dialog says ${JSON.stringify(what)}`,
    );
  const label = await text("clear-label");
  const gate = label.replace(/^Type /, "").replace(/ to confirm$/, "");
  const shut = await value(`document.getElementById("clear-go").disabled`);
  if (shut !== true)
    throw new Error("sahut coverage: clear was enabled before any words");
  await value(`(() => {
    const field = document.getElementById("clear-name");
    field.value = "not the words";
    field.dispatchEvent(new Event("input", { bubbles: true }));
    return true;
  })()`);
  await sleep(300);
  const stillShut = await value(`document.getElementById("clear-go").disabled`);
  if (stillShut !== true)
    throw new Error("sahut coverage: clear was enabled by the wrong words");

  await value(`(() => {
    const field = document.getElementById("clear-name");
    field.value = ${JSON.stringify("__GATE__")};
    return true;
  })()`);
  await value(
    `(() => {
    const field = document.getElementById("clear-name");
    field.value = ${JSON.stringify("__GATE__")};
    field.dispatchEvent(new Event("input", { bubbles: true }));
    return true;
  })()`.replaceAll('"__GATE__"', JSON.stringify(gate)),
  );
  await sleep(300);
  const open = await value(`document.getElementById("clear-go").disabled`);
  if (open !== false)
    throw new Error(
      `sahut coverage: clear stayed shut with the words it asked for (${JSON.stringify(gate)})`,
    );

  await click("clear-go");
  await sleep(1500);
  const said = await text("notice-text");
  if (!/Everything this browser held is gone/.test(said))
    throw new Error(`sahut coverage: the clear said ${JSON.stringify(said)}`);
  // The store, not the sentence: nothing is left in the database afterwards.
  const after = await stored();
  if (after.threads !== 0 || after.turns !== 0)
    throw new Error(
      `sahut coverage: the clear left ${JSON.stringify(after)} behind`,
    );
}

/**
 * The reload window: refresh() reloads the list, countTurns() awaits storage for every
 * thread, and render() has not drawn yet. A tap that lands in that gap is on a row the
 * list no longer holds, and the page has to do nothing rather than write for a bonfire
 * that is gone. The unit tests hold the storage promise to open that gap; this holds the
 * same promise in the page, by answering the turns index with a request that never
 * settles, and then taps the row that left.
 */
async function driveReloadGap({ cdp, sessionId, sleep }) {
  const value = (expression) =>
    cdp
      .send(
        "Runtime.evaluate",
        { expression, awaitPromise: true, returnByValue: true },
        sessionId,
      )
      .then((r) => r.result.value);
  const click = async (id) => {
    const ok = await value(`(() => {
      const el = document.getElementById(${JSON.stringify(id)});
      if (!el) return false;
      el.click();
      return true;
    })()`);
    if (!ok) throw new Error(`sahut coverage: the page has no #${id} to click`);
  };

  await sleep(1800);
  // Two bonfires, so the list can lose one and still have something to reload.
  await click("own-threads");
  await sleep(700);
  await click("new-thread");
  await sleep(900);
  await click("own-threads");
  await sleep(700);
  await click("new-thread");
  await sleep(900);
  await click("own-threads");
  await sleep(900);

  const gone = await value(`(async () => {
    const rows = [...document.querySelectorAll("#thread-list [data-open]")];
    if (rows.length < 2) return "fewer than two rows";
    const id = rows[0].dataset.open;
    // Take it out of the database, the way another tab would.
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("sahut");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise((resolve, reject) => {
      const transaction = db.transaction("threads", "readwrite");
      transaction.objectStore("threads").delete(id);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
    });
    db.close();
    // Hold the refresh where it waits: after the list is reloaded, before it is drawn.
    const original = IDBIndex.prototype.getAll;
    IDBIndex.prototype.getAll = function (...args) {
      if (this.name === "threadId")
        return { addEventListener() {}, removeEventListener() {}, result: [], error: null };
      return original.apply(this, args);
    };
    return id;
  })()`);
  if (typeof gone !== "string" || gone.startsWith("fewer"))
    throw new Error(`sahut coverage: ${gone}`);

  // Anything the tap throws is the guard failing to do its job: the page reports an
  // uncaught error, which nothing else in this pass would notice.
  await value(`(() => {
    window.__reloadGapErrors = [];
    window.addEventListener("error", (event) =>
      window.__reloadGapErrors.push(String(event.message)),
    );
    window.addEventListener("unhandledrejection", (event) =>
      window.__reloadGapErrors.push(String(event.reason)),
    );
    return true;
  })()`);

  // The refresh that reloads the list under the tap.
  await click("own-threads");
  await sleep(400);

  const tapped = await value(`(() => {
    const row = document.querySelector('#thread-list [data-open="${gone}"]');
    if (!row) return "the row left the page before the tap";
    const button = row.querySelector('[data-action="archive"]');
    if (!button) return "the row has no archive button";
    button.click();
    return "tapped";
  })()`);
  if (tapped !== "tapped") throw new Error(`sahut coverage: ${tapped}`);
  await sleep(400);

  const notice = await value(
    `document.getElementById("notice-text").textContent`,
  );
  if (notice !== "")
    throw new Error(
      `sahut coverage: a bonfire that left the list was archived anyway: ${JSON.stringify(notice)}`,
    );
  const thrown = await value(`window.__reloadGapErrors.join(" | ")`);
  if (thrown !== "")
    throw new Error(
      `sahut coverage: the tap on a bonfire that left the list threw instead of doing nothing: ${thrown}`,
    );
}

async function driveList({ cdp, sessionId, sleep }) {
  const value = (expression) =>
    cdp
      .send(
        "Runtime.evaluate",
        { expression, awaitPromise: true, returnByValue: true },
        sessionId,
      )
      .then((r) => r.result.value);
  const click = async (id) => {
    const ok = await value(`(() => {
      const el = document.getElementById(${JSON.stringify(id)});
      if (!el) return false;
      el.click();
      return true;
    })()`);
    if (!ok) throw new Error(`sahut coverage: the page has no #${id} to click`);
  };

  await sleep(1800);
  // The home page opens on an example and tries to start it by itself.
  const autoplayed = await value(`(() => {
    const play = document.getElementById("play");
    return play.getAttribute("aria-label");
  })()`);
  if (autoplayed !== "Stop" && autoplayed !== "Play bonfire")
    throw new Error(
      `sahut coverage: the play button reads ${JSON.stringify(autoplayed)}`,
    );

  await click("own-threads");
  await sleep(700);
  await click("new-thread");
  await sleep(900);
  await click("own-threads");
  await sleep(800);

  // A tap anywhere on the row opens the bonfire, not only on its title.
  const opened = await value(`(() => {
    const row = document.querySelector("#thread-list [data-open]");
    if (!row) return "no row";
    row.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    return row.dataset.open;
  })()`);
  if (opened === "no row")
    throw new Error("sahut coverage: the list has no row to tap");
  await sleep(900);
  const view = await value(`document.getElementById("thread-view").hidden`);
  if (view !== false)
    throw new Error("sahut coverage: tapping a row did not open its bonfire");

  // The replies sheet opens over the thread and closes back onto its button.
  await click("replies");
  await sleep(500);
  const sheet = await value(`document.getElementById("replies-sheet").hidden`);
  if (sheet !== false)
    throw new Error("sahut coverage: the replies sheet did not open");
  await click("replies-close");
  await sleep(400);
  const shut = await value(`document.getElementById("replies-sheet").hidden`);
  if (shut !== true)
    throw new Error("sahut coverage: the replies sheet did not close");
  const back = await value(`document.activeElement.id`);
  if (back !== "replies")
    throw new Error(
      `sahut coverage: closing the replies sheet left focus on ${JSON.stringify(back)}`,
    );

  // Exporting from a row in the list, which is the way a bonfire leaves the page.
  await click("own-threads");
  await sleep(700);
  const exported = await value(`(() => {
    const button = document.querySelector('#thread-list [data-action="export"]');
    if (!button) return "no export";
    button.click();
    return "clicked";
  })()`);
  if (exported === "no export")
    throw new Error("sahut coverage: the list has no export button on its row");
  await sleep(900);
}

// A copy file with one readable bonfire and one that cannot be read: the import
// has to stop and say so, and it must not keep the half it managed to read.
async function driveBadImport({ cdp, sessionId, sleep }) {
  const value = (expression) =>
    cdp
      .send(
        "Runtime.evaluate",
        { expression, awaitPromise: true, returnByValue: true },
        sessionId,
      )
      .then((r) => r.result.value);

  await sleep(1200);
  const file = path.join(os.tmpdir(), `sahut-bad-import-${process.pid}.json`);
  const good = {
    format: 1,
    version: 1,
    exportedAt: new Date(0).toISOString(),
    thread: {
      id: "th-good",
      title: "A bonfire that reads",
      createdAt: 0,
      updatedAt: 0,
    },
    turns: [],
  };
  const bad = "not a bonfire at all";
  fs.writeFileSync(
    file,
    JSON.stringify({
      format: "sahut-copy",
      version: 1,
      exportedAt: new Date(0).toISOString(),
      threads: [good, bad],
    }),
  );

  const doc = await cdp.send("DOM.getDocument", { depth: -1 }, sessionId);
  const input = await cdp.send(
    "DOM.querySelector",
    { nodeId: doc.root.nodeId, selector: "#import-file" },
    sessionId,
  );
  await cdp.send(
    "DOM.setFileInputFiles",
    { files: [file], nodeId: input.nodeId },
    sessionId,
  );
  await sleep(1200);

  const seen = await value(`({
    notice: (document.getElementById("notice") || {}).textContent || "",
    threads: document.querySelectorAll("#thread-list li").length,
  })`);
  fs.rmSync(file, { force: true });

  if (!/could not|not a|wrong|damaged|read/i.test(seen.notice))
    throw new Error(
      `sahut coverage: the bad import said nothing: ${JSON.stringify(seen)}`,
    );
  if (seen.threads !== 0)
    throw new Error(
      `sahut coverage: the bad import kept ${seen.threads} bonfire(s) from a file it refused`,
    );
}

async function driveDowngrade({ cdp, sessionId, sleep }) {
  const value = (expression) =>
    cdp
      .send(
        "Runtime.evaluate",
        { expression, awaitPromise: true, returnByValue: true },
        sessionId,
      )
      .then((r) => r.result.value);

  await sleep(1200);
  const origin = await value(`location.origin`);
  // A newer database has to be put in place by something that is not the page:
  // the page holds its own connection open for as long as it is loaded, and an
  // upgrade waits for every connection to close. So this step stands on another
  // page of the same origin, then comes back.
  await cdp.send("Page.navigate", { url: `${origin}/not-a-page` }, sessionId);
  await sleep(1200);
  const made = await value(`new Promise((resolve) => {
    const request = indexedDB.open("sahut", 2);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("newer", { keyPath: "id" });
    };
    request.onsuccess = () => {
      request.result.close();
      resolve("made");
    };
    request.onerror = () => resolve("refused: " + (request.error && request.error.name));
    request.onblocked = () => resolve("blocked");
  })`);
  if (made !== "made")
    throw new Error(
      `sahut coverage: could not put a newer database in place: ${made}`,
    );

  await cdp.send("Page.navigate", { url: `${origin}/` }, sessionId);
  await sleep(3000);

  // The page cannot open the store, so the app never starts: nothing is drawn
  // from a database it could not read, and nothing is written over the newer one.
  const rows = await value(
    `document.getElementById("thread-list").children.length`,
  );
  if (rows !== 0)
    throw new Error(
      `sahut coverage: the list drew ${rows} rows from a database it could not open`,
    );
  const said = await value(`(() => {
    const el = document.getElementById("notice-text");
    return { text: el.textContent.trim(), shown: !document.getElementById("notice").hidden };
  })()`);
  const untouched = await value(`new Promise((resolve) => {
    const request = indexedDB.open("sahut", 2);
    request.onsuccess = () => {
      const names = [...request.result.objectStoreNames];
      request.result.close();
      resolve(names.join(","));
    };
    request.onerror = () => resolve("could not read it back");
  })`);
  // The newer store is still there: the page did not delete or recreate the
  // database it could not open, it left it alone.
  if (!untouched.split(",").includes("newer"))
    throw new Error(
      `sahut coverage: the newer database now holds ${JSON.stringify(untouched)}`,
    );
  const kept = await value(`new Promise((resolve) => {
    const request = indexedDB.open("sahut", 2);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction(["threads", "turns"], "readonly");
      const threads = tx.objectStore("threads").count();
      const turns = tx.objectStore("turns").count();
      tx.oncomplete = () => {
        db.close();
        resolve({ threads: threads.result, turns: turns.result });
      };
    };
    request.onerror = () => resolve({ threads: -1, turns: -1 });
  })`);
  if (kept.threads !== 0 || kept.turns !== 0)
    throw new Error(
      `sahut coverage: the page wrote ${JSON.stringify(kept)} over a database it could not open`,
    );
  if (said.shown === true && said.text === "")
    throw new Error("sahut coverage: the notice is shown with nothing in it");
}

const GRANTED_CAMERA = [
  "--use-fake-device-for-media-stream",
  "--use-fake-ui-for-media-stream",
  "--autoplay-policy=no-user-gesture-required",
];
const ASKED_CAMERA = [
  "--use-fake-device-for-media-stream",
  "--autoplay-policy=no-user-gesture-required",
];

const PASS_NAMES = [
  "drive",
  "refused",
  "missing",
  "unnamed",
  "cancel",
  "clear",
  "list",
  "downgrade",
  "badimport",
  "reloadgap",
];

async function seedPage({ cdp, sessionId }) {
  await cdp.send(
    "Page.addScriptToEvaluateOnNewDocument",
    { source: SEEDED_RANDOM },
    sessionId,
  );
}

// What the page asked the browser for, and what it got back. Installed before any
// page script runs, so the wrapper is in place when the app takes its own copy of
// navigator.mediaDevices.getUserMedia. The page is not modified: this watches the
// call the page already makes.
const MEDIA_PROBE = `
  (() => {
    const devices = navigator.mediaDevices;
    if (!devices || typeof devices.getUserMedia !== "function") return;
    const real = devices.getUserMedia.bind(devices);
    const seen = { calls: [] };
    globalThis.__sahutMedia = seen;
    devices.getUserMedia = async (constraints) => {
      const stream = await real(constraints);
      const settingsOf = (track) => {
        try {
          return track.getSettings ? track.getSettings() : {};
        } catch (error) {
          return {};
        }
      };
      seen.calls.push({
        audio: !!(constraints && constraints.audio),
        video: !!(constraints && constraints.video),
        tracks: stream.getTracks().map((track) => ({
          kind: track.kind,
          readyState: track.readyState,
          enabled: track.enabled,
          settings: settingsOf(track),
        })),
      });
      globalThis.__sahutStream = stream;
      return stream;
    };
  })();
`;

/**
 * Install the media probe, the same way the seed goes in: before the page loads.
 * @param {{cdp: any, sessionId: string}} session
 */
async function probeMedia({ cdp, sessionId }) {
  await cdp.send(
    "Page.addScriptToEvaluateOnNewDocument",
    { source: MEDIA_PROBE },
    sessionId,
  );
}

/**
 * Read the stream the page received and the picture it put on screen, and fail
 * naming whichever part is missing rather than only that something is wrong.
 * @param {(expression: string) => Promise<any>} value the pass's own evaluate helper
 */
async function checkCameraStream(value) {
  const seen = await value(`(async () => {
    const seen = globalThis.__sahutMedia;
    if (!seen || seen.calls.length === 0) return { calls: 0 };
    const call = seen.calls[seen.calls.length - 1];
    const stream = globalThis.__sahutStream;
    const previews = [...document.querySelectorAll("video")].filter(
      (element) => stream && element.srcObject === stream,
    );
    let width = 0;
    let height = 0;
    for (let attempt = 0; attempt < 30 && !(width > 0 && height > 0); attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      for (const element of previews) {
        if (element.videoWidth > 0 && element.videoHeight > 0) {
          width = element.videoWidth;
          height = element.videoHeight;
        }
      }
    }
    return {
      calls: seen.calls.length,
      call,
      previews: previews.length,
      width,
      height,
      live: !!stream && stream.active,
    };
  })()`);
  const missing = [];
  if (!seen.calls) {
    missing.push("the page never called getUserMedia");
  } else {
    const tracks = seen.call.tracks || [];
    const video = tracks.find((track) => track.kind === "video");
    const audio = tracks.find((track) => track.kind === "audio");
    if (!video) missing.push("the stream carries no video track");
    else {
      if (video.readyState !== "live")
        missing.push(`the video track is ${video.readyState}, not live`);
      if (!(video.settings.width > 0))
        missing.push("the video track reports no width");
      if (!(video.settings.height > 0))
        missing.push("the video track reports no height");
    }
    if (!audio) missing.push("the stream carries no audio track");
    else {
      if (audio.readyState !== "live")
        missing.push(`the audio track is ${audio.readyState}, not live`);
      if (!(audio.settings.sampleRate > 0))
        missing.push("the audio track reports no sample rate");
    }
    if (!seen.live) missing.push("the stream the page holds is not active");
    if (!seen.previews)
      missing.push("no video element on the page is showing the stream");
    if (!(seen.width > 0 && seen.height > 0))
      missing.push(
        `the preview has no picture (videoWidth ${seen.width}, videoHeight ${seen.height})`,
      );
  }
  if (missing.length > 0)
    throw new Error(
      `sahut coverage: the stream the page received is not a picture and a sound - ${missing.join("; ")}`,
    );
  return seen;
}

/**
 * One pass: one page load with its own setup. They are separate loads because a
 * refused camera and a granted one cannot share a page, and they are separate
 * runs because four loads in one process outlast the time a single command is
 * given. Each writes a report of its own; `--merge` puts them together.
 * @param {string} name
 * @param {string} origin
 * @returns {Promise<any>}
 */
function runPass(name, origin) {
  const base = { url: `${origin}/`, origin };
  if (name === "drive") {
    return collect({
      ...base,
      settleMs: 2000,
      setup: drive,
      beforeNavigate: async ({ cdp, sessionId }) => {
        await seedPage({ cdp, sessionId });
        await probeMedia({ cdp, sessionId });
      },
      chromeArgs: GRANTED_CAMERA,
    });
  }
  if (name === "refused") {
    return collect({
      ...base,
      settleMs: 1500,
      setup: driveDeniedCamera,
      chromeArgs: ASKED_CAMERA,
      // One hook, because an object literal keeps only the last beforeNavigate: the seed has to go in
      // here as well as the refused permissions, or this pass is the one pass that is not seeded.
      beforeNavigate: async ({ cdp, sessionId }) => {
        await seedPage({ cdp, sessionId });
        await cdp.send("Browser.setPermission", {
          permission: { name: "camera" },
          setting: "denied",
          origin,
        });
        await cdp.send("Browser.setPermission", {
          permission: { name: "microphone" },
          setting: "denied",
          origin,
        });
      },
    });
  }
  if (name === "missing") {
    return collect({
      ...base,
      settleMs: 1500,
      setup: driveMissingClips,
      beforeNavigate: seedPage,
      chromeArgs: GRANTED_CAMERA,
    });
  }
  if (name === "badimport") {
    return collect({
      ...base,
      settleMs: 1500,
      setup: driveBadImport,
      beforeNavigate: seedPage,
      chromeArgs: GRANTED_CAMERA,
    });
  }
  if (name === "downgrade") {
    return collect({
      ...base,
      settleMs: 1500,
      setup: driveDowngrade,
      beforeNavigate: seedPage,
      chromeArgs: GRANTED_CAMERA,
    });
  }
  if (name === "reloadgap") {
    return collect({
      ...base,
      settleMs: 1500,
      setup: driveReloadGap,
      beforeNavigate: seedPage,
      chromeArgs: GRANTED_CAMERA,
    });
  }
  if (name === "list") {
    return collect({
      ...base,
      settleMs: 1500,
      setup: driveList,
      beforeNavigate: seedPage,
      chromeArgs: GRANTED_CAMERA,
    });
  }
  if (name === "clear") {
    return collect({
      ...base,
      settleMs: 1500,
      setup: driveClear,
      beforeNavigate: seedPage,
      chromeArgs: GRANTED_CAMERA,
    });
  }
  if (name === "cancel") {
    return collect({
      ...base,
      settleMs: 1500,
      setup: driveCancel,
      beforeNavigate: seedPage,
      chromeArgs: GRANTED_CAMERA,
    });
  }
  if (name === "unnamed") {
    return collect({
      ...base,
      settleMs: 1500,
      setup: driveUnnamed,
      beforeNavigate: seedPage,
      chromeArgs: GRANTED_CAMERA,
    });
  }
  throw new Error(`sahut coverage: there is no pass called ${name}`);
}

/**
 * Every pass measures the same page from a different start, so a script's
 * ranges are the same script's ranges: merge them by offset, keeping the higher
 * count.
 * @param {any[]} reports
 * @returns {any[]}
 */
/**
 * The per-file figures of two runs, compared: a pass is stable when every file reports the same
 * covered and total counts both times.
 * @param {any} first
 * @param {any} second
 * @returns {string[]} one line per file that moved
 */
/** Each script's covered and total ranges, keyed by the path the page asked for. */
function figuresByFile(report) {
  const out = new Map();
  for (const script of report.scripts) {
    let covered = 0;
    let total = 0;
    for (const fn of script.functions) {
      for (const range of fn.ranges) {
        total += 1;
        if (range.count > 0) covered += 1;
      }
    }
    out.set(new URL(script.url).pathname, { covered, total });
  }
  return out;
}

/**
 * How far the two runs moved, in ranges: the largest change in covered or total across the files.
 * A file one run reported and the other did not is not a small move, so it is unbounded.
 * @param {any} first
 * @param {any} second
 * @returns {number}
 */
function movementOf(first, second) {
  const a = figuresByFile(first);
  const b = figuresByFile(second);
  let movement = 0;
  for (const name of new Set([...a.keys(), ...b.keys()])) {
    const one = a.get(name);
    const two = b.get(name);
    if (!one || !two) return Infinity;
    movement = Math.max(
      movement,
      Math.abs(one.covered - two.covered),
      Math.abs(one.total - two.total),
    );
  }
  return movement;
}

/** A hash of the files a run measured, so two runs can be known to have measured one tree. */
function sourceHash(report) {
  const paths = [...figuresByFile(report).keys()]
    .map((p) => p.replace(/^\//, ""))
    .sort();
  const pairs = [];
  for (const one of paths) {
    const abs = path.join(ROOT, one);
    if (!fs.existsSync(abs)) continue;
    try {
      const blob = execFileSync("git", ["hash-object", abs], {
        cwd: ROOT,
        encoding: "utf8",
      }).trim();
      pairs.push(`${one}:${blob}`);
    } catch {
      // not a git checkout: this run has no source to be known by
    }
  }
  if (!pairs.length) return null;
  return crypto.createHash("sha256").update(pairs.join("\n")).digest("hex");
}

// What each pass has been seen to move by, and the pair of runs that showed it. The tolerance is
// read from this record and never from the run being judged: a run that widened it and then
// passed on it would excuse itself.
const STABILITY_RECORD = path.join(
  __dirname,
  "browser-coverage-stability.json",
);

function readStability() {
  try {
    const doc = JSON.parse(fs.readFileSync(STABILITY_RECORD, "utf8"));
    doc.passes = doc.passes || {};
    return doc;
  } catch {
    return { passes: {} };
  }
}

function writeStability(record) {
  fs.writeFileSync(STABILITY_RECORD, JSON.stringify(record, null, 2) + "\n");
}

function compareFigures(first, second) {
  const byFile = (report) => {
    const out = new Map();
    for (const script of report.scripts) {
      let covered = 0;
      let total = 0;
      for (const fn of script.functions) {
        for (const range of fn.ranges) {
          total += 1;
          if (range.count > 0) covered += 1;
        }
      }
      out.set(new URL(script.url).pathname, {
        file: new URL(script.url).pathname,
        covered,
        total,
      });
    }
    return out;
  };
  const a = byFile(first);
  const b = byFile(second);
  const differences = [];
  for (const name of new Set([...a.keys(), ...b.keys()])) {
    const one = a.get(name);
    const two = b.get(name);
    if (!one || !two) {
      differences.push(`${name}: reported by one run and not the other`);
      continue;
    }
    if (one.covered !== two.covered || one.total !== two.total) {
      differences.push(
        `${name}: ${one.covered}/${one.total} then ${two.covered}/${two.total}`,
      );
    }
  }
  return differences;
}

function mergeScripts(reports) {
  // Keyed by the file's path, not by its URL: each pass runs on its own port, so
  // the same script arrives with a different origin from every pass.
  //
  // A pass reports a function's blocks differently from another pass: a block that only one
  // of them entered is a range the other does not carry at all. Merging range by range, and
  // keeping a range that only one report has with the count that report gave it, lets a
  // narrower block with a zero shadow a wider block another pass covered - the count is
  // lost, and a report with more ranges ends up with fewer covered. So the ranges are
  // merged as a tree: a range's count is the highest count any report gives it, directly or
  // through the innermost range of that report which contains it.
  const byUrl = new Map();
  const span = (f) => {
    let start = Infinity;
    let end = -Infinity;
    for (const range of f.ranges) {
      start = Math.min(start, range.startOffset);
      end = Math.max(end, range.endOffset);
    }
    return `${f.functionName}@${start}-${end}`;
  };

  for (const report of reports) {
    for (const script of report.scripts) {
      const pathname = new URL(script.url).pathname;
      if (!pathname.startsWith("/app/")) continue;
      let entry = byUrl.get(pathname);
      if (!entry) {
        entry = {
          url: script.url,
          scriptId: script.scriptId,
          functions: new Map(),
        };
        byUrl.set(pathname, entry);
      }
      for (const fn of script.functions) {
        const key = span(fn);
        let merged = entry.functions.get(key);
        if (!merged) {
          merged = {
            functionName: fn.functionName,
            isBlockCoverage: fn.isBlockCoverage,
            reports: [],
          };
          entry.functions.set(key, merged);
        }
        merged.reports.push(fn.ranges);
      }
    }
  }

  const out = [];
  for (const [pathname, entry] of byUrl) {
    const functions = [];
    for (const merged of entry.functions.values()) {
      const keys = new Map();
      for (const ranges of merged.reports) {
        for (const range of ranges) {
          keys.set(`${range.startOffset}-${range.endOffset}`, {
            startOffset: range.startOffset,
            endOffset: range.endOffset,
          });
        }
      }
      const ranges = [];
      for (const [key, range] of keys) {
        let count = 0;
        for (const reported of merged.reports) {
          let best = null;
          for (const candidate of reported) {
            if (
              candidate.startOffset <= range.startOffset &&
              range.endOffset <= candidate.endOffset
            ) {
              if (
                best === null ||
                candidate.endOffset - candidate.startOffset <
                  best.endOffset - best.startOffset
              )
                best = candidate;
            }
          }
          if (best !== null) count = Math.max(count, best.count);
        }
        ranges.push({ ...range, count });
      }
      ranges.sort(
        (a, b) => a.startOffset - b.startOffset || b.endOffset - a.endOffset,
      );
      functions.push({
        functionName: merged.functionName,
        isBlockCoverage: merged.isBlockCoverage,
        ranges,
      });
    }
    out.push({ url: entry.url, scriptId: entry.scriptId, functions });
  }
  return out;
}

/**
 * @param {any[]} merged
 * @param {string} outFile
 * @returns {number} the covered ranges
 */
function writeReport(merged, outFile) {
  const files = [];
  for (const script of merged) {
    const file = path.join(ROOT, new URL(script.url).pathname);
    if (!fs.existsSync(file)) continue;
    let covered = 0;
    let total = 0;
    for (const fn of script.functions) {
      for (const range of fn.ranges) {
        total += 1;
        if (range.count > 0) covered += 1;
      }
    }
    files.push({ file: path.relative(ROOT, file), covered, total });
  }
  files.sort((a, b) => a.file.localeCompare(b.file));
  const covered = files.reduce((n, f) => n + f.covered, 0);
  const total = files.reduce((n, f) => n + f.total, 0);

  fs.writeFileSync(
    outFile,
    JSON.stringify({ scripts: merged, files }, null, 1),
  );
  console.log(
    `browser coverage: ${files.length} page files, ranges ${covered}/${total}`,
  );
  for (const f of files) console.log(`  ${f.file} ${f.covered}/${f.total}`);
  console.log(`  written to ${outFile}`);
  return covered;
}

async function main() {
  const args = process.argv.slice(2);
  const flag = (name) => {
    const at = args.indexOf(name);
    return at > -1 ? args[at + 1] : null;
  };
  // The passes this file runs, asked of the file rather than written down again in the workflow.
  // The stability step used to carry its own list and it left one pass out, which is the hole the
  // step exists to close: a figure that is the merge of ten passes is only a measurement if all ten
  // are stable (31 December 2026).
  if (args.includes("--passes")) {
    for (const name of PASS_NAMES) console.log(name);
    return 0;
  }
  const outFile = flag("--out") ?? path.join(ROOT, "coverage-browser.json");
  const mergeAt = args.indexOf("--merge");
  if (mergeAt > -1) {
    // The reports stop at the next flag: everything after `--merge` is a report
    // until one starts with a dash, and `--out`'s value is not one of them.
    const partials = [];
    for (const arg of args.slice(mergeAt + 1)) {
      if (arg.startsWith("--")) break;
      partials.push(arg);
    }
    if (partials.length === 0) {
      console.error("browser coverage: --merge needs the reports to merge");
      return 2;
    }
    const reports = partials.map((file) =>
      JSON.parse(fs.readFileSync(file, "utf8")),
    );
    writeReport(mergeScripts(reports), outFile);
    return 0;
  }

  const only = flag("--pass");
  const names = only === null ? PASS_NAMES : [only];

  // Two runs of one pass have to report the same figures. A pass whose figure moves between
  // runs of the same tree is a pass whose numbers cannot be compared across changes, and the
  // move is invisible in any single run: one sample looks like a measurement. This is the check
  // that makes the rest of the figure mean something, which is why it is worth more than the
  // number it guards.
  const stability = flag("--stability");
  if (stability !== null) {
    const server = await serve(ROOT);
    const origin = `http://127.0.0.1:${server.address().port}`;
    try {
      let first;
      let second;
      try {
        first = await runPass(stability, origin);
        second = await runPass(stability, origin);
      } catch (error) {
        // A run that dies is its own failure and says so: reading it as instability would send
        // whoever reads this looking for a figure that moved, when what happened is that there
        // is no figure at all.
        console.error(
          `browser coverage: ${stability} did not finish, so there are no two figures to compare: ${error.message}`,
        );
        return 1;
      }
      const differences = compareFigures(first, second);
      const movement = movementOf(first, second);
      const source = sourceHash(first);
      const record = readStability();
      const before = record.passes[stability];
      const sameSource = Boolean(before && source && before.source === source);
      // The jitter is the instrument's, not the code's: V8 compiles one more nested block lazily in
      // one run than the other, and which file it is compiling does not change how often it does
      // that. So the tolerance is what this pass has been seen to move by, read from any pair ever
      // recorded and applied at every tree - a new stage does not make it a different instrument.
      const tolerance = (before && before.tolerance) || 0;
      const from =
        before && before.pair ? before.pair : "no pair measured a move yet";
      const pair =
        sameSource || !before || !before.source
          ? from
          : `${from} - a different source than this tree's, because the jitter is the instrument's and not the code's`;
      const measured = [...figuresByFile(first).values()].reduce(
        (sum, one) => sum + one.total,
        0,
      );
      const share = measured ? (100 * tolerance) / measured : 0;
      console.log(
        `browser coverage: ${stability} moved ${movement} between two runs of this tree, ` +
          `tolerance ${tolerance} of ${measured} ranges (${share.toFixed(1)}%) (${pair})`,
      );
      // The figures are observations whether or not they pass, so the record learns from both
      // runs; the verdict is what the check exists for. A tree with no recorded pair starts at
      // zero and takes its first pair with it, which is why the first disagreement on a new tree
      // is a red rather than a silent widening.
      // The figures are observations whether or not they pass, so the record learns from both; the
      // verdict is the check. It widens only from a pair of runs of one tree, never from a move seen
      // at a tree nobody has measured twice.
      const widened =
        sameSource && Number.isFinite(movement) && movement > tolerance;
      record.passes[stability] = {
        tolerance: widened ? movement : tolerance,
        source,
        pair: widened
          ? `${differences[0] || "no file moved"} - ${stability} measured twice on the same tree` +
            (source ? ` at source ${source.slice(0, 12)}` : "")
          : before && before.pair
            ? before.pair
            : `${differences[0] || "no file moved"} - ${stability} measured twice on the same tree`,
      };
      writeStability(record);
      if (movement > tolerance) {
        console.error(
          `browser coverage: ${stability} moved more than this tree has been seen to move, on two runs of it`,
        );
        for (const line of differences) console.error(`  ${line}`);
        return 1;
      }
      console.log(
        `browser coverage: ${stability} reported the same figures on two runs, within a tolerance of ${tolerance}`,
      );
      console.log(
        "browser coverage: a stable figure is not the highest one - the drive pass pins the clear " +
          "sheet's words, so it exercises one of the two phrases and the other arm's range is " +
          "carried by the unit tests and the browser gate's cross-check, not by this pass",
      );
      return 0;
    } finally {
      server.close();
    }
  }
  const server = await serve(ROOT);
  const origin = `http://127.0.0.1:${server.address().port}`;
  try {
    const reports = [];
    const errors = [];
    for (const name of names) {
      const report = await runPass(name, origin);
      reports.push(report);
      errors.push(...report.consoleErrors);
    }
    writeReport(mergeScripts(reports), outFile);
    if (errors.length)
      console.log(`  page errors: ${errors.slice(0, 3).join(" | ")}`);
    return 0;
  } finally {
    server.close();
  }
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (err) => {
    console.error(`browser coverage failed: ${err.stack || err.message}`);
    process.exitCode = 1;
  },
);
