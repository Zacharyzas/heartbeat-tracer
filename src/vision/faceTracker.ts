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

  /** How many people to look for. */
  look(faces: 1 | 2): void {
    void this.model.setOptions({ numFaces: faces });
  }

  /** Landmarks in video pixels for each face found. */
  detect(video: HTMLVideoElement, nowMs: number): Point[][] {
    this.last = Math.max(this.last + 1, Math.round(nowMs));
    const w = video.videoWidth;
    const h = video.videoHeight;
    return this.model.detectForVideo(video, this.last).faceLandmarks.map((face) => face.map((p) => ({ x: p.x * w, y: p.y * h })));
  }
}
