"use client";

import Image from "next/image";
import Link from "next/link";
import { DragEvent, KeyboardEvent, useCallback, useEffect, useRef, useState } from "react";
import Icon from "./Icon";
import { useToast } from "./ToastProvider";
import { cacheBusted, responseError } from "@/lib/api";
import { readJobEvents } from "@/lib/job-events";
import type { JobState, JobStatus, ReferenceMode, StickerPlan } from "@/lib/sticker-types";

type GenerationStep = "plan" | "generate" | "cut" | "done";
type CreationMode = "pack" | "single";
type GenerateResponse = { job_id: string; status: string; message: string };
type RegenerateResponse = { success: boolean; number: number; image_url: string; message: string };

const FINAL_STATES: JobStatus["status"][] = ["completed", "partially_completed", "failed", "clarification_required"];
/** Polling is the fallback when the live stream is unavailable. */
const POLL_INTERVAL_MS = 2000;
/** Reconnects after a live stream drops, before switching to polling. */
const STREAM_RECONNECTS = 3;
const PACK_SIZE = 9; // must match PACK_SIZE in api/services/pack_layout.py
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const singleSuggestions = [
  { label: "cute cat", prompt: "A cute cat with big sparkling eyes waving hello" },
  { label: "gaming logo", prompt: "A cool gaming logo with neon purple lightning" },
  { label: "kawaii ghost", prompt: "A kawaii ghost with tiny arms holding a heart" },
  { label: "aesthetic flower", prompt: "An aesthetic flower with soft pastel colors and a dreamy style" },
];

const promptSuggestions = [
  { label: "cute cat", prompt: "A cute cat with big sparkling eyes, 9 different emotions" },
  { label: "gaming logo", prompt: "A cool gaming logo with neon purple lightning and bold text" },
  { label: "kawaii ghost", prompt: "A kawaii ghost with tiny arms and different spooky moods" },
  { label: "aesthetic flower", prompt: "An aesthetic flower with soft pastel colors and a dreamy style" },
];

const steps: Array<{ id: GenerationStep; label: string }> = [
  { id: "plan", label: "Planning" },
  { id: "generate", label: "Generating" },
  { id: "cut", label: "Cutting" },
  { id: "done", label: "Ready" },
];

function statusLabel(state: JobState | undefined) {
  return String(state || "queued").replaceAll("_", " ").toUpperCase();
}

