// One recording: open the camera, keep what comes out, close the camera again.
// The camera call and the recorder class are passed in, so the whole flow runs
// in a test with no hardware.

import { pickMimeType } from "./capabilities.js";

export class Recorder {
  /**
   * @param {{getUserMedia: Function, RecorderClass: any, now?: () => number,
   *   mimeType?: string}} options
   */
  constructor(options) {
    this.getUserMedia = options.getUserMedia;
    this.RecorderClass = options.RecorderClass;
    this.now = options.now ?? Date.now;
    this.mimeType = options.mimeType ?? "";
    this.stream = null;
    this.recorder = null;
    this.chunks = [];
    this.startedAt = 0;
  }

  /**
   * @param {any} constraints
   * @returns {Promise<any>} the stream, so the page can show it
   */
  async start(constraints) {
    this.stream = await this.getUserMedia(constraints);
    const type =
      this.mimeType === "" ? pickMimeType(this.RecorderClass) : this.mimeType;
    this.recorder =
      type === ""
        ? new this.RecorderClass(this.stream)
        : new this.RecorderClass(this.stream, { mimeType: type });
    this.chunks = [];
    this.recorder.ondataavailable = (event) => {
      if (event.data) {
        this.chunks.push(event.data);
      }
    };
    this.recorder.start();
    this.startedAt = this.now();
    return this.stream;
  }

  /**
   * @returns {Promise<{blob: Blob, mimeType: string, durationMs: number,
   *   sizeBytes: number}>}
   */
  async stop() {
    const stopped = new Promise((resolve) => {
      this.recorder.onstop = resolve;
    });
    this.recorder.stop();
    await stopped;
    const mimeType =
      this.recorder.mimeType || this.chunks[0]?.type || "video/webm";
    const blob = new Blob(this.chunks, { type: mimeType });
    this.release();
    return {
      blob,
      mimeType,
      durationMs: Math.max(0, this.now() - this.startedAt),
      sizeBytes: blob.size,
    };
  }

  /** Drop the recording and close the camera. */
  cancel() {
    if (this.recorder !== null && this.recorder.state !== "inactive") {
      this.recorder.stop();
    }
    this.release();
  }

  /** Close the camera, so the light goes off. */
  release() {
    if (this.stream === null) {
      return;
    }
    for (const track of this.stream.getTracks()) {
      track.stop();
    }
  }
}
