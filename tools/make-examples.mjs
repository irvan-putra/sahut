// Makes the example clips: a synthetic "video reply" drawn on a canvas and
// recorded with MediaRecorder, so no person's face or voice is in the repository.
// Each clip is a caption card with an abstract speaker that moves while it
// "talks". Silent on purpose.
import { mkdirSync, writeFileSync } from "node:fs";
import puppeteer from "puppeteer-core";

const OUT = new URL("../examples", import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });

const CLIPS = [
  {
    file: "move-the-call-1.webm",
    side: "them",
    caption: "Can we move Thursday to 4?",
    seconds: 3.2,
  },
  {
    file: "move-the-call-2.webm",
    side: "me",
    caption: "4 works. Same link.",
    seconds: 2.6,
  },
  {
    file: "small-thanks-1.webm",
    side: "them",
    caption: "That fix landed. Thank you.",
    seconds: 2.8,
  },
  {
    file: "small-thanks-2.webm",
    side: "me",
    caption: "Anytime. Tell me if it breaks again.",
    seconds: 3.0,
  },
];

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH ?? "/usr/bin/google-chrome",
  headless: "new",
  args: ["--no-sandbox", "--autoplay-policy=no-user-gesture-required"],
});
const page = await browser.newPage();
await page.goto("about:blank");

for (const clip of CLIPS) {
  const base64 = await page.evaluate(async (spec) => {
    const canvas = document.createElement("canvas");
    canvas.width = 320;
    canvas.height = 240;
    const ctx = canvas.getContext("2d");
    const accent = spec.side === "me" ? "#5fd0a5" : "#d8d8cc";
    const started = performance.now();

    const draw = () => {
      const t = (performance.now() - started) / 1000;
      ctx.fillStyle = "#10100e";
      ctx.fillRect(0, 0, 320, 240);

      ctx.fillStyle = "#1b1b18";
      ctx.fillRect(12, 12, 296, 216);

      ctx.fillStyle = "#7d7d74";
      ctx.font = "600 11px system-ui, sans-serif";
      ctx.fillText(
        `example · ${spec.side === "me" ? "your side" : "their side"} · generated`,
        24,
        36,
      );

      // the abstract speaker: a head and shoulders that breathe and nod
      const nod = Math.sin(t * 2.2) * 2;
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.arc(160, 104 + nod, 26, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(160, 186 + nod, 58, 40, 0, Math.PI, 0);
      ctx.fill();

      // the bars move with the "voice"
      for (let i = 0; i < 9; i += 1) {
        const height = 6 + Math.abs(Math.sin(t * 6 + i * 0.7)) * 26;
        ctx.fillStyle = accent;
        ctx.fillRect(112 + i * 12, 232 - height, 6, height);
      }

      ctx.fillStyle = "#f2f2ec";
      ctx.font = "600 15px system-ui, sans-serif";
      const words = spec.caption.split(" ");
      let line = "";
      let y = 196;
      for (const word of words) {
        const next = line === "" ? word : `${line} ${word}`;
        if (ctx.measureText(next).width > 260) {
          ctx.fillText(line, 30, y);
          y += 20;
          line = word;
        } else {
          line = next;
        }
      }
      ctx.fillText(line, 30, y);
    };

    const stream = canvas.captureStream(25);
    const chunks = [];
    const recorder = new MediaRecorder(stream, {
      mimeType: "video/webm;codecs=vp9",
    });
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) chunks.push(event.data);
    };
    const done = new Promise((resolve) => {
      recorder.onstop = resolve;
    });
    draw();
    const timer = setInterval(draw, 40);
    recorder.start(200);
    await new Promise((resolve) => setTimeout(resolve, spec.seconds * 1000));
    clearInterval(timer);
    recorder.stop();
    await done;
    const blob = new Blob(chunks, { type: "video/webm" });
    const buffer = new Uint8Array(await blob.arrayBuffer());
    let binary = "";
    for (const byte of buffer) binary += String.fromCharCode(byte);
    return btoa(binary);
  }, clip);

  const bytes = Buffer.from(base64, "base64");
  writeFileSync(`${OUT}/${clip.file}`, bytes);
  console.log(clip.file, bytes.length, "bytes", clip.seconds, "s");
}

await browser.close();
