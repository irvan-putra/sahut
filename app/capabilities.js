// What this browser can do, and what to say when it cannot. The page has to
// work with the camera refused, so a missing piece is a sentence on the page,
// never a broken screen.

export const MIME_TYPES = [
  "video/webm;codecs=vp9,opus",
  "video/webm;codecs=vp8,opus",
  "video/webm",
  "video/mp4",
];

/**
 * The first recording type this browser claims to support, or "" to let
 * MediaRecorder choose its own default.
 * @param {any} RecorderClass
 * @returns {string}
 */
export function pickMimeType(RecorderClass) {
  if (
    typeof RecorderClass !== "function" ||
    typeof RecorderClass.isTypeSupported !== "function"
  ) {
    return "";
  }
  return MIME_TYPES.find((type) => RecorderClass.isTypeSupported(type)) ?? "";
}

/**
 * @param {any} win
 * @returns {{getUserMedia: boolean, mediaRecorder: boolean, indexedDb: boolean,
 *   mimeType: string}}
 */
export function detectSupport(win) {
  const nav = win.navigator;
  return {
    getUserMedia: typeof nav?.mediaDevices?.getUserMedia === "function",
    mediaRecorder: typeof win.MediaRecorder === "function",
    indexedDb: Boolean(win.indexedDB),
    mimeType: pickMimeType(win.MediaRecorder),
  };
}

/**
 * One line per missing piece, in the order they matter.
 * @param {{getUserMedia: boolean, mediaRecorder: boolean, indexedDb: boolean}} support
 * @returns {string[]}
 */
export function missingNotice(support) {
  const missing = [];
  if (!support.getUserMedia) {
    missing.push(
      "This browser does not give a page the camera and microphone (mediaDevices.getUserMedia is missing). A page opened over plain http, or an older browser, does not have it.",
    );
  }
  if (!support.mediaRecorder) {
    missing.push(
      "This browser cannot record video (MediaRecorder is missing).",
    );
  }
  if (!support.indexedDb) {
    missing.push(
      "This browser has no local database (IndexedDB), so threads cannot be kept on the device. Export works, and a thread you import can be played.",
    );
  }
  return missing;
}

/**
 * What went wrong when the camera would not open, in words a person can act on.
 * @param {any} error
 * @returns {string}
 */
export function permissionMessage(error) {
  const name = error?.name ?? "";
  switch (name) {
    case "NotAllowedError":
    case "SecurityError":
      return "Camera and microphone permission was refused. Recording needs it; playback, export and import still work. Allow the camera and microphone for this page in the browser's site settings, then press record again.";
    case "NotFoundError":
    case "OverconstrainedError":
      return "No camera or microphone was found on this device. Recording needs one; playback, export and import still work.";
    case "NotReadableError":
      return "The camera or microphone is already in use by another app or tab. Close it, then press record again.";
    default:
      return `The camera and microphone could not be opened${name === "" ? "" : ` (${name})`}. Playback, export and import still work.`;
  }
}
