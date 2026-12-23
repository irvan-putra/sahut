// The sizes of the stage, worked out from the box it is given: the strip a row
// of faces needs, the focus that takes the rest, and neither of them ever
// larger than the screen it has to fit.

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  GAP,
  STRIP_CAP,
  STRIP_MIN,
  TAP_MIN,
  layoutStage,
  stagePeople,
} from "../app/stage.js";

const four = [4 / 3, 4 / 3, 4 / 3, 4 / 3];

test("four people: the strip takes what a row of faces needs", () => {
  const size = layoutStage({
    width: 383,
    height: 621,
    ratios: four,
    focused: 0,
  });
  assert.equal(size.strip, 91.75);
  assert.equal(size.tiles.length, 3);
  assert.deepEqual(size.tiles[0], {
    width: size.strip * (4 / 3),
    height: 91.75,
  });
  assert.equal(size.focusBox, 621 - 91.75 - GAP);
  // the focus is the width of the stage, so nothing is cropped and nothing
  // spills off the side
  assert.equal(size.focusWidth, 383);
  assert.equal(size.focusHeight, 383 / (4 / 3));
});

test("a wide screen stops the strip growing past its cap", () => {
  const size = layoutStage({
    width: 1440,
    height: 900,
    ratios: four,
    focused: 2,
  });
  assert.equal(size.strip, STRIP_CAP);
  assert.equal(size.tiles.length, 3);
});

test("a narrow screen gets a short strip rather than tiles off the edge", () => {
  const size = layoutStage({
    width: 200,
    height: 700,
    ratios: four,
    focused: 0,
  });
  // the strip gives up its own minimum before it lets a tile hang off the edge
  assert.ok(size.strip < STRIP_MIN);
  const row =
    size.tiles.reduce((total, tile) => total + tile.width, 0) + GAP * 2;
  assert.ok(row <= 200);
});

test("a strip that cannot shrink any further stops at the tap size", () => {
  const size = layoutStage({
    width: 60,
    height: 700,
    ratios: four,
    focused: 0,
  });
  assert.deepEqual(
    size.tiles.map((tile) => tile.width),
    [TAP_MIN, TAP_MIN, TAP_MIN],
  );
});

test("one person on the stage is all focus and no strip", () => {
  const size = layoutStage({
    width: 360,
    height: 470,
    ratios: [1],
    focused: 0,
  });
  assert.equal(size.strip, 0);
  assert.deepEqual(size.tiles, []);
  assert.equal(size.focusBox, 470);
  assert.equal(size.focusWidth, 360);
  assert.equal(size.focusHeight, 360);
});

test("a stage with no height left gives a focus of nothing, not a negative", () => {
  const size = layoutStage({ width: 0, height: 0, ratios: four, focused: 1 });
  assert.equal(size.focusBox, 0);
  assert.equal(size.focusWidth, 0);
});

test("the strip follows the shape of the people in it", () => {
  const size = layoutStage({
    width: 800,
    height: 600,
    ratios: [9 / 16, 16 / 9, 1],
    focused: 1,
  });
  // a tall tile is narrower than a wide one at the same strip height
  assert.ok(size.tiles[0].width < size.tiles[1].width);
  assert.equal(size.tiles[1].height, size.strip);
});

test("people are listed in the order they first spoke, with their latest reply", () => {
  const describe = (turn) => ({ key: turn.who, name: turn.who.toUpperCase() });
  const people = stagePeople(
    [
      { id: "a", who: "baja", createdAt: 3 },
      { id: "b", who: "kait", createdAt: 1 },
      { id: "c", who: "baja", createdAt: 2 },
    ],
    describe,
  );
  assert.deepEqual(
    people.map((person) => person.name),
    ["KAIT", "BAJA"],
  );
  assert.equal(people[1].turn.id, "a");
});
