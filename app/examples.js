// The example threads on the home page. Every clip is a drawing recorded off a
// canvas, not a recording of a person: see examples/README.md.

export const EXAMPLES = [
  {
    id: "move-the-call",
    title: "Moving a call",
    note: "Two replies, hours apart, still one conversation.",
    turns: [
      {
        id: "ex-move-1",
        author: "them",
        src: "examples/move-the-call-1.webm",
        durationMs: 1656,
      },
      {
        id: "ex-move-2",
        author: "me",
        src: "examples/move-the-call-2.webm",
        durationMs: 2411,
      },
    ],
  },
  {
    id: "small-thanks",
    title: "A small thanks",
    note: "A fix landed, and the thread closes in two replies.",
    turns: [
      {
        id: "ex-thanks-1",
        author: "them",
        src: "examples/small-thanks-1.webm",
        durationMs: 2771,
      },
      {
        id: "ex-thanks-2",
        author: "me",
        src: "examples/small-thanks-2.webm",
        durationMs: 3061,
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
