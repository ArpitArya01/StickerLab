"use client";

/* Thumbnails are local PNGs from /outputs/; next/image would only add a proxy hop. */
/* eslint-disable @next/next/no-img-element */

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Icon from "./Icon";
import { useToast } from "./ToastProvider";
import { cacheBusted } from "@/lib/api";
import { latestVersion, useStickerEdits } from "@/lib/sticker-edits";
import {
  type GalleryPack,
  getGalleryServerSnapshot,
  getGallerySnapshot,
  removePack,
  subscribeGallery,
} from "@/lib/gallery";

// One spring for the sheet that grows into the open pack. A button starts it, so no bounce.
const SHEET_SPRING = { type: "spring", duration: 0.45, bounce: 0 } as const;
const FADE = { duration: 0.2, ease: [0.23, 1, 0.32, 1] } as const;

const noopSubscribe = () => () => {};
const dateFormat = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric" });

function stickerCount(pack: GalleryPack) {
  return pack.stickers.length === 1 ? "1 sticker" : `${pack.stickers.length} stickers`;
}

function Thumb({ pack, index, size }: { pack: GalleryPack; index: number; size: "small" | "large" }) {
  const sticker = pack.stickers[index];
  const edits = useStickerEdits();
  const [missing, setMissing] = useState(false);
  const [loaded, setLoaded] = useState(false);
  // A cached image can finish before React attaches onLoad.
  const markIfComplete = (element: HTMLImageElement | null) => {
    if (element?.complete && element.naturalWidth > 0) setLoaded(true);
  };
  if (!sticker || missing) return <span className="sheet-cell is-empty" aria-hidden="true" />;
  return (
    <span className={`sheet-cell${loaded ? " is-loaded" : " is-loading"}`}>
      <img
        ref={markIfComplete}
        src={cacheBusted(sticker.image_url, latestVersion(edits, sticker.image_url, pack.version))}
        alt={size === "large" ? `Sticker ${sticker.number}: ${sticker.scene}` : ""}
        width={size === "large" ? 320 : 120}
        height={size === "large" ? 320 : 120}
        loading={size === "large" ? "eager" : "lazy"}
        decoding="async"
        onLoad={() => setLoaded(true)}
        onError={() => setMissing(true)}
      />
    </span>
  );
}

