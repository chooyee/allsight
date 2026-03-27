import { renderNav } from "./components/nav.js";
import { closeDrawer } from "./components/drawer.js";

// ── State ──
export const state = {
  currentView: null,
  selectedEntity: null,
  cache: new Map(),
};

// ── Event Bus ──
const listeners = {};
export function on(event, fn) {
  (listeners[event] ||= []).push(fn);
}
export function emit(event, data) {
  (listeners[event] || []).forEach((fn) => fn(data));
}

// ── API Helpers ──
const CACHE_TTL = 30_000;

export async function requestJson(url, options) {
  const cacheKey = options ? null : url;
  if (cacheKey && state.cache.has(cacheKey)) {
    const cached = state.cache.get(cacheKey);
    if (Date.now() - cached.time < CACHE_TTL) return cached.data;
  }

  const response = await fetch(url, options);
  const contentType = response.headers.get("content-type") || "";
  const data = contentType.includes("application/json") ? await response.json() : { error: await response.text() };
  if (!response.ok) throw new Error(data.error || "Request failed");

  if (cacheKey) state.cache.set(cacheKey, { data, time: Date.now() });
  return data;
}

export function invalidateCache(prefix) {
  for (const key of state.cache.keys()) {
    if (key.startsWith(prefix)) state.cache.delete(key);
  }
}

// ── Formatting ──
export function formatNumber(value) {
  return Number(value || 0).toLocaleString();
}

export function formatExposure(value) {
  const amount = Number(value || 0);
  if (amount >= 1e9) return `RM${(amount / 1e9).toFixed(2)}B`;
  if (amount >= 1e6) return `RM${(amount / 1e6).toFixed(0)}M`;
  return `RM${formatNumber(amount)}`;
}

// ── UI Helpers ──
export const cardClass = "rounded-[1.35rem] border border-line bg-dusk/80 p-4 shadow-sm";

export function showLoading(container) {
  container.innerHTML = `
    <div class="grid gap-4 p-8">
      <div class="skeleton h-8 w-48"></div>
      <div class="skeleton h-4 w-full"></div>
      <div class="skeleton h-4 w-3/4"></div>
      <div class="grid gap-3 grid-cols-3 mt-4">
        <div class="skeleton h-24"></div>
        <div class="skeleton h-24"></div>
        <div class="skeleton h-24"></div>
      </div>
    </div>
  `;
}

export function showError(container, message, retryFn) {
  container.innerHTML = `
    <div class="flex flex-col items-center justify-center gap-4 py-16 text-center">
      <svg class="h-12 w-12 text-flare/60" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"/></svg>
      <p class="text-sm text-mist/70">${message}</p>
      ${retryFn ? `<button class="cortex-action px-5 py-2 font-mono text-[11px] uppercase tracking-[0.2em] text-cyan" id="retryBtn">Retry</button>` : ""}
    </div>
  `;
  if (retryFn) {
    container.querySelector("#retryBtn")?.addEventListener("click", retryFn);
  }
}

export function showEmpty(container, message) {
  container.innerHTML = `
    <div class="flex flex-col items-center justify-center gap-3 py-16 text-center">
      <svg class="h-10 w-10 text-mist/30" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M20 13V6a2 2 0 00-2-2H6a2 2 0 00-2 2v7m16 0v5a2 2 0 01-2 2H6a2 2 0 01-2-2v-5m16 0h-2.586a1 1 0 00-.707.293l-2.414 2.414a1 1 0 01-.707.293h-3.172a1 1 0 01-.707-.293l-2.414-2.414A1 1 0 006.586 13H4"/></svg>
      <p class="text-sm text-mist/50">${message}</p>
    </div>
  `;
}

// ── Router ──
const viewContainer = document.getElementById("viewContainer");
const navRail = document.getElementById("navRail");

const routes = {
  "#/entities": () => import("./views/entities.js"),
  "#/timeline": () => import("./views/timeline.js"),
  "#/risk": () => import("./views/risk.js"),
  "#/macro": () => import("./views/macro.js"),
  "#/graph": () => import("./views/graph.js"),
  "#/ops": () => import("./views/ops.js"),
};

let currentModule = null;

async function navigate(hash) {
  if (!hash || !routes[hash]) hash = "#/entities";

  renderNav(navRail, hash);
  closeDrawer();

  if (currentModule?.unmount) currentModule.unmount();

  showLoading(viewContainer);

  try {
    const mod = await routes[hash]();
    currentModule = mod;
    state.currentView = hash;
    viewContainer.innerHTML = "";
    mod.mount(viewContainer);
  } catch (error) {
    console.error("[router] Failed to load view:", error);
    showError(viewContainer, `Failed to load view: ${error.message}`, () => navigate(hash));
  }
}

window.addEventListener("hashchange", () => navigate(location.hash));

// Navigation helper for cross-view links
on("navigate", ({ hash, entity }) => {
  if (entity) state.selectedEntity = entity;
  location.hash = hash;
});

// Initial load
if (!location.hash) location.hash = "#/entities";
navigate(location.hash);
