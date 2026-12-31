# Coverage

The gate is `tools/coverage-gate.py` over `coverage-browser.json`, written by
`tools/browser-coverage.cjs`: it drives the page in headless Chrome and keeps the coverage the
browser reports, with `tools/v8-coverage.cjs` taking snapshots between phases so a reload does not
throw away what ran before it.

```sh
node tools/browser-coverage.cjs      # writes coverage-browser.json
python3 tools/browser-coverage-gate.py coverage-browser.json \
  --merged coverage/coverage-final.json
```

The browser gate cross-checks the merged report: a range the browser left uncovered is a gap only
when the merged report does not cover its line either, and the gate prints which report it read and
what it found there. Without a merged report every uncovered range is a gap again, and it says so.

Read the figure per file. The total is not comparable across changes: V8 records coverage only for
the functions a page entered, so a drive that opens one more view moves every denominator in the run.

## As it stands, 27 December 2026

Ranges **523-525 / 665-666** (the band is timing, see below): main.js 312-314/384, thread.js 81/110, archive.js 70/79, storage.js 16/22,
recorder.js 8/17, stage.js 14/17, capabilities.js 6/16, player.js 10/14, examples.js 3/4, boot.js 2/2.

The harness drives: recording and stopping, the camera refused, exporting and importing a bonfire,
a file that names nobody and the name sheet, a file for a bonfire that is not here, the people
export, the guards (a file that is not a bonfire, one cut short, one with no title), swap sides
answered both ways, play to the end and play then stop, renaming to the same title, the clear sheet
on a browser nobody has used, the list closed over a playing fire, the archive and restore, a reply
picked out of the replies sheet and a face picked out of the strip, and play and swap sides on a
bonfire with nothing in it yet - both of which say so rather than doing nothing.

Four passes, each its own browser: the main drive, the camera refused, a browser nobody has set a
name in, and a build missing the example clips - the last one because the unnamed "Anon 1" / "Anon 2" labels only exist on a first use,
and any run that has named the person cannot reach them. The passes merge by script and range, so a
range counts if any of them ran it.

## The per-function table is a hint

The gate reads the total. A per-function table from this harness is a hint, not proof: a zero can
mean the line never ran, or that the compilation which ran it was not kept by the collector. In
sahut, one of five zeros checked by hand was the second kind - the drive asserted the sentence the
line produces, and the report still read zero. Read a zero as a question to answer, never as a gap
to fill, and compare per function between two runs rather than two totals.

## The number moves by two ranges

Two runs of the same tree read 520/664 and 522/665. Part of it was the clear sheet picking its two
confirmation words at random; the run now seeds `Math.random` before the page's scripts load, which
took that out. The band is still two ranges, because what is left is timing - how long a recording
runs, how much of a clip has played - so a figure from this harness is a sample, not a constant.

## Where the labels live

A note that cost two attempts: `#stage` is the `<video>` element and its `textContent` is always
empty. What a person reads as who is speaking comes from `#thread-meta` (which calls `sideLabel`
for both sides) and from the stage's people row. An assertion about names or about the unnamed
"Anon 1" / "Anon 2" fallback belongs on those, not on `#stage`.

## What is left

main.js: `describeTurn`'s arms (5), `startRecording`'s failure arm (3), `route`'s
stop-on-navigation (3), `copyClip` (3), `togglePlay` (2), `swapSides` declined (2), `setSource` (2),
`onThreadListClick` (2), `onImportChange` (2).

thread.js: `sideLabel`'s unnamed arms (5), `importInto` (4), `fileSpeaker`'s fallbacks (4),
`withPeople` (3), `speakerName` (3), `createTurn` (2).

The recorder's and storage's error paths are the same class as the rest: a person meets them when a
device or a database refuses, and they need the browser put in that state rather than a fake.

## One arm that cannot be reached, 31 December 2026

`beginRename` reads `row === null ? null : row.querySelector("button.open")`. The null arm is in
`coverage-exclusions.json`, which `tools/coverage-gate.py` prints above its verdict on every run;
this is what was tried before it was entered.

The guard runs from `onThreadListClick`, which is a listener on `#thread-list`. For it to run with
`row === null`, a click would have to reach that listener from a target inside `#thread-list` while
no element inside `#thread-list` carries that `data-open`. The Rename button is built as a child of
the row and the row is the element that carries `data-open`, so a button inside the list always has
its row inside the list; and a button outside the list never reaches a delegated listener at all.
A detached button's click does not bubble to `#thread-list`, which is the same fact from the other
side.

The sequence that looks like it should reach this - a row leaving the list under the click - is the
reload window, and it lands one guard further on: `refresh()` reloads `state.threads`, `countTurns()`
awaits storage, and `render()` has not yet drawn, so the row is still in the document when the click
arrives. Seven tests drive that window (the archive, restore and rename-save cases in
`tests/main.test.js`), and they cover the `thread === undefined` arms rather than this one.

## Exclusions are printed, not commented

c8 can excuse a range only with a comment in the source, which a reader of the figure never sees.
So an exception lives in `coverage-exclusions.json` instead: each entry names the file, the measure,
the line and the argument, `tools/coverage-gate.py` prints every entry above the verdict, and an
entry whose line is gone or covered now fails the gate. `npm run coverage:gate` runs the report and
the gate together; `python3 tools/test_coverage_gate.py` tests the gate's own rules.
