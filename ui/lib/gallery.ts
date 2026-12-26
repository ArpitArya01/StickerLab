import type { StickerPreview } from "./sticker-types";

/**
 * My Gallery is stored in this browser only. The API keeps jobs in memory, so after a
 * restart it no longer knows old packs, but their PNG files stay under /outputs/.
 * Each entry therefore keeps its own copy of the image paths.
 */
export type GalleryPack = {
  id: string;
  prompt: string;
  mode: "pack" | "single";
  createdAt: number;
  /** Changes when a sticker is redone, so the browser reloads the new PNG. */
  version: number;
  stickers: Array<Pick<StickerPreview, "number" | "scene" | "image_url">>;
};

const STORAGE_KEY = "stickerlab_gallery_v1";
const MAX_PACKS = 60;
const CHANGE_EVENT = "stickerlab-gallery-change";

function isPack(value: unknown): value is GalleryPack {
  const pack = value as GalleryPack;
  return Boolean(
    pack &&
      typeof pack.id === "string" &&
      typeof pack.prompt === "string" &&
      typeof pack.createdAt === "number" &&
      Array.isArray(pack.stickers) &&
      pack.stickers.every((sticker) => typeof sticker?.image_url === "string" && sticker.image_url.startsWith("/outputs/")),
  );
}

export function readGallery(): GalleryPack[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    return Array.isArray(parsed) ? parsed.filter(isPack) : [];
  } catch {
    return [];
  }
}

function writeGallery(packs: GalleryPack[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(packs.slice(0, MAX_PACKS)));
  } catch {
    // Storage can be full or blocked. The gallery is a convenience, so fail quietly.
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

/** Adds the pack, or replaces it if it is already saved (a retry or a redone sticker). */
export function savePack(pack: Omit<GalleryPack, "createdAt" | "version"> & { createdAt?: number }) {
  if (!pack.stickers.length) return;
  const packs = readGallery();
  const existing = packs.find((item) => item.id === pack.id);
  const next: GalleryPack = {
    ...pack,
    stickers: pack.stickers.map(({ number, scene, image_url }) => ({ number, scene, image_url: image_url.split("?")[0] })),
    createdAt: existing?.createdAt ?? pack.createdAt ?? Date.now(),
    version: Date.now(),
  };
  writeGallery([next, ...packs.filter((item) => item.id !== pack.id)]);
}

export function removePack(id: string) {
  writeGallery(readGallery().filter((item) => item.id !== id));
}

const EMPTY: GalleryPack[] = [];
let cachedRaw: string | null = null;
let cachedPacks: GalleryPack[] = EMPTY;

/** A stable snapshot for useSyncExternalStore: the same array until storage changes. */
export function getGallerySnapshot(): GalleryPack[] {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
  } catch {
    return EMPTY;
  }
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cachedPacks = readGallery();
  }
  return cachedPacks;
}

export function getGalleryServerSnapshot(): GalleryPack[] {
  return EMPTY;
}

/** Calls `listener` when the gallery changes in this tab or in another one. */
export function subscribeGallery(listener: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY) listener();
  };
  window.addEventListener(CHANGE_EVENT, listener);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(CHANGE_EVENT, listener);
    window.removeEventListener("storage", onStorage);
  };
}
