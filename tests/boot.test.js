import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { IDBFactory } from "fake-indexeddb";
import { JSDOM } from "jsdom";

import { boot } from "../app/boot.js";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");

test("boot opens the device database and starts the page on it", async () => {
  const dom = new JSDOM(html, { url: "https://sahut.test/" });
  const { window } = dom;
  window.URL.createObjectURL = () => "blob:sahut";
  Object.defineProperty(window.navigator, "mediaDevices", {
    value: { getUserMedia: async () => ({ getTracks: () => [] }) },
    configurable: true,
  });
  window.MediaRecorder = class {
    static isTypeSupported() {
      return true;
    }
  };
  const app = await boot(window.document, window, new IDBFactory());
  // the home page opens on an example bonfire, not on a list
  assert.equal(window.document.getElementById("thread-view").hidden, false);
  assert.equal(window.document.getElementById("threads-empty").hidden, false);
  app.state.threads.length = 0;
});
