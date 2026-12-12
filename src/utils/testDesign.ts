import { useSyncExternalStore } from 'react';

export type SiteDesignMode = 'v1' | 'v2' | 'liquid-glass' | 'jutsu';
export type PreferredSiteDesignMode = 'v2' | 'liquid-glass' | 'jutsu';
export type JutsuColorMode = 'dark' | 'light';

const LOCAL_STORAGE_KEY = 'vdp_site_design_v1';
const PREFERRED_DESIGN_KEY = 'vdp_preferred_design_v1';
const SESSION_KEY = 'vdp_test_design_v1';
const JUTSU_COLOR_KEY = 'vdp_jutsu_color_v1';
const BETA_PLAYER_DOWNLOAD_KEY = 'vdp_beta_player_download_v1';

let cachedMode: SiteDesignMode | null = null;
let cachedPreferredMode: PreferredSiteDesignMode | null = null;
let cachedJutsuColor: JutsuColorMode | null = null;
let cachedBetaDownload: boolean | null = null;
const listeners = new Set<() => void>();

function normalizePreferredMode(raw: string | null): PreferredSiteDesignMode | null {
  const normalized = normalizeStoredMode(raw);
  if (normalized === 'v2' || normalized === 'liquid-glass' || normalized === 'jutsu') {
    return normalized;
  }
  return null;
}

function loadPreferredMode(): PreferredSiteDesignMode {
  if (cachedPreferredMode) return cachedPreferredMode;
  let pref: PreferredSiteDesignMode = 'v2';
  if (typeof window !== 'undefined') {
    try {
      const savedPref = normalizePreferredMode(window.localStorage.getItem(PREFERRED_DESIGN_KEY));
      if (savedPref) {
        pref = savedPref;
      } else {
        const savedCurrent = normalizePreferredMode(window.localStorage.getItem(LOCAL_STORAGE_KEY));
        if (savedCurrent) pref = savedCurrent;
      }
    } catch {
      // Ignore storage errors
    }
  }
  cachedPreferredMode = pref;
  return pref;
}

function notifyListeners(): void {
  for (const fn of listeners) {
    fn();
  }
}

function normalizeStoredMode(raw: string | null): SiteDesignMode | null {
  if (!raw) return null;
  const v = raw.trim().toLowerCase();
  if (v === 'v1' || v === 'classic') return 'v1';
  if (v === 'v2') return 'v2';
  if (v === 'liquid-glass' || v === 'liquid_glass') return 'liquid-glass';
  if (v === 'jutsu' || v === 'jut.su' || v === 'jut-su') return 'jutsu';
  return null;
}

function loadJutsuColorMode(): JutsuColorMode {
  if (cachedJutsuColor) return cachedJutsuColor;
  let color: JutsuColorMode = 'dark';
  if (typeof window !== 'undefined') {
    try {
      const saved = window.localStorage.getItem(JUTSU_COLOR_KEY);
      if (saved === 'light' || saved === 'dark') {
        color = saved;
      }
    } catch {
      // Ignore storage errors
    }
  }
  cachedJutsuColor = color;
  return color;
}

function applyThemeAttr(mode: SiteDesignMode): void {
  if (typeof document !== 'undefined') {
    if (mode === 'v1') {
      delete document.documentElement.dataset.vdpTheme;
      delete document.documentElement.dataset.vdpVariant;
      delete document.documentElement.dataset.jutsuColor;
    } else if (mode === 'jutsu') {
      document.documentElement.dataset.vdpTheme = 'jutsu';
      document.documentElement.dataset.vdpVariant = 'jutsu';
      document.documentElement.dataset.jutsuColor = loadJutsuColorMode();
    } else {
      document.documentElement.dataset.vdpTheme = 'test-design';
      document.documentElement.dataset.vdpVariant = mode;
      delete document.documentElement.dataset.jutsuColor;
    }
  }
}

function parseUrlFlag(): SiteDesignMode | null {
  if (typeof window === 'undefined') return null;
  const search = window.location.search || '';
  if (!search) return null;

  const params = new URLSearchParams(search);

  if (params.has('test_design')) {
    const val = (params.get('test_design') || '').trim().toLowerCase();
    if (val === '0' || val === 'false' || val === 'off' || val === 'v1') {
      return 'v1';
    }
    if (val === 'v2') {
      return 'v2';
    }
    if (val === 'jutsu' || val === 'jut.su' || val === 'jut-su') {
      return 'jutsu';
    }
    return 'liquid-glass';
  }

  if (params.has('design')) {
    const normalized = normalizeStoredMode(params.get('design'));
    if (normalized) return normalized;
  }

  const emptyKeyVal = (params.get('') || '').trim().toLowerCase();
  if (emptyKeyVal === 'test_design' || emptyKeyVal === 'test-design') {
    return 'liquid-glass';
  }
  if (emptyKeyVal === 'v2') {
    return 'v2';
  }
  if (emptyKeyVal === 'jutsu' || emptyKeyVal === 'jut.su') {
    return 'jutsu';
  }

  if (/(?:^|[?&])=?test[_-]design(?:=1|=true|=on|&|$)/i.test(search)) {
    return 'liquid-glass';
  }

  return null;
}

