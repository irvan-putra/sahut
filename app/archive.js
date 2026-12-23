// The thread file: one thread and its videos as a single JSON file two people
// pass back and forth. Nothing here talks to a server; the file is the only way
// a thread travels.
//
// Reading never throws: a file that cannot be read comes back as a message, so
// the page can put the reason on screen instead of a stack trace.

import { ME, THEM, orderTurns } from "./thread.js";

export const FORMAT = "sahut-thread";
// one file holding every bonfire, which is what a reader keeps before clearing
// the browser
export const COPY_FORMAT = "sahut-copy";
export const VERSION = 3;

/**
 * @param {Uint8Array} bytes
 * @returns {string}
 */
export function bytesToBase64(bytes) {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

/**
 * @param {string} text
 * @returns {Uint8Array}
 */
export function base64ToBytes(text) {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

/**
 * @param {string} message
 * @returns {{ok: false, message: string}}
 */
function bad(message) {
  return { ok: false, message };
}

/**
 * One thread and every turn in it, with the video inline.
 * @param {any} thread
 * @param {any[]} turns
 * @param {number} now
 * @returns {Promise<any>}
 */
export async function toArchive(thread, turns, now = Date.now()) {
  const out = [];
  for (const turn of orderTurns(turns)) {
    const bytes = new Uint8Array(await turn.blob.arrayBuffer());
    const written = {
      id: turn.id,
      author: turn.author,
      mimeType: turn.mimeType,
      durationMs: turn.durationMs,
      createdAt: turn.createdAt,
      data: bytesToBase64(bytes),
    };
    if (typeof turn.personId === "string" && turn.personId !== "") {
      written.personId = turn.personId;
    }
    out.push(written);
  }
  return {
    format: FORMAT,
    version: VERSION,
    exportedAt: new Date(now).toISOString(),
    thread: {
      id: thread.id,
      title: thread.title,
      createdAt: thread.createdAt,
      updatedAt: thread.updatedAt,
      myName: thread.myName ?? "",
      theirName: thread.theirName ?? "",
      // every person in the thread, not just the other side: a thread of four
      // travels with all four, so it can be passed to any of them
      people: (thread.people ?? []).map((person) => ({
        id: person.id,
        name: person.name,
      })),
    },
    turns: out,
  };
}

/**
 * @param {unknown} value
 * @param {number} fallback
 * @returns {number}
 */
function numberOr(value, fallback) {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

/**
 * @param {unknown} value
 * @returns {string} the name the file carries, or "" when it carries none
 */
function nameOr(value) {
  return typeof value === "string" ? value : "";
}

/**
 * @param {any} raw
 * @param {number} index
 * @returns {{ok: true, turn: any} | {ok: false, message: string}}
 */
function readTurn(raw, index) {
  const where = `turn ${index + 1}`;
  if (raw === null || typeof raw !== "object") {
    return bad(`${where} is not a turn.`);
  }
  if (raw.author !== ME && raw.author !== THEM) {
    return bad(`${where} does not say whose reply it is.`);
  }
  if (typeof raw.mimeType !== "string" || raw.mimeType === "") {
    return bad(`${where} does not say what kind of video it is.`);
  }
  if (typeof raw.data !== "string" || raw.data === "") {
    return bad(`${where} has no video in it.`);
  }
  let bytes;
  try {
    bytes = base64ToBytes(raw.data);
  } catch {
    return bad(`${where} carries video that is not base64.`);
  }
  if (bytes.length === 0) {
    return bad(`${where} carries an empty video.`);
  }
  const turn = {
    id:
      typeof raw.id === "string" && raw.id !== ""
        ? raw.id
        : `imported-${index}`,
    author: raw.author,
    mimeType: raw.mimeType,
    durationMs: numberOr(raw.durationMs, 0),
    createdAt: numberOr(raw.createdAt, 0),
    sizeBytes: bytes.length,
    bytes,
  };
  if (typeof raw.personId === "string" && raw.personId !== "") {
    turn.personId = raw.personId;
  }
  return { ok: true, turn };
}

/**
 * The people a file names. A file from before threads had people names one
 * other side, which is one person.
 * @param {any} thread
 * @returns {{id: string, name: string}[]}
 */
function readPeople(thread) {
  const people = [];
  if (Array.isArray(thread.people)) {
    for (const [index, person] of thread.people.entries()) {
      if (person === null || typeof person !== "object") {
        continue;
      }
      const name = nameOr(person.name);
      people.push({
        id:
          typeof person.id === "string" && person.id !== ""
            ? person.id
            : `pp-${index}`,
        name,
      });
    }
  }
  if (people.length === 0) {
    const name = nameOr(thread.theirName);
    if (name !== "" || thread.people === undefined) {
      people.push({ id: "pp-0", name });
    }
  }
  return people;
}

/**
 * Read a thread file. Every rejection names what is wrong with the file.
 * @param {string} text
 * @returns {{ok: true, thread: any, turns: any[]} | {ok: false, message: string}}
 */
export function parseArchive(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return bad("This file is not JSON, so it is not a sahut bonfire.");
  }
  if (data === null || typeof data !== "object" || data.format !== FORMAT) {
    return bad("This file is not a sahut bonfire.");
  }
  if (typeof data.version !== "number" || data.version < 1) {
    return bad("This bonfire file has no version.");
  }
  if (data.version > VERSION) {
    return bad(
      `This bonfire was written by a newer sahut (file version ${data.version}; this page reads up to ${VERSION}). Update the page and try again.`,
    );
  }
  const thread = data.thread;
  if (
    thread === null ||
    typeof thread !== "object" ||
    typeof thread.id !== "string" ||
    typeof thread.title !== "string"
  ) {
    return bad("This bonfire file has no bonfire in it.");
  }
  if (!Array.isArray(data.turns)) {
    return bad("This bonfire file has no list of replies.");
  }
  const turns = [];
  for (let index = 0; index < data.turns.length; index += 1) {
    const read = readTurn(data.turns[index], index);
    if (!read.ok) {
      return read;
    }
    turns.push(read.turn);
  }
  return {
    ok: true,
    thread: {
      id: thread.id,
      title: thread.title,
      createdAt: numberOr(thread.createdAt, 0),
      updatedAt: numberOr(thread.updatedAt, 0),
      archived: false,
      myName: nameOr(thread.myName),
      theirName: nameOr(thread.theirName),
      people: readPeople(thread),
    },
    turns: orderTurns(turns),
  };
}

/**
 * One file with every bonfire in it: the copy a reader downloads before
 * clearing this browser.
 * @param {{thread: any, turns: any[]}[]} entries
 * @param {number} now
 * @returns {Promise<any>}
 */
export async function toCopy(entries, now = Date.now()) {
  const threads = [];
  for (const entry of entries) {
    threads.push(await toArchive(entry.thread, entry.turns, now));
  }
  return {
    format: COPY_FORMAT,
    version: 1,
    exportedAt: new Date(now).toISOString(),
    threads,
  };
}

/**
 * Read a copy file, or null when the text is not one.
 * @param {string} text
 * @returns {{ok: true, archives: any[]} | {ok: false, message: string} | null}
 */
export function copyOf(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  if (
    data === null ||
    typeof data !== "object" ||
    data.format !== COPY_FORMAT
  ) {
    return null;
  }
  if (!Array.isArray(data.threads) || data.threads.length === 0) {
    return bad("This copy file has no bonfires in it.");
  }
  const archives = [];
  for (const item of data.threads) {
    const read = parseArchive(JSON.stringify(item));
    if (!read.ok) {
      return read;
    }
    archives.push(read);
  }
  return { ok: true, archives };
}

/**
 * The file name to save a thread as: its title, and the day it was exported.
 * @param {any} thread
 * @param {number} now
 * @returns {string}
 */
export function archiveFilename(thread, now = Date.now()) {
  const slug = thread.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  const date = new Date(now).toISOString().slice(0, 10).replace(/-/g, "");
  return `sahut-${slug === "" ? "thread" : slug}-${date}.json`;
}
