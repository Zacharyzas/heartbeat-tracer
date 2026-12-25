import { FaceLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';
import type { Point } from './regions';

/** Thin wrapper around MediaPipe Face Landmarker. Runtime and model are served by this app itself. */
export class FaceTracker {
  private last = 0;
  private constructor(private readonly model: FaceLandmarker) {}

  static async load(): Promise<FaceTracker> {
    const base = new URL('.', document.baseURI);
    const files = await FilesetResolver.forVisionTasks(new URL('mediapipe', base).href);
    const make = (delegate: 'GPU' | 'CPU') =>
      FaceLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetPath: new URL('models/face_landmarker.task', base).href, delegate },
        runningMode: 'VIDEO',
        numFaces: 1,
      });
    try {
      return new FaceTracker(await make('GPU'));
    } catch {
      return new FaceTracker(await make('CPU'));
    }
  }

  /** Landmarks in video pixels, or null when there is no face. */
  detect(video: HTMLVideoElement, nowMs: number): Point[] | null {
    this.last = Math.max(this.last + 1, Math.round(nowMs));
    const found = this.model.detectForVideo(video, this.last).faceLandmarks[0];
    if (!found) return null;
    const w = video.videoWidth;
    const h = video.videoHeight;
    return found.map((p) => ({ x: p.x * w, y: p.y * h }));
  }
}
