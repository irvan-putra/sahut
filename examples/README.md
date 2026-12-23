# The example clips

Every clip here is drawn on a canvas and recorded off it with MediaRecorder by
`tools/make-examples.mjs`. No person's face or voice is in the repository, and
nothing here was recorded from anyone.

Each clip is a caption card: a line of the reply, an abstract speaker that moves
while it "talks", and a strip of bars that move with it. Silent on purpose.

- `move-the-call-1.webm`, `move-the-call-2.webm`: "Can we move Thursday to 4?" and
  "4 works. Same link."
- `small-thanks-1.webm`, `small-thanks-2.webm`: "That fix landed. Thank you." and
  "Anytime. Tell me if it breaks again."

Total: about 350 KB, 320x240, VP9.

Remake them with:

```
npm install
CHROME_PATH=/usr/bin/google-chrome node tools/make-examples.mjs
```

The page reads the list of examples from `app/examples.js`. Change a caption
there and in the script together, then run the script again.
