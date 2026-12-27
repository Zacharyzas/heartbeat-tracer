export class CameraError extends Error {}

export async function openCamera(video: HTMLVideoElement): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new CameraError('Browsers only allow camera access on https:// or localhost. Open the app from one of those addresses.');
  }
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: 'user',
        width: { ideal: 1280 },
        height: { ideal: 720 },
        frameRate: { ideal: 30 },
      },
    });
  } catch (err) {
    const name = (err as DOMException).name;
    if (name === 'NotAllowedError') {
      throw new CameraError('Camera access is blocked. Allow the camera for this site in your browser’s address bar, then try again.');
    }
    if (name === 'NotFoundError' || name === 'OverconstrainedError') {
      throw new CameraError('No camera found. Connect a webcam, then try again.');
    }
    if (name === 'NotReadableError') {
      throw new CameraError('Another app is using the camera. Close it, then try again.');
    }
    throw new CameraError('The camera could not start. Reload the page and try again.');
  }
  video.srcObject = stream;
  video.muted = true;
  video.playsInline = true;
  await video.play();
  return stream;
}
