"use strict";

const ideaInput = $("#ideaInput");
const referenceInput = $("#referencePhoto");
const generateButton = $("#ideaBtn");
const apiKeyInput = $("#falApiKey");
const rememberApiKey = $("#rememberApiKey");
const apiKeyEditor = $("#apiKeyEditor");
const API_KEY_STORAGE = "stickerlab_fal_key";
let activeJobId = null;
let planLoadedForJob = null;
let referenceObjectUrl = null;
let serverProviderReady = null;

function currentApiKey() {
  return apiKeyInput.value.trim();
}

function apiHeaders() {
  const key = currentApiKey();
  return key ? { "X-Fal-Key": key } : {};
}

function readStoredApiKey() {
  try {
    return localStorage.getItem(API_KEY_STORAGE) || "";
  } catch {
    return "";
  }
}

function persistApiKey() {
  try {
    if (rememberApiKey.checked && currentApiKey()) {
      localStorage.setItem(API_KEY_STORAGE, currentApiKey());
    } else {
      localStorage.removeItem(API_KEY_STORAGE);
    }
  } catch {
    // The key still works for this page when browser storage is unavailable.
  }
}

function setApiKeyEditor(open, focus = false) {
  apiKeyEditor.hidden = !open;
  $("#apiKeyToggle").setAttribute("aria-expanded", String(open));
  $("#apiKeyToggle").textContent = open ? "Hide" : (currentApiKey() ? "Edit key" : "Add key");
  if (open && focus) apiKeyInput.focus();
}

function updateApiKeyUi() {
  const badge = $("#apiKeyBadge");
  const status = $("#apiKeyStatus");
  badge.className = "key-badge";
  if (currentApiKey()) {
    badge.textContent = rememberApiKey.checked ? "Saved in browser" : "Ready";
    badge.classList.add("user");
    status.textContent = "Your key will be used for generation and sticker retries from this browser.";
  } else if (serverProviderReady === false) {
    badge.textContent = "Key needed";
    badge.classList.add("missing");
    status.textContent = "No server image provider is configured. Add your fal.ai key to generate.";
  } else if (serverProviderReady === true) {
    badge.textContent = "Server ready";
    badge.classList.add("ready");
    status.textContent = "A server image provider is configured. You can optionally use your own key.";
  } else {
    badge.textContent = "Optional";
    status.textContent = "Use your own fal.ai key, or the provider configured on this server.";
  }
  if (apiKeyEditor.hidden) $("#apiKeyToggle").textContent = currentApiKey() ? "Edit key" : "Add key";
}

async function loadApiKeyState() {
  const savedKey = readStoredApiKey();
  if (savedKey) {
    apiKeyInput.value = savedKey;
    rememberApiKey.checked = true;
  }
  updateApiKeyUi();
  try {
    const response = await fetch("/api/health", { cache: "no-store" });
    if (!response.ok) throw new Error("Health check failed");
    const health = await response.json();
    serverProviderReady = Boolean(health.fal_configured || health.cloudflare_configured);
  } catch {
    // Let the generation request report any server configuration problem.
    serverProviderReady = true;
  }
  updateApiKeyUi();
  if (!currentApiKey() && serverProviderReady === false) setApiKeyEditor(true);
}

$("#apiKeyToggle").addEventListener("click", () => setApiKeyEditor(apiKeyEditor.hidden));
$("#toggleKeyVisibility").addEventListener("click", () => {
  const show = apiKeyInput.type === "password";
  apiKeyInput.type = show ? "text" : "password";
  $("#toggleKeyVisibility").textContent = show ? "Hide" : "Show";
});
apiKeyInput.addEventListener("input", () => {
  persistApiKey();
  updateApiKeyUi();
});
rememberApiKey.addEventListener("change", () => {
  persistApiKey();
  updateApiKeyUi();
});
$("#clearApiKey").addEventListener("click", () => {
  apiKeyInput.value = "";
  rememberApiKey.checked = false;
  persistApiKey();
  updateApiKeyUi();
  apiKeyInput.focus();
});

loadApiKeyState();


function showFormError(message) {
  const error = $("#formError");
  error.textContent = message;
  error.hidden = !message;
}

