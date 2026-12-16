"use strict";

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
let toastTimer;

// Remove keys saved by the retired browser-key option.
try {
  localStorage.removeItem("stickerlab_fal_key");
} catch {
  // Browser storage can be unavailable in private or restricted contexts.
}

function showToast(message) {
  const toast = $("#toast");
  if (!toast) return;
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 3200);
}

function closeSidebar() {
  document.body.classList.remove("sidebar-open");
}

$("#menuButton")?.addEventListener("click", () => document.body.classList.add("sidebar-open"));
$("#sidebarScrim")?.addEventListener("click", closeSidebar);

document.addEventListener("click", event => {
  const option = event.target.closest("[data-soon]");
  if (!option) return;
  event.preventDefault();
  showToast(option.dataset.soon || "This option is not available in this demo yet.");
  closeSidebar();
});

$("#searchForm")?.addEventListener("submit", event => {
  event.preventDefault();
  showToast("Search is not available in this demo yet.");
});

document.addEventListener("keydown", event => {
  if (event.key === "Escape") closeSidebar();
});