export function initTestDesignFlag(): boolean {
  if (typeof window === 'undefined') {
    cachedMode = 'v2';
    return true;
  }

  const urlMode = parseUrlFlag();
  let mode: SiteDesignMode = 'v2';

  if (urlMode !== null) {
    mode = urlMode;
    try {
      if (mode === 'v1') {
        window.sessionStorage.removeItem(SESSION_KEY);
        window.localStorage.setItem(LOCAL_STORAGE_KEY, 'v1');
      } else {
        window.sessionStorage.setItem(SESSION_KEY, mode);
      }
    } catch {
      // Ignore storage errors
    }
  } else {
    try {
      const savedLocal = normalizeStoredMode(window.localStorage.getItem(LOCAL_STORAGE_KEY));
      if (savedLocal) {
        mode = savedLocal;
      } else {
        const savedSession = window.sessionStorage.getItem(SESSION_KEY);
        if (savedSession === '1' || savedSession === 'liquid-glass') {
          mode = 'liquid-glass';
        } else if (savedSession === 'v2') {
          mode = 'v2';
        } else if (savedSession === 'jutsu') {
          mode = 'jutsu';
        }
      }
    } catch {
      mode = 'v2';
    }
  }

  cachedMode = mode;
  applyThemeAttr(mode);
  return mode === 'v2' || mode === 'liquid-glass';
}

export function getSiteDesign(): SiteDesignMode {
  if (cachedMode === null) {
    initTestDesignFlag();
  }
  return cachedMode ?? 'v2';
}

export function isTestDesignEnabled(): boolean {
  const mode = getSiteDesign();
  return mode === 'v2' || mode === 'liquid-glass';
}

export function isLiquidGlassEnabled(): boolean {
  return getSiteDesign() === 'liquid-glass';
}

export function isJutsuDesignEnabled(): boolean {
  return getSiteDesign() === 'jutsu';
}

export function getJutsuColorMode(): JutsuColorMode {
  return loadJutsuColorMode();
}

export function setJutsuColorMode(color: JutsuColorMode): void {
  cachedJutsuColor = color;
  try {
    window.localStorage.setItem(JUTSU_COLOR_KEY, color);
  } catch {
    // Ignore storage errors
  }
  if (typeof document !== 'undefined' && getSiteDesign() === 'jutsu') {
    document.documentElement.dataset.jutsuColor = color;
  }
  notifyListeners();
}

export function toggleJutsuColorMode(): void {
  setJutsuColorMode(getJutsuColorMode() === 'dark' ? 'light' : 'dark');
}

export function setSiteDesign(mode: SiteDesignMode): void {
  cachedMode = mode;
  if (mode !== 'v1') {
    cachedPreferredMode = mode;
  }
  try {
    window.localStorage.setItem(LOCAL_STORAGE_KEY, mode);
    if (mode !== 'v1') {
      window.localStorage.setItem(PREFERRED_DESIGN_KEY, mode);
    }
    if (mode === 'v1') {
      window.sessionStorage.removeItem(SESSION_KEY);
    } else {
      window.sessionStorage.setItem(SESSION_KEY, mode);
    }
  } catch {
    // Ignore storage errors
  }
  applyThemeAttr(mode);
  notifyListeners();
}

export function getPreferredSiteDesign(): PreferredSiteDesignMode {
  return loadPreferredMode();
}

export function setLegacyV1Enabled(enabled: boolean): void {
  if (enabled) {
    // Preserve current non-v1 design as preferred before switching to V1
    const current = getSiteDesign();
    if (current !== 'v1') {
      cachedPreferredMode = current;
      try {
        window.localStorage.setItem(PREFERRED_DESIGN_KEY, current);
      } catch {
        // Ignore
      }
    }
    setSiteDesign('v1');
  } else {
    setSiteDesign(getPreferredSiteDesign());
  }
}

export function usePreferredSiteDesign(): PreferredSiteDesignMode {
  return useSyncExternalStore(
    subscribeTestDesign,
    getPreferredSiteDesign,
    () => 'v2'
  );
}

export function subscribeTestDesign(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useSiteDesign(): SiteDesignMode {
  return useSyncExternalStore(
    subscribeTestDesign,
    getSiteDesign,
    () => 'v2'
  );
}

export function useTestDesign(): boolean {
  const mode = useSiteDesign();
  return mode === 'v2' || mode === 'liquid-glass';
}

export function useLiquidGlass(): boolean {
  return useSiteDesign() === 'liquid-glass';
}

export function useJutsuDesign(): boolean {
  return useSiteDesign() === 'jutsu';
}

export function useJutsuColorMode(): JutsuColorMode {
  return useSyncExternalStore(
    subscribeTestDesign,
    getJutsuColorMode,
    () => 'dark'
  );
}

export function getBetaDownloadButtonEnabled(): boolean {
  if (cachedBetaDownload !== null) return cachedBetaDownload;
  let enabled = false;
  if (typeof window !== 'undefined') {
    try {
      enabled = window.localStorage.getItem(BETA_PLAYER_DOWNLOAD_KEY) === 'true';
    } catch {
      enabled = false;
    }
  }
  cachedBetaDownload = enabled;
  return enabled;
}

export function setBetaDownloadButtonEnabled(enabled: boolean): void {
  cachedBetaDownload = enabled;
  try {
    window.localStorage.setItem(BETA_PLAYER_DOWNLOAD_KEY, String(enabled));
  } catch {
    // Ignore storage errors
  }
  notifyListeners();
}

export function useBetaDownloadButton(): boolean {
  return useSyncExternalStore(
    subscribeTestDesign,
    getBetaDownloadButtonEnabled,
    () => false
  );
}