function updatePromptCount() {
  $("#promptCount").textContent = `${ideaInput.value.length} / 3000`;
}

function clearReference() {
  referenceInput.value = "";
  if (referenceObjectUrl) URL.revokeObjectURL(referenceObjectUrl);
  referenceObjectUrl = null;
  $("#referencePreview").hidden = true;
  $("#referencePreviewImage").removeAttribute("src");
  $("#referenceModes").hidden = true;
}

function acceptReference(file) {
  if (!file) return;
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > 8 * 1024 * 1024) {
    clearReference();
    showToast("Choose a JPG, PNG or WEBP image under 8 MB.");
    return;
  }
  if (referenceObjectUrl) URL.revokeObjectURL(referenceObjectUrl);
  referenceObjectUrl = URL.createObjectURL(file);
  $("#referencePreviewImage").src = referenceObjectUrl;
  $("#referenceFileName").textContent = file.name;
  $("#referencePreview").hidden = false;
  $("#referenceModes").hidden = false;
}

function makeLoader() {
  const loader = document.createElement("span");
  loader.className = "loader-ring";
  loader.setAttribute("aria-hidden", "true");
  return loader;
}

function renderPendingCards() {
  const grid = $("#resultsGrid");
  grid.replaceChildren();
  for (let number = 1; number <= 16; number += 1) {
    const card = document.createElement("article");
    card.className = "sticker-card pending-card";
    card.dataset.number = String(number);
    const art = document.createElement("div");
    art.className = "sticker-art pending-art";
    const label = document.createElement("small");
    label.textContent = `STICKER / ${String(number).padStart(2, "0")}`;
    art.append(label, makeLoader());
    const info = document.createElement("div");
    info.className = "sticker-info";
    const title = document.createElement("b");
    title.textContent = `Sticker ${String(number).padStart(2, "0")}`;
    const meta = document.createElement("small");
    meta.textContent = "WAITING TO GENERATE";
    info.append(title, meta);
    card.append(art, info);
    grid.append(card);
  }
}

function updateSteps(current) {
  const order = ["plan", "generate", "cut", "done"];
  const index = order.indexOf(current);
  $$(".job-steps li").forEach((item, position) => {
    item.classList.toggle("is-done", current === "done" || position < index);
    item.classList.toggle("is-active", current !== "done" && position === index);
  });
}

function showWorkspace(prompt) {
  const workspace = $("#workspace");
  workspace.hidden = false;
  $("#workspacePrompt").textContent = `“${prompt}”`;
  $("#workspaceTitle").textContent = "Your sticker pack is on its way.";
  $("#jobStateBadge").textContent = "QUEUED";
  $("#jobMessage").textContent = "Preparing your generation job…";
  $("#progressFill").style.width = "0%";
  $("#progressTrack").setAttribute("aria-valuenow", "0");
  $("#progressCount").textContent = "0 / 16";
  $("#successCount").textContent = "0";
  $("#failedCount").textContent = "0";
  $("#remainingCount").textContent = "16";
  $("#planPanel").hidden = true;
  $("#planSummary").replaceChildren();
  $("#planList").replaceChildren();
  $("#failedList").replaceChildren();
  $("#downloadZip").hidden = true;
  $("#downloadWa").hidden = true;
  $("#editorControls").hidden = true;
  $("#retryFailedButton").hidden = true;
  planLoadedForJob = null;
  updateSteps("plan");
  renderPendingCards();
  workspace.scrollIntoView({ behavior: "smooth", block: "start" });
}

