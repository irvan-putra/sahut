// Makes the example clips: a synthetic "video reply" drawn on a canvas, spoken
// by a local text-to-speech voice, and recorded with MediaRecorder, so no
// person's face or voice is in the repository and nothing is sent anywhere.
//
// Speech comes from Piper, running on this machine
// (https://github.com/OHF-Voice/piper1-gpl). Each character has its own voice;
// the voices and their licences are recorded in examples/README.md.
//
//   pip install piper-tts
//   sh voices/get-voices.sh        # or download the .onnx + .onnx.json pairs
//   npm install
//   CHROME_PATH=/usr/bin/google-chrome node tools/make-examples.mjs
//
// PIPER (default: piper) and PIPER_DIR (default: voices/) say where the voice
// comes from. ffmpeg muxes the picture and the speech.
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import puppeteer from "puppeteer-core";

const OUT = new URL("../examples", import.meta.url).pathname;
const ROOT = new URL("..", import.meta.url).pathname;
const PIPER = process.env.PIPER ?? "piper";
const PIPER_DIR = process.env.PIPER_DIR ?? join(ROOT, "voices");
mkdirSync(OUT, { recursive: true });

// One voice per character, and one for your own side of every example.
const VOICES = {
  baja: "en_US-joe-medium.onnx",
  kait: "en_GB-cori-high.onnx",
  oceh: "en_GB-alba-medium.onnx",
  you: "en_US-ljspeech-high.onnx",
};

const CLIPS = [
  {
    file: "baja-1.webm",
    voice: "baja",
    side: "them",
    who: "Baja",
    caption: "Call moves to four. Room is checked.",
  },
  {
    file: "baja-2.webm",
    voice: "you",
    side: "me",
    who: "your side",
    caption: "Four works. Thanks.",
  },
  {
    file: "kait-1.webm",
    voice: "kait",
    side: "them",
    who: "Kait",
    caption: "Quick one: can you look at the patch tonight?",
  },
  {
    file: "kait-2.webm",
    voice: "you",
    side: "me",
    who: "your side",
    caption: "Yes. Send it over.",
  },
  {
    file: "oceh-1.webm",
    voice: "oceh",
    side: "them",
    who: "Oceh",
    caption: "The fix landed. I checked twice. Then a third time.",
  },
  {
    file: "oceh-2.webm",
    voice: "you",
    side: "me",
    who: "your side",
    caption: "Good. Notes on Thursday.",
  },
  // A thread with four people in it: the room passes it round, and your own
  // reply is one of the four voices rather than a reply to a single person.
  {
    file: "baja-3.webm",
    voice: "baja",
    side: "them",
    who: "Baja",
    caption: "Four of us on this one. I will go first.",
  },
  {
    file: "kait-3.webm",
    voice: "kait",
    side: "them",
    who: "Kait",
    caption: "Noted. Mine lands after Oceh.",
  },
  {
    file: "oceh-3.webm",
    voice: "oceh",
    side: "them",
    who: "Oceh",
    caption: "Mine is in. Took a second pass to say it plainly.",
  },
  {
    file: "you-1.webm",
    voice: "you",
    side: "me",
    who: "your side",
    caption: "Got both. Sending the file round.",
  },
  {
    file: "baja-4.webm",
    voice: "baja",
    side: "them",
    who: "Baja",
    caption: "Read it. Nothing to change.",
  },
  {
    file: "oceh-4.webm",
    voice: "oceh",
    side: "them",
    who: "Oceh",
    caption: "Same here. Good to go.",
  },
  // A thread that arrived without you: four replies from three people, and
  // nothing to do but listen through.
  {
    file: "oceh-5.webm",
    voice: "oceh",
    side: "them",
    who: "Oceh",
    caption: "This one came in while you were out. Start at the top.",
  },
  {
    file: "kait-4.webm",
    voice: "kait",
    side: "them",
    who: "Kait",
    caption: "Short version: the call moved to four and nothing broke.",
  },
  {
    file: "baja-5.webm",
    voice: "baja",
    side: "them",
    who: "Baja",
    caption: "Long version is in the thread. Nothing for you to do.",
  },
  {
    file: "oceh-6.webm",
    voice: "oceh",
    side: "them",
    who: "Oceh",
    caption: "Listen through once, then add yours.",
  },
];

/**
 * Speak one line with the local voice, and say how long it is.
 * @param {string} text
 * @param {string} model
 * @param {string} wav
 * @returns {number} seconds
 */
function speak(text, model, wav) {
  execFileSync(PIPER, ["-m", join(PIPER_DIR, model), "-f", wav], {
    input: text,
  });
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
  const seconds = speak(clip.caption, VOICES[clip.voice], wav);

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
        ctx.fillText(`example · ${spec.who} · generated`, 24, 36);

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
        let y = 190;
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

      const stream = canvas.captureStream(12);
      const chunks = [];
      const recorder = new MediaRecorder(stream, {
        mimeType: "video/webm;codecs=vp9",
        videoBitsPerSecond: 70000,
      });
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.push(event.data);
      };
      const done = new Promise((resolve) => {
        recorder.onstop = resolve;
      });
      draw();
      const timer = setInterval(draw, 60);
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
    {
      side: clip.side,
      who: clip.who,
      caption: clip.caption,
      seconds: seconds + 0.2,
    },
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
    "24k",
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
