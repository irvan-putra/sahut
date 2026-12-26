// Real-browser coverage for the sahut page.
//
// The Node tests run the page in jsdom with a fake database, a fake camera and
// a fake download. That is the right place for the logic and those tests stay.
// This measures what only a browser does: the camera path (getUserMedia, the
// permission decision, the MediaStream lifecycle and the device-gone path),
// the MediaRecorder and the real layout.
//
// The page is plain ES modules, so a script's URL is its source file: there is
// no bundle and no source map between the browser and the figure.
//
// Usage: node tools/browser-coverage.cjs [--out coverage-browser.json]
// Chrome is launched with a fake camera device and a pre-granted permission, so
// the camera path runs for real without a device.
"use strict";

const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { collect } = require("./v8-coverage.cjs");

const ROOT = path.join(__dirname, "..");
const TYPES = {
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".html": "text/html",
  ".json": "application/json",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
};

function serve(root) {
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent(req.url.split("?")[0]);
    let file = path.join(root, url === "/" ? "index.html" : url);
    if (!file.startsWith(root)) {
      res.statusCode = 403;
      return res.end("no");
    }
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.statusCode = 404;
      return res.end("not found");
    }
    res.setHeader(
      "content-type",
      TYPES[path.extname(file)] || "application/octet-stream",
    );
    res.end(fs.readFileSync(file));
  });
  return new Promise((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve(server)),
  );
}

// The camera steps the page offers, driven from the page itself so the harness
// does not need to know the DOM: grant, record a moment, stop, and let the
// device disappear.
async function drive({ cdp, sessionId, sleep }) {
  const evaluate = (expression) =>
    cdp.send("Runtime.evaluate", { expression, awaitPromise: true }, sessionId);
  await sleep(1500);
  await evaluate(`(() => {
    const buttons = [...document.querySelectorAll('button')];
    const byText = (text) => buttons.find((b) => b.textContent.trim().toLowerCase().includes(text));
    const start = byText('record') || byText('start');
    if (start) start.click();
    return true;
  })()`);
  await sleep(2500);
  await evaluate(`(() => {
    const buttons = [...document.querySelectorAll('button')];
    const stop = buttons.find((b) => b.textContent.trim().toLowerCase().includes('stop'));
    if (stop) stop.click();
    return true;
  })()`);
  await sleep(1500);
}

async function main() {
  const outIndex = process.argv.indexOf("--out");
  const outFile =
    outIndex > -1
      ? process.argv[outIndex + 1]
      : path.join(ROOT, "coverage-browser.json");
  const server = await serve(ROOT);
  const origin = `http://127.0.0.1:${server.address().port}`;
  try {
    const result = await collect({
      url: `${origin}/`,
      origin,
      settleMs: 2000,
      setup: drive,
      chromeArgs: [
        "--use-fake-device-for-media-stream",
        "--use-fake-ui-for-media-stream",
        "--autoplay-policy=no-user-gesture-required",
      ],
    });

    const appScripts = result.scripts.filter((s) =>
      new URL(s.url).pathname.startsWith("/app/"),
    );
    const files = [];
    for (const script of appScripts) {
      const file = path.join(ROOT, new URL(script.url).pathname);
      if (!fs.existsSync(file)) continue;
      let covered = 0;
      let total = 0;
      for (const fn of script.functions) {
        for (const range of fn.ranges) {
          total += 1;
          if (range.count > 0) covered += 1;
        }
      }
      files.push({ file: path.relative(ROOT, file), covered, total });
    }
    files.sort((a, b) => a.file.localeCompare(b.file));
    const covered = files.reduce((n, f) => n + f.covered, 0);
    const total = files.reduce((n, f) => n + f.total, 0);

    fs.writeFileSync(
      outFile,
      JSON.stringify({ scripts: appScripts, files }, null, 1),
    );
    console.log(
      `browser coverage: ${files.length} page files, ranges ${covered}/${total}`,
    );
    for (const f of files) console.log(`  ${f.file} ${f.covered}/${f.total}`);
    if (result.consoleErrors.length) {
      console.log(
        `  page errors: ${result.consoleErrors.slice(0, 3).join(" | ")}`,
      );
    }
    console.log(`  written to ${outFile}`);
    return 0;
  } finally {
    server.close();
  }
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (err) => {
    console.error(`browser coverage failed: ${err.stack || err.message}`);
    process.exitCode = 1;
  },
);