function renderPreviews(previews) {
  const grid = $("#resultsGrid");
  const existing = new Map();
  $$(".sticker-card[data-number]", grid).forEach(card => existing.set(Number(card.dataset.number), card));

  previews.forEach(preview => {
    const number = Number(preview.number);
    if (!number || number < 1 || number > 16) return;
    const card = existing.get(number) || document.createElement("article");
    card.className = "sticker-card is-complete";
    card.dataset.number = String(number);
    card.replaceChildren();

    const art = document.createElement("div");
    art.className = "sticker-art";
    const image = document.createElement("img");
    image.src = `${preview.image_url}?v=${encodeURIComponent(activeJobId || "")}`;
    image.alt = `Sticker ${number}: ${preview.scene}`;
    image.loading = "lazy";
    art.append(image);

    const info = document.createElement("div");
    info.className = "sticker-info";
    const title = document.createElement("b");
    title.textContent = `Sticker ${String(number).padStart(2, "0")}`;
    const scene = document.createElement("small");
    scene.className = "sticker-scene";
    scene.textContent = preview.scene;
    const actions = document.createElement("div");
    actions.className = "sticker-actions";
    const download = document.createElement("a");
    download.className = "tile-button";
    download.href = preview.download_url;
    download.download = `StickerLab_Sticker_${String(number).padStart(2, "0")}.png`;
    download.textContent = "PNG";
    const regenerate = document.createElement("button");
    regenerate.type = "button";
    regenerate.className = "tile-button";
    regenerate.dataset.regenerate = String(number);
    regenerate.textContent = "Redo";
    actions.append(download, regenerate);
    info.append(title, scene, actions);
    card.append(art, info);
    if (!existing.has(number)) grid.append(card);
  });
  applyStickerOutline();
}

function setStickerState(number, state, detail = "") {
  const card = $(`.sticker-card[data-number="${number}"]`, $("#resultsGrid"));
  if (!card || card.classList.contains("is-complete")) return;
  const failed = state === "failed";
  card.classList.toggle("is-failed", failed);
  card.classList.toggle("pending-card", !failed);
  const art = $(".sticker-art", card);
  art.className = `sticker-art ${failed ? "failed-art" : "pending-art"}`;
  art.replaceChildren();
  const label = document.createElement("small");
  label.textContent = `STICKER / ${String(number).padStart(2, "0")}`;
  art.append(label);
  if (failed) {
    const mark = document.createElement("b");
    mark.className = "failed-mark";
    mark.textContent = "!";
    art.append(mark);
  } else {
    art.append(makeLoader());
  }
  const info = $(".sticker-info", card);
  info.replaceChildren();
  const title = document.createElement("b");
  title.textContent = `Sticker ${String(number).padStart(2, "0")}`;
  const meta = document.createElement("small");
  meta.className = failed ? "sticker-scene" : "";
  meta.textContent = detail || (failed ? "GENERATION FAILED" : "RETRYING…");
  info.append(title, meta);
}

function renderFailures(failures) {
  const container = $("#failedList");
  container.replaceChildren();
  const failedNumbers = new Set((failures || []).map(item => Number(item.number)));
  $$(".sticker-card.is-failed", $("#resultsGrid")).forEach(card => {
    if (!failedNumbers.has(Number(card.dataset.number))) setStickerState(Number(card.dataset.number), "pending", "RETRYING…");
  });
  if (!failures || failures.length === 0) return;
  const heading = document.createElement("h3");
  heading.textContent = "A few stickers need another try";
  const list = document.createElement("ul");
  failures.forEach(item => {
    const line = document.createElement("li");
    line.textContent = `Sticker ${item.number}: ${item.message}`;
    list.append(line);
    setStickerState(Number(item.number), "failed", item.message);
  });
  container.append(heading, list);
}

