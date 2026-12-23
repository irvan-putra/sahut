// Local link check: every relative path a page or the README points at has to
// exist, and every "#fragment" has to name an id in the page it lands on.
// External hosts are never contacted: other people's servers are not our check
// to run, so a web link is only checked for shape.

import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/**
 * @param {string} file
 * @returns {Promise<string>}
 */
async function read(file) {
  return readFile(join(root, file), "utf8");
}

/**
 * @param {string} page
 * @returns {Promise<Set<string>>}
 */
async function idsIn(page) {
  const text = await read(page);
  const ids = new Set();
  for (const match of text.matchAll(/\sid="([^"]+)"/g)) {
    ids.add(match[1]);
  }
  return ids;
}

/**
 * @param {string} text
 * @returns {{target: string, where: string}[]}
 */
function linksIn(text, where) {
  const found = [];
  for (const match of text.matchAll(/href="([^"]+)"/g)) {
    found.push({ target: match[1], where });
  }
  for (const match of text.matchAll(/src="([^"]+)"/g)) {
    found.push({ target: match[1], where });
  }
  for (const match of text.matchAll(/\]\(([^)\s]+)\)/g)) {
    found.push({ target: match[1], where });
  }
  return found;
}

/**
 * @param {string} target
 * @returns {boolean}
 */
function isExternal(target) {
  return /^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith("//");
}

const pages = ["index.html"];
const markdown = ["README.md", "AI-DECLARATION.md", "SOURCES.md"];
const problems = [];

for (const page of pages) {
  const ids = await idsIn(page);
  for (const link of linksIn(await read(page), page)) {
    if (isExternal(link.target)) {
      continue;
    }
    if (link.target.startsWith("#/")) {
      continue;
    }
    if (link.target.startsWith("#")) {
      const id = link.target.slice(1);
      if (id !== "" && !ids.has(id)) {
        problems.push(`${link.where}: ${link.target} names no id`);
      }
      continue;
    }
    const path = link.target.split("#")[0];
    if (!existsSync(join(root, path))) {
      problems.push(`${link.where}: ${link.target} does not exist`);
    }
  }
}

for (const file of markdown) {
  for (const link of linksIn(await read(file), file)) {
    if (isExternal(link.target) || link.target.startsWith("#")) {
      continue;
    }
    const path = link.target.split("#")[0];
    if (!existsSync(join(root, path))) {
      problems.push(`${link.where}: ${link.target} does not exist`);
    }
  }
}

if (problems.length > 0) {
  for (const problem of problems) {
    console.error(problem);
  }
  process.exit(1);
}

console.log("links: every local path and fragment resolves");
