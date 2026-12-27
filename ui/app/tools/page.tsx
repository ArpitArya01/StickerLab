import type { Metadata } from "next";
import Link from "next/link";
import Icon from "@/components/Icon";
import { TOOLS } from "@/lib/tools";

export const metadata: Metadata = {
  title: "Photo tools",
  description: "Enhance, upscale, restore, colorize and cartoonify photos, make logos and collages, or turn a picture into an SVG.",
};

export default function ToolsPage() {
  return (
    <>
      <main className="page-content tools-page">
        <div className="create-heading">
          <div>
            <h1>Photo tools</h1>
            <p>Pick a tool. Each one has its own page.</p>
          </div>
        </div>
        <ul className="tools-grid">
          {TOOLS.map((tool) => (
            <li key={tool.slug}>
              <Link className="studio-card tool-card" href={`/tools/${tool.slug}`}>
                <span className={`studio-icon ${tool.tone}-icon`}><Icon name={tool.icon} /></span>
                <span className={`tool-card-tag${tool.ready ? "" : " is-soon"}`}>
                  {!tool.ready ? "Soon" : tool.usesAi ? "AI" : "Free"}
                </span>
                <b>{tool.title}</b>
                <p>{tool.short}</p>
              </Link>
            </li>
          ))}
        </ul>
      </main>
      <footer className="page-footer">
        <span>© 2026 StickerLab</span>
        <span>Results are saved in this browser.</span>
      </footer>
    </>
  );
}
