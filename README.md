# sahut

_sahut_ is the answering half of a conversation; _sahut-sahutan_ is call and
response. This is a video reply bonfire for people who are not online at the same
time: you record a short reply, and the bonfire plays back as call and response,
so an exchange spread across hours still reads as one conversation.

live site: <https://vanipy.com/sahut/>

Local-first, with no server and no accounts. Bonfires live in the browser on your
device, and a bonfire travels between two people as a file one exports and the
other imports. Nothing is uploaded, and the page makes no network requests after
it loads.

Camera and microphone come from the browser's own permission prompt. If
permission is refused, or the device has no camera, the page says what is missing
and everything else still works: you can read, play back, export and import.

## What works today

- the home page opens on a generated example bonfire (Baja, Kait and Oceh,
  original characters made up for the examples and affiliated with nobody), so
  what a bonfire is comes before any list of them: the replies are drawn and
  spoken by local text-to-speech voices, not recorded from a person. One of the
  five examples has four people in it and one arrived without you, so the
  examples show a group passing a bonfire round instead of a pair talking
- the stage: the person speaking fills the frame, everyone else is a face in a
  strip below it. The sizes are worked out from the screen, so the strip and the
  frame fit a phone held upright and a laptop without scrolling or cropping, and
  tapping a face brings that person into focus
- recording into an example forks it: the example stays as it was, and you get
  your own bonfire carrying the replies you were answering, still tagged as
  generated. Press + for a new bonfire and ▤ for the ones you have
- names on both sides: your own, typed once and kept on this device, and the
  other person's, which comes in with the file you import; with no name at all
  the sides are labelled Anon
- record a reply with the camera and microphone
- bonfires kept on the device, in IndexedDB
- play a bonfire as call and response, in the order the replies were recorded
- export a bonfire to one file (`.json`, videos inline) and import it back
- open a bonfire by tapping its row or its View button
- a bonfire of more than two people: every reply is labelled with the person who
  recorded it, and the file carries all of them, so it can be passed round a
  group instead of only back to one person. Whoever imports it adds their own
  reply as themselves, and importing merges instead of replacing
- the bonfire you have open is in the URL: `#/t/<id>`

A bonfire file says "me" for whoever recorded it. On import the sides swap, so the
file's "me" becomes your "them" and the file's "them" becomes your "me": the two
people's replies line up in one bonfire instead of both claiming to be you.

## What it does not do

- no accounts, no server, no sync: the file is the transport
- the examples are fixed: recording into one forks it instead of changing
  it, and an example has nothing of yours to export
- no archiving: it left the page on 23 Dec 2026 by Irvan's call (issue 12)
- no Android app yet (issue 3)
- no way to rename, search or delete a bonfire from the page yet (issue 2)

## Roadmap

One line per item, each pointing at its issue. Detail lives in the issue.

