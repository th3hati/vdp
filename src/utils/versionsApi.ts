export type SiteVersionChangeType = 'added' | 'improved' | 'fixed' | 'other';

export interface SiteVersionChange {
  type: SiteVersionChangeType;
  text: string;
}

export interface SiteVersionEntry {
  id: string;
  version: string;
  title: string;
  summary: string;
  releaseDate: string;
  changes: SiteVersionChange[];
  isCurrent: boolean;
  createdAt: number;
  updatedAt: number;
  authorEmail?: string;
}

export interface SiteVersionsState {
  currentVersion: SiteVersionEntry | null;
  versions: SiteVersionEntry[];
}

const STORAGE_KEY = 'vdp_site_versions_cache_v1';
const SEEN_VERSION_STORAGE_KEY = 'vdp_seen_site_version_v1';

export function getVersionNotificationKey(
  entry: Pick<SiteVersionEntry, 'id' | 'version'> | null | undefined
): string | null {
  if (!entry) return null;
  const id = typeof entry.id === 'string' ? entry.id.trim() : '';
  const version = typeof entry.version === 'string' ? entry.version.trim() : '';
  if (!id && !version) return null;
  return id && version ? `${id}:${version}` : id || version;
}

export function getSeenSiteVersionKey(): string | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(SEEN_VERSION_STORAGE_KEY);
    return raw && raw.trim() ? raw.trim() : null;
  } catch {
    return null;
  }
}

export function hasSeenSiteVersion(
  entry: Pick<SiteVersionEntry, 'id' | 'version'> | null | undefined
): boolean {
  const key = getVersionNotificationKey(entry);
  if (!key) return true;
  return getSeenSiteVersionKey() === key;
}

export function markSiteVersionSeen(
  entry: Pick<SiteVersionEntry, 'id' | 'version'> | null | undefined
): string | null {
  const key = getVersionNotificationKey(entry);
  if (!key) return null;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(SEEN_VERSION_STORAGE_KEY, key);
    }
  } catch {}
  return key;
}

type Listener = (state: SiteVersionsState) => void;
const listeners = new Set<Listener>();

function getApiBase(): string {
  return (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');
}

export function getCachedSiteVersionsState(): SiteVersionsState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { currentVersion: null, versions: [] };
    const parsed = JSON.parse(raw);
    const versions = Array.isArray(parsed?.versions) ? (parsed.versions as SiteVersionEntry[]) : [];
    const currentVersion =
      parsed?.currentVersion && typeof parsed.currentVersion.version === 'string'
        ? (parsed.currentVersion as SiteVersionEntry)
        : versions.find((v) => v.isCurrent) || versions[0] || null;
    return { currentVersion, versions };
  } catch {
    return { currentVersion: null, versions: [] };
  }
}

export function notifySiteVersionsChanged(next: SiteVersionsState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {}
  for (const fn of listeners) {
    try {
      fn(next);
    } catch {}
  }
}

export function subscribeSiteVersionsChange(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export async function fetchSiteVersions(): Promise<SiteVersionsState> {
  const res = await fetch(`${getApiBase()}/api/versions`, {
    headers: { Accept: 'application/json' },
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.ok) {
    throw new Error(data?.error || `HTTP ${res.status}`);
  }
  const versions: SiteVersionEntry[] = Array.isArray(data.versions) ? data.versions : [];
  const currentVersion: SiteVersionEntry | null =
    data.currentVersion || versions.find((v) => v.isCurrent) || versions[0] || null;
  const state: SiteVersionsState = { currentVersion, versions };
  notifySiteVersionsChanged(state);
  return state;
}

export function suggestNextVersionTag(currentTag?: string | null): string {
  if (!currentTag) return 'v1.0.0';
  const trimmed = currentTag.trim();
  const m = trimmed.match(/^(v?)(\d+)\.(\d+)(?:\.(\d+))?(.*)$/i);
  if (!m) return trimmed;
  const prefix = m[1] || '';
  const major = Number(m[2]);
  const minor = Number(m[3]);
  const hasPatch = m[4] !== undefined;
  const patch = hasPatch ? Number(m[4]) : 0;
  const suffix = m[5] || '';
  if (hasPatch) {
    return `${prefix}${major}.${minor}.${patch + 1}${suffix}`;
  }
  return `${prefix}${major}.${minor + 1}${suffix}`;
}
