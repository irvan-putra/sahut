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
  return `Bonfire ${stamp}`;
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
  const myName = typeof thread.myName === "string" ? thread.myName : "";
  const theirName =
    typeof thread.theirName === "string" ? thread.theirName : "";
  if (
    carried.length > 0 &&
    myName === thread.myName &&
    theirName === thread.theirName
  ) {
    return thread;
  }
  const fixed = { ...thread, myName, theirName };
  if (carried.length > 0) {
    return fixed;
  }
  return {
    ...fixed,
    people: [
      { id: makeId("pp", thread.createdAt ?? 0, random), name: theirName },
    ],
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
 * What a file calls the person who recorded one reply: the sender for the
 * file's own replies, and the person the file points at for the rest.
 * @param {any} fileThread
 * @param {any} turn
 * @returns {string}
 */
function fileSpeaker(fileThread, turn) {
  const sender = (fileThread.myName ?? "").trim();
  if (turn.author === ME) {
    return sender;
  }
  const people = fileThread.people ?? [];
  const named = people.find((person) => person.id === turn.personId);
  if (named !== undefined && named.name !== "") {
    return named.name;
  }
  // a reply that does not say which person made it: anyone in the file but the
  // sender, which is the only other side a file of two has
  const other = people.find(
    (person) => person.name !== "" && person.name !== sender,
  );
  const person = other ?? people[0];
  if (person !== undefined && person.name !== "") {
    return person.name;
  }
  return (fileThread.theirName ?? "").trim();
}

/**
 * Bring a file's thread together with the one on this device. The people in the
 * file are people here too, a reply whose speaker is you is yours, and a reply
 * already on the device wins over the copy in the file.
 * @param {{local: any | null, incoming: {thread: any, turns: any[]},
 *   myName: string, now: number, random?: () => number}} input
 * @returns {{thread: any, turns: any[]}}
 */
export function importInto(input) {
  const { local, incoming, myName, now } = input;
  const random = input.random ?? Math.random;
  const mine = (myName ?? "").trim();
  const people = [...(local?.people ?? [])];
  /** @param {string} name */
  const personFor = (name) => {
    const found = people.find((person) => person.name === name);
    if (found !== undefined) {
      return found;
    }
    // the count keeps two people added in the same millisecond apart, even
    // when a test pins random
    const person = {
      id: `${makeId("pp", now, random)}-${people.length}`,
      name,
    };
    people.push(person);
    return person;
  };
  const incomingTurns = [];
  for (const turn of incoming.turns) {
    const speaker = fileSpeaker(incoming.thread, turn);
    if (speaker !== "" && speaker === mine) {
      incomingTurns.push({ ...turn, author: ME, personId: undefined });
      continue;
    }
    if (speaker !== "") {
      incomingTurns.push({
        ...turn,
        author: THEM,
        personId: personFor(speaker).id,
      });
      continue;
    }
    // nobody in the file has a name: the two sides swap, as they always did
    if (turn.author === ME) {
      incomingTurns.push({ ...turn, author: THEM, personId: personFor("").id });
    } else {
      incomingTurns.push({ ...turn, author: ME, personId: undefined });
    }
  }
  const thread = {
    id: incoming.thread.id,
    title:
      local === undefined || local === null
        ? incoming.thread.title
        : local.title,
    createdAt:
      local === undefined || local === null
        ? incoming.thread.createdAt
        : local.createdAt,
    updatedAt: now,
    archived: false,
    myName: local === undefined || local === null ? mine : local.myName,
    theirName: people[0] === undefined ? "" : people[0].name,
    people,
  };
  // The union with what is already here, by reply id, keeping the copy on this device and in order:
  // importing the same file twice adds nothing, and a file that carries replies this device has
  // never seen adds exactly those.
  return { thread, turns: mergeTurns(input.localTurns ?? [], incomingTurns) };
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
