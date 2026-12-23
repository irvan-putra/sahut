# The example clips

Every clip here is drawn on a canvas, spoken by a text-to-speech voice running
on the machine that built it, and recorded off the canvas with MediaRecorder by
`tools/make-examples.mjs`. No person's face or voice is in the repository,
nothing was recorded from anyone, and no cloud service is involved.

**Baja, Kait and Oceh are original characters, made up for these examples. They
are not affiliated with anyone, and no existing property, logo, costume or
artwork is used.** Each person is drawn on the canvas in a costume, because a costume is the
fastest way to see that nobody in the fire is a real person: Baja wears a
knight's helm, Kait a space helmet, Oceh a diving mask, and your own side a
wizard's hat. They are ordinary people otherwise, drawn, not photographs, and
nobody has a story or a power. The clip says "generated" on it, and the app tags
their tiles as well.

## The five examples

Three are one-to-one, and two have more than two people in the thread, because a
thread with only two sides says nothing about what this is for.

| Example                             | Who                       | Replies |
| ----------------------------------- | ------------------------- | ------- |
| Baja: moving a call                 | Baja, and you             | 2       |
| Kait: a small ask                   | Kait, and you             | 2       |
| Oceh: a fix landed                  | Oceh, and you             | 2       |
| Baja, Kait and Oceh: the room       | Baja, Kait, Oceh, and you | 6       |
| Oceh, Kait and Baja: only listening | Oceh, Kait, Baja          | 4       |

The room is the one to watch for the point of the thing: four people pass one
thread round, each voice separate, and your own reply sits in the middle of it.
The listening one arrived without you, so there is nothing to do but hear it
through in order.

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
- The sixteen clips together: **304,495 bytes** (about 300 KB). The six of the
  first three examples are 100,140 bytes of that; the ten new ones, which carry
  the two group threads, are the rest.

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
