import type { JobStatus } from "./sticker-types";

/**
 * - finished: the job reached a final state, or the caller stopped watching.
 * - dropped: the stream worked but closed early; reconnecting is worthwhile.
 * - unavailable: no event ever arrived (error response, or a proxy buffering the
 *   stream); the caller should poll instead.
 */
export type JobStreamResult = "finished" | "dropped" | "unavailable";

/** The server sends the current status at once; waiting longer means the stream is held up. */
const FIRST_EVENT_TIMEOUT_MS = 6000;
/** The server sends a keep-alive every 10 s, so this much silence means the connection is dead. */
const IDLE_TIMEOUT_MS = 25000;

function parseFrame(frame: string): { event: string; data: string } | null {
  let event = "message";
  const data: string[] = [];
  for (const line of frame.split("\n")) {
    // Blank lines and ":" comments (keep-alives) carry no data.
    if (!line || line.startsWith(":")) continue;
    const colon = line.indexOf(":");
    const field = colon === -1 ? line : line.slice(0, colon);
    let value = colon === -1 ? "" : line.slice(colon + 1);
    if (value.startsWith(" ")) value = value.slice(1);
    if (field === "event") event = value;
    else if (field === "data") data.push(value);
  }
  return data.length ? { event, data: data.join("\n") } : null;
}

/**
 * Reads GET /api/events/{jobId} (Server-Sent Events). It uses fetch rather than
 * EventSource so the caller decides when to reconnect and when to fall back to polling.
 * `onStatus` receives every status update and returns true once the job is final.
 */
export async function readJobEvents(
  jobId: string,
  signal: AbortSignal,
  onStatus: (status: JobStatus) => boolean | Promise<boolean>,
): Promise<JobStreamResult> {
  if (signal.aborted) return "finished";
  const stream = new AbortController();
  const stop = () => stream.abort();
  signal.addEventListener("abort", stop, { once: true });
  let received = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const armTimeout = () => {
    clearTimeout(timer);
    timer = setTimeout(stop, received ? IDLE_TIMEOUT_MS : FIRST_EVENT_TIMEOUT_MS);
  };

  try {
    armTimeout();
    const response = await fetch(`/api/events/${encodeURIComponent(jobId)}`, {
      headers: { Accept: "text/event-stream" },
      cache: "no-store",
      signal: stream.signal,
    });
    const type = response.headers.get("content-type") || "";
    if (!response.ok || !response.body || !type.includes("text/event-stream")) return "unavailable";

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      armTimeout();
      buffer = (buffer + decoder.decode(value, { stream: true })).replace(/\r\n/g, "\n");
      let boundary = buffer.indexOf("\n\n");
      while (boundary !== -1) {
        const frame = parseFrame(buffer.slice(0, boundary));
        buffer = buffer.slice(boundary + 2);
        boundary = buffer.indexOf("\n\n");
        if (!frame || frame.event !== "status") continue;
        received = true;
        armTimeout();
        if (await onStatus(JSON.parse(frame.data) as JobStatus)) {
          await reader.cancel().catch(() => undefined);
          return "finished";
        }
      }
    }
    return received ? "dropped" : "unavailable";
  } catch {
    if (signal.aborted) return "finished";
    return received ? "dropped" : "unavailable";
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", stop);
  }
}
