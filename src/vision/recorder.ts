/** Records the practice talk into this tab's memory. Nothing is written to disk or sent anywhere. */
export class TalkRecorder {
  private rec: MediaRecorder | null = null;
  private mic: MediaStream | null = null;
  private url: string | null = null;
  private run = 0;

  /** Asks for the microphone. Returns false if it is not available. */
  async openMic(): Promise<boolean> {
    try {
      this.mic ??= await navigator.mediaDevices.getUserMedia({ audio: true });
      return true;
    } catch {
      return false;
    }
  }

  /** Returns false if this browser cannot record. */
  start(camera: MediaStream): boolean {
    this.discard();
    if (typeof MediaRecorder === 'undefined') return false;
    try {
      const stream = new MediaStream([...camera.getVideoTracks(), ...(this.mic?.getAudioTracks() ?? [])]);
      this.rec = new MediaRecorder(stream, { videoBitsPerSecond: 2_500_000 });
      this.rec.start();
      return true;
    } catch {
      this.rec = null;
      return false;
    }
  }

  /** Ends the recording. The address works only inside this tab, until discard(). */
  stop(): Promise<string | null> {
    const { rec } = this;
    this.closeMic();
    this.rec = null;
    if (!rec || rec.state === 'inactive') return Promise.resolve(null);
    const run = this.run;
    return new Promise((done) => {
      rec.ondataavailable = (e) => {
        // The person may have left the page while the last bytes were being written.
        if (run !== this.run || !e.data.size) return done(null);
        this.url = URL.createObjectURL(e.data);
        done(this.url);
      };
      rec.onerror = () => done(null);
      rec.stop();
    });
  }

  private closeMic(): void {
    this.mic?.getTracks().forEach((t) => t.stop());
    this.mic = null;
  }

  discard(closeMic = false): void {
    this.run++;
    if (this.rec && this.rec.state !== 'inactive') this.rec.stop();
    this.rec = null;
    if (closeMic) this.closeMic();
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = null;
  }
}
