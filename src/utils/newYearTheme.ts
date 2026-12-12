import { useSyncExternalStore } from 'react';

const LOCAL_STORAGE_KEY = 'vdp_new_year_theme_v1';

let cachedEnabled: boolean | null = null;
const listeners = new Set<() => void>();

function notifyListeners(): void {
  for (const fn of listeners) {
    fn();
  }
}

function applyNewYearAttr(enabled: boolean): void {
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.dataset.vdpNewYear = enabled ? 'true' : 'false';
  }
}

function parseStoredFlag(raw: string | null): boolean | null {
  if (!raw) return null;
  const normalized = raw.trim().toLowerCase();
  if (normalized === '0' || normalized === 'false' || normalized === 'off' || normalized === 'no') {
    return false;
  }
  if (normalized === '1' || normalized === 'true' || normalized === 'on' || normalized === 'yes') {
    return true;
  }
  return null;
}

function parseUrlOverride(): boolean | null {
  if (typeof window === 'undefined') return null;
  const search = window.location?.search || '';
  if (!search) return null;
  try {
    const params = new URLSearchParams(search);
    if (!params.has('new_year')) return null;
    return parseStoredFlag(params.get('new_year'));
  } catch {
    return null;
  }
}

/**
 * Initializes the New Year festive theme state (enabled by default).
 */
export function initNewYearTheme(): boolean {
  let enabled = true;
  const urlOverride = parseUrlOverride();

  if (urlOverride !== null) {
    enabled = urlOverride;
    try {
      globalThis.localStorage?.setItem(LOCAL_STORAGE_KEY, enabled ? 'true' : 'false');
    } catch {
      // Ignore storage errors
    }
  } else {
    try {
      const saved = parseStoredFlag(globalThis.localStorage?.getItem(LOCAL_STORAGE_KEY) ?? null);
      if (saved !== null) {
        enabled = saved;
      }
    } catch {
      enabled = true;
    }
  }

  cachedEnabled = enabled;
  applyNewYearAttr(enabled);
  return enabled;
}

/**
 * Returns whether the New Year festive theme is currently enabled.
 */
export function isNewYearThemeEnabled(): boolean {
  if (cachedEnabled === null) {
    initNewYearTheme();
  }
  return cachedEnabled ?? true;
}

/**
 * Persists and applies the New Year festive theme flag.
 */
export function setNewYearThemeEnabled(enabled: boolean): void {
  const prev = cachedEnabled;
  cachedEnabled = enabled;
  try {
    globalThis.localStorage?.setItem(LOCAL_STORAGE_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage errors
  }
  applyNewYearAttr(enabled);
  if (prev !== enabled) {
    notifyListeners();
  }
}

/**
 * Toggles the New Year festive theme flag and returns the new state.
 */
export function toggleNewYearTheme(): boolean {
  const next = !isNewYearThemeEnabled();
  setNewYearThemeEnabled(next);
  return next;
}

/**
 * Subscribes to changes in the New Year festive theme state.
 */
export function subscribeNewYearTheme(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * React hook returning whether the New Year festive theme is enabled.
 */
export function useNewYearTheme(): boolean {
  return useSyncExternalStore(subscribeNewYearTheme, isNewYearThemeEnabled, () => true);
}

/**
 * Resets internal cached state for deterministic unit tests.
 */
export function resetNewYearThemeCacheForTests(): void {
  cachedEnabled = null;
}
