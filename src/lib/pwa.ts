/**
 * Service worker updates (D3): never reload on our own. When a new version is waiting,
 * `needRefresh` becomes true and the UI offers "Reload". Checks when the app opens,
 * when it comes back to the foreground, and every hour.
 */
import { useSyncExternalStore } from "react";
import { registerSW } from "virtual:pwa-register";

const HOUR = 60 * 60 * 1000;
const INSTALL_TIMEOUT = 60 * 1000;

type State = { needRefresh: boolean; offlineReady: boolean; supported: boolean };
let state: State = { needRefresh: false, offlineReady: false, supported: typeof navigator !== "undefined" && "serviceWorker" in navigator };
const listeners = new Set<() => void>();
const set = (patch: Partial<State>) => {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
};

let registration: ServiceWorkerRegistration | undefined;
let applyUpdate: ((reload?: boolean) => Promise<void>) | undefined;
/** Set only in the tab where the user pressed Reload; other tabs never reload by themselves. */
let reloadRequested = false;
/** This tab runs old code because another tab activated the new version. */
let staleCode = false;

/** Wait until a worker that is installing finishes (installed or failed). */
function settleInstall(reg: ServiceWorkerRegistration): Promise<void> {
  const sw = reg.installing;
  if (!sw) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => { clearTimeout(t); sw.removeEventListener("statechange", onChange); resolve(); };
    const onChange = () => { if (sw.state !== "installing") done(); };
    const t = setTimeout(done, INSTALL_TIMEOUT);
    sw.addEventListener("statechange", onChange);
  });
}

/** Look for a newer version; show the prompt again if one is waiting (also after "Later"). */
async function poll(reg: ServiceWorkerRegistration): Promise<"updated" | "downloading" | "latest"> {
  await reg.update();
  await settleInstall(reg);
  if (reg.waiting || staleCode) { set({ needRefresh: true }); return "updated"; }
  return reg.installing ? "downloading" : "latest";
}

export function initPwa() {
  if (!state.supported) return;
  // A controlling service worker means the app shell is cached and works offline.
  const syncOffline = () => navigator.serviceWorker.controller && !state.offlineReady && set({ offlineReady: true });
  syncOffline();
  navigator.serviceWorker.addEventListener("controllerchange", syncOffline);

  applyUpdate = registerSW({
    immediate: true,
    onNeedRefresh: () => set({ needRefresh: true }),
    onOfflineReady: () => set({ offlineReady: true }),
    // Another tab activated the new version: this tab now runs old code, so offer Reload instead of forcing it.
    onNeedReload: () => {
      if (reloadRequested) return window.location.reload();
      staleCode = true;
      set({ needRefresh: true });
    },
    onRegisteredSW: (_url, reg) => {
      registration = reg;
      if (!reg) return;
      const check = () => { if (navigator.onLine) void poll(reg).catch(() => {}); };
      setInterval(check, HOUR);
      document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && check());
    },
  });
}

export function usePwa(): State {
  return useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => state,
  );
}

/** Activate the waiting version (if any) and reload this tab. */
export async function reloadToUpdate() {
  reloadRequested = true;
  if (registration?.waiting && applyUpdate) {
    // The "controlling" event then calls onNeedReload, which reloads this tab.
    await applyUpdate(true);
    // Fallback in case the controller change never arrives.
    setTimeout(() => window.location.reload(), 3000);
  } else {
    // Already activated from another tab: just load the new version here.
    window.location.reload();
  }
}

export function dismissUpdate() {
  set({ needRefresh: false });
}

/** Ask the server for a newer version now. */
export async function checkForUpdate(): Promise<"updated" | "downloading" | "latest" | "unavailable"> {
  if (!registration) return "unavailable";
  if (registration.waiting || staleCode) { set({ needRefresh: true }); return "updated"; }
  return poll(registration);
}
