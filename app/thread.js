// The thread model. A thread is the container; a turn is one recorded reply in
// it. Everything here is a pure function over plain objects: order, sides and
// merging are decided in one place, and nothing touches the DOM, storage or the
// network, so each rule is testable on its own.

export const ME = "me";
export const THEM = "them";

// What a side is called before anyone has a name. Two unnamed sides in one
// thread are numbered, so the thread still reads as a conversation.
export const ANON = "Anon";

const AUTHORS = [ME, THEM];

/**
 * A short id. `random` is injectable so a test can pin the result.
 * @param {string} kind
 * @param {number} now
 * @param {() => number} random
 * @returns {string}
 */
export function makeId(kind, now, random = Math.random) {
  const tail = Math.floor(random() * 0x100000000)
    .toString(36)
    .padStart(7, "0");
  return `${kind}-${now.toString(36)}-${tail}`;
}

/**
 * The title a new thread starts with: the day and minute it was made.
 * @param {number} now
 * @param {{locale?: string, timeZone?: string}} options
 * @returns {string}
 */
export function defaultTitle(now, options = {}) {
  const stamp = new Intl.DateTimeFormat(options.locale ?? "en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: options.timeZone,
  }).format(new Date(now));
  return `Thread ${stamp}`;
}

/**
 * @param {number} now
 * @param {() => number} random
 * @param {string} myName
 * @returns {{id: string, title: string, createdAt: number, updatedAt: number,
 *   archived: boolean, myName: string, theirName: string}}
 */
export function createThread(now, random = Math.random, myName = "") {
  return {
    id: makeId("th", now, random),
    title: defaultTitle(now),
    createdAt: now,
    updatedAt: now,
    archived: false,
    myName,
    theirName: "",
    people: [{ id: makeId("pp", now, random), name: "" }],
  };
}

/**
 * A thread stored before threads had people, or read from a file that names one
 * other side: give it the list it should have had.
 * @param {any} thread
 * @param {() => number} random
 * @returns {any}
 */
export function withPeople(thread, random = Math.random) {
  const carried = Array.isArray(thread.people) ? thread.people : [];
  if (carried.length > 0) {
    return thread;
  }
  const name = thread.theirName ?? "";
  return {
    ...thread,
    people: [{ id: makeId("pp", thread.createdAt ?? 0, random), name }],
  };
}

/**
 * @param {any} thread
 * @param {string} name
 * @param {number} now
 * @param {() => number} random
 * @returns {any} the thread with one more person in it
 */
export function addPerson(thread, name, now, random = Math.random) {
  const people = [...(thread.people ?? [])];
  people.push({ id: makeId("pp", now, random), name });
  return {
    ...thread,
    people,
    theirName: people[0].name,
    updatedAt: now,
  };
}

/**
 * What to call the person who recorded one reply: you, or whichever of the
 * people in the thread it was.
 * @param {any} thread
 * @param {any} turn
 * @returns {string}
 */
export function speakerName(thread, turn) {
  if (turn.author === ME) {
    return sideLabel(thread, ME);
  }
  const people = thread.people ?? [];
  const named = people.find((item) => item.id === turn.personId);
  const person = named === undefined ? people[0] : named;
  if (person === undefined) {
    return sideLabel(thread, THEM);
  }
  if (person.name === "") {
    return sideLabel(thread, THEM);
  }
  return person.name;
}

/**
 * What to call one side of a thread: the name it carries, or a neutral label
 * while nobody has said who they are.
 * @param {{myName?: string, theirName?: string}} thread
 * @param {string} author
 * @returns {string}
 */
export function sideLabel(thread, author) {
  const mine = thread.myName ?? "";
  const theirs = thread.theirName ?? "";
  const both = mine === "" && theirs === "";
  if (author === ME) {
    if (mine !== "") {
      return mine;
    }
    return both ? `${ANON} 1` : ANON;
  }
  if (theirs !== "") {
    return theirs;
  }
  return both ? `${ANON} 2` : ANON;
}

/**
 * @param {any} thread
 * @param {string} name
 * @param {number} now
 * @returns {any}
 */
