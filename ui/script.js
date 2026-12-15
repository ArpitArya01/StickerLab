"use strict";

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

const creatorModal = $("#creatorModal");
const previewModal = $("#previewModal");
const toastElement = $("#toast");
const ideaInput = $("#ideaInput");
let toastTimer;
let selectedDesign = "Orange Theory";
let activeJobId = null;
let planLoadedForJob = null;

function showToast(message) {
  toastElement.textContent = message;
  toastElement.style.opacity = "1";
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastElement.style.opacity = "0"; }, 3200);
}

function openModal(modal) {
  modal.classList.add("open");
  const closeButton = $("[data-close]", modal);
  if (closeButton) closeButton.focus();
}

function closeModals() {
  $$(".modal").forEach(modal => modal.classList.remove("open"));
}

// Pac-Man loading screen: shown while the pack is being made, removed (and stopped) when done.
function setLoading(on) {
  const box = $("#loadingScreen");
  const frame = $("#loadingFrame");
  if (!box || !frame) return;
  if (on) {
    if (!frame.getAttribute("src")) frame.setAttribute("src", "/static/loading-pacman.html");
    box.hidden = false;
  } else {
    box.hidden = true;
    frame.removeAttribute("src");
  }
}

function showWorkspace(prompt) {
  const workspace = $("#workspace");
  workspace.hidden = false;
  setLoading(true);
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
  planLoadedForJob = null;
  renderPendingCards();
  workspace.scrollIntoView({ behavior: "smooth", block: "start" });
}

function renderPendingCards() {
  const grid = $("#resultsGrid");
  grid.replaceChildren();
  for (let number = 1; number <= 16; number += 1) {
    const card = document.createElement("article");
    card.className = "sticker-card generated-card pending-card";
    card.dataset.number = String(number);
    const art = document.createElement("div");
    art.className = "art generated-art pending-art";
    const numberLabel = document.createElement("small");
    numberLabel.textContent = `STICKER / ${String(number).padStart(2, "0")}`;
    const pendingText = document.createElement("span");
    pendingText.className = "pending-symbol";
    pendingText.textContent = "✳";
    art.append(numberLabel, pendingText);
    const info = document.createElement("div");
    info.className = "card-info";
    const title = document.createElement("b");
    title.textContent = `Sticker ${String(number).padStart(2, "0")}`;
    const meta = document.createElement("small");
    meta.textContent = "WAITING TO GENERATE";
    info.append(title, meta);
    card.append(art, info);
    grid.append(card);
  }
}

function renderPreviews(previews) {
  const grid = $("#resultsGrid");
  const existing = new Map();
  $$(".generated-card", grid).forEach(card => {
    const number = Number(card.dataset.number);
    if (number) existing.set(number, card);
  });

  previews.forEach(preview => {
    const number = Number(preview.number);
    if (!number || number < 1 || number > 16) return;
    const card = existing.get(number) || document.createElement("article");
    card.className = "sticker-card generated-card is-complete";
    card.dataset.number = String(number);
    card.replaceChildren();

    const art = document.createElement("div");
    art.className = "art generated-art";
    const image = document.createElement("img");
    image.src = `${preview.image_url}?v=${encodeURIComponent(activeJobId || "")}`;
    image.alt = `Sticker ${number}: ${preview.scene}`;
    image.loading = "lazy";
    art.append(image);

    const info = document.createElement("div");
    info.className = "card-info generated-info";
    const title = document.createElement("b");
    title.textContent = `Sticker ${String(number).padStart(2, "0")}`;
    const scene = document.createElement("small");
    scene.className = "generated-scene";
    scene.textContent = preview.scene;
    const download = document.createElement("a");
    download.className = "sticker-download";
    download.href = preview.download_url;
    download.download = `StickerLab_Sticker_${String(number).padStart(2, "0")}.png`;
    download.textContent = "DOWNLOAD PNG ↓";
    const regenerate = document.createElement("button");
    regenerate.type = "button";
    regenerate.className = "sticker-regenerate";
    regenerate.dataset.regenerate = String(number);
    regenerate.textContent = "REGENERATE ↻";
    info.append(title, scene, download, regenerate);
    card.append(art, info);
    if (!existing.has(number)) grid.append(card);
  });
}

function setStickerTileState(number, state, detail = "") {
  const card = $(`.generated-card[data-number="${number}"]`, $("#resultsGrid"));
  if (!card || card.classList.contains("is-complete")) return;
  card.classList.toggle("is-failed", state === "failed");
  card.classList.toggle("pending-card", state === "pending");

  const art = $(".generated-art", card);
  art.className = `art generated-art ${state === "failed" ? "failed-art" : "pending-art"}`;
  art.replaceChildren();
  const label = document.createElement("small");
  label.textContent = `STICKER / ${String(number).padStart(2, "0")}`;
  const symbol = document.createElement("span");
  symbol.className = "pending-symbol";
  symbol.textContent = state === "failed" ? "!" : "✳";
  art.append(label, symbol);

  const info = $(".card-info", card);
  info.replaceChildren();
  const title = document.createElement("b");
  title.textContent = `Sticker ${String(number).padStart(2, "0")}`;
  const meta = document.createElement("small");
  meta.className = state === "failed" ? "generated-scene" : "";
  meta.textContent = detail || (state === "failed" ? "GENERATION FAILED" : "RETRYING…");
  info.append(title, meta);
}

