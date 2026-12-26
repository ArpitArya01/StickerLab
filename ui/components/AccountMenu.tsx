"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import Icon from "./Icon";

/**
 * The "SL" avatar opens a small panel: who is signed in and where their work lives.
 * A disclosure (button + panel of links), so Tab moves through it like normal links.
 */
export default function AccountMenu({ onNavigate }: { onNavigate?: () => void }) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const [openedAt, setOpenedAt] = useState(pathname);
  const panelId = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  // Navigating somewhere closes the panel (adjusting state during render, not in an effect).
  if (open && openedAt !== pathname) {
    setOpen(false);
    setOpenedAt(pathname);
  }

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      buttonRef.current?.focus();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const close = () => {
    setOpen(false);
    onNavigate?.();
  };

  return (
    <div className="account" ref={wrapRef}>
      <button
        ref={buttonRef}
        className={`avatar top-avatar avatar-button${open ? " is-open" : ""}`}
        type="button"
        aria-label="Account: Local creator"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => {
          setOpenedAt(pathname);
          setOpen((value) => !value);
        }}
      >
        SL
      </button>
      {/* Always rendered so it can animate out. visibility: hidden keeps it out of the tab order while closed. */}
      <div id={panelId} className={`account-panel${open ? " is-open" : ""}`}>
        <div className="account-who">
          <span className="avatar" aria-hidden="true">SL</span>
          <span>
            <b>Local creator</b>
            <small>Free workspace</small>
          </span>
        </div>
        <ul className="account-links">
          <li>
            <Link href="/gallery" onClick={close}><Icon name="i-gallery" />My gallery</Link>
          </li>
          <li>
            <Link href="/create" onClick={close}><Icon name="i-create" />Create pack</Link>
          </li>
          <li>
            <Link href="/editing" onClick={close}><Icon name="i-edit" />Edit a sticker</Link>
          </li>
        </ul>
        <p className="account-note"><Icon name="i-crown" />Pro plan is coming soon.</p>
      </div>
    </div>
  );
}
