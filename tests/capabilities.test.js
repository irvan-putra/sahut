import assert from "node:assert/strict";
import { test } from "node:test";

import {
  MIME_TYPES,
  detectSupport,
  missingNotice,
  permissionMessage,
  pickMimeType,
} from "../app/capabilities.js";

function recorderClass(isTypeSupported) {
  return class Recorder {
    static isTypeSupported = isTypeSupported;
  };
}

test("pickMimeType takes the first type the browser claims", () => {
  assert.equal(
    pickMimeType(recorderClass((type) => type === MIME_TYPES[0])),
    MIME_TYPES[0],
  );
  assert.equal(
    pickMimeType(recorderClass((type) => type === MIME_TYPES[2])),
    MIME_TYPES[2],
  );
  assert.equal(pickMimeType(recorderClass(() => false)), "");
});

test("pickMimeType gives up when the browser has no recorder to ask", () => {
  assert.equal(pickMimeType(undefined), "");
  assert.equal(pickMimeType(class Recorder {}), "");
});

test("detectSupport reads the browser it is given", () => {
  const full = {
    navigator: { mediaDevices: { getUserMedia: () => undefined } },
    MediaRecorder: recorderClass(() => true),
    indexedDB: {},
  };
  assert.deepEqual(detectSupport(full), {
    getUserMedia: true,
    mediaRecorder: true,
    indexedDb: true,
    mimeType: MIME_TYPES[0],
  });

  const bare = {};
  assert.deepEqual(detectSupport(bare), {
    getUserMedia: false,
    mediaRecorder: false,
    indexedDb: false,
    mimeType: "",
  });

  const noDevices = { navigator: {} };
  assert.equal(detectSupport(noDevices).getUserMedia, false);
});

test("missingNotice is empty when nothing is missing", () => {
  assert.deepEqual(
    missingNotice({
      getUserMedia: true,
      mediaRecorder: true,
      indexedDb: true,
    }),
    [],
  );
});

test("missingNotice names each missing piece", () => {
  const all = missingNotice({
    getUserMedia: false,
    mediaRecorder: false,
    indexedDb: false,
  });
  assert.equal(all.length, 3);
  assert.match(all[0], /camera and microphone/);
  assert.match(all[1], /cannot record video/);
  assert.match(all[2], /local database/);
});

test("permissionMessage turns each refusal into something to act on", () => {
  assert.match(
    permissionMessage({ name: "NotAllowedError" }),
    /permission was refused/,
  );
  assert.match(permissionMessage({ name: "SecurityError" }), /refused/);
  assert.match(permissionMessage({ name: "NotFoundError" }), /No camera/);
  assert.match(
    permissionMessage({ name: "OverconstrainedError" }),
    /No camera/,
  );
  assert.match(
    permissionMessage({ name: "NotReadableError" }),
    /already in use/,
  );
  assert.match(permissionMessage({ name: "TypeError" }), /\(TypeError\)/);
  assert.match(permissionMessage(null), /could not be opened\./);
});
