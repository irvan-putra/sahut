// The example threads on the home page. Every clip is a drawing recorded off a
// canvas and spoken by a local voice, not a recording of a person: see
// examples/README.md. Baja, Kait and Oceh are original characters, made up for
// these examples, and are not affiliated with anyone.
//
// Two of the examples have more than two people in the thread, because a thread
// with only two sides says nothing about what this is for: someone records,
// several people add a reply in turn, and it plays back as one thread with each
// voice separate. A turn names its speaker when the speaker is not simply "the
// other side"; `author` still says whose side of the page the reply is on.

export const EXAMPLES = [
  {
    id: "baja",
    title: "Baja: moving a call",
    note: "Baja moves the call. Dry, precise, unimpressed.",
    theirName: "Baja",
    linkText: "Baja",
    turns: [
      {
        id: "ex-baja-1",
        author: "them",
        src: "examples/baja-1.webm",
        durationMs: 2721,
      },
      {
        id: "ex-baja-2",
        author: "me",
        src: "examples/baja-2.webm",
        durationMs: 1459,
      },
    ],
  },
  {
    id: "kait",
    title: "Kait: a small ask",
    note: "Kait needs a look at a patch before tonight.",
    theirName: "Kait",
    linkText: "Kait",
    turns: [
      {
        id: "ex-kait-1",
        author: "them",
        src: "examples/kait-1.webm",
        durationMs: 2283,
      },
      {
        id: "ex-kait-2",
        author: "me",
        src: "examples/kait-2.webm",
        durationMs: 1505,
      },
    ],
  },
  {
    id: "oceh",
    title: "Oceh: a fix landed",
    note: "Oceh reports a fix, and keeps reporting it.",
    theirName: "Oceh",
    linkText: "Oceh",
    turns: [
      {
        id: "ex-oceh-1",
        author: "them",
        src: "examples/oceh-1.webm",
        durationMs: 4524,
      },
      {
        id: "ex-oceh-2",
        author: "me",
        src: "examples/oceh-2.webm",
        durationMs: 1459,
      },
    ],
  },
  {
    id: "room",
    title: "Baja, Kait and Oceh: the room decides",
    note: "Four people, one thread: Baja starts, Kait and Oceh add theirs, you answer in the middle, and it plays back in that order.",
    theirName: "Baja, Kait and Oceh",
    linkText: "the room",
    speakers: ["Baja", "Kait", "Oceh"],
    turns: [
      {
        id: "ex-room-1",
        author: "them",
        speaker: "Baja",
        src: "examples/baja-3.webm",
        durationMs: 3142,
      },
      {
        id: "ex-room-2",
        author: "them",
        speaker: "Kait",
        src: "examples/kait-3.webm",
        durationMs: 2388,
      },
      {
        id: "ex-room-3",
        author: "them",
        speaker: "Oceh",
        src: "examples/oceh-3.webm",
        durationMs: 4176,
      },
      {
        id: "ex-room-4",
        author: "me",
        src: "examples/you-1.webm",
        durationMs: 2248,
      },
      {
        id: "ex-room-5",
        author: "them",
        speaker: "Baja",
        src: "examples/baja-4.webm",
        durationMs: 2399,
      },
      {
        id: "ex-room-6",
        author: "them",
        speaker: "Oceh",
        src: "examples/oceh-4.webm",
        durationMs: 2063,
      },
    ],
  },
  {
    id: "listen",
    title: "Oceh, Kait and Baja: a thread you only listen to",
    note: "It arrived without you: four replies from three people, one after another. Listen through, and nothing is asked of you.",
    theirName: "Oceh, Kait and Baja",
    linkText: "listening in",
    speakers: ["Oceh", "Kait", "Baja"],
    turns: [
      {
        id: "ex-listen-1",
        author: "them",
        speaker: "Oceh",
        src: "examples/oceh-5.webm",
        durationMs: 3769,
      },
      {
        id: "ex-listen-2",
        author: "them",
        speaker: "Kait",
        src: "examples/kait-4.webm",
        durationMs: 3247,
      },
      {
        id: "ex-listen-3",
        author: "them",
        speaker: "Baja",
        src: "examples/baja-5.webm",
        durationMs: 3560,
      },
      {
        id: "ex-listen-4",
        author: "them",
        speaker: "Oceh",
        src: "examples/oceh-6.webm",
        durationMs: 2747,
      },
    ],
  },
];

/**
 * @param {string} id
 * @returns {any} the example, or null when the address names none
 */
export function exampleById(id) {
  return EXAMPLES.find((example) => example.id === id) ?? null;
}
