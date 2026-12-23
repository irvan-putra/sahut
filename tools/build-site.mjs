// The build: copy the page into _site/ with every asset's content hash in its
// name, so a browser that has cached an old script can never run it next to a
// new index.html. Nothing here is hand-maintained: the names come from the
// bytes, and tools/check-assets.mjs fails when a built URL has no hash.
import { createHash } from "node:crypto";
import {
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const OUT = join(ROOT, "_site");

/**
 * @param {Buffer | string} content
 * @returns {string} eight hex characters, taken from the content
 */
export function contentHash(content) {
  return createHash("sha256").update(content).digest("hex").slice(0, 8);
}

/**
 * @param {string} name
 * @param {string} hash
 * @returns {string}
 */
export function hashedName(name, hash) {
  const dot = name.lastIndexOf(".");
  return `${name.slice(0, dot)}.${hash}${name.slice(dot)}`;
}

rmSync(OUT, { recursive: true, force: true });
mkdirSync(join(OUT, "app"), { recursive: true });
mkdirSync(join(OUT, "examples"), { recursive: true });

// the clips first: a module that names one has to be rewritten with the same map
const clips = new Map();
for (const file of readdirSync(join(ROOT, "examples")).filter((name) =>
  name.endsWith(".webm"),
)) {
  const bytes = readFileSync(join(ROOT, "examples", file));
  const hashed = hashedName(file, contentHash(bytes));
  clips.set(`examples/${file}`, `examples/${hashed}`);
  writeFileSync(join(OUT, "examples", hashed), bytes);
}

const modules = readdirSync(join(ROOT, "app")).filter((name) =>
  name.endsWith(".js"),
);
const names = new Map();
for (const file of modules) {
  names.set(
    file,
    hashedName(file, contentHash(readFileSync(join(ROOT, "app", file)))),
  );
}

const rewritten = new Map();
for (const file of modules) {
  let text = readFileSync(join(ROOT, "app", file), "utf8");
  for (const [plain, hashed] of names) {
    text = text.split(`"./${plain}"`).join(`"./${hashed}"`);
  }
  for (const [plain, hashed] of clips) {
    text = text.split(`"${plain}"`).join(`"${hashed}"`);
  }
  rewritten.set(file, text);
}
for (const [file, text] of rewritten) {
  writeFileSync(join(OUT, "app", names.get(file)), text);
}

const css = readFileSync(join(ROOT, "styles.css"));
const cssName = hashedName("styles.css", contentHash(css));
writeFileSync(join(OUT, cssName), css);

const build = contentHash(
  [...names.values(), cssName, ...clips.values()].join(""),
);

let html = readFileSync(join(ROOT, "index.html"), "utf8");
html = html.replace('href="styles.css"', `href="${cssName}"`);
html = html.replace(
  'from "./app/boot.js"',
  `from "./app/${names.get("boot.js")}"`,
);
html = html.replace(
  '<meta name="color-scheme" content="light dark" />',
  `<meta name="color-scheme" content="light dark" />\n    <meta name="sahut-build" content="${build}" />`,
);
writeFileSync(join(OUT, "index.html"), html);
writeFileSync(join(OUT, ".nojekyll"), "");

console.log(`build ${build}: ${modules.length} modules, ${clips.size} clips`);
