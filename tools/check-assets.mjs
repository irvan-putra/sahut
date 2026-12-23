// Every asset the built page loads has to carry its content hash, so a cached
// old script can never run next to a new index.html. This check fails when a
// built URL has no version, which is what let Irvan's phone run a script from
// before the examples were renamed.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const SITE = join(ROOT, "_site");
const VERSIONED = /[.-][0-9a-f]{8}\.(js|css)$/;
const problems = [];

/**
 * @param {string} where
 * @param {string} target a local URL, as written in the file
 */
function checkAsset(where, target) {
  if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith("#")) {
    return;
  }
  const path = target.split("#")[0];
  if (!VERSIONED.test(path)) {
    problems.push(`${where}: ${path} has no content hash`);
    return;
  }
  if (!existsSync(join(SITE, path))) {
    problems.push(`${where}: ${path} is not in the build`);
  }
}

const html = readFileSync(join(SITE, "index.html"), "utf8");
for (const match of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
  checkAsset("index.html", match[1]);
}
for (const match of html.matchAll(/from "([^"]+)"/g)) {
  checkAsset("index.html", match[1]);
}
if (!/<meta name="sahut-build" content="[0-9a-f]{8}" \/>/.test(html)) {
  problems.push("index.html: no build id");
}

for (const file of readdirSync(join(SITE, "app"))) {
  const text = readFileSync(join(SITE, "app", file), "utf8");
  for (const match of text.matchAll(/from "\.\/([^"]+)"/g)) {
    checkAsset(`app/${file}`, `app/${match[1]}`);
  }
  for (const match of text.matchAll(/"(examples\/[^"]+\.webm)"/g)) {
    const path = match[1];
    if (!/[.-][0-9a-f]{8}\.webm$/.test(path)) {
      problems.push(`app/${file}: ${path} has no content hash`);
    } else if (!existsSync(join(SITE, path))) {
      problems.push(`app/${file}: ${path} is not in the build`);
    }
  }
}

if (problems.length > 0) {
  for (const problem of problems) {
    console.error(problem);
  }
  process.exit(1);
}

console.log("assets: every URL in the build carries its content hash");
