import { useSyncExternalStore } from "react";

/**
 * Saving an edit overwrites the sticker's PNG on the server under the same URL, so the
 * browser would keep showing its cached copy. This remembers when each sticker was last
 * saved; pages add that time to the image URL so the new PNG loads.
 */
const STORAGE_KEY = "stickerlab_sticker_edits_v1";
const CHANGE_EVENT = "stickerlab-sticker-edits-change";
const MAX_ENTRIES = 600;

type EditVersions = Record<string, number>;

const EMPTY: EditVersions = {};
let cachedRaw: string | null = null;
let cachedVersions: EditVersions = EMPTY;

/** The URL without ?v=… so every link to the same sticker shares one entry. */
export function stickerPath(url: string) {
  return url.split("?")[0];
}

function readVersions(): EditVersions {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
  } catch {
    return EMPTY;
  }
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    try {
      const parsed: unknown = JSON.parse(raw || "{}");
      cachedVersions = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as EditVersions) : EMPTY;
    } catch {
      cachedVersions = EMPTY;
    }
  }
  return cachedVersions;
}

export function markStickerSaved(url: string) {
  const entries = Object.entries({ ...readVersions(), [stickerPath(url)]: Date.now() })
    .sort((a, b) => b[1] - a[1])
    .slice(0, MAX_ENTRIES);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // Storage can be full or blocked. The sticker is still saved on the server.
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

function subscribe(listener: () => void) {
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

/** When each sticker was last saved from the editor, by sticker path. */
export function useStickerEdits(): EditVersions {
  return useSyncExternalStore(subscribe, readVersions, () => EMPTY);
}

/** The newest of the page's own version and the last saved edit, for cache-busting. */
export function latestVersion(edits: EditVersions, url: string, fallback: string | number) {
  const edited = edits[stickerPath(url)];
  if (!edited) return fallback;
  return typeof fallback === "number" ? Math.max(fallback, edited) : `${fallback}-${edited}`;
}
