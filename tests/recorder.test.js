import assert from "node:assert/strict";
import { test } from "node:test";

import { Recorder } from "../app/recorder.js";

class FakeRecorderClass {
  static isTypeSupported(type) {
    return type === "video/webm;codecs=vp8,opus";
  }

  constructor(stream, options) {
    this.stream = stream;
    this.options = options;
    this.state = "inactive";
    this.mimeType = options === undefined ? "" : options.mimeType;
  }

  start() {
    this.state = "recording";
  }

  stop() {
    this.state = "inactive";
    if (this.onstop !== undefined) {
      this.onstop();
    }
  }
}

function camera() {
  const stopped = [];
  return {
    stopped,
    getUserMedia: async () => ({
      getTracks: () => [
        { stop: () => stopped.push("video") },
        { stop: () => stopped.push("audio") },
      ],
    }),
  };
}

test("start opens the camera and records with the type the browser supports", async () => {
  const cam = camera();
  const recorder = new Recorder({
    getUserMedia: cam.getUserMedia,
    RecorderClass: FakeRecorderClass,
    now: () => 1000,
  });
  const stream = await recorder.start({ video: true });
  assert.equal(stream.getTracks().length, 2);
  assert.equal(
    recorder.recorder.options.mimeType,
    "video/webm;codecs=vp8,opus",
  );
  assert.equal(recorder.recorder.state, "recording");
  assert.equal(recorder.startedAt, 1000);
});

test("start keeps the type it was told to use", async () => {
  const cam = camera();
  const recorder = new Recorder({
    getUserMedia: cam.getUserMedia,
    RecorderClass: FakeRecorderClass,
    mimeType: "video/mp4",
  });
  await recorder.start({ video: true });
  assert.equal(recorder.recorder.options.mimeType, "video/mp4");
});

test("start lets the browser choose when it supports none of ours", async () => {
  const cam = camera();
  const Plain = class extends FakeRecorderClass {
    static isTypeSupported() {
      return false;
    }
  };
  const recorder = new Recorder({
    getUserMedia: cam.getUserMedia,
    RecorderClass: Plain,
    now: () => 0,
  });
  await recorder.start({ video: true });
  assert.equal(recorder.recorder.options, undefined);
});

test("stop keeps what was recorded and closes the camera", async () => {
  const cam = camera();
  let at = 1000;
  const recorder = new Recorder({
    getUserMedia: cam.getUserMedia,
    RecorderClass: FakeRecorderClass,
    now: () => at,
  });
  await recorder.start({ video: true });
  recorder.recorder.ondataavailable({ data: new Blob(["ab"]) });
  recorder.recorder.ondataavailable({ data: null });
  at = 9000;
  const result = await recorder.stop();
  assert.equal(result.mimeType, "video/webm;codecs=vp8,opus");
  assert.equal(result.durationMs, 8000);
  assert.equal(result.sizeBytes, 2);
  assert.equal(result.blob.type, "video/webm;codecs=vp8,opus");
  assert.deepEqual(cam.stopped, ["video", "audio"]);
});

test("stop falls back to the chunk's type, then to webm", async () => {
  const cam = camera();
  const recorder = new Recorder({
    getUserMedia: cam.getUserMedia,
    RecorderClass: FakeRecorderClass,
    now: () => 5,
  });
  await recorder.start({ video: true });
  recorder.recorder.mimeType = "";
  recorder.recorder.ondataavailable({
    data: new Blob(["x"], { type: "video/quicktime" }),
  });
  assert.equal((await recorder.stop()).mimeType, "video/quicktime");

  const bare = new Recorder({
    getUserMedia: cam.getUserMedia,
    RecorderClass: FakeRecorderClass,
    now: () => 5,
  });
  await bare.start({ video: true });
  bare.recorder.mimeType = "";
  assert.equal((await bare.stop()).mimeType, "video/webm");
});

test("a clock that went backwards never reports a negative length", async () => {
  const cam = camera();
  let at = 5000;
  const recorder = new Recorder({
    getUserMedia: cam.getUserMedia,
    RecorderClass: FakeRecorderClass,
    now: () => at,
  });
  await recorder.start({ video: true });
  at = 4000;
  assert.equal((await recorder.stop()).durationMs, 0);
});

test("cancel stops the recorder and closes the camera", async () => {
  const cam = camera();
  const recorder = new Recorder({
    getUserMedia: cam.getUserMedia,
    RecorderClass: FakeRecorderClass,
  });
  await recorder.start({ video: true });
  recorder.cancel();
  assert.equal(recorder.recorder.state, "inactive");
  assert.deepEqual(cam.stopped, ["video", "audio"]);
});

test("cancel on a recorder that never started does nothing", () => {
  const recorder = new Recorder({
    getUserMedia: async () => null,
    RecorderClass: FakeRecorderClass,
  });
  recorder.cancel();
  recorder.release();
  assert.equal(recorder.recorder, null);
});
