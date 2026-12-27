/** The same math as upscale_factor() in api/services/tools/upscale.py. */

const MAX_SIDE = 8192;
const TARGET_8K = 7680;
const MAX_FACTOR = 10;
const MIN_FACTOR = 1.05;

export type UpscaleSize = "2x" | "4x" | "8k";

export function upscaleFactor(width: number, height: number, size: UpscaleSize) {
  const longest = Math.max(width, height);
  if (size === "8k") return Math.min(MAX_FACTOR, TARGET_8K / longest);
  return Math.min(size === "2x" ? 2 : 4, MAX_SIDE / longest);
}

export function upscalePreview(width: number, height: number, size: UpscaleSize) {
  const factor = upscaleFactor(width, height, size);
  const wanted = size === "2x" ? 2 : size === "4x" ? 4 : null;
  return {
    width: Math.round(width * factor),
    height: Math.round(height * factor),
    tooBig: factor < MIN_FACTOR,
    capped: wanted !== null && factor < wanted && factor >= MIN_FACTOR,
  };
}