function renderFailures(failures) {
  const container = $("#failedList");
  container.replaceChildren();
  const failedNumbers = new Set((failures || []).map(item => Number(item.number)));
  $$(".generated-card.is-failed", $("#resultsGrid")).forEach(card => {
    const number = Number(card.dataset.number);
    if (!failedNumbers.has(number)) setStickerTileState(number, "pending", "RETRYING…");
  });
  if (!failures || failures.length === 0) return;

  const heading = document.createElement("h4");
  heading.textContent = "A few stickers need another try";
  const list = document.createElement("ul");
  failures.forEach(item => {
    const line = document.createElement("li");
    line.textContent = `Sticker ${item.number}: ${item.message}`;
    list.append(line);
    setStickerTileState(Number(item.number), "failed", item.message);
  });
  container.append(heading, list);
}

function renderStatus(data) {
  const completed = Number(data.completed || 0);
  const failed = Number(data.failed || 0);
  const total = Number(data.total || 16);
  const remaining = Math.max(0, total - completed - failed);
  const progress = Math.max(0, Math.min(100, Number(data.progress || 0)));
  $("#jobStateBadge").textContent = String(data.status || "processing").replaceAll("_", " ").toUpperCase();
  $("#jobMessage").textContent = [data.message || data.current_step || "Generating sticker images…", data.provider_notice || ""].filter(Boolean).join(" ");
  $("#progressFill").style.width = `${progress}%`;
  $("#progressTrack").setAttribute("aria-valuenow", String(completed));
  $("#progressCount").textContent = `${completed} / ${total}`;
  $("#successCount").textContent = String(completed);
  $("#failedCount").textContent = String(failed);
  $("#remainingCount").textContent = String(remaining);
  renderPreviews(data.previews || []);
  renderFailures(data.failed_stickers || []);
  const retryButton = $("#retryFailedButton");
  if (retryButton) retryButton.hidden = !(failed > 0 && ["partially_completed", "failed"].includes(data.status));

  const state = data.status;
  setLoading(["queued", "planning", "processing"].includes(state));
  if (state === "completed") {
    $("#workspaceTitle").textContent = "Sixteen stickers. Ready to stick.";
  } else if (state === "partially_completed") {
    $("#workspaceTitle").textContent = "Your collection is ready — with a few gaps.";
  } else if (state === "failed") {
    $("#workspaceTitle").textContent = "This pack could not be completed.";
  } else if (state === "clarification_required") {
    $("#workspaceTitle").textContent = "One detail needs your attention.";
  }
  $("#downloadZip").hidden = completed === 0;
  if (completed > 0 && activeJobId) {
    $("#downloadZip").href = `/api/download-zip/${encodeURIComponent(activeJobId)}`;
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
  if (activeJobId === jobId) setLoading(false);
}

async function startGeneration() {
  const prompt = ideaInput.value.trim();
  if (prompt.length < 3) {
    showToast("Describe your sticker pack first.");
    ideaInput.focus();
    return;
  }
  if (prompt.length > 3000) {
    showToast("Keep your prompt under 3,000 characters.");
    return;
  }

  const button = $("#ideaBtn");
  button.disabled = true;
  button.textContent = "STARTING YOUR PACK…";
  try {
    const formData = new FormData();
    formData.append("prompt", prompt);
    const selectedMode = $("input[name='referenceMode']:checked");
    formData.append("reference_mode", selectedMode ? selectedMode.value : "none");
    const referenceFile = $("#referencePhoto").files[0];
    if (referenceFile) formData.append("reference_photo", referenceFile);
    const response = await fetch("/api/generate", { method: "POST", body: formData });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.detail || "Could not start sticker generation.");
    activeJobId = body.job_id;
    closeModals();
    showWorkspace(prompt);
    pollJob(activeJobId);
  } catch (error) {
    showToast(error.message || "Unable to connect to StickerLab. Is the FastAPI server running?");
  } finally {
    button.disabled = false;
    button.textContent = "GENERATE 16 STICKERS ↗";
  }
}

// Landing-page modal and navigation interactions.
$$("[data-open-creator]").forEach(button => button.addEventListener("click", () => openModal(creatorModal)));
$$("[data-close]").forEach(button => button.addEventListener("click", closeModals));
$$(".modal").forEach(modal => modal.addEventListener("click", event => {
  if (event.target === modal) closeModals();
}));
document.addEventListener("keydown", event => {
  if (event.key === "Escape") closeModals();
});

