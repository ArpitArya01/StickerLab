"use client";

/* Results are local files under /outputs/; next/image would only add a proxy hop. */
/* eslint-disable @next/next/no-img-element */

import Link from "next/link";
import { FormEvent, useEffect, useRef, useState } from "react";
import Icon from "../Icon";
import PathfinderLoader from "../PathfinderLoader";
import PhotoDropzone, { type Photo } from "./PhotoDropzone";
import ToolOptions, { defaultOptions, hasOptions, type ToolOptionValues } from "./ToolOptions";
import { useToolRun, type ToolOutput } from "@/lib/tool-jobs";
import { getTool } from "@/lib/tools";

const EXTENSIONS: Record<string, string> = { "image/svg+xml": "svg", "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };

function downloadName(section: string, output: ToolOutput, index: number) {
  return `StickerLab_${section.replace(/\s+/g, "_")}_${index + 1}.${EXTENSIONS[output.mime] ?? "png"}`;
}

function elapsed(ms: number) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export default function ToolPage({ slug }: { slug: string }) {
  const tool = getTool(slug)!;
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [options, setOptions] = useState<ToolOptionValues>(() => defaultOptions(slug));
  const [formError, setFormError] = useState("");
  const [now, setNow] = useState(0);
  const { state, run, reset } = useToolRun(tool);
  const resultRef = useRef<HTMLElement>(null);
  const working = state.phase === "working";
  const needsPhotos = tool.maxImages > 0;

  // Preview links are freed when a photo is removed and when leaving the page.
  const photosRef = useRef(photos);
  useEffect(() => {
    photosRef.current = photos;
  }, [photos]);
  useEffect(() => () => photosRef.current.forEach((photo) => URL.revokeObjectURL(photo.url)), []);

  // The timer on the Run button.
  useEffect(() => {
    if (!working) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [working]);

  const addPhotos = (files: File[]) => {
    setFormError("");
    const added = files.map((file) => ({ id: crypto.randomUUID(), file, url: URL.createObjectURL(file) }));
    setPhotos((current) => {
      const next = tool.maxImages === 1 ? added : [...current, ...added];
      current.filter((photo) => !next.includes(photo)).forEach((photo) => URL.revokeObjectURL(photo.url));
      return next;
    });
  };

  const removePhoto = (id: string) => {
    setPhotos((current) => {
      current.filter((photo) => photo.id === id).forEach((photo) => URL.revokeObjectURL(photo.url));
      return current.filter((photo) => photo.id !== id);
    });
  };

  const start = () => {
    if (working) return;
    if (needsPhotos && photos.length < tool.minImages) {
      setFormError(tool.minImages === 1 ? "Add a photo first." : `Add at least ${tool.minImages} photos.`);
      return;
    }
    setFormError("");
    setNow(Date.now());
    void run(photos.map((photo) => photo.file), options);
    // On narrow screens the result is below the form, so bring it into view.
    if (window.matchMedia("(max-width: 900px)").matches) {
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      resultRef.current?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    }
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    start();
  };

  return (
    <>
      <main className="page-content tool-page">
        <Link className="back-link" href="/tools">
          <Icon name="i-back" />
          All tools
        </Link>
        <div className="create-heading">
          <div>
            <h1>{tool.title}</h1>
            <p>{tool.description}</p>
          </div>
          <span className="heading-badge">
            <Icon name={tool.icon} />
            {tool.usesAi ? "AI tool" : "Free, no AI"}
          </span>
        </div>

        {!tool.ready ? (
          <section className="tool-soon">
            <span className={`studio-icon ${tool.tone}-icon`}><Icon name={tool.icon} /></span>
            <h2>Coming soon</h2>
            <p>{tool.title} is still being built. Try the Image Vectorizer in the meantime.</p>
            <Link className="button button-primary" href="/tools/vectorize">Open Image Vectorizer</Link>
          </section>
        ) : (
          <div className="tool-layout">
            <form className="tool-panel" onSubmit={submit} noValidate>
              {needsPhotos && (
                <section className="tool-step">
                  <h2>1. {tool.maxImages === 1 ? "Add a photo" : `Add ${tool.minImages} to ${tool.maxImages} photos`}</h2>
                  <PhotoDropzone photos={photos} maxFiles={tool.maxImages} disabled={working} onAdd={addPhotos} onRemove={removePhoto} />
                </section>
              )}
              {hasOptions(slug) && (
                <section className="tool-step">
                  <h2>{needsPhotos ? "2. " : "1. "}Options</h2>
                  <ToolOptions slug={slug} values={options} disabled={working} onChange={setOptions} />
                </section>
              )}
              {formError && <p className="form-error" role="alert">{formError}</p>}
              <button className="button button-primary tool-run" type="submit" disabled={working} aria-busy={working}>
                {working ? `Working… ${elapsed(now - state.startedAt)}` : (
                  <>
                    <Icon name={tool.icon} />
                    {tool.runLabel}
                  </>
                )}
              </button>
              <p className="tool-privacy">
                {tool.usesAi ? "Your photo is sent to fal.ai to be processed." : "Free. Runs on our server, no AI."}
              </p>
            </form>

            <section className="tool-result" ref={resultRef} aria-label="Result" aria-live="polite">
              {state.phase === "idle" && (
                <div className="tool-result-empty">
                  <Icon name="i-image" />
                  <p>Your result will show here.</p>
                </div>
              )}
              {state.phase === "working" && (
                <div className="tool-result-working">
                  <PathfinderLoader label="Working" />
                  <p>{state.message}</p>
                  <button type="button" className="text-link" onClick={reset}>Start over</button>
                </div>
              )}
              {state.phase === "error" && (
                <div className="tool-result-error">
                  <p className="form-error" role="alert">{state.message}</p>
                  <button type="button" className="button button-secondary" onClick={start}>
                    <Icon name="i-refresh" />Try again
                  </button>
                </div>
              )}
              {state.phase === "done" && (
                <div className={`tool-result-grid${state.outputs.length > 1 ? " is-many" : ""}`}>
                  {state.outputs.map((output, index) => (
                    <figure className="tool-output" key={output.url}>
                      <div className="tool-output-art checkerboard">
                        <img src={output.url} alt={`${tool.title} result${state.outputs.length > 1 ? ` ${index + 1}` : ""}`} width={output.width} height={output.height} />
                      </div>
                      <figcaption>
                        <span>{output.width} × {output.height} px, {EXTENSIONS[output.mime]?.toUpperCase() ?? "image"}</span>
                        <a className="button button-primary small-button-text" href={output.url} download={downloadName(tool.section, output, index)}>
                          <Icon name="i-download" />Download
                        </a>
                      </figcaption>
                    </figure>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}
      </main>
      <footer className="page-footer">
        <span>© 2026 StickerLab</span>
        <span>{tool.usesAi ? "AI tools use fal.ai." : "Free tool, no AI."}</span>
      </footer>
    </>
  );
}
