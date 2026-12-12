import type { User } from 'firebase/auth';
import { doc, getDoc, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase';

export interface PinnedCatalogItem {
  id: number;
  media_type: 'movie' | 'tv';
  title: string;
  poster_path?: string;
}

export interface GlobalAppConfig {
  maintenanceMode: boolean;
  maintenanceBanner: string;
  disableIntroDb: boolean;
  disableAnimeSkip: boolean;
  blockedInfoHashes: string[];
  hiddenTmdbIds: number[];
  pinnedCatalogItems: PinnedCatalogItem[];
  updatedAt: number;
  updatedBy?: string;
}

export const DEFAULT_GLOBAL_APP_CONFIG: GlobalAppConfig = {
  maintenanceMode: false,
  maintenanceBanner: '',
  disableIntroDb: false,
  disableAnimeSkip: false,
  blockedInfoHashes: [],
  hiddenTmdbIds: [],
  pinnedCatalogItems: [],
  updatedAt: 0,
};

let currentPublicConfig: GlobalAppConfig = { ...DEFAULT_GLOBAL_APP_CONFIG };

export function getCachedGlobalAppConfig(): GlobalAppConfig {
  return currentPublicConfig;
}

function normalizeConfig(raw: any): GlobalAppConfig {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_GLOBAL_APP_CONFIG };
  return {
    maintenanceMode: Boolean(raw.maintenanceMode),
    maintenanceBanner: typeof raw.maintenanceBanner === 'string' ? raw.maintenanceBanner : '',
    disableIntroDb: Boolean(raw.disableIntroDb),
    disableAnimeSkip: Boolean(raw.disableAnimeSkip),
    blockedInfoHashes: Array.isArray(raw.blockedInfoHashes)
      ? raw.blockedInfoHashes.map((h: unknown) => String(h).trim().toLowerCase()).filter(Boolean)
      : [],
    hiddenTmdbIds: Array.isArray(raw.hiddenTmdbIds)
      ? raw.hiddenTmdbIds.map((id: unknown) => Number(id)).filter((id: number) => Number.isFinite(id) && id > 0)
      : [],
    pinnedCatalogItems: Array.isArray(raw.pinnedCatalogItems) ? raw.pinnedCatalogItems : [],
    updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : 0,
    updatedBy: typeof raw.updatedBy === 'string' ? raw.updatedBy : undefined,
  };
}

export function subscribeGlobalAppConfig(onChange: (cfg: GlobalAppConfig) => void): () => void {
  let active = true;

  // Fallback fetch from vdp-api in case Firestore doc hasn't been created yet
  const apiBase = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');
  fetch(`${apiBase}/api/config/public`)
    .then((r) => (r.ok ? r.json() : null))
    .then((data) => {
      if (!active || !data?.config) return;
      currentPublicConfig = normalizeConfig({ ...currentPublicConfig, ...data.config });
      onChange(currentPublicConfig);
    })
    .catch(() => {});

  const ref = doc(db, 'appConfig', 'global');
  const unsub = onSnapshot(
    ref,
    (snap) => {
      if (!active) return;
      if (snap.exists()) {
        currentPublicConfig = normalizeConfig(snap.data());
        onChange(currentPublicConfig);
      }
    },
    () => {
      // Ignore snapshot errors silently
    }
  );

  return () => {
    active = false;
    unsub();
  };
}

export interface BanRecord {
  uid: string;
  reason: string;
  bannedAt: number;
  bannedBy: string;
}

export async function checkIsUserBanned(uid: string): Promise<BanRecord | null> {
  if (!uid) return null;
  try {
    const snap = await getDoc(doc(db, 'bannedUsers', uid));
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      uid: String(data.uid || uid),
      reason: typeof data.reason === 'string' ? data.reason : 'Нарушение правил сервиса',
      bannedAt: typeof data.bannedAt === 'number' ? data.bannedAt : 0,
      bannedBy: typeof data.bannedBy === 'string' ? data.bannedBy : '',
    };
  } catch {
    return null;
  }
}

const adminCheckCache = new Map<string, { ts: number; promise: Promise<boolean> }>();
const ADMIN_CHECK_TTL_MS = 60_000;

export async function checkIsCurrentUserAdmin(user: User | null): Promise<boolean> {
  if (!user) return false;
  const cached = adminCheckCache.get(user.uid);
  if (cached && Date.now() - cached.ts < ADMIN_CHECK_TTL_MS) {
    return cached.promise;
  }
  const promise = (async () => {
    try {
      const tokenResult = await user.getIdTokenResult();
      if (tokenResult?.claims?.admin === true) {
        return true;
      }
      const apiBase = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');
      const res = await fetch(`${apiBase}/api/admin/me`, {
        headers: {
          Authorization: `Bearer ${tokenResult.token}`,
        },
      });
      if (res.ok) {
        const data = await res.json().catch(() => null);
        return Boolean(data?.ok);
      }
    } catch {}
    return false;
  })();
  adminCheckCache.set(user.uid, { ts: Date.now(), promise });
  return promise;
}

const PRIVACY_BYPASS_KEY = 'vdp_admin_privacy_bypass_v1';

export function getAdminPrivacyBypass(): boolean {
  try {
    return localStorage.getItem(PRIVACY_BYPASS_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setAdminPrivacyBypass(enabled: boolean): void {
  try {
    localStorage.setItem(PRIVACY_BYPASS_KEY, enabled ? 'true' : 'false');
    window.dispatchEvent(new CustomEvent('vdp:admin-privacy-bypass', { detail: enabled }));
  } catch {}
}

export function subscribeAdminPrivacyBypass(cb: (enabled: boolean) => void): () => void {
  const handler = (e: Event) => {
    const custom = e as CustomEvent<boolean>;
    cb(Boolean(custom.detail));
  };
  window.addEventListener('vdp:admin-privacy-bypass', handler);
  return () => window.removeEventListener('vdp:admin-privacy-bypass', handler);
}