export function withMyName(thread, name, now) {
  return { ...thread, myName: name, updatedAt: now };
}

/**
 * @param {{threadId: string, author: string, mimeType: string, durationMs: number,
 *   sizeBytes: number, now: number, random?: () => number}} input
 * @returns {{id: string, threadId: string, author: string, mimeType: string,
 *   durationMs: number, sizeBytes: number, createdAt: number}}
 */
export function createTurn(input) {
  const { threadId, author, mimeType, durationMs, sizeBytes, now } = input;
  const random = input.random ?? Math.random;
  if (!AUTHORS.includes(author)) {
    throw new Error(`unknown side: ${author}`);
  }
  return {
    id: makeId("tn", now, random),
    threadId,
    author,
    mimeType,
    durationMs,
    sizeBytes,
    createdAt: now,
  };
}

/**
 * Turns in the order they were recorded, with the id as a tie-break so two
 * turns made in the same millisecond still have one stable order.
 * @param {{createdAt: number, id: string}[]} turns
 * @returns {any[]}
 */
export function orderTurns(turns) {
  return [...turns].sort(
    (a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1),
  );
}

/**
 * Whose turn it is: the other side of the last reply. An empty thread is yours.
 * @param {{author: string}[]} turns
 * @returns {string}
 */
export function nextAuthor(turns) {
  if (turns.length === 0) {
    return ME;
  }
  const last = orderTurns(turns).at(-1);
  return last.author === ME ? THEM : ME;
}

/**
 * @param {{author: string, durationMs: number, createdAt: number}[]} turns
 * @returns {{turns: number, mine: number, theirs: number, totalMs: number,
 *   lastAt: number|null}}
 */
export function summarize(turns) {
  const ordered = orderTurns(turns);
  const mine = ordered.filter((turn) => turn.author === ME).length;
  return {
    turns: ordered.length,
    mine,
    theirs: ordered.length - mine,
    totalMs: ordered.reduce((sum, turn) => sum + turn.durationMs, 0),
    lastAt: ordered.length === 0 ? null : ordered.at(-1).createdAt,
  };
}

/**
 * Swap the sides. A thread file says "me" for whoever recorded it, so on
 * import the file's "me" is the other person and its "them" is you.
 * @param {{author: string}[]} turns
 * @returns {any[]}
 */
export function flipAuthors(turns) {
  return turns.map((turn) => ({
    ...turn,
    author: turn.author === ME ? THEM : ME,
  }));
}

/**
 * Union by turn id, keeping the copy already on the device, in order.
 * @param {any[]} local
 * @param {any[]} incoming
 * @returns {any[]}
 */
export function mergeTurns(local, incoming) {
  const byId = new Map(local.map((turn) => [turn.id, turn]));
  for (const turn of incoming) {
    if (!byId.has(turn.id)) {
      byId.set(turn.id, turn);
    }
  }
  return orderTurns([...byId.values()]);
}

/**
 * Add or replace one thread, most recently touched first.
 * @param {any[]} threads
 * @param {any} thread
 * @returns {any[]}
 */
export function upsertThread(threads, thread) {
  const rest = threads.filter((other) => other.id !== thread.id);
  return [...rest, thread].sort((a, b) => b.updatedAt - a.updatedAt);
}

/**
 * @param {any} thread
 * @param {number} now
 * @returns {any}
 */
export function archiveThread(thread, now) {
  return { ...thread, archived: true, updatedAt: now };
}

/**
 * @param {any} thread
 * @param {number} now
 * @returns {any}
 */
export function restoreThread(thread, now) {
  return { ...thread, archived: false, updatedAt: now };
}

/**
 * A blank title keeps the old one: a thread with no name cannot be found again.
 * @param {any} thread
 * @param {string} title
 * @param {number} now
 * @returns {any}
 */
export function renameThread(thread, title, now) {
  const trimmed = title.trim();
  return {
    ...thread,
    title: trimmed === "" ? thread.title : trimmed,
    updatedAt: now,
  };
}

/**
 * Milliseconds as a clock: 0:07, 1:12.
 * @param {number} ms
 * @returns {string}
 */
export function clock(ms) {
  const total = Math.round(ms / 1000);
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}
