// Makes the example clips: a synthetic "video reply" drawn on a canvas, spoken
// by a local text-to-speech voice, and recorded with MediaRecorder, so no
// person's face or voice is in the repository and nothing is sent anywhere.
//
// Speech comes from Piper, running on this machine (https://github.com/OHF-Voice/piper1-gpl).
// The voice is en_GB-alan-medium, a public Piper voice; its model card is
// https://huggingface.co/rhasspy/piper-voices/blob/main/en/en_GB/alan/medium/MODEL_CARD
// and its licence is recorded in examples/README.md. Download the model once:
//
//   pip install piper-tts
//   mkdir -p voices && cd voices
//   curl -LO https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_GB/alan/medium/en_GB-alan-medium.onnx
//   curl -LO https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_GB/alan/medium/en_GB-alan-medium.onnx.json
//
// Then, from the repository root:
//
//   CHROME_PATH=/usr/bin/google-chrome node tools/make-examples.mjs
//
// PIPER (default: piper) and PIPER_MODEL (default: voices/en_GB-alan-medium.onnx)
// override where the voice comes from. ffmpeg muxes the picture and the speech.
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import puppeteer from "puppeteer-core";

const OUT = new URL("../examples", import.meta.url).pathname;
const ROOT = new URL("..", import.meta.url).pathname;
const PIPER = process.env.PIPER ?? "piper";
const PIPER_MODEL =
  process.env.PIPER_MODEL ?? join(ROOT, "voices", "en_GB-alan-medium.onnx");
mkdirSync(OUT, { recursive: true });

const CLIPS = [
  {
    file: "move-the-call-1.webm",
    side: "them",
    caption: "Can we move Thursday to 4?",
  },
  {
    file: "move-the-call-2.webm",
    side: "me",
    caption: "4 works. Same link.",
  },
  {
    file: "small-thanks-1.webm",
    side: "them",
    caption: "That fix landed. Thank you.",
  },
  {
    file: "small-thanks-2.webm",
    side: "me",
    caption: "Anytime. Tell me if it breaks again.",
  },
];

/**
 * Speak one line with the local voice, and say how long it is.
 * @param {string} text
 * @param {string} wav
 * @returns {number} seconds
 */
function speak(text, wav) {
  execFileSync(PIPER, ["-m", PIPER_MODEL, "-f", wav], { input: text });
  const probed = execFileSync("ffprobe", [
    "-v",
    "error",
    "-show_entries",
    "format=duration",
    "-of",
    "default=nw=1:nk=1",
    wav,
  ]);
  return Number.parseFloat(probed.toString().trim());
}

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH ?? "/usr/bin/google-chrome",
  headless: "new",
  args: ["--no-sandbox", "--autoplay-policy=no-user-gesture-required"],
});
const page = await browser.newPage();
await page.goto("about:blank");

let total = 0;
for (const clip of CLIPS) {
  const wav = join(tmpdir(), `${clip.file}.wav`);
  const picture = join(tmpdir(), `${clip.file}.picture.webm`);
  const seconds = speak(clip.caption, wav);

  const base64 = await page.evaluate(
    async (spec) => {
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

        const nod = Math.sin(t * 2.2) * 2;
        ctx.fillStyle = accent;
        ctx.beginPath();
        ctx.arc(160, 100 + nod, 24, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.ellipse(160, 178 + nod, 54, 36, 0, Math.PI, 0);
        ctx.fill();

        for (let i = 0; i < 9; i += 1) {
          const height = 6 + Math.abs(Math.sin(t * 6 + i * 0.7)) * 22;
          ctx.fillStyle = accent;
          ctx.fillRect(112 + i * 12, 228 - height, 6, height);
        }

        ctx.fillStyle = "#f2f2ec";
        ctx.font = "600 15px system-ui, sans-serif";
        let line = "";
        let y = 196;
        for (const word of spec.caption.split(" ")) {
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

      const stream = canvas.captureStream(20);
      const chunks = [];
      const recorder = new MediaRecorder(stream, {
        mimeType: "video/webm;codecs=vp9",
        videoBitsPerSecond: 190000,
      });
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.push(event.data);
      };
      const done = new Promise((resolve) => {
        recorder.onstop = resolve;
      });
      draw();
      const timer = setInterval(draw, 50);
      recorder.start(250);
      await new Promise((resolve) => setTimeout(resolve, spec.seconds * 1000));
      clearInterval(timer);
      recorder.stop();
      await done;
      const blob = new Blob(chunks, { type: "video/webm" });
      const buffer = new Uint8Array(await blob.arrayBuffer());
      let binary = "";
      for (const byte of buffer) binary += String.fromCharCode(byte);
      return btoa(binary);
    },
    { side: clip.side, caption: clip.caption, seconds: seconds + 0.25 },
  );

  writeFileSync(picture, Buffer.from(base64, "base64"));
  execFileSync("ffmpeg", [
    "-y",
    "-loglevel",
    "error",
    "-i",
    picture,
    "-i",
    wav,
    "-c:v",
    "copy",
    "-c:a",
    "libopus",
    "-b:a",
    "32k",
    "-af",
    "volume=-3dB",
    "-shortest",
    join(OUT, clip.file),
  ]);
  const size = statSync(join(OUT, clip.file)).size;
  total += size;
  console.log(clip.file, size, "bytes", seconds.toFixed(2), "s of speech");
  rmSync(wav);
  rmSync(picture);
}

await browser.close();
console.log("total", total, "bytes");