- [Example bonfires on the home](https://github.com/irvan-putra/sahut/issues/7)
- [First web build: record, keep the bonfire on the device, export and import, play back in order](https://github.com/irvan-putra/sahut/issues/1)
- [Bonfire library: rename, search, and a real delete](https://github.com/irvan-putra/sahut/issues/2)
- [Archive a bonfire: out of the page for now, and what it needs to come back](https://github.com/irvan-putra/sahut/issues/12)
- [Android app: `com.vanipy.sahut`, opening and writing the same bonfire file](https://github.com/irvan-putra/sahut/issues/3)
- [Record size: choose a size, and show the file size before export](https://github.com/irvan-putra/sahut/issues/4)
- [Phone pass: 411x891 layout and screen-reader labels](https://github.com/irvan-putra/sahut/issues/5)
- [Checks: a11y, actionlint and a browser smoke test in CI, coverage on the check scripts, a mutation check](https://github.com/irvan-putra/sahut/issues/6)
- [A bonfire as a round: which of these people were never there](https://github.com/irvan-putra/sahut/issues/17)

- [#2 thread library: rename, search, and a real delete next to archive](https://github.com/irvan-putra/sahut/issues/2)
- [#3 android app: com.vanipy.sahut, opening and writing the same thread file](https://github.com/irvan-putra/sahut/issues/3)
- [#6 checks: a11y and actionlint in CI, coverage on the check scripts, a mutation check](https://github.com/irvan-putra/sahut/issues/6)
- [#12 Archive a thread: out of the page for now, and what it needs to come back](https://github.com/irvan-putra/sahut/issues/12)
- [#15 Group threads: more than two people in one thread](https://github.com/irvan-putra/sahut/issues/15)
- [#16 Text for a reply: on-device transcription, so a bonfire can be read](https://github.com/irvan-putra/sahut/issues/16)
- [#18 Collect coverage from a real browser: the camera path cannot be faked](https://github.com/irvan-putra/sahut/issues/18)
- [#21 Mutation testing: the gate, the weekly run and the first measurement](https://github.com/irvan-putra/sahut/issues/21)

## The bonfire file

One JSON object. Version 3 carries every person in the bonfire, and each reply
says which of them recorded it. A version 2 file still reads: its one other side
is one person, and the sides swap on import as they always did.

- `format`: `sahut-thread`
- `version`: `3`
- `exportedAt`: when the file was written
- `bonfire`: `id`, `title`, `createdAt`, `updatedAt`, and the two names the
  bonfire carries: `myName` (the sender's) and `theirName`
- `turns`: in recorded order, each with `id`, `author` (`me` or `them`),
  `mimeType`, `durationMs`, `createdAt`, and `data` (the video, base64)

Reading is strict on purpose: a file that is not a sahut bonfire, carries a newer
version, or has a turn with no video comes back as one sentence saying which part
is wrong, and nothing is imported. A file that carries no name for its own side
asks for one at import, rather than labelling those replies with a guess.

## Checks

`npm run check` runs every check: ESLint, Prettier, html-validate, stylelint,
markdownlint, yamllint, the local link check, the tests under c8 with a 100% gate
on statements, branches, functions and lines, jscpd for duplication, the site
build, and the check that every asset URL the build emits carries its content
hash. There is no line-length limit; the lint rules leave that out on purpose.

- `npm run unit` runs the tests without the coverage gate.
- The link check only looks at local paths and fragments. No check contacts
  another person's server, and CI runs no external site checks.
- No a11y check in CI yet (issue 6).
- The round trip was proven by hand in headless Chrome on 23 Dec 2026 (record
  two replies, export the file, import it into an empty browser, play them back
  in order); that proof is not in CI yet either (issue 6).

## Deploy

The page runs from any static host, and it needs no build to do that. The deploy
does build, because of one problem phones have: a browser that cached an old
script can fetch a new `index.html` and run the old script against it, and the
page then looks broken in ways the code no longer has. On 23 Dec 2026 that is
exactly what a phone did, twice.

So `npm run build` (`tools/build-site.mjs`) writes `_site/` with every asset
named after its own bytes: `app/bonfire.7cbd492f.js`, `styles.8ecceb87.css`,
`examples/baja-1.ff8fb6cc.webm`. Import specifiers inside the modules and the
clip paths inside `app/examples.js` are rewritten to the hashed names, and
`index.html` carries a `sahut-build` meta tag. A cached asset is then either the
one the page asks for or a name nothing asks for; it can never be paired with
HTML it does not match. `tools/check-assets.mjs` fails the build when a URL in
`_site/` has no hash, so the versioning cannot quietly go missing.

`.github/workflows/pages.yml` deploys that build to GitHub Pages on every push to
`main`. The workflow runs `npm run check` first, so a red check deploys nothing.

## Files

- `index.html`: the page.
- `styles.css`: the styles.
- `app/thread.js`: the bonfire model (order, sides, merging).
- `app/archive.js`: the bonfire file, written and read.
- `app/examples.js`: the example bonfires on the home.
- `examples/`: the generated example clips, and how they are made.
- `tools/build-site.mjs`: the deploy build, which hashes every asset name.
- `tools/check-assets.mjs`: fails when a built asset URL has no hash.
- `app/capabilities.js`: what the browser can do, and what to say when it cannot.
- `app/storage.js`: bonfires on the device.
- `app/recorder.js`: one recording.
- `app/player.js`: playing a bonfire back in order.
- `app/main.js`: the three views and the wiring.
- `app/boot.js`: the one line that starts it.
- `tests/`: the tests, run in node with jsdom and a fake database.

## License

AGPL-3.0. See LICENSE.

---

Built with AI assistance (Instinct). Not everything has been reviewed by Irvan.
