import assert from "node:assert/strict";
import { test } from "node:test";
import { IDBFactory } from "fake-indexeddb";

import { openStore } from "../app/storage.js";

function storeWith() {
  return openStore(new IDBFactory(), `sahut-test-${Math.random()}`);
}

test("a thread and its turns survive the round trip through the device", async () => {
  const store = await storeWith();
  const thread = { id: "th-1", title: "One", updatedAt: 1, archived: false };
  await store.putThread(thread);
  assert.deepEqual(await store.allThreads(), [thread]);

  const turns = [
    { id: "tn-1", threadId: "th-1", author: "me", durationMs: 1 },
    { id: "tn-2", threadId: "th-1", author: "them", durationMs: 2 },
    { id: "tn-3", threadId: "th-2", author: "me", durationMs: 3 },
  ];
  await store.putTurns(turns);
  assert.deepEqual(
    (await store.turnsFor("th-1")).map((turn) => turn.id),
    ["tn-1", "tn-2"],
  );
  store.close();
});

test("removing a thread takes its turns with it", async () => {
  const store = await storeWith();
  await store.putThread({ id: "th-1", title: "One", updatedAt: 1 });
  await store.putTurns([
    { id: "tn-1", threadId: "th-1" },
    { id: "tn-2", threadId: "th-1" },
    { id: "tn-3", threadId: "th-2" },
  ]);
  await store.removeThread("th-1");
  assert.deepEqual(await store.allThreads(), []);
  assert.deepEqual(await store.turnsFor("th-1"), []);
  assert.deepEqual(
    (await store.turnsFor("th-2")).map((turn) => turn.id),
    ["tn-3"],
  );
  store.close();
});

test("clearing empties every store and leaves the database open", async () => {
  const store = await storeWith();
  await store.putThread({ id: "th-1", title: "One", updatedAt: 1 });
  await store.putTurns([
    { id: "tn-1", threadId: "th-1" },
    { id: "tn-2", threadId: "th-1" },
  ]);
  await store.clearAll();
  assert.deepEqual(await store.allThreads(), []);
  assert.deepEqual(await store.turnsFor("th-1"), []);
  // the store still works afterwards, which is what a cleared page needs
  await store.putThread({ id: "th-2", title: "Two", updatedAt: 2 });
  assert.deepEqual(
    (await store.allThreads()).map((thread) => thread.id),
    ["th-2"],
  );
  store.close();
});

function fakeFactory(transaction) {
  return {
    open() {
      const request = {};
      queueMicrotask(() => {
        request.result = {
          close() {
            return undefined;
          },
          transaction: () => transaction,
        };
        request.onsuccess();
      });
      return request;
    },
  };
}

test("a transaction that errors rejects with its error", async () => {
  const failure = new Error("disk full");
  const transaction = {
    objectStore: () => ({
      put() {
        return undefined;
      },
    }),
    error: failure,
  };
  const store = await openStore(fakeFactory(transaction), "fake");
  const pending = store.putThread({ id: "th-1" });
  transaction.onerror();
  await assert.rejects(pending, /disk full/);
});

test("a transaction that aborts rejects", async () => {
  const transaction = {
    objectStore: () => ({
      put() {
        return undefined;
      },
    }),
    error: null,
  };
  const store = await openStore(fakeFactory(transaction), "fake");
  const pending = store.putThread({ id: "th-1" });
  transaction.onabort();
  await assert.rejects(pending, /aborted/);
});

test("opening a database that will not open rejects", async () => {
  const failure = new Error("blocked");
  const factory = {
    open() {
      const request = { error: failure };
      queueMicrotask(() => request.onerror());
      return request;
    },
  };
  await assert.rejects(openStore(factory, "fake"), /blocked/);
});
