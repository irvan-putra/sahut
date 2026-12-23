# Sources

Every outside claim this repository makes, with the date it was read, what it is,
and where the repository uses it. The page itself quotes no outside source: it is
a recording tool with no data about the world in it.

## Format references the page depends on

| Read       | Source                                                                       | What it is                                                                                                  | Used in                                  |
| ---------- | ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| 2026-12-23 | <https://developer.mozilla.org/en-US/docs/Web/API/MediaRecorder>             | The recording API the page uses, including `isTypeSupported` and the `dataavailable` event                  | `app/recorder.js`, `app/capabilities.js` |
| 2026-12-23 | <https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia> | The camera and microphone call and its error names (`NotAllowedError`, `NotFoundError`, `NotReadableError`) | `app/capabilities.js`, `app/main.js`     |
| 2026-12-23 | <https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API>             | The on-device database the threads are kept in                                                              | `app/storage.js`                         |
| 2026-12-23 | <https://www.gnu.org/licenses/agpl-3.0.txt>                                  | The AGPL-3.0 text, copied verbatim into `LICENSE`                                                           | `LICENSE`                                |

No source is re-checked on a schedule: nothing here changes without the page
changing, and re-reading other people's servers on a timer is not a check worth
running.