function renderStatus(data) {
  const completed = Number(data.completed || 0);
  const failed = Number(data.failed || 0);
  const total = Number(data.total || 16);
  const remaining = Math.max(0, total - completed - failed);
  const progress = Math.max(0, Math.min(100, Number(data.progress || 0)));
  const state = data.status;

  $("#jobStateBadge").textContent = String(state || "processing").replaceAll("_", " ").toUpperCase();
  $("#jobMessage").textContent = [data.message || data.current_step || "Generating sticker images…", data.provider_notice || ""].filter(Boolean).join(" ");
  $("#progressFill").style.width = `${progress}%`;
  $("#progressTrack").setAttribute("aria-valuenow", String(completed));
  $("#progressCount").textContent = `${completed} / ${total}`;
  $("#successCount").textContent = String(completed);
  $("#failedCount").textContent = String(failed);
  $("#remainingCount").textContent = String(remaining);
  renderPreviews(data.previews || []);
  renderFailures(data.failed_stickers || []);
  $("#retryFailedButton").hidden = !(failed > 0 && ["partially_completed", "failed"].includes(state));
  $("#editorControls").hidden = completed === 0;
  $("#downloadZip").hidden = completed === 0;
  $("#downloadWa").hidden = completed < 3;
  if (completed > 0 && activeJobId) {
    $("#downloadZip").href = `/api/download-zip/${encodeURIComponent(activeJobId)}`;
    $("#downloadWa").href = `/api/download-wastickers/${encodeURIComponent(activeJobId)}`;
  }

  if (state === "completed") {
    $("#workspaceTitle").textContent = "Your sticker pack is ready.";
    updateSteps("done");
  } else if (state === "partially_completed") {
    $("#workspaceTitle").textContent = "Your collection is ready — with a few gaps.";
    updateSteps("done");
  } else if (state === "failed") {
    $("#workspaceTitle").textContent = "This pack could not be completed.";
  } else if (state === "clarification_required") {
    $("#workspaceTitle").textContent = "One detail needs your attention.";
    showFormError(data.message || "Please check the quantities in your prompt and try again.");
  } else if (String(data.current_step || "").toLowerCase().includes("split")) {
    updateSteps("cut");
  } else if (state === "processing") {
    updateSteps("generate");
  } else {
    updateSteps("plan");
  }
}

async function loadPlan(jobId) {
  if (planLoadedForJob === jobId) return;
  const response = await fetch(`/api/plan/${encodeURIComponent(jobId)}`);
  if (!response.ok) return;
  const plan = await response.json();
  planLoadedForJob = jobId;
  if (plan.clarification_required) {
    $("#planPanel").hidden = true;
    return;
  }
  const summary = $("#planSummary");
  summary.replaceChildren();
  [
    ["CHARACTER", plan.character_description],
    ["ART STYLE", plan.overall_style],
    ["THEME", plan.overall_theme],
    ["PALETTE", (plan.color_palette || []).join(", ")],
  ].forEach(([label, value]) => {
    const item = document.createElement("p");
    const strong = document.createElement("b");
    strong.textContent = `${label}: `;
    item.append(strong, document.createTextNode(value || "Not specified"));
    summary.append(item);
  });
  const list = $("#planList");
  list.replaceChildren();
  (plan.stickers || []).sort((a, b) => a.number - b.number).forEach(sticker => {
    const item = document.createElement("li");
    item.textContent = `#${sticker.number} — ${sticker.scene}`;
    list.append(item);
  });
  $("#planPanel").hidden = false;
}

const sleep = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));

async function pollJob(jobId) {
  let consecutiveErrors = 0;
  while (activeJobId === jobId) {
    try {
      const response = await fetch(`/api/status/${encodeURIComponent(jobId)}`, { cache: "no-store" });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.detail || "Could not read generation status.");
      }
      const data = await response.json();
      consecutiveErrors = 0;
      renderStatus(data);
      if (data.plan_ready) await loadPlan(jobId);
      if (["completed", "partially_completed", "failed", "clarification_required"].includes(data.status)) break;
    } catch (error) {
      consecutiveErrors += 1;
      $("#jobMessage").textContent = error.message || "Lost connection while checking generation progress.";
      if (consecutiveErrors >= 5) break;
    }
    await sleep(1800);
  }
}

async function startGeneration(event) {
  event?.preventDefault();
  const prompt = ideaInput.value.trim();
  showFormError("");
  if (prompt.length < 3) {
    showFormError("Describe your sticker pack first, or choose one of the example prompts.");
    ideaInput.focus();
    return;
  }
  if (!currentApiKey() && serverProviderReady === false) {
    showFormError("Add your fal.ai API key above to generate stickers.");
    setApiKeyEditor(true, true);
    return;
  }
  generateButton.disabled = true;
  generateButton.querySelector("span").textContent = "Creating your pack…";
  try {
    const formData = new FormData();
    formData.append("prompt", prompt);
    const mode = $("input[name='referenceMode']:checked");
    formData.append("reference_mode", referenceInput.files[0] ? (mode ? mode.value : "same_character") : "none");
    if (referenceInput.files[0]) formData.append("reference_photo", referenceInput.files[0]);
    const response = await fetch("/api/generate", { method: "POST", body: formData, headers: apiHeaders() });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.detail || "Could not start sticker generation.");
    activeJobId = body.job_id;
    showWorkspace(prompt);
    pollJob(activeJobId);
  } catch (error) {
    const message = error.message || "Unable to connect to StickerLab. Is the FastAPI server running?";
    showFormError(message);
    if (/fal\.ai|FAL_KEY|provider/i.test(message)) setApiKeyEditor(true);
  } finally {
    generateButton.disabled = false;
    generateButton.querySelector("span").textContent = "Generate Stickers";
  }
}

