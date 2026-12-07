export type CameraEffect = "none" | "teal" | "slate";

export interface CameraEffectOutput {
  track: MediaStreamTrack;
  stop: () => void;
}

/** Strength of a green-screen key at one pixel. Skin tones and neutral colors stay opaque. */
export function greenKey(red: number, green: number, blue: number): number {
  if (green < 48) return 0;
  return Math.max(0, Math.min(1, (green - Math.max(red, blue) - 20) / 44));
}

export function supportsCameraEffects(): boolean {
  return typeof HTMLCanvasElement !== "undefined" && typeof HTMLCanvasElement.prototype.captureStream === "function";
}

export async function createCameraEffect(source: MediaStreamTrack, effect: Exclude<CameraEffect, "none">): Promise<CameraEffectOutput> {
  const canvas = document.createElement("canvas");
  if (typeof canvas.captureStream !== "function") throw new Error("Camera effects are unavailable in this browser.");
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("Couldn’t prepare the camera effect.");
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.srcObject = new MediaStream([source]);
  let output: MediaStreamTrack | undefined;
  let frame = 0;
  const stop = () => {
    window.clearInterval(frame);
    output?.stop();
    video.pause();
    video.srcObject = null;
  };

  try {
    await video.play();
    const scale = Math.min(1, 640 / video.videoWidth, 480 / video.videoHeight);
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
    if (!video.videoWidth || !video.videoHeight) throw new Error("The camera is not ready yet.");
    const paint = () => {
      if (video.readyState < 2) return;
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      const image = context.getImageData(0, 0, canvas.width, canvas.height);
      const pixels = image.data;
      for (let y = 0; y < canvas.height; y += 1) {
        const fade = (y / canvas.height) * 22;
        const red = (effect === "teal" ? 14 : 37) + fade;
        const green = (effect === "teal" ? 76 : 48) + fade;
        const blue = (effect === "teal" ? 73 : 65) + fade;
        const end = (y + 1) * canvas.width * 4;
        for (let i = y * canvas.width * 4; i < end; i += 4) {
          const mix = greenKey(pixels[i], pixels[i + 1], pixels[i + 2]);
          if (!mix) continue;
          pixels[i] += (red - pixels[i]) * mix;
          pixels[i + 1] += (green - pixels[i + 1]) * mix;
          pixels[i + 2] += (blue - pixels[i + 2]) * mix;
        }
      }
      context.putImageData(image, 0, 0);
    };
    paint();
    [output] = canvas.captureStream(20).getVideoTracks();
    if (!output) throw new Error("Couldn’t start the camera effect.");
    frame = window.setInterval(paint, 50);
    return { track: output, stop };
  } catch (failure) {
    stop();
    throw failure;
  }
}
