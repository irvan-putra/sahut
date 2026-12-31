// Folds the browser run into the coverage report c8 already has.
//
// The unit run and the browser run reach different code: the unit tests drive the
// app with fakes, the browser run drives the real page. c8 keeps its raw data as
// V8 blocks in its temp directory, so the browser run goes in beside it as one
// more block file - c8 then converts both the same way and the gate it already
// applies, at the thresholds already set, counts both.
//
// The browser reports a script by the URL it was served from; c8 matches raw data
// to files on disk by path, so the URL is mapped back to the file it came from.
//
// Usage: node tools/browser-into-c8.cjs <coverage-browser.json> [temp-dir]
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const BROWSER_BLOCK = "coverage-browser-0-0.json";

function main(argv) {
  const [reportFile, tempArg] = argv;
  if (!reportFile) {
    console.error(
      "usage: node tools/browser-into-c8.cjs <coverage-browser.json> [temp-dir]",
    );
    return 2;
  }
  if (!fs.existsSync(reportFile)) {
    console.error(
      `browser-into-c8: ${reportFile} is missing; the browser run did not write it`,
    );
    return 1;
  }
  const temp = tempArg || path.join(ROOT, "coverage", "tmp");
  // A fold into a temp directory with no node run in it does not merge two halves: c8
  // then reads the browser block as the whole measurement, which reports a figure that
  // is lower than the node run's own and says nothing about why. c8 puts its raw data
  // under --reports-dir when that flag is passed, so this is easy to do by accident.
  const nodeRaw = fs.existsSync(temp)
    ? fs
        .readdirSync(temp)
        .filter((name) => name.endsWith(".json") && name !== BROWSER_BLOCK)
    : [];
  if (nodeRaw.length === 0) {
    console.error(
      `browser-into-c8: ${temp} holds no c8 raw data, so folding the browser run in ` +
        `would report the browser half as the whole measurement. Run the unit tests ` +
        `under c8 into this same directory and fold again.`,
    );
    return 1;
  }
  const report = JSON.parse(fs.readFileSync(reportFile, "utf8"));
  const result = [];
  for (const script of report.scripts || []) {
    const pathname = new URL(script.url).pathname;
    const file = path.join(ROOT, pathname);
    if (!fs.existsSync(file)) continue;
    result.push({
      scriptId: String(script.scriptId ?? 0),
      url: file,
      functions: script.functions,
    });
  }
  if (result.length === 0) {
    console.error(
      "browser-into-c8: the browser report names no file this checkout has",
    );
    return 1;
  }
  fs.mkdirSync(temp, { recursive: true });
  const out = path.join(temp, BROWSER_BLOCK);
  fs.writeFileSync(out, JSON.stringify({ result }));
  console.log(
    `browser-into-c8: ${result.length} script(s) from the browser run folded in at ${out}`,
  );
  return 0;
}

process.exitCode = main(process.argv.slice(2));
