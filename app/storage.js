// Threads live on the device, in the browser's own IndexedDB. The factory is
// passed in so a test can hand it a fake database; nothing here reaches the
// network.

const DB_NAME = "sahut";
const DB_VERSION = 1;

/**
 * @param {any} request
 * @returns {Promise<any>}
 */
function result(request) {
  return new Promise((resolve) => {
    request.onsuccess = () => resolve(request.result);
  });
}

/**
 * @param {any} transaction
 * @returns {Promise<void>}
 */
function finished(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () =>
      reject(
        transaction.error ?? new Error("the database transaction aborted"),
      );
  });
}

/**
 * @param {any} factory an IDBFactory: window.indexedDB, or a fake in a test
 * @param {string} name
 * @returns {Promise<any>}
 */
export async function openStore(factory, name = DB_NAME) {
  const db = await new Promise((resolve, reject) => {
    const request = factory.open(name, DB_VERSION);
    request.onupgradeneeded = () => {
      const upgrade = request.result;
      upgrade.createObjectStore("threads", { keyPath: "id" });
      const turns = upgrade.createObjectStore("turns", { keyPath: "id" });
      turns.createIndex("threadId", "threadId");
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

  return {
    close() {
      db.close();
    },

    /**
     * @param {any} thread
     * @returns {Promise<void>}
     */
    async putThread(thread) {
      const transaction = db.transaction("threads", "readwrite");
      transaction.objectStore("threads").put(thread);
      await finished(transaction);
    },

    /**
     * @returns {Promise<any[]>}
     */
    async allThreads() {
      const transaction = db.transaction("threads", "readonly");
      const rows = await result(transaction.objectStore("threads").getAll());
      await finished(transaction);
      return rows;
    },

    /**
     * @param {any[]} turns
     * @returns {Promise<void>}
     */
    async putTurns(turns) {
      const transaction = db.transaction("turns", "readwrite");
      const store = transaction.objectStore("turns");
      for (const turn of turns) {
        store.put(turn);
      }
      await finished(transaction);
    },

    /**
     * @param {string} threadId
     * @returns {Promise<any[]>}
     */
    async turnsFor(threadId) {
      const transaction = db.transaction("turns", "readonly");
      const rows = await result(
        transaction.objectStore("turns").index("threadId").getAll(threadId),
      );
      await finished(transaction);
      return rows;
    },

    /**
     * Empty the database: what "Clear data" leaves behind.
     * @returns {Promise<void>}
     */
    async clearAll() {
      const transaction = db.transaction(["threads", "turns"], "readwrite");
      transaction.objectStore("threads").clear();
      transaction.objectStore("turns").clear();
      await finished(transaction);
    },

    /**
     * Remove a thread and every turn in it. The page archives threads instead
     * of deleting them; this is only for a thread the reader asks to drop.
     * @param {string} threadId
     * @returns {Promise<void>}
     */
    async removeThread(threadId) {
      const turns = await this.turnsFor(threadId);
      const transaction = db.transaction(["threads", "turns"], "readwrite");
      transaction.objectStore("threads").delete(threadId);
      const store = transaction.objectStore("turns");
      for (const turn of turns) {
        store.delete(turn.id);
      }
      await finished(transaction);
    },
  };
}
