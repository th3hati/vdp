import type { User } from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db } from '../firebase';
import type { BanRecord, GlobalAppConfig } from './appConfig';
import {
  type SiteVersionChange,
  type SiteVersionEntry,
  notifySiteVersionsChanged,
} from './versionsApi';

function getApiBase(): string {
  return (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');
}

async function adminFetch<T = any>(user: User, path: string, options: RequestInit = {}): Promise<T> {
  const token = await user.getIdToken();
  const res = await fetch(`${getApiBase()}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...(options.headers || {}),
    },
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.ok) {
    throw new Error(data?.error || `HTTP ${res.status}`);
  }
  return data as T;
}

// ─── 1. Infrastructure, Streams, Cache, TorBox ───
export interface ActiveStreamItem {
  id: string;
  type: 'direct' | 'remux' | 'transcode' | 'hls';
  title: string;
  fileName: string;
  infoHash: string;
  pid: number | null;
  clientIp: string;
  startedAt: number;
  durationSec: number;
  status: string;
}

export interface SystemMetricsResponse {
  ok: true;
  system: {
    hostname: string;
    platform: string;
    arch: string;
    nodeVersion: string;
    uptimeSec: number;
    osUptimeSec: number;
    cpuCount: number;
    loadAvg: [number, number, number];
    memory: {
      totalBytes: number;
      usedBytes: number;
      freeBytes: number;
      swapTotalBytes: number;
      swapUsedBytes: number;
    };
    processMemory: {
      rss: number;
      heapTotal: number;
      heapUsed: number;
    };
    disk: {
      totalBytes: number;
      freeBytes: number;
      usedBytes: number;
    } | null;
  };
  streams: ActiveStreamItem[];
  cache: {
    images: { files: number; totalBytes: number };
    introdb: { entries: number; maxEntries: number };
    tmdb?: { entries: number; maxEntries: number };
    probe: { entries: number };
  };
}

export function fetchAdminSystem(user: User) {
  return adminFetch<SystemMetricsResponse>(user, '/api/admin/system');
}

export function killAdminStream(user: User, id: string) {
  return adminFetch<{ ok: true; killed: boolean }>(user, '/api/admin/streams/kill', {
    method: 'POST',
    body: JSON.stringify({ id }),
  });
}

export function clearAdminCache(user: User, target: 'images' | 'introdb' | 'tmdb' | 'probe' | 'all') {
  return adminFetch<{ ok: true; result: Record<string, unknown> }>(user, '/api/admin/cache/clear', {
    method: 'POST',
    body: JSON.stringify({ target }),
  });
}

export interface TorboxAdminResponse {
  ok: true;
  configured: boolean;
  user: {
    email: string;
    plan: number | null;
    isSubscribed: boolean;
    premiumExpiresAt: string | null;
    totalDownloaded: number;
  } | null;
  torrents: Array<{
    id: number;
    name: string;
    hash: string;
    size: number;
    progress: number;
    downloadState: string;
    cached: boolean;
    active: boolean;
    createdAt: string | null;
    updatedAt: string | null;
    filesCount: number;
  }>;
}

export function fetchAdminTorbox(user: User) {
  return adminFetch<TorboxAdminResponse>(user, '/api/admin/torbox');
}

export function deleteAdminTorboxTorrents(user: User, torrentIds: number[]) {
  return adminFetch<{ ok: true; deleted: number[]; failed: Array<{ id: number; error: string }> }>(
    user,
    '/api/admin/torbox/delete',
    {
      method: 'POST',
      body: JSON.stringify({ torrentIds }),
    }
  );
}

// ─── 2. Bug Reports & Backend Error Logs ───
export type BugReportStatus = 'new' | 'in_progress' | 'resolved' | 'ignored';

export interface BugReportItem {
  id: string;
  status: BugReportStatus;
  adminNote: string;
  createdAt: number;
  updatedAt: number;
  category: string;
  message: string;
  contact: string;
  userEmail: string;
  pageUrl: string;
  attachments?: string[];
  meta: Record<string, unknown>;
  telegramSent: boolean;
}

export async function fetchAdminBugAttachmentObjectUrl(
  user: User,
  fileName: string
): Promise<string> {
  const token = await user.getIdToken();
  const res = await fetch(
    `${getApiBase()}/api/admin/bug-reports/attachment?file=${encodeURIComponent(fileName)}`,
    {
      headers: { Authorization: `Bearer ${token}` },
    }
  );
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}

export interface BugReportCounts {
  total: number;
  new: number;
  in_progress: number;
  resolved: number;
  ignored: number;
}

export function fetchAdminBugReports(user: User, status = 'all') {
  return adminFetch<{ ok: true; reports: BugReportItem[]; counts?: BugReportCounts }>(
    user,
    `/api/admin/bug-reports?status=${encodeURIComponent(status)}`
  );
}

export function updateAdminBugReport(
  user: User,
  id: string,
  patch: { status?: BugReportStatus; adminNote?: string }
) {
  return adminFetch<{ ok: true; report: BugReportItem }>(user, '/api/admin/bug-reports', {
    method: 'PATCH',
    body: JSON.stringify({ id, ...patch }),
  });
}

export function deleteAdminBugReport(user: User, id: string) {
  return adminFetch<{ ok: true; deleted: boolean }>(
    user,
    `/api/admin/bug-reports?id=${encodeURIComponent(id)}`,
    { method: 'DELETE' }
  );
}

export interface ServerErrorLogItem {
  id: string;
  ts: number;
  source: string;
  level: 'error' | 'warn';
  message: string;
  details: string;
}

export function fetchAdminErrors(user: User, source = '', level = '') {
  const qs = new URLSearchParams();
  if (source) qs.set('source', source);
  if (level) qs.set('level', level);
  return adminFetch<{ ok: true; errors: ServerErrorLogItem[] }>(
    user,
    `/api/admin/errors?${qs.toString()}`
  );
}

export function clearAdminErrors(user: User) {
  return adminFetch<{ ok: true }>(user, '/api/admin/errors/clear', { method: 'POST' });
}

// ─── 3. Runtime Config & Feature Flags ───
export interface ServerRuntimeConfig {
  maintenanceMode: boolean;
  maintenanceBanner: string;
  maxTranscodeStreams: number;
  directRedirect: boolean;
  disableIntroDb: boolean;
  disableAnimeSkip: boolean;
  blockedInfoHashes: string[];
  updatedAt: number;
  updatedBy: string;
}

export function fetchAdminRuntimeConfig(user: User) {
  return adminFetch<{ ok: true; config: ServerRuntimeConfig }>(user, '/api/admin/config');
}

export async function saveUnifiedAppConfig(
  user: User,
  serverConfig: Partial<ServerRuntimeConfig>,
  firestoreConfig: GlobalAppConfig
) {
  const serverRes = await adminFetch<{ ok: true; config: ServerRuntimeConfig }>(
    user,
    '/api/admin/config',
    {
      method: 'PUT',
      body: JSON.stringify(serverConfig),
    }
  );

  // Best-effort save to Firestore appConfig/global (requires admin: true custom claim)
  let firestoreSaved = false;
  try {
    await setDoc(doc(db, 'appConfig', 'global'), {
      ...firestoreConfig,
      updatedAt: Date.now(),
      updatedBy: user.email || user.uid,
    });
    firestoreSaved = true;
  } catch {
    firestoreSaved = false;
  }

  return { serverConfig: serverRes.config, firestoreSaved };
}

// ─── 4. Audit Logs ───
export interface AuditLogItem {
  id: string;
  createdAt: number;
  actorUid: string;
  actorEmail: string;
  action: string;
  target: string;
  details: string;
}

export function fetchServerAuditLogs(user: User) {
  return adminFetch<{ ok: true; logs: AuditLogItem[] }>(user, '/api/admin/audit?limit=150');
}

export async function writeFirestoreAuditLog(
  user: User,
  action: string,
  target: string,
  details = ''
) {
  try {
    await addDoc(collection(db, 'adminAuditLogs'), {
      actorUid: user.uid,
      actorEmail: user.email || '',
      action: action.slice(0, 80),
      target: target.slice(0, 200),
      details: details.slice(0, 1000),
      createdAt: Date.now(),
    });
  } catch {
    // Non-fatal if user only has env-based admin fallback without Firestore custom claim
  }
}

export async function fetchFirestoreAuditLogs(): Promise<AuditLogItem[]> {
  try {
    const q = query(collection(db, 'adminAuditLogs'), orderBy('createdAt', 'desc'), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        createdAt: Number(data.createdAt || 0),
        actorUid: String(data.actorUid || ''),
        actorEmail: String(data.actorEmail || ''),
        action: String(data.action || ''),
        target: String(data.target || ''),
        details: String(data.details || ''),
      };
    });
  } catch {
    return [];
  }
}

// ─── 5. Users & Moderation (Firestore) ───
export interface AdminUserProfileItem {
  uid: string;
  username: string | null;
  displayName: string;
  bio: string;
  photoURL: string;
  bannerURL: string;
  createdAt: number;
  updatedAt: number;
  privacy?: {
    showHistory?: boolean;
    showRatings?: boolean;
    showFriends?: boolean;
  };
  stats?: {
    watchedCount?: number;
    totalMinutes?: number;
    favoritesCount?: number;
  };
}

export async function fetchAdminUsersList(searchTerm = ''): Promise<AdminUserProfileItem[]> {
  const trimmed = searchTerm.trim();
  const profilesRef = collection(db, 'publicProfiles');

  if (!trimmed) {
    const q = query(profilesRef, orderBy('updatedAt', 'desc'), limit(60));
    const snap = await getDocs(q);
    return snap.docs.map((d) => mapProfileDoc(d.id, d.data()));
  }

  // Exact username lookup or prefix/client-side filter
  const q = query(profilesRef, orderBy('updatedAt', 'desc'), limit(120));
  const snap = await getDocs(q);
  const lower = trimmed.toLowerCase();
  const all = snap.docs.map((d) => mapProfileDoc(d.id, d.data()));

  // Also check exact username collection if needed
  const filtered = all.filter(
    (u) =>
      u.uid.toLowerCase().includes(lower) ||
      (u.username && u.username.toLowerCase().includes(lower)) ||
      u.displayName.toLowerCase().includes(lower)
  );

  if (filtered.length === 0) {
    const uq = query(collection(db, 'usernames'), where('username', '>=', trimmed), limit(5));
    const usnap = await getDocs(uq).catch(() => null);
    if (usnap && !usnap.empty) {
      const uids = new Set(usnap.docs.map((d) => String(d.data().uid || '')));
      return all.filter((u) => uids.has(u.uid));
    }
  }

  return filtered;
}

function mapProfileDoc(id: string, data: any): AdminUserProfileItem {
  return {
    uid: String(data.uid || id),
    username: typeof data.username === 'string' ? data.username : null,
    displayName: typeof data.displayName === 'string' ? data.displayName : 'Без имени',
    bio: typeof data.bio === 'string' ? data.bio : '',
    photoURL: typeof data.photoURL === 'string' ? data.photoURL : '',
    bannerURL: typeof data.bannerURL === 'string' ? data.bannerURL : '',
    createdAt: typeof data.createdAt === 'number' ? data.createdAt : 0,
    updatedAt: typeof data.updatedAt === 'number' ? data.updatedAt : 0,
    privacy: data.privacy && typeof data.privacy === 'object' ? data.privacy : undefined,
    stats: data.stats && typeof data.stats === 'object' ? data.stats : undefined,
  };
}

export async function fetchBannedUsersMap(): Promise<Record<string, BanRecord>> {
  try {
    const snap = await getDocs(collection(db, 'bannedUsers'));
    const map: Record<string, BanRecord> = {};
    for (const d of snap.docs) {
      const data = d.data();
      map[d.id] = {
        uid: String(data.uid || d.id),
        reason: String(data.reason || ''),
        bannedAt: Number(data.bannedAt || 0),
        bannedBy: String(data.bannedBy || ''),
      };
    }
    return map;
  } catch {
    return {};
  }
}

export async function adminBanUser(adminUser: User, targetUid: string, reason: string) {
  await setDoc(doc(db, 'bannedUsers', targetUid), {
    uid: targetUid,
    reason: reason.trim().slice(0, 500) || 'Нарушение правил сервиса',
    bannedAt: Date.now(),
    bannedBy: adminUser.email || adminUser.uid,
  });
  await writeFirestoreAuditLog(adminUser, 'user.ban', targetUid, reason);
}

export async function adminUnbanUser(adminUser: User, targetUid: string) {
  await deleteDoc(doc(db, 'bannedUsers', targetUid));
  await writeFirestoreAuditLog(adminUser, 'user.unban', targetUid);
}

export async function adminClearProfileField(
  adminUser: User,
  targetUid: string,
  field: 'bio' | 'photoURL' | 'bannerURL'
) {
  await updateDoc(doc(db, 'publicProfiles', targetUid), {
    [field]: '',
    updatedAt: Date.now(),
  });

  if (field === 'photoURL' || field === 'bannerURL') {
    const slot = field === 'photoURL' ? 'avatar' : 'banner';
    const chunksSnap = await getDocs(
      query(collection(db, 'publicProfiles', targetUid, 'mediaChunks'), where('slot', '==', slot))
    );
    await Promise.all(chunksSnap.docs.map((d) => deleteDoc(d.ref)));
  }

  await writeFirestoreAuditLog(adminUser, `user.clear_${field}`, targetUid);
}

export async function adminReleaseUsername(
  adminUser: User,
  targetUid: string,
  username: string
) {
  const lower = username.trim().toLowerCase();
  if (lower) {
    await deleteDoc(doc(db, 'usernames', lower));
  }
  await updateDoc(doc(db, 'publicProfiles', targetUid), {
    username: null,
    updatedAt: Date.now(),
  });
  await writeFirestoreAuditLog(adminUser, 'user.release_username', targetUid, username);
}

// ─── 6. Site Versions Management ───
export interface AdminVersionsResponse {
  ok: true;
  version?: SiteVersionEntry;
  deleted?: boolean;
  currentVersion: SiteVersionEntry | null;
  versions: SiteVersionEntry[];
}

export async function fetchAdminSiteVersions(user: User) {
  const res = await adminFetch<AdminVersionsResponse>(user, '/api/admin/versions');
  notifySiteVersionsChanged({ currentVersion: res.currentVersion, versions: res.versions });
  return res;
}

export async function createAdminSiteVersion(
  user: User,
  payload: {
    version: string;
    title?: string;
    summary?: string;
    releaseDate?: string;
    changes?: SiteVersionChange[];
    isCurrent?: boolean;
  }
) {
  const res = await adminFetch<AdminVersionsResponse>(user, '/api/admin/versions', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  notifySiteVersionsChanged({ currentVersion: res.currentVersion, versions: res.versions });
  return res;
}

export async function updateAdminSiteVersion(
  user: User,
  id: string,
  patch: {
    version?: string;
    title?: string;
    summary?: string;
    releaseDate?: string;
    changes?: SiteVersionChange[];
    isCurrent?: boolean;
  }
) {
  const res = await adminFetch<AdminVersionsResponse>(user, '/api/admin/versions', {
    method: 'PATCH',
    body: JSON.stringify({ id, ...patch }),
  });
  notifySiteVersionsChanged({ currentVersion: res.currentVersion, versions: res.versions });
  return res;
}

export async function deleteAdminSiteVersion(user: User, id: string) {
  const res = await adminFetch<AdminVersionsResponse>(
    user,
    `/api/admin/versions?id=${encodeURIComponent(id)}`,
    { method: 'DELETE' }
  );
  notifySiteVersionsChanged({ currentVersion: res.currentVersion, versions: res.versions });
  return res;
}