export default function GalleryView() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { showToast } = useToast();
  const edits = useStickerEdits();
  const packs = useSyncExternalStore(subscribeGallery, getGallerySnapshot, getGalleryServerSnapshot);
  const hydrated = useSyncExternalStore(noopSubscribe, () => true, () => false);

  const openId = searchParams.get("pack");
  const open = openId ? packs.find((pack) => pack.id === openId) ?? null : null;
  const lastOpenedRef = useRef<string | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);

  // Focus follows the view: the pack heading when a pack opens, its sheet again when it closes.
  useEffect(() => {
    if (open) {
      lastOpenedRef.current = open.id;
      headingRef.current?.focus({ preventScroll: true });
      return;
    }
    const id = lastOpenedRef.current;
    if (!id) return;
    lastOpenedRef.current = null;
    document.querySelector<HTMLElement>(`[data-pack-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
  }, [open]);

  const openPack = (id: string) => {
    router.push(`${pathname}?pack=${encodeURIComponent(id)}`, { scroll: false });
  };
  const closePack = () => router.push(pathname, { scroll: false });

  const remove = (pack: GalleryPack) => {
    if (!window.confirm("Remove this pack from My gallery? The PNG files stay on the server.")) return;
    lastOpenedRef.current = null;
    removePack(pack.id);
    closePack();
    showToast("Pack removed from My gallery.");
  };

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") router.push(pathname, { scroll: false });
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, pathname, router]);

  return (
    <>
      <main className="page-content gallery-page">
        <AnimatePresence mode="popLayout" initial={false}>
          {open ? (
            <motion.section
              key="pack"
              className="pack-view"
              aria-labelledby="packTitle"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={FADE}
            >
              <button className="back-link" type="button" onClick={closePack}>
                <Icon name="i-back" />
                All packs
              </button>
              <div className="pack-view-layout">
                <motion.div
                  layoutId={`sheet-${open.id}`}
                  transition={SHEET_SPRING}
                  className={`gallery-sheet is-open${open.stickers.length === 1 ? " is-single" : ""}`}
                >
                  {open.stickers.map((sticker, index) => (
                    <div className="pack-sticker" key={sticker.number}>
                      <Thumb pack={open} index={index} size="large" />
                      <div className="pack-sticker-actions">
                        <a
                          className="tile-button"
                          href={cacheBusted(sticker.image_url, latestVersion(edits, sticker.image_url, open.version))}
                          download={`StickerLab_Sticker_${String(sticker.number).padStart(2, "0")}.png`}
                        >
                          PNG
                        </a>
                        <Link className="tile-button" href={`/editing?src=${encodeURIComponent(sticker.image_url)}&from=${encodeURIComponent(`/gallery?pack=${open.id}`)}`}>
                          Edit
                        </Link>
                      </div>
                    </div>
                  ))}
                </motion.div>
                <div className="pack-view-info">
                  <h1 id="packTitle" ref={headingRef} tabIndex={-1}>{open.prompt}</h1>
                  <p className="pack-meta">
                    {stickerCount(open)}, made {dateFormat.format(open.createdAt)}
                  </p>
                  <div className="pack-actions">
                    <Link className="button button-primary" href={`/create?prompt=${encodeURIComponent(open.prompt)}`}>
                      <Icon name="i-refresh" />
                      Make a new pack from this idea
                    </Link>
                    <button className="button button-danger" type="button" onClick={() => remove(open)}>
                      <Icon name="i-trash" />
                      Remove from gallery
                    </button>
                  </div>
                </div>
              </div>
            </motion.section>
          ) : (
            <motion.section
              key="grid"
              aria-labelledby="galleryTitle"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={FADE}
            >
              <div className="gallery-heading">
                <div>
                  <h1 id="galleryTitle">My gallery</h1>
                  <p>Every pack you make in this browser is saved here. Packs aren&apos;t shared with other devices.</p>
                </div>
                {packs.length > 0 && (
                  <Link className="button button-primary" href="/create">
                    <Icon name="i-create" />
                    Create pack
                  </Link>
                )}
              </div>

              {openId && hydrated && !open && (
                <p className="form-error" role="alert">That pack isn&apos;t in this browser&apos;s gallery. It may have been removed.</p>
              )}

              {!hydrated ? (
                <div className="gallery-grid" aria-busy="true" aria-label="Loading your packs">
                  {[0, 1, 2].map((key) => <span className="gallery-sheet is-skeleton" key={key} />)}
                </div>
              ) : packs.length === 0 ? (
                <div className="gallery-empty">
                  <div className="gallery-sheet is-blank" aria-hidden="true">
                    {Array.from({ length: 9 }, (_, index) => <span className="sheet-cell is-empty" key={index} />)}
                  </div>
                  <h2>No packs yet</h2>
                  <p>Describe an idea in the Creation Studio. When the pack is ready it appears here.</p>
                  <Link className="button button-primary" href="/create">
                    <Icon name="i-create" />
                    Create your first pack
                  </Link>
                </div>
              ) : (
                <ul className="gallery-grid">
                  {packs.map((pack) => (
                    <li key={pack.id}>
                      <button
                        className="gallery-item"
                        type="button"
                        data-pack-id={pack.id}
                        onClick={() => openPack(pack.id)}
                        aria-label={`Open pack: ${pack.prompt}`}
                      >
                        <motion.span
                          layoutId={`sheet-${pack.id}`}
                          transition={SHEET_SPRING}
                          className={`gallery-sheet${pack.stickers.length === 1 ? " is-single" : ""}`}
                        >
                          {(pack.stickers.length === 1 ? [0] : Array.from({ length: 9 }, (_, index) => index)).map((index) => (
                            <Thumb pack={pack} index={index} size="small" key={index} />
                          ))}
                        </motion.span>
                        <span className="gallery-caption">
                          <b>{pack.prompt}</b>
                          <small>{stickerCount(pack)}, {dateFormat.format(pack.createdAt)}</small>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </motion.section>
          )}
        </AnimatePresence>
      </main>
      <footer className="page-footer">
        <span>© 2026 StickerLab</span>
        <span>Saved in this browser only.</span>
      </footer>
    </>
  );
}
