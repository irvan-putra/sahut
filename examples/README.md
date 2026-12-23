# The example clips

Every clip here is drawn on a canvas, spoken by a text-to-speech voice running
on the machine that built it, and recorded off the canvas with MediaRecorder by
`tools/make-examples.mjs`. No person's face or voice is in the repository,
nothing was recorded from anyone, and no cloud service is involved.

Each clip is a caption card: the line of the reply, an abstract speaker that
moves while it talks, a strip of bars that move with the voice, and the spoken
line as audio.

- `move-the-call-1.webm`, `move-the-call-2.webm`: "Can we move Thursday to 4?"
  and "4 works. Same link."
- `small-thanks-1.webm`, `small-thanks-2.webm`: "That fix landed. Thank you." and
  "Anytime. Tell me if it breaks again."

## The voice

Piper, running locally: <https://github.com/OHF-Voice/piper1-gpl>.

- Voice: **en_GB-alba-medium** from the Piper voices collection.
- Licence: **CC BY 4.0** (<https://creativecommons.org/licenses/by/4.0/>),
  as the voice's model card records:
  <https://huggingface.co/rhasspy/piper-voices/blob/main/en/en_GB/alba/medium/MODEL_CARD>.
  The credit is this line; the clips are the generated audio.

## Size

- 320x240 VP9 video at 190 kbit/s, 20 frames a second, Opus audio at 32 kbit/s.
- The four clips together: **150,023 bytes** (about 150 KB).
- Before the speech was added they were silent and larger, 349,368 bytes: the
  video bitrate came down when the audio went in, so the page loads less than
  before, not more.

## Remaking them

```
pip install piper-tts

mkdir -p voices && cd voices
curl -LO https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_GB/alba/medium/en_GB-alba-medium.onnx
curl -LO https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_GB/alba/medium/en_GB-alba-medium.onnx.json
cd ..

npm install
CHROME_PATH=/usr/bin/google-chrome node tools/make-examples.mjs
```

`PIPER` (default `piper`) and `PIPER_MODEL` (default `voices/en_GB-alba-medium.onnx`)
say where the voice comes from. ffmpeg muxes the picture and the speech.

The page reads the list of examples from `app/examples.js`. Change a caption
there and in the script together, run the script, and update the duration in
`app/examples.js` if it moved.
