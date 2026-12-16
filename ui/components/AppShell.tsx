"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { FormEvent, useEffect, useState } from "react";
import Icon, { IconName } from "./Icon";
import { useToast } from "./ToastProvider";

const navigation: Array<
  | { label: string; href: string; icon: IconName }
  | { label: string; icon: IconName; soon: string }
> = [
  { label: "Home", href: "/", icon: "i-home" },
  { label: "Explore", icon: "i-compass", soon: "Explore is not available in this demo yet." },
  { label: "Create", href: "/create", icon: "i-create" },
  { label: "Edit", icon: "i-edit", soon: "Editing Studio is not available in this demo yet." },
  { label: "My Gallery", icon: "i-gallery", soon: "My Gallery is not available in this demo yet." },
  { label: "Favorites", icon: "i-heart", soon: "Favorites is not available in this demo yet." },
];

export default function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const { showToast } = useToast();

  useEffect(() => {
    document.body.classList.toggle("sidebar-open", sidebarOpen);
    return () => document.body.classList.remove("sidebar-open");
  }, [sidebarOpen]);

  useEffect(() => {
    try {
      localStorage.removeItem("stickerlab_fal_key");
    } catch {
      // Browser storage can be unavailable in restricted contexts.
    }

    const onDocumentClick = (event: MouseEvent) => {
      if (!(event.target instanceof Element)) return;
      const option = event.target.closest<HTMLElement>("[data-soon]");
      if (!option) return;
      event.preventDefault();
      showToast(option.dataset.soon || "This option is not available in this demo yet.");
      setSidebarOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSidebarOpen(false);
    };

    document.addEventListener("click", onDocumentClick);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("click", onDocumentClick);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [showToast]);

  const closeSidebar = () => setSidebarOpen(false);

  const submitSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    showToast("Search is not available in this demo yet.");
  };

  return (
    <div className="app-shell">
      <aside className="sidebar" id="sidebar">
        <Link className="brand" href="/" aria-label="StickerLab home" onClick={closeSidebar}>
          <span className="brand-mark">S</span>
          <span>StickerLab</span>
        </Link>
        <nav className="side-nav" aria-label="Main navigation">
          {navigation.map((item) => {
            if ("href" in item) {
              const active = pathname === item.href;
              return (
                <Link
                  className={`nav-item${active ? " active" : ""}`}
                  href={item.href}
                  key={item.label}
                  aria-current={active ? "page" : undefined}
                  onClick={closeSidebar}
                >
                  <Icon name={item.icon} />
                  {item.label}
                </Link>
              );
            }
            return (
              <button className="nav-item" type="button" data-soon={item.soon} key={item.label}>
                <Icon name={item.icon} />
                {item.label}
              </button>
            );
          })}
        </nav>
        <div className="sidebar-bottom">
          <div className="pro-card">
            <span className="pro-icon"><Icon name="i-crown" /></span>
            <b>Pro Plan</b>
            <p>Unlock more features &amp; more!</p>
            <button type="button" data-soon="Pro plans are not available in this demo.">
              Upgrade <span>→</span>
            </button>
          </div>
          <div className="user-mini">
            <span className="avatar">SL</span>
            <span><b>Local creator</b><small>Free workspace</small></span>
          </div>
        </div>
      </aside>
      <button
        className="sidebar-scrim"
        id="sidebarScrim"
        type="button"
        aria-label="Close navigation"
        onClick={closeSidebar}
      />

      <div className="app-main">
        <header className="topbar">
          <button
            className="icon-button menu-button"
            id="menuButton"
            type="button"
            aria-label="Open navigation"
            aria-expanded={sidebarOpen}
            aria-controls="sidebar"
            onClick={() => setSidebarOpen(true)}
          >
            <Icon name="i-menu" />
          </button>
          <form className="search-box" id="searchForm" role="search" onSubmit={submitSearch}>
            <Icon name="i-search" />
            <input type="search" id="searchInput" placeholder="Search stickers..." aria-label="Search stickers" />
          </form>
          <div className="topbar-actions">
            <button
              className="icon-button"
              type="button"
              aria-label="Notifications"
              data-soon="Notifications are not available in this demo yet."
            >
              <Icon name="i-bell" />
            </button>
            <Link className="button button-primary top-create" href="/create" onClick={closeSidebar}>
              <Icon name="i-create" />
              <span>Create</span>
            </Link>
            <span className="avatar top-avatar" aria-label="Local creator">SL</span>
          </div>
        </header>
        {children}
      </div>
    </div>
  );
}
