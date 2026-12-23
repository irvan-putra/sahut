// The build: copy the page into _site/ with every asset's content hash in its
// name, so a browser that has cached an old script can never run it next to a
// new index.html. Nothing here is hand-maintained: the names come from the
// bytes, and tools/check-assets.mjs fails when a built URL has no hash or when
// a name does not match the file it names.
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
const sources = new Map(
  modules.map((file) => [file, readFileSync(join(ROOT, "app", file), "utf8")]),
);

/**
 * The modules with their import specifiers and clip paths pointed at the hashed
 * names.
 * @param {Map<string, string>} names
 * @returns {Map<string, string>}
 */
function rewriteAll(names) {
  const out = new Map();
  for (const [file, source] of sources) {
    let text = source;
    for (const [plain, hashed] of names) {
      text = text.split(`"./${plain}"`).join(`"./${hashed}"`);
    }
    for (const [plain, hashed] of clips) {
      text = text.split(`"${plain}"`).join(`"${hashed}"`);
    }
    out.set(file, text);
  }
  return out;
}

// A module's name has to cover the names it imports, not only its own text:
// otherwise a module that did not change keeps its name while the module it
// imports changes, and the cached copy pairs the two again. Hashing the
// rewritten text makes the names a Merkle tree, so a change anywhere reaches
// every module above it. Iterating settles the tree; a chain deeper than this
// would mean the modules import each other in a circle.
let names = new Map(
  modules.map((file) => [
    file,
    hashedName(file, contentHash(sources.get(file))),
  ]),
);
let final = rewriteAll(names);
for (let round = 0; round < 12; round += 1) {
  final = rewriteAll(names);
  const next = new Map(
    modules.map((file) => [
      file,
      hashedName(file, contentHash(final.get(file))),
    ]),
  );
  const settled = modules.every((file) => next.get(file) === names.get(file));
  names = next;
  if (settled) {
    break;
  }
  if (round === 11) {
    throw new Error(
      "the module names did not settle: is there an import cycle?",
    );
  }
}

for (const [file, text] of final) {
  const name = names.get(file);
  if (hashedName(file, contentHash(text)) !== name) {
    throw new Error(`${name} does not hash to its own content`);
  }
  writeFileSync(join(OUT, "app", name), text);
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
  '<meta name="color-scheme" content="dark" />',
  `<meta name="color-scheme" content="dark" />\n    <meta name="sahut-build" content="${build}" />`,
);
if (!html.includes('name="sahut-build"')) {
  // the build id hangs off the color-scheme line: if that line changes shape
  // again, the build must stop here rather than ship a page with no version
  throw new Error("build: no color-scheme line to hang the build id on");
}
writeFileSync(join(OUT, "index.html"), html);
writeFileSync(join(OUT, ".nojekyll"), "");

console.log(`build ${build}: ${modules.length} modules, ${clips.size} clips`);
