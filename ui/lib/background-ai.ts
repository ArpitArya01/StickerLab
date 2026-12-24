"use client";

/**
 * Browser AI background removal, using the same IMG.LY library as Stickerer.
 *
 * The model files live in this app at /models/imgly (`npm run models:download`
 * fetches them; `npm run build` does it automatically), so no third-party CDN is
 * contacted at runtime and the user's photo never leaves the device.
 *
 * Only the small quantised model (isnet_quint8, 42 MB) and the CPU runtime (11 MB)
 * are used: about 55 MB downloaded once per browser, then cached. In testing it gave
 * the same cut-out as the 84 MB model and ran about twice as fast.
 */

export type AiProgress = { stage: string; fraction: number };

type BackgroundRemoval = typeof import("@imgly/background-removal");

let modulePromise: Promise<BackgroundRemoval> | null = null;

function loadLibrary() {
  modulePromise ??= import("@imgly/background-removal");
  return modulePromise;
}

export async function removeBackgroundWithAi(source: Blob, onProgress?: (progress: AiProgress) => void) {
  const { segmentForeground } = await loadLibrary();
  return segmentForeground(source, {
    publicPath: `${window.location.origin}/models/imgly/`,
    model: "isnet_quint8",
    // The quantised model runs on the CPU runtime, which also keeps the download small.
    device: "cpu",
    output: { format: "image/png" },
    progress: (stage, current, total) => {
      onProgress?.({ stage, fraction: total > 0 ? current / total : 0 });
    },
  });
}

export function describeAiStage(stage: string) {
  if (/fetch|download/i.test(stage)) return "Loading AI model (one time, about 55 MB)";
  if (/compute|inference/i.test(stage)) return "Finding the subject";
  return "Preparing AI";
}