export default function CreationStudio() {
  const { showToast } = useToast();
  const [mode, setMode] = useState<CreationMode>("pack");
  const [jobMode, setJobMode] = useState<CreationMode>("pack");
  const [prompt, setPrompt] = useState("");
  const [referenceFile, setReferenceFile] = useState<File | null>(null);
  const [referenceUrl, setReferenceUrl] = useState<string | null>(null);
  const [referenceMode, setReferenceMode] = useState<ReferenceMode>("same_character");
  const [dragOver, setDragOver] = useState(false);
  const [formError, setFormError] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);

  const [workspaceVisible, setWorkspaceVisible] = useState(false);
  const [submittedPrompt, setSubmittedPrompt] = useState("");
  const [jobId, setJobId] = useState<string | null>(null);
  const [job, setJob] = useState<JobStatus | null>(null);
  const [plan, setPlan] = useState<StickerPlan | null>(null);
  const [step, setStep] = useState<GenerationStep>("plan");
  const [connectionError, setConnectionError] = useState("");
  const [regenerating, setRegenerating] = useState<Set<number>>(() => new Set());
  const [retrying, setRetrying] = useState(false);
  const [outlineColor, setOutlineColor] = useState("#ffffff");
  const [outlineWidth, setOutlineWidth] = useState(3);

  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const creationCardRef = useRef<HTMLElement>(null);
  const workspaceRef = useRef<HTMLElement>(null);
  const activeJobRef = useRef<string | null>(null);
  const planLoadedForRef = useRef<string | null>(null);
  const watchControllerRef = useRef<AbortController | null>(null);
  const referenceUrlRef = useRef<string | null>(null);

  const clearReference = useCallback(() => {
    setReferenceFile(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
    if (referenceUrlRef.current) URL.revokeObjectURL(referenceUrlRef.current);
    referenceUrlRef.current = null;
    setReferenceUrl(null);
  }, []);

  const acceptReference = useCallback((file: File | undefined) => {
    if (!file) return;
    if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > 8 * 1024 * 1024) {
      clearReference();
      showToast("Choose a JPG, PNG or WEBP image under 8 MB.");
      return;
    }
    if (referenceUrlRef.current) URL.revokeObjectURL(referenceUrlRef.current);
    const objectUrl = URL.createObjectURL(file);
    referenceUrlRef.current = objectUrl;
    setReferenceUrl(objectUrl);
    setReferenceFile(file);
  }, [clearReference, showToast]);

  const stopWatching = useCallback(() => {
    watchControllerRef.current?.abort();
    watchControllerRef.current = null;
  }, []);

  const updateStep = useCallback((data: JobStatus) => {
    if (["completed", "partially_completed"].includes(data.status)) {
      setStep("done");
    } else if (["failed", "clarification_required"].includes(data.status)) {
      return;
    } else if (String(data.current_step || "").toLowerCase().includes("split")) {
      setStep("cut");
    } else if (data.status === "processing") {
      setStep("generate");
    } else {
      setStep("plan");
    }
  }, []);

  const loadPlan = useCallback(async (id: string, signal: AbortSignal) => {
    if (planLoadedForRef.current === id) return;
    try {
      const response = await fetch(`/api/plan/${encodeURIComponent(id)}`, { signal });
      if (!response.ok) return;
      const nextPlan = await response.json() as StickerPlan;
      if (signal.aborted || activeJobRef.current !== id) return;
      planLoadedForRef.current = id;
      setPlan(nextPlan);
    } catch {
      // The next status poll will retry the plan if it is still available.
    }
  }, []);

  /** Applies one status update. Returns true once the job is in a final state. */
  const applyStatus = useCallback(async (id: string, data: JobStatus, signal: AbortSignal) => {
    if (activeJobRef.current !== id || signal.aborted) return true;
    setJob(data);
    setConnectionError("");
    updateStep(data);
    if (data.status === "clarification_required") {
      setFormError(data.message || "Please check the quantities in your prompt and try again.");
    }
    if (data.plan_ready) await loadPlan(id, signal);
    return FINAL_STATES.includes(data.status);
  }, [loadPlan, updateStep]);

  /** Fallback: ask for the status every POLL_INTERVAL_MS until the job is final. */
  const pollGeneration = useCallback(async (id: string, controller: AbortController) => {
    let consecutiveErrors = 0;
    while (activeJobRef.current === id && !controller.signal.aborted) {
      try {
        const response = await fetch(`/api/status/${encodeURIComponent(id)}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) {
          throw new Error(await responseError(response, "Could not read generation status."));
        }
        const data = await response.json() as JobStatus;
        consecutiveErrors = 0;
        if (await applyStatus(id, data, controller.signal)) break;
      } catch (error) {
        if (controller.signal.aborted || activeJobRef.current !== id) break;
        consecutiveErrors += 1;
        setConnectionError(error instanceof Error ? error.message : "Lost connection while checking generation progress.");
        if (consecutiveErrors >= 5) break;
      }
      await wait(POLL_INTERVAL_MS);
    }
  }, [applyStatus]);

  /**
   * Live updates over Server-Sent Events, reconnecting a few times if the stream drops.
   * If the stream is unavailable (old server, buffering proxy) or keeps dropping, poll.
   */
  const watchGeneration = useCallback(async (id: string, controller: AbortController) => {
    const isActive = () => activeJobRef.current === id && !controller.signal.aborted;
    for (let attempt = 0; attempt <= STREAM_RECONNECTS && isActive(); attempt += 1) {
      const result = await readJobEvents(id, controller.signal, (data) => applyStatus(id, data, controller.signal));
      if (result === "finished") return;
      if (result === "unavailable") break;
      // The stream sends the current state on reconnect, so nothing is missed.
      await wait(1000 * (attempt + 1));
    }
    if (isActive()) await pollGeneration(id, controller);
  }, [applyStatus, pollGeneration]);

  const startWatching = useCallback((id: string) => {
    stopWatching();
    const controller = new AbortController();
    watchControllerRef.current = controller;
    void watchGeneration(id, controller);
  }, [watchGeneration, stopWatching]);
  useEffect(() => () => {
    stopWatching();
    if (referenceUrlRef.current) URL.revokeObjectURL(referenceUrlRef.current);
  }, [stopWatching]);

  const showWorkspace = (nextPrompt: string) => {
    setSubmittedPrompt(nextPrompt);
    setJob(null);
    setPlan(null);
    setConnectionError("");
    setStep("plan");
    planLoadedForRef.current = null;
    setWorkspaceVisible(true);
    requestAnimationFrame(() => {
      workspaceRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  };

  const startGeneration = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleanPrompt = prompt.trim();
    setFormError("");
    if (cleanPrompt.length < 3) {
      setFormError(`Describe your sticker ${mode === "single" ? "idea" : "pack"} first, or choose one of the example prompts.`);
      inputRef.current?.focus();
      return;
    }

    setIsGenerating(true);
    try {
      const formData = new FormData();
      formData.append("prompt", cleanPrompt);
      formData.append("mode", mode);
      formData.append("reference_mode", referenceFile ? referenceMode : "none");
      if (referenceFile) formData.append("reference_photo", referenceFile);

      const response = await fetch("/api/generate", { method: "POST", body: formData });
      if (!response.ok) {
        throw new Error(await responseError(response, "Could not start sticker generation."));
      }
      const body = await response.json() as GenerateResponse;
      activeJobRef.current = body.job_id;
      setJobId(body.job_id);
      setJobMode(mode);
      showWorkspace(cleanPrompt);
      startWatching(body.job_id);
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "Unable to connect to StickerLab. Is the FastAPI server running?");
    } finally {
      setIsGenerating(false);
    }
  };

  const handlePromptKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      event.currentTarget.form?.requestSubmit();
    }
  };

  const handleDrop = (event: DragEvent<HTMLLabelElement>) => {
    event.preventDefault();
    setDragOver(false);
    const file = event.dataTransfer.files[0];
    if (!file) return;
    try {
      if (fileInputRef.current) fileInputRef.current.files = event.dataTransfer.files;
    } catch {
      // The selected state still carries the file if the input cannot be assigned.
    }
    acceptReference(file);
  };

  const handleRegenerate = async (number: number) => {
    if (!jobId) return;
    setRegenerating((current) => new Set(current).add(number));
    try {
      const response = await fetch(`/api/regenerate/${encodeURIComponent(jobId)}/${number}`, { method: "POST" });
      if (!response.ok) {
        throw new Error(await responseError(response, "Could not regenerate this sticker."));
      }
      const body = await response.json() as RegenerateResponse;
      setJob((current) => current ? {
        ...current,
        previews: current.previews.map((preview) => preview.number === number
          ? { ...preview, image_url: cacheBusted(body.image_url, Date.now()) }
          : preview),
      } : current);
      showToast("Sticker regenerated.");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Regeneration failed.");
    } finally {
      setRegenerating((current) => {
        const next = new Set(current);
        next.delete(number);
        return next;
      });
    }
  };

  const retryFailed = async () => {
    if (!jobId) return;
    setRetrying(true);
    try {
      const response = await fetch(`/api/retry/${encodeURIComponent(jobId)}`, { method: "POST" });
      if (!response.ok) {
        throw new Error(await responseError(response, "Could not retry the sticker pack."));
      }
      const body = await response.json() as { message?: string };
      showToast(body.message || "Retry started.");
      setJob((current) => current ? {
        ...current,
        status: "processing",
        completed: 0,
        failed: 0,
        progress: 0,
        current_step: "Generating",
        message: "Retry started for the sticker pack.",
        plan_ready: false,
        previews: [],
        failed_stickers: [],
      } : current);
      setPlan(null);
      planLoadedForRef.current = null;
      setFormError("");
      setConnectionError("");
      setStep("generate");
      startWatching(jobId);
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Retry failed.");
    } finally {
      setRetrying(false);
    }
  };

  const startNewPack = () => {
    activeJobRef.current = null;
    stopWatching();
    setJobId(null);
    setJob(null);
    setPlan(null);
    planLoadedForRef.current = null;
    setPrompt("");
    clearReference();
    setFormError("");
    setConnectionError("");
    setStep("plan");
    setSubmittedPrompt("");
    setWorkspaceVisible(false);
    requestAnimationFrame(() => {
      creationCardRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      inputRef.current?.focus({ preventScroll: true });
    });
  };

  const completed = Number(job?.completed || 0);
  const failed = Number(job?.failed || 0);
  const isSingle = jobMode === "single";
  const total = Number(job?.total || (isSingle ? 1 : PACK_SIZE));
  const remaining = Math.max(0, total - completed - failed);
  const progress = Math.max(0, Math.min(100, Number(job?.progress || 0)));
  const state = job?.status;
  const previewByNumber = new Map((job?.previews || []).map((preview) => [preview.number, preview]));
  const failureByNumber = new Map((job?.failed_stickers || []).map((failure) => [failure.number, failure]));
  const outlineFilter = outlineWidth
    ? `drop-shadow(0 0 ${Math.max(1, outlineWidth / 2)}px ${outlineColor}) drop-shadow(0 0 ${outlineWidth / 2}px ${outlineColor})`
    : "none";

  const noun = isSingle ? "sticker" : "sticker pack";
  let workspaceTitle = `Your ${noun} is on its way.`;
  if (state === "completed") workspaceTitle = `Your ${noun} is ready.`;
  if (state === "partially_completed") workspaceTitle = "Your collection is ready — with a few gaps.";
  if (state === "failed") workspaceTitle = isSingle ? "This sticker could not be created." : "This pack could not be completed.";
  if (state === "clarification_required") workspaceTitle = "One detail needs your attention.";

  const visibleSteps = isSingle ? steps.filter((item) => item.id !== "cut") : steps;
  const currentStepIndex = visibleSteps.findIndex((item) => item.id === step);

  return (
    <>
      <main className="page-content create-page">
        <Link className="back-link" href="/">
          <Icon name="i-back" />
          Back to Home
        </Link>
        <div className="create-heading">
          <div>
            <p className="eyebrow purple">AI STICKER MAKER</p>
            <h1>Creation Studio</h1>
            <p>Turn your ideas into amazing stickers.</p>
          </div>
          <span className="heading-badge">{mode === "single" ? "1 sticker" : `${PACK_SIZE} stickers · 1 pack`}</span>
        </div>

        <section className="creation-card" aria-label={mode === "single" ? "Create a single sticker" : "Create a sticker pack"} ref={creationCardRef}>
          <div className="creation-tabs" role="tablist" aria-label="Sticker type">
            <button
              className={`creation-tab${mode === "single" ? " active" : ""}`}
              type="button"
              role="tab"
              aria-selected={mode === "single"}
              disabled={isGenerating}
              onClick={() => { setMode("single"); setFormError(""); }}
            >
              <Icon name="i-create" />
              Single Sticker
            </button>
            <button
              className={`creation-tab${mode === "pack" ? " active" : ""}`}
              type="button"
              role="tab"
              aria-selected={mode === "pack"}
              disabled={isGenerating}
              onClick={() => { setMode("pack"); setFormError(""); }}
            >
              <Icon name="i-gallery" />
              Sticker Pack
            </button>
          </div>

          <form id="createForm" onSubmit={startGeneration}>
            <div className="creation-grid">
              <div className="input-panel">
                <div className="panel-title"><h2>1. Add an image</h2><span>Optional</span></div>
                <label
                  className={`upload-zone${dragOver ? " drag-over" : ""}`}
                  id="uploadZone"
                  htmlFor="referencePhoto"
                  onDragEnter={(event) => { event.preventDefault(); setDragOver(true); }}
                  onDragOver={(event) => { event.preventDefault(); setDragOver(true); }}
                  onDragLeave={(event) => { event.preventDefault(); setDragOver(false); }}
                  onDrop={handleDrop}
                >
                  <input
                    id="referencePhoto"
                    ref={fileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    hidden
                    onChange={(event) => acceptReference(event.target.files?.[0])}
                  />
                  <span className="upload-icon"><Icon name="i-upload" /></span>
                  <b>Upload an image</b>
                  <span>or drag and drop it here</span>
                  <small>PNG, JPG or WEBP · Max 8MB</small>
                </label>
                <div className="reference-preview" id="referencePreview" hidden={!referenceUrl}>
                  {referenceUrl && (
                    // A local object URL is intentionally not processed by next/image.
                    // eslint-disable-next-line @next/next/no-img-element
                    <img id="referencePreviewImage" src={referenceUrl} alt="Selected reference" />
                  )}
                  <span><b id="referenceFileName">{referenceFile?.name || "Reference photo"}</b><small>Used only for this generation.</small></span>
                  <button
                    className="icon-button small-button"
                    id="removeReference"
                    type="button"
                    aria-label="Remove reference photo"
                    onClick={clearReference}
                  >
                    <Icon name="i-close" />
                  </button>
                </div>
                <div className="reference-modes" id="referenceModes" hidden={!referenceUrl}>
                  <p>How should we use this image?</p>
                  <div>
                    <label>
                      <input
                        type="radio"
                        name="referenceMode"
                        value="same_character"
                        checked={referenceMode === "same_character"}
                        onChange={() => setReferenceMode("same_character")}
                      /> Same character
                    </label>
                    <label>
                      <input
                        type="radio"
                        name="referenceMode"
                        value="style_reference"
                        checked={referenceMode === "style_reference"}
                        onChange={() => setReferenceMode("style_reference")}
                      /> Style reference
                    </label>
                  </div>
                </div>
              </div>

              <div className="or-divider"><span>or</span></div>

              <div className="input-panel prompt-panel">
                <div className="panel-title">
                  <h2>2. Describe your idea</h2>
                  <span id="promptCount">{prompt.length} / 3000</span>
                </div>
                <textarea
                  id="ideaInput"
                  ref={inputRef}
                  rows={5}
                  maxLength={3000}
                  placeholder={mode === "single"
                    ? "A cute little monkey in a yellow hoodie, eating pizza and smiling..."
                    : "A cute little monkey in a yellow hoodie. Add scenes or moods like: sleeping, angry, eating pizza..."}
                  value={prompt}
                  onChange={(event) => setPrompt(event.target.value)}
                  onKeyDown={handlePromptKeyDown}
                />
                <div className="prompt-suggestions">
                  <span>Try a prompt:</span>
                  {(mode === "single" ? singleSuggestions : promptSuggestions).map((suggestion) => (
                    <button
                      type="button"
                      key={suggestion.label}
                      onClick={() => {
                        setPrompt(suggestion.prompt);
                        setFormError("");
                        inputRef.current?.focus();
                      }}
                    >
                      {suggestion.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <div className="generate-row">
              <p><Icon name="i-create" />{mode === "single" ? "Your idea becomes one standalone sticker." : `Your idea becomes one 3×3 sheet, then ${PACK_SIZE} separate stickers.`}</p>
              <button className="button button-primary generate-button" id="ideaBtn" type="submit" disabled={isGenerating}>
                <Icon name="i-create" />
                <span>{isGenerating ? (mode === "single" ? "Creating your sticker…" : "Creating your pack…") : (mode === "single" ? "Generate Sticker" : "Generate Stickers")}</span>
                <Icon name="i-arrow" />
              </button>
            </div>
            <p className="form-error" id="formError" role="alert" hidden={!formError}>{formError}</p>
          </form>
        </section>

        <section className="workspace" id="workspace" aria-labelledby="workspaceTitle" ref={workspaceRef} hidden={!workspaceVisible}>
          <div className="workspace-card">
            <div className="workspace-topline">
              <span className="eyebrow purple">{isSingle ? "YOUR STICKER" : "YOUR STICKER PACK"}</span>
              <span className="job-badge" id="jobStateBadge">{statusLabel(state)}</span>
            </div>
            <h2 id="workspaceTitle">{workspaceTitle}</h2>
            <p className="workspace-prompt" id="workspacePrompt">“{submittedPrompt}”</p>
            <ol className="job-steps" aria-label="Generation progress">
              {visibleSteps.map((item, index) => (
                <li
                  data-step={item.id}
                  className={step === "done" || index < currentStepIndex ? "is-done" : index === currentStepIndex ? "is-active" : ""}
                  key={item.id}
                >
                  {item.label}
                </li>
              ))}
            </ol>
            <div
              className="progress-track"
              id="progressTrack"
              role="progressbar"
              aria-label="Sticker generation progress"
              aria-valuemin={0}
              aria-valuemax={total}
              aria-valuenow={completed}
            >
              <div className="progress-fill" id="progressFill" style={{ width: `${progress}%` }} />
            </div>
            <div className="progress-facts">
              <strong id="progressCount">{completed} / {total}</strong>
              <span><b id="successCount">{completed}</b> completed</span>
              <span><b id="failedCount">{failed}</b> failed</span>
              <span><b id="remainingCount">{remaining}</b> remaining</span>
            </div>
            <p className="job-message" id="jobMessage" role="status" aria-live="polite">
              {connectionError || [job?.message || job?.current_step || "Preparing your generation job…", job?.provider_notice || ""].filter(Boolean).join(" ")}
            </p>
            <details className="plan-panel" id="planPanel" hidden={!plan || plan.clarification_required}>
              <summary>{isSingle ? "View the sticker plan" : `View the ${total}-scene plan`}</summary>
              {plan && (
                <>
                  <div className="plan-summary" id="planSummary">
                    {[
                      ["CHARACTER", plan.character_description],
                      ["ART STYLE", plan.overall_style],
                      ["THEME", plan.overall_theme],
                      ["PALETTE", (plan.color_palette || []).join(", ")],
                    ].map(([label, value]) => (
                      <p key={label}><b>{label}: </b>{value || "Not specified"}</p>
                    ))}
                  </div>
                  <ol className="plan-list" id="planList">
                    {[...(plan.stickers || [])].sort((a, b) => a.number - b.number).map((sticker) => (
                      <li key={sticker.number}>#{sticker.number} — {sticker.scene}</li>
                    ))}
                  </ol>
                </>
              )}
            </details>
          </div>

          <div className="results-section">
            <div className="results-toolbar">
              <div><p className="eyebrow purple">YOUR COLLECTION</p><h2>Sticker gallery</h2></div>
              <div className="download-actions">
                <a className="button button-secondary small-button-text" id="downloadZip" href={jobId ? `/api/download-zip/${encodeURIComponent(jobId)}` : "#"} hidden={completed === 0 || isSingle}>
                  <Icon name="i-download" />ZIP
                </a>
                <a className="button button-whatsapp small-button-text" id="downloadWa" href={jobId ? `/api/download-wastickers/${encodeURIComponent(jobId)}` : "#"} hidden={completed < 3}>
                  <Icon name="i-download" />WhatsApp
                </a>
              </div>
            </div>
            <div className="editor-controls" id="editorControls" hidden={completed === 0}>
              <span>Preview outline only</span>
              <label>
                Color <select id="outlineColor" value={outlineColor} onChange={(event) => setOutlineColor(event.target.value)}>
                  <option value="#ffffff">White</option>
                  <option value="#202027">Black</option>
                  <option value="#f2b84b">Yellow</option>
                  <option value="#a78bfa">Violet</option>
                  <option value="#fb8d72">Coral</option>
                </select>
              </label>
              <label>
                Thickness <input id="outlineWidth" type="range" min="0" max="12" value={outlineWidth} onChange={(event) => setOutlineWidth(Number(event.target.value))} />
                <b id="outlineValue">{outlineWidth} px</b>
              </label>
            </div>
            <div className={`sticker-grid${isSingle ? " single" : ""}`} id="resultsGrid">
              {Array.from({ length: isSingle ? 1 : total }, (_, index) => {
                const number = index + 1;
                const padded = String(number).padStart(2, "0");
                const preview = previewByNumber.get(number);
                const failure = failureByNumber.get(number);
                if (preview) {
                  return (
                    <article className="sticker-card is-complete" data-number={number} key={number}>
                      <div className="sticker-art">
                        <Image
                          src={cacheBusted(preview.image_url, jobId || "")}
                          alt={`Sticker ${number}: ${preview.scene}`}
                          fill
                          unoptimized
                          sizes="(max-width: 700px) 50vw, 33vw"
                          style={{ objectFit: "contain", filter: outlineFilter }}
                        />
                      </div>
                      <div className="sticker-info">
                        <b>Sticker {padded}</b>
                        <small className="sticker-scene">{preview.scene}</small>
                        <div className="sticker-actions">
                          <a
                            className="tile-button"
                            href={preview.download_url}
                            download={`StickerLab_Sticker_${padded}.png`}
                          >
                            PNG
                          </a>
                          <Link
                            className="tile-button"
                            href={`/editing?src=${encodeURIComponent(preview.image_url)}`}
                          >
                            Edit
                          </Link>
                          <button
                            type="button"
                            className="tile-button"
                            data-regenerate={number}
                            disabled={regenerating.has(number)}
                            onClick={() => void handleRegenerate(number)}
                          >
                            {regenerating.has(number) ? "Working…" : "Redo"}
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                }
                return (
                  <article className={`sticker-card ${failure ? "is-failed" : "pending-card"}`} data-number={number} key={number}>
                    <div className={`sticker-art ${failure ? "failed-art" : "pending-art"}`}>
                      <small>STICKER / {padded}</small>
                      {failure ? <b className="failed-mark">!</b> : <span className="loader-ring" aria-hidden="true" />}
                    </div>
                    <div className="sticker-info">
                      <b>Sticker {padded}</b>
                      <small className={failure ? "sticker-scene" : ""}>
                        {failure?.message || "WAITING TO GENERATE"}
                      </small>
                    </div>
                  </article>
                );
              })}
            </div>
            {job?.failed_stickers?.length ? (
              <div className="failed-list" id="failedList">
                <h3>A few stickers need another try</h3>
                <ul>
                  {job.failed_stickers.map((failure) => (
                    <li key={failure.number}>Sticker {failure.number}: {failure.message}</li>
                  ))}
                </ul>
              </div>
            ) : <div className="failed-list" id="failedList" />}
            <div className="workspace-actions">
              {isSingle && previewByNumber.get(1) && (
                <Link
                  className="button button-primary"
                  id="editStickerButton"
                  href={`/editing?src=${encodeURIComponent(previewByNumber.get(1)!.image_url)}`}
                >
                  <Icon name="i-sparkle" />Edit this sticker
                </Link>
              )}
              <button
                className="button button-secondary"
                id="retryFailedButton"
                type="button"
                hidden={!(failed > 0 && state && ["partially_completed", "failed"].includes(state))}
                disabled={retrying}
                onClick={() => void retryFailed()}
              >
                <Icon name="i-refresh" />Retry failed
              </button>
              <button className="button button-secondary" id="newPackButton" type="button" onClick={startNewPack}>
                {isSingle ? "Create another sticker" : "Create another pack"}
              </button>
            </div>
          </div>
        </section>
      </main>
      <footer className="page-footer">
        <span>© 2026 StickerLab</span>
        <span>One idea. Sixteen stickers.</span>
      </footer>
    </>
  );
}