function applyStickerOutline() {
  const width = Number($("#outlineWidth").value);
  const color = $("#outlineColor").value;
  $("#outlineValue").textContent = `${width} px`;
  $$(".sticker-art img").forEach(image => {
    image.style.filter = width
      ? `drop-shadow(0 0 ${Math.max(1, width / 2)}px ${color}) drop-shadow(0 0 ${width / 2}px ${color})`
      : "none";
  });
}

$("#createForm").addEventListener("submit", startGeneration);
ideaInput.addEventListener("input", updatePromptCount);
ideaInput.addEventListener("keydown", event => {
  if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) $("#createForm").requestSubmit();
});

$$("[data-prompt]").forEach(button => button.addEventListener("click", () => {
  ideaInput.value = button.dataset.prompt;
  updatePromptCount();
  showFormError("");
  ideaInput.focus();
}));

referenceInput.addEventListener("change", () => acceptReference(referenceInput.files[0]));
$("#removeReference").addEventListener("click", clearReference);

const uploadZone = $("#uploadZone");
["dragenter", "dragover"].forEach(name => uploadZone.addEventListener(name, event => {
  event.preventDefault();
  uploadZone.classList.add("drag-over");
}));
["dragleave", "drop"].forEach(name => uploadZone.addEventListener(name, event => {
  event.preventDefault();
  uploadZone.classList.remove("drag-over");
}));
uploadZone.addEventListener("drop", event => {
  const file = event.dataTransfer?.files?.[0];
  if (!file) return;
  try {
    referenceInput.files = event.dataTransfer.files;
  } catch {
    // The preview still works; the file will be sent only if the input accepts it.
  }
  acceptReference(file);
});

$("#outlineWidth").addEventListener("input", applyStickerOutline);
$("#outlineColor").addEventListener("change", applyStickerOutline);

$("#resultsGrid").addEventListener("click", async event => {
  const button = event.target.closest("[data-regenerate]");
  if (!button || !activeJobId) return;
  const number = Number(button.dataset.regenerate);
  button.disabled = true;
  button.textContent = "Working…";
  try {
    const response = await fetch(`/api/regenerate/${encodeURIComponent(activeJobId)}/${number}`, { method: "POST", headers: apiHeaders() });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.detail || "Could not regenerate this sticker.");
    const image = $(`.sticker-card[data-number="${number}"] img`, $("#resultsGrid"));
    if (image) image.src = `${body.image_url}?v=${Date.now()}`;
    showToast("Sticker regenerated.");
  } catch (error) {
    showToast(error.message || "Regeneration failed.");
  } finally {
    button.disabled = false;
    button.textContent = "Redo";
  }
});

$("#retryFailedButton").addEventListener("click", async () => {
  if (!activeJobId) return;
  const button = $("#retryFailedButton");
  button.disabled = true;
  try {
    const response = await fetch(`/api/retry/${encodeURIComponent(activeJobId)}`, { method: "POST", headers: apiHeaders() });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.detail || "Could not retry the sticker pack.");
    showToast(body.message || "Retry started.");
    renderPendingCards();
    updateSteps("generate");
    pollJob(activeJobId);
  } catch (error) {
    showToast(error.message || "Retry failed.");
  } finally {
    button.disabled = false;
  }
});

$("#newPackButton").addEventListener("click", () => {
  activeJobId = null;
  ideaInput.value = "";
  clearReference();
  updatePromptCount();
  showFormError("");
  $("#workspace").hidden = true;
  $(".creation-card").scrollIntoView({ behavior: "smooth", block: "start" });
  ideaInput.focus({ preventScroll: true });
});
