// The stage: one reply in focus, everyone else in a strip below it.
//
// Every size comes from the box the stage is given, never from a fixed number,
// so the same code fits a phone held upright and a laptop: the strip takes what
// a row of faces needs, the focus takes what is left, and the tiles get shorter
// rather than spilling off the side of the screen.

import { orderTurns } from "./thread.js";

export const GAP = 8;
/** The shortest and tallest a strip tile gets. */
export const STRIP_MIN = 64;
export const STRIP_CAP = 140;
/** A tile is never smaller than this to tap. */
export const TAP_MIN = 44;
/** Below this the strip stops shrinking and lets the row overflow instead. */
export const STRIP_FLOOR = 24;

/**
 * @param {number} value
 * @returns {number} the strip height that value asks for, within its limits
 */
function withinLimits(value) {
  if (value > STRIP_CAP) {
    return STRIP_CAP;
  }
  if (value < STRIP_MIN) {
    return STRIP_MIN;
  }
  return value;
}

/**
 * @param {number[]} widths
 * @returns {number} the row of tiles and the gaps between them
 */
function rowWidth(widths) {
  return (
    widths.reduce((total, width) => total + width, 0) +
    GAP * (widths.length - 1)
  );
}

/**
 * The sizes for one stage.
 * @param {{width: number, height: number, ratios: number[], focused: number}}
 *   input the box the stage was given, one width-over-height per person, and
 *   which person is in focus
 * @returns {{strip: number, focusBox: number, focusWidth: number,
 *   focusHeight: number, tiles: {width: number, height: number}[]}}
 */
export function layoutStage(input) {
  const { width, height, ratios, focused } = input;
  const others = ratios.filter((_, index) => index !== focused);
  const ratio = ratios[focused];
  if (others.length === 0) {
    const focusWidth = Math.min(Math.max(0, height) * ratio, width);
    return {
      strip: 0,
      focusBox: Math.max(0, height),
      focusWidth,
      focusHeight: focusWidth / ratio,
      tiles: [],
    };
  }
  const sum = others.reduce((total, one) => total + one, 0);
  let strip = withinLimits((width - GAP * (others.length - 1)) / sum);
  let widths = others.map((one) => Math.max(TAP_MIN, strip * one));
  while (strip > STRIP_FLOOR && rowWidth(widths) > width) {
    strip -= 1;
    widths = others.map((one) => Math.max(TAP_MIN, strip * one));
  }
  const focusBox = Math.max(0, height - strip - GAP);
  const focusWidth = Math.min(focusBox * ratio, width);
  return {
    strip,
    focusBox,
    focusWidth,
    focusHeight: focusWidth / ratio,
    tiles: widths.map((tileWidth) => ({ width: tileWidth, height: strip })),
  };
}

/**
 * One entry per person on the stage, in the order they first spoke, each
 * carrying their latest reply: the focus shows the person, and the strip shows
 * the faces, not one row per reply.
 * @param {any[]} turns
 * @param {(turn: any) => {key: string, name: string}} describe
 * @returns {{key: string, name: string, turn: any}[]}
 */
export function stagePeople(turns, describe) {
  const people = new Map();
  for (const turn of orderTurns(turns)) {
    const { key, name } = describe(turn);
    people.set(key, { key, name, turn });
  }
  return [...people.values()];
}
