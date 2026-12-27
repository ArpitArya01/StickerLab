import { useCallback, useEffect, useRef, useState } from "react";
import { responseError } from "./api";
import { preparePhoto } from "./image-prep";
import type { Tool } from "./tools";

export type ToolOutput = { url: string; mime: string; width: number; height: number };
type ToolJobStatus = "queued" | "processing" | "completed" | "failed";
type ToolJob = { job_id: string; tool: string; status: ToolJobStatus; message: string; outputs: ToolOutput[] };

export type ToolRunState =
  | { phase: "idle" }
  | { phase: "working"; message: string; startedAt: number }
  | { phase: "done"; jobId: string; outputs: ToolOutput[]; message: string }
  | { phase: "error"; message: string };

const POLL_MS = 1500;
const MAX_POLL_ERRORS = 5;
const MAX_WAIT_MS = 6 * 60 * 1000;

const wait = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => {
      clearTimeout(timer);
      reject(signal.reason);
    }, { once: true });
  });

export async function startToolJob(slug: string, files: File[], options: Record<string, unknown>, signal: AbortSignal, mask?: Blob) {
  const form = new FormData();
  files.forEach((file) => form.append("images", file, file.name));
  if (mask) form.append("mask", mask, "mask.png");
  form.append("options", JSON.stringify(options));
  const response = await fetch(`/api/tools/${encodeURIComponent(slug)}`, { method: "POST", body: form, signal });
  if (!response.ok) throw new Error(await responseError(response, "Could not start this tool. Please try again."));
  return (await response.json()) as { job_id: string; status: ToolJobStatus; message: string };
}

/** Asks for the job every 1.5 s until it is finished, failed, or has taken too long. */
export async function waitForToolJob(jobId: string, signal: AbortSignal, onUpdate: (job: ToolJob) => void) {
  const started = Date.now();
  let errors = 0;
  while (Date.now() - started < MAX_WAIT_MS) {
    await wait(POLL_MS, signal);
    let response: Response | null = null;
    try {
      response = await fetch(`/api/tools/jobs/${encodeURIComponent(jobId)}`, { signal, cache: "no-store" });
    } catch (error) {
      if (signal.aborted) throw error;
    }
    if (response?.status === 404) throw new Error(await responseError(response, "This job was not found. It may have expired."));
    if (!response?.ok) {
      errors += 1;
      if (errors >= MAX_POLL_ERRORS) throw new Error("Lost connection to the server. Please try again.");
      continue;
    }
    errors = 0;
    const job = (await response.json()) as ToolJob;
    onUpdate(job);
    if (job.status === "completed" || job.status === "failed") return job;
  }
  throw new Error("This is taking too long. Please try again.");
}

/** Runs one tool: shrinks the photos, uploads them, then waits for the result. */
export function useToolRun(tool: Tool) {
  const [state, setState] = useState<ToolRunState>({ phase: "idle" });
  const controllerRef = useRef<AbortController | null>(null);

  const stop = useCallback(() => {
    controllerRef.current?.abort();
    controllerRef.current = null;
  }, []);

  useEffect(() => stop, [stop]);

  const run = useCallback(async (photos: File[], options: Record<string, unknown>, mask?: Blob) => {
    stop();
    const controller = new AbortController();
    controllerRef.current = controller;
    const { signal } = controller;
    setState({ phase: "working", message: photos.length ? "Getting your photo ready…" : "Sending your details…", startedAt: Date.now() });
    try {
      const prepared = await Promise.all(photos.map((photo) => preparePhoto(photo, tool.maxSide)));
      if (signal.aborted) return;
      const started = await startToolJob(tool.slug, prepared.map((photo) => photo.file), options, signal, mask);
      setState((current) => current.phase === "working" ? { ...current, message: started.message } : current);
      const job = await waitForToolJob(started.job_id, signal, (update) => {
        setState((current) => current.phase === "working" ? { ...current, message: update.message } : current);
      });
      if (signal.aborted) return;
      setState(job.status === "completed"
        ? { phase: "done", jobId: job.job_id, outputs: job.outputs, message: job.message }
        : { phase: "error", message: job.message });
    } catch (error) {
      if (signal.aborted) return;
      setState({ phase: "error", message: error instanceof Error && error.message ? error.message : "Something went wrong. Please try again." });
    } finally {
      if (controllerRef.current === controller) controllerRef.current = null;
    }
  }, [stop, tool.maxSide, tool.slug]);

  const reset = useCallback(() => {
    stop();
    setState({ phase: "idle" });
  }, [stop]);

  return { state, run, reset };
}
