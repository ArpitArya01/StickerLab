/**
 * Download the AI background-removal model into public/models/imgly so StickerLab
 * serves it from its own origin instead of a vendor CDN.
 *
 * Run once locally:  npm run models:download
 * Production builds run it automatically (npm "prebuild") with --optional, so a
 * failed download never breaks a deploy; only the AI button would be unavailable.
 * Files that are already present and match their SHA-256 hash are skipped.
 */
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Must match the installed @imgly/background-removal version (pinned in package.json).
const VERSION = "1.7.0";
const BASE = `https://staticimgly.com/@imgly/background-removal-data/${VERSION}/dist/`;
const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "public", "models", "imgly");
// Only the small quantised model and the CPU runtime are used by the editor
// (about 55 MB). The larger models and the WebGPU runtime are not downloaded.
const KEEP = new Set([
  "/models/isnet_quint8",
  "/onnxruntime-web/ort-wasm-simd-threaded.wasm",
  "/onnxruntime-web/ort-wasm-simd-threaded.mjs",
]);
const CONCURRENCY = 4;
const RETRIES = 4;
const optional = process.argv.includes("--optional");

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const sha256 = (data) => createHash("sha256").update(data).digest("hex");

async function fetchBuffer(url, expectedHash) {
  let lastError;
  for (let attempt = 1; attempt <= RETRIES; attempt += 1) {
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
      const data = Buffer.from(await response.arrayBuffer());
      // Each chunk is named after its SHA-256, so a corrupted or tampered file is caught here.
      if (expectedHash && sha256(data) !== expectedHash) throw new Error("checksum mismatch");
      return data;
    } catch (error) {
      lastError = error;
      if (attempt < RETRIES) await sleep(1000 * attempt);
    }
  }
  throw new Error(`Could not download ${url}: ${lastError?.message ?? lastError}`);
}

async function alreadyDownloaded(file, hash) {
  try {
    return sha256(await readFile(file)) === hash;
  } catch {
    return false;
  }
}

async function main() {
  await mkdir(OUT, { recursive: true });
  console.log(`Downloading StickerLab's background-removal model to ${OUT}`);

  const resources = JSON.parse((await fetchBuffer(BASE + "resources.json")).toString("utf8"));
  const kept = Object.fromEntries(Object.entries(resources).filter(([key]) => KEEP.has(key)));
  if (Object.keys(kept).length !== KEEP.size) throw new Error("the model manifest is missing expected files");

  const files = new Map();
  for (const resource of Object.values(kept)) {
    for (const chunk of resource.chunks) {
      const size = (chunk.offsets?.[1] ?? 0) - (chunk.offsets?.[0] ?? 0);
      files.set(chunk.name, { hash: chunk.hash, size });
    }
  }

  let done = 0;
  let fetched = 0;
  const totalBytes = [...files.values()].reduce((sum, file) => sum + file.size, 0);
  const queue = [...files.entries()];

  async function worker() {
    while (queue.length) {
      const [name, { hash, size }] = queue.shift();
      const destination = path.join(OUT, name);
      if (!(await alreadyDownloaded(destination, hash))) {
        await writeFile(destination, await fetchBuffer(BASE + name, hash));
        fetched += 1;
      }
      done += size;
      if (process.stdout.isTTY) {
        process.stdout.write(`\r${(done / 1048576).toFixed(1)} / ${(totalBytes / 1048576).toFixed(1)} MB`);
      }
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  // Written last, so the editor only finds a manifest once every file it lists exists.
  await writeFile(path.join(OUT, "resources.json"), JSON.stringify(kept));

  // Remove chunks from models that are no longer used, so the deploy stays small.
  let removed = 0;
  for (const entry of await readdir(OUT)) {
    if (/^[0-9a-f]{64}$/.test(entry) && !files.has(entry)) {
      await rm(path.join(OUT, entry));
      removed += 1;
    }
  }
  console.log(
    `\nDone: ${files.size} files (${(totalBytes / 1048576).toFixed(1)} MB), ${fetched} downloaded, ${files.size - fetched} already present, ${removed} unused removed.`,
  );
}

main().catch((error) => {
  console.error(`\nAI model download failed: ${error.message}`);
  if (optional) {
    console.warn("Continuing without it. The AI background remover will be unavailable until it is downloaded.");
    process.exit(0);
  }
  process.exit(1);
});
