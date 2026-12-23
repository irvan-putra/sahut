// Playing a thread back as call and response: one reply after another, in the
// order they were recorded, with a short beat between them.

/** @returns {void} */
function noop() {
  return undefined;
}

/**
 * @param {any[]} turns
 * @param {{play: (turn: any) => Promise<void>, wait: (ms: number) => Promise<void>,
 *   gapMs?: number, onTurn?: (index: number) => void,
 *   stopped?: () => boolean}} options
 * @returns {Promise<number>} how many replies played
 */
export async function playInOrder(turns, options) {
  const { play, wait } = options;
  const gapMs = options.gapMs ?? 600;
  const onTurn = options.onTurn ?? noop;
  const stopped = options.stopped ?? (() => false);
  let played = 0;
  for (let index = 0; index < turns.length; index += 1) {
    if (stopped()) {
      return played;
    }
    onTurn(index);
    await play(turns[index]);
    played += 1;
    if (index < turns.length - 1 && !stopped()) {
      await wait(gapMs);
    }
  }
  return played;
}
