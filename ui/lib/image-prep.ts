/** Shrinking photos in the browser before they are uploaded to a photo tool. */

export const ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/webp"];
export const MAX_UPLOAD_MB = 8;
const MAX_UPLOAD_BYTES = MAX_UPLOAD_MB * 1024 * 1024;

export type PreparedPhoto = { file: File; width: number; height: number };

/** The size a photo gets when its longest side is shrunk to maxSide (never enlarged). */
export function fitSize(width: number, height: number, maxSide: number) {
  const longest = Math.max(width, height);
  if (!maxSide || longest <= maxSide) return { width, height };
  const scale = maxSide / longest;
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** True when the photo can be sent as it is. The server turns it upright itself. */
export function canSendUnchanged(size: number, width: number, height: number, maxSide: number) {
  return size <= MAX_UPLOAD_BYTES && (!maxSide || Math.max(width, height) <= maxSide);
}

export async function preparePhoto(file: File, maxSide: number): Promise<PreparedPhoto> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new Error(`"${file.name}" could not be read. Try another JPG, PNG or WEBP photo.`);
  }
  try {
    if (canSendUnchanged(file.size, bitmap.width, bitmap.height, maxSide)) {
      return { file, width: bitmap.width, height: bitmap.height };
    }
    const { width, height } = fitSize(bitmap.width, bitmap.height, maxSide);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas unavailable");
    context.imageSmoothingQuality = "high";
    context.drawImage(bitmap, 0, 0, width, height);
    // JPEG stays JPEG; PNG and WEBP become PNG so transparency is kept.
    const type = file.type === "image/jpeg" ? "image/jpeg" : "image/png";
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.92));
    if (!blob) throw new Error("Could not shrink this photo.");
    const name = file.name.replace(/\.[^.]+$/, "") + (type === "image/jpeg" ? ".jpg" : ".png");
    return { file: new File([blob], name, { type }), width, height };
  } finally {
    bitmap.close();
  }
}
