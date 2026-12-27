"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import Icon from "./Icon";
import { TOOLS } from "@/lib/tools";

/** "More" in the top bar: every photo tool, then a link to the Tools page. Works like AccountMenu. */
export default function ToolsMenu({ onNavigate }: { onNavigate?: () => void }) {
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
    <div className="tools-menu" ref={wrapRef}>
      <button
        ref={buttonRef}
        className={`button button-secondary tools-menu-button${open ? " is-open" : ""}`}
        type="button"
        aria-label="More tools"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => {
          setOpenedAt(pathname);
          setOpen((value) => !value);
        }}
      >
        <Icon name="i-tools" />
        <span>More</span>
        <Icon name="i-chevron-down" />
      </button>
      {/* Always rendered so it can animate out. visibility: hidden keeps it out of the tab order while closed. */}
      <div id={panelId} className={`account-panel tools-panel${open ? " is-open" : ""}`}>
        <ul className="tools-menu-list">
          {TOOLS.map((tool) => (
            <li key={tool.slug}>
              <Link href={`/tools/${tool.slug}`} onClick={close}>
                <span className={`tools-menu-icon ${tool.tone}-icon`}><Icon name={tool.icon} /></span>
                <span>
                  <b>{tool.title}{!tool.ready && <span className="soon-tag">Soon</span>}</b>
                  <small>{tool.short}</small>
                </span>
              </Link>
            </li>
          ))}
        </ul>
        <Link className="tools-menu-all" href="/tools" onClick={close}>
          All tools <Icon name="i-arrow" />
        </Link>
      </div>
    </div>
  );
}