$("#signInBtn").addEventListener("click", () => showToast("This local StickerLab version does not require an account."));
$("#mobileMenu").addEventListener("click", () => {
  const nav = $(".desktop-nav");
  const isOpen = nav.dataset.open === "true";
  nav.dataset.open = String(!isOpen);
  nav.style.display = isOpen ? "" : "flex";
  nav.style.position = isOpen ? "" : "absolute";
  nav.style.top = "67px";
  nav.style.left = "0";
  nav.style.right = "0";
  nav.style.padding = isOpen ? "" : "16px 22px";
  nav.style.background = isOpen ? "" : "#fff";
  nav.style.flexDirection = "column";
  nav.style.boxShadow = isOpen ? "" : "0 12px 20px #0001";
});

$$(".filter").forEach(button => button.addEventListener("click", () => {
  $$(".filter").forEach(item => item.classList.toggle("active", item === button));
  const category = button.dataset.category;
  $$(".sticker-card", $("#stickerGrid")).forEach(card => {
    card.hidden = category !== "All" && card.dataset.category !== category;
  });
}));

$("#showAllBtn").addEventListener("click", () => {
  $('[data-category="All"]').click();
  showToast("Showing all designs.");
});

$$("#stickerGrid .sticker-card").forEach(card => card.addEventListener("click", () => {
  selectedDesign = card.dataset.name;
  $("#previewTitle").textContent = selectedDesign;
  const artwork = $("#previewArtwork");
  artwork.textContent = card.dataset.symbol;
  artwork.style.background = card.dataset.color;
  artwork.style.color = "#202027";
  openModal(previewModal);
}));

$("#useDesignBtn").addEventListener("click", () => {
  closeModals();
  ideaInput.value = `Create a 16-sticker pack inspired by the “${selectedDesign}” design. Keep a cohesive visual style and create 16 varied scenes.`;
  $("#promptCount").textContent = `${ideaInput.value.length} / 3000`;
  openModal(creatorModal);
});

ideaInput.addEventListener("input", () => {
  $("#promptCount").textContent = `${ideaInput.value.length} / 3000`;
});
const referenceInput = $("#referencePhoto");
referenceInput.addEventListener("change", () => {
  const file = referenceInput.files[0];
  if (!file) return;
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > 8 * 1024 * 1024) {
    referenceInput.value = "";
    showToast("Choose a JPG, PNG or WEBP image under 8 MB.");
    return;
  }
  const url = URL.createObjectURL(file);
  $("#referencePreviewImage").src = url;
  $("#referenceFileName").textContent = file.name;
  $("#referencePreview").hidden = false;
});
$("#removeReference").addEventListener("click", () => {
  referenceInput.value = "";
  $("#referencePreview").hidden = true;
  $("#referencePreviewImage").removeAttribute("src");
});

$("#outlineWidth").addEventListener("input", applyStickerOutline);
$("#outlineColor").addEventListener("change", applyStickerOutline);
function applyStickerOutline() {
  const width = Number($("#outlineWidth").value);
  const color = $("#outlineColor").value;
  $("#outlineValue").textContent = `${width} px`;
  $$(".generated-art img").forEach(img => {
    img.style.filter = width ? `drop-shadow(0 0 ${Math.max(1,width/2)}px ${color}) drop-shadow(0 0 ${width/2}px ${color})` : "none";
  });
}

$("#resultsGrid").addEventListener("click", async event => {
  const button = event.target.closest("[data-regenerate]");
  if (!button || !activeJobId) return;
  const number = Number(button.dataset.regenerate);
  button.disabled = true;
  button.textContent = "WORKING…";
  try {
    const response = await fetch(`/api/regenerate/${encodeURIComponent(activeJobId)}/${number}`, { method: "POST" });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.detail || "Could not regenerate this sticker.");
    const image = $(`.generated-card[data-number="${number}"] img`, $("#resultsGrid"));
    if (image) image.src = body.image_url;
    showToast("Sticker regenerated.");
  } catch (error) {
    showToast(error.message || "Regeneration failed.");
  } finally {
    button.disabled = false;
    button.textContent = "REGENERATE ↻";
  }
});

$("#ideaBtn").addEventListener("click", startGeneration);
ideaInput.addEventListener("keydown", event => {
  if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) startGeneration();
});
$("#retryFailedButton").addEventListener("click", async () => {
  if (!activeJobId) return;
  const button = $("#retryFailedButton");
  button.disabled = true;
  button.textContent = "RETRYING…";
  try {
    const response = await fetch(`/api/retry/${encodeURIComponent(activeJobId)}`, { method: "POST" });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.detail || "Could not retry failed stickers.");
    showToast(body.message || "Retry started.");
    pollJob(activeJobId);
  } catch (error) {
    showToast(error.message || "Retry failed.");
  } finally {
    button.disabled = false;
    button.textContent = "RETRY FAILED STICKERS ↻";
  }
});

$("#newPackButton").addEventListener("click", () => {
  activeJobId = null;
  setLoading(false);
  ideaInput.value = "";
  referenceInput.value = "";
  $("#referencePreview").hidden = true;
  $("#referencePreviewImage").removeAttribute("src");
  $("#promptCount").textContent = "0 / 3000";
  openModal(creatorModal);
});
