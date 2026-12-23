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

// One face per person, drawn, not a photograph: ordinary people, each with
// their own colour and one thing of their own (a hat, a scarf, glasses). The
// clip says "generated" on it, so nobody mistakes a drawn face for a recording.
const LOOKS = {
  baja: {
    costume: "knight",
    bg: "#161a15",
    skin: "#c98a5f",
    hair: "#241c15",
    // rust, so it is not the green the plain side wears and not the blue or
    // the purple of the other two
    shirt: "#9a3f2e",
    hat: null,
    scarf: null,
    glasses: false,
  },
  kait: {
    costume: "space",
    bg: "#1a1614",
    skin: "#e3b48d",
    hair: "#6d3f1c",
    shirt: "#6b4a6a",
    hat: "#2f6f6a",
    scarf: null,
    glasses: false,
  },
  oceh: {
    costume: "diver",
    bg: "#14161a",
    skin: "#8d5b3c",
    hair: "#151110",
    shirt: "#3d5878",
    hat: null,
    scarf: "#bd5b3a",
    glasses: false,
  },
  you: {
    costume: "wizard",
    bg: "#151a18",
    skin: "#d7a273",
    hair: "#453120",
    shirt: "#3f6d5c",
    hat: null,
    scarf: null,
    glasses: false,
  },
};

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
      const started = performance.now();

      const draw = () => {
        const t = (performance.now() - started) / 1000;
        const look = spec.look;
        const cx = 160;
        const cy = 100 + Math.sin(t * 2.2) * 2;
        ctx.fillStyle = "#10100e";
        ctx.fillRect(0, 0, 320, 240);
        ctx.fillStyle = look.bg;
        ctx.fillRect(12, 12, 296, 216);

        ctx.fillStyle = "#8d8d83";
        ctx.font = "600 11px system-ui, sans-serif";
        ctx.fillText(`example · ${spec.who} · generated`, 24, 34);

        // shoulders, then neck, then the head: a person, not a blob
        ctx.fillStyle = look.shirt;
        ctx.beginPath();
        ctx.ellipse(cx, 190, 70, 46, 0, Math.PI, 0);
        ctx.fill();
        ctx.fillStyle = look.skin;
        ctx.fillRect(cx - 10, cy + 24, 20, 30);

        if (look.scarf !== null) {
          ctx.fillStyle = look.scarf;
          ctx.beginPath();
          ctx.ellipse(cx, cy + 46, 34, 12, 0, 0, Math.PI * 2);
          ctx.fill();
        }

        // ears, head
        ctx.fillStyle = look.skin;
        ctx.beginPath();
        ctx.ellipse(cx - 31, cy + 2, 6, 9, 0, 0, Math.PI * 2);
        ctx.ellipse(cx + 31, cy + 2, 6, 9, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.ellipse(cx, cy, 31, 35, 0, 0, Math.PI * 2);
        ctx.fill();

        // hair, or a hat over it
        ctx.fillStyle = look.hair;
        ctx.beginPath();
        ctx.ellipse(cx, cy - 14, 32, 25, 0, Math.PI, 0);
        ctx.fill();

        // eyes, brows, nose, and a mouth that moves while the line is spoken
        ctx.fillStyle = "#2a2320";
        ctx.beginPath();
        ctx.ellipse(cx - 11, cy - 2, 3.4, 3.8, 0, 0, Math.PI * 2);
        ctx.ellipse(cx + 11, cy - 2, 3.4, 3.8, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = look.hair;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(cx - 17, cy - 10);
        ctx.lineTo(cx - 6, cy - 11);
        ctx.moveTo(cx + 6, cy - 11);
        ctx.lineTo(cx + 17, cy - 10);
        ctx.stroke();
        ctx.strokeStyle = "rgba(0,0,0,0.28)";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(cx, cy + 2);
        ctx.lineTo(cx - 3, cy + 9);
        ctx.lineTo(cx + 2, cy + 9);
        ctx.stroke();

        const speaking = 2 + Math.abs(Math.sin(t * 7)) * 5;
        ctx.fillStyle = "#5d2b28";
        ctx.beginPath();
        ctx.ellipse(cx, cy + 21, 10, speaking, 0, 0, Math.PI * 2);
        ctx.fill();

        // a costume, so nobody mistakes a drawn face for a real person in a
        // photograph: a helm, a space helmet, a wizard hat, a diving mask
        if (look.costume === "knight") {
          ctx.fillStyle = "#9aa3ab";
          ctx.beginPath();
          ctx.ellipse(cx, cy - 6, 37, 39, 0, Math.PI, 0);
          ctx.fill();
          ctx.fillRect(cx - 37, cy - 8, 74, 12);
          ctx.fillStyle = "#22262b";
          ctx.fillRect(cx - 26, cy - 10, 52, 13);
          ctx.fillStyle = "#c8d0d6";
          ctx.fillRect(cx - 4, cy - 9, 8, 11);
          ctx.fillStyle = "#a8332c";
          ctx.beginPath();
          ctx.ellipse(cx, cy - 44, 7, 16, 0, 0, Math.PI * 2);
          ctx.fill();
        }
        if (look.costume === "space") {
          ctx.fillStyle = "rgba(170,215,255,0.16)";
          ctx.beginPath();
          ctx.arc(cx, cy - 2, 45, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = "rgba(225,240,255,0.7)";
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(cx, cy - 2, 45, 0, Math.PI * 2);
          ctx.stroke();
          ctx.strokeStyle = "rgba(255,255,255,0.55)";
          ctx.lineWidth = 5;
          ctx.beginPath();
          ctx.arc(cx - 12, cy - 16, 26, Math.PI * 1.05, Math.PI * 1.45);
          ctx.stroke();
          ctx.fillStyle = "#c9d2da";
          ctx.fillRect(cx - 42, cy + 38, 84, 12);
        }
        if (look.costume === "wizard") {
          ctx.fillStyle = "#3b2a63";
          ctx.beginPath();
          ctx.moveTo(cx - 34, cy - 16);
          ctx.lineTo(cx + 2, cy - 62);
          ctx.lineTo(cx + 34, cy - 16);
          ctx.closePath();
          ctx.fill();
          ctx.beginPath();
          ctx.ellipse(cx, cy - 16, 42, 9, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = "#f2e6a0";
          for (const [dx, dy] of [
            [-10, -34],
            [8, -46],
            [16, -26],
            [-2, -22],
          ]) {
            ctx.beginPath();
            ctx.arc(cx + dx, cy + dy, 2.2, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        if (look.costume === "diver") {
          // a diving mask: a big lens over the eyes, a strap round the head,
          // and a snorkel up the side
          ctx.fillStyle = "rgba(130,205,225,0.42)";
          ctx.beginPath();
          ctx.roundRect(cx - 36, cy - 24, 72, 42, 10);
          ctx.fill();
          ctx.strokeStyle = "#1f2a2e";
          ctx.lineWidth = 5;
          ctx.beginPath();
          ctx.roundRect(cx - 36, cy - 24, 72, 42, 10);
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(cx - 36, cy - 4);
          ctx.lineTo(cx - 46, cy - 4);
          ctx.moveTo(cx + 36, cy - 4);
          ctx.lineTo(cx + 46, cy - 4);
          ctx.stroke();
          ctx.strokeStyle = "#e8e3d6";
          ctx.lineWidth = 6;
          ctx.beginPath();
          ctx.moveTo(cx + 44, cy + 2);
          ctx.lineTo(cx + 44, cy - 34);
          ctx.stroke();
        }

        // glasses are drawn on a bare face: under a helm, a helmet or a diving
        // mask they land on the visor instead of on the eyes
        const bareFace =
          look.costume === undefined || look.costume === "wizard";
        if (look.glasses && bareFace) {
          ctx.strokeStyle = "#1e1b18";
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(cx - 11, cy - 2, 9, 0, Math.PI * 2);
          ctx.arc(cx + 11, cy - 2, 9, 0, Math.PI * 2);
          ctx.moveTo(cx - 2, cy - 2);
          ctx.lineTo(cx + 2, cy - 2);
          ctx.stroke();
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
      look: LOOKS[clip.voice],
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
