// The one line between the page and the app: open the device database, build
// the app on it, and start it. Everything else is in main.js.

import { createApp } from "./main.js";
import { openStore } from "./storage.js";

/**
 * @param {any} doc
 * @param {any} win
 * @param {any} factory an IDBFactory
 * @returns {Promise<any>}
 */
export async function boot(doc, win, factory = win.indexedDB) {
  const store = await openStore(factory);
  const app = createApp({ doc, win, store });
  await app.start();
  return app;
}
