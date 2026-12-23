// The example threads on the home page. Every clip is a drawing recorded off a
// canvas and spoken by a local voice, not a recording of a person: see
// examples/README.md. Baja, Kait and Oceh are original characters, made up for
// these examples, and are not affiliated with anyone.

export const EXAMPLES = [
  {
    id: "baja",
    title: "Baja: moving a call",
    note: "Baja moves the call. Dry, precise, unimpressed.",
    theirName: "Baja",
    turns: [
      {
        id: "ex-baja-1",
        author: "them",
        src: "examples/baja-1.webm",
        durationMs: 2771,
      },
      {
        id: "ex-baja-2",
        author: "me",
        src: "examples/baja-2.webm",
        durationMs: 1389,
      },
    ],
  },
  {
    id: "kait",
    title: "Kait: a small ask",
    note: "Kait needs a look at a patch before tonight.",
    theirName: "Kait",
    turns: [
      {
        id: "ex-kait-1",
        author: "them",
        src: "examples/kait-1.webm",
        durationMs: 2306,
      },
      {
        id: "ex-kait-2",
        author: "me",
        src: "examples/kait-2.webm",
        durationMs: 1641,
      },
    ],
  },
  {
    id: "oceh",
    title: "Oceh: a fix landed",
    note: "Oceh reports a fix, and keeps reporting it.",
    theirName: "Oceh",
    turns: [
      {
        id: "ex-oceh-1",
        author: "them",
        src: "examples/oceh-1.webm",
        durationMs: 4605,
      },
      {
        id: "ex-oceh-2",
        author: "me",
        src: "examples/oceh-2.webm",
        durationMs: 1540,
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
