# The example clips

Every clip here is drawn on a canvas, spoken by a text-to-speech voice running
on the machine that built it, and recorded off the canvas with MediaRecorder by
`tools/make-examples.mjs`. No person's face or voice is in the repository,
nothing was recorded from anyone, and no cloud service is involved.

**Baja, Kait and Oceh are original characters, made up for these examples. They
are not affiliated with anyone, and no existing property, logo, costume or
artwork is used.** The visuals stay abstract: a caption card, a speaker shape
and a strip of bars. The names appear as text labels only.

## The three examples

| Example             | Character | The exchange                                                                       |
| ------------------- | --------- | ---------------------------------------------------------------------------------- |
| Baja: moving a call | Baja      | "Call moves to four. Room is checked." / "Four works. Thanks."                     |
| Kait: a small ask   | Kait      | "Quick one: can you look at the patch tonight?" / "Yes. Send it over."             |
| Oceh: a fix landed  | Oceh      | "The fix landed. I checked twice. Then a third time." / "Good. Notes on Thursday." |

Baja is the armoured engineer: dry, precise, unimpressed. Kait catches things:
eager, quick, a bit nervous. Oceh will not stop talking: quips, tangents,
overshares.

## The voices

Piper, running locally: <https://github.com/OHF-Voice/piper1-gpl>. One voice per
character, and one for your own side of every example:

| Side      | Voice                 | Licence                                                    |
| --------- | --------------------- | ---------------------------------------------------------- |
| Baja      | `en_US-joe-medium`    | CC0 (public domain dedication)                             |
| Kait      | `en_GB-cori-high`     | public domain                                              |
| Oceh      | `en_GB-alba-medium`   | CC BY 4.0 (<https://creativecommons.org/licenses/by/4.0/>) |
| your side | `en_US-ljspeech-high` | public domain                                              |

Each licence is the one its model card records, under
<https://huggingface.co/rhasspy/piper-voices/tree/main/en>. The credit for the
CC BY voice is this table and the model card it links to.

## Size

- 320x240 VP9 video at 70 kbit/s, 12 frames a second, Opus audio at 24 kbit/s.
- The six clips together: **100,140 bytes** (about 100 KB), down from 150 KB for
  the four silent ones before them, because the frame rate and the video bitrate
  came down as the speech went in.

## Remaking them

```
pip install piper-tts

mkdir -p voices && cd voices
base=https://huggingface.co/rhasspy/piper-voices/resolve/main/en
curl -LO $base/en_US/joe/medium/en_US-joe-medium.onnx
curl -LO $base/en_US/joe/medium/en_US-joe-medium.onnx.json
curl -LO $base/en_GB/cori/high/en_GB-cori-high.onnx
curl -LO $base/en_GB/cori/high/en_GB-cori-high.onnx.json
curl -LO $base/en_GB/alba/medium/en_GB-alba-medium.onnx
curl -LO $base/en_GB/alba/medium/en_GB-alba-medium.onnx.json
curl -LO $base/en_US/ljspeech/high/en_US-ljspeech-high.onnx
curl -LO $base/en_US/ljspeech/high/en_US-ljspeech-high.onnx.json
cd ..

npm install
CHROME_PATH=/usr/bin/google-chrome node tools/make-examples.mjs
```

`PIPER` (default `piper`) and `PIPER_DIR` (default `voices/`) say where the voice
comes from. ffmpeg muxes the picture and the speech.

The page reads the list of examples from `app/examples.js`. Change a caption
there and in the script together, run the script, and update the duration in
`app/examples.js` if it moved.
