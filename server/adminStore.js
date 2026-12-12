import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function getCacheDir() {
  return process.env.VDP_LEGACY_CACHE_DIR
    ? path.resolve(process.env.VDP_LEGACY_CACHE_DIR)
    : path.join(__dirname, '.cache');
}

function getDataDir() {
  return process.env.VDP_DATA_DIR
    ? path.resolve(process.env.VDP_DATA_DIR)
    : path.join(__dirname, 'data');
}

function getPaths() {
  const cacheDir = getCacheDir();
  const dataDir = getDataDir();
  return {
    cacheDir,
    dataDir,
    bugUploadsDir: path.join(dataDir, 'bug-uploads'),
    legacyBugUploadsDir: path.join(cacheDir, 'bug-uploads'),
    errorLogFile: path.join(cacheDir, 'admin-errors.jsonl'),
    auditLogFile: path.join(dataDir, 'admin-audit.jsonl'),
    legacyAuditLogFile: path.join(cacheDir, 'admin-audit.jsonl'),
    bugReportsFile: path.join(dataDir, 'bug-reports.json'),
    bugReportsBackupFile: path.join(dataDir, 'bug-reports.bak.json'),
    legacyBugReportsFile: path.join(cacheDir, 'bug-reports.json'),
    runtimeConfigFile: path.join(dataDir, 'runtime-config.json'),
    runtimeConfigBackupFile: path.join(dataDir, 'runtime-config.bak.json'),
    legacyRuntimeConfigFile: path.join(cacheDir, 'runtime-config.json'),
    versionsFile: path.join(dataDir, 'versions.json'),
    versionsBackupFile: path.join(dataDir, 'versions.bak.json'),
  };
}

const MAX_ERRORS = 200;
const MAX_AUDIT = 500;
const MAX_BUG_REPORTS = 5000;
const MAX_SITE_VERSIONS = 500;

const ATTACHMENT_NAME_RE = /^br-[a-z0-9-]+-\d+\.(?:png|jpg|webp|gif)$/;

let migratedForDataDir = '';

function ensureCacheDir() {
  const { cacheDir } = getPaths();
  if (!fs.existsSync(cacheDir)) {
    fs.mkdirSync(cacheDir, { recursive: true });
  }
}

function ensureDataDirAndMigrate() {
  const paths = getPaths();
  if (!fs.existsSync(paths.dataDir)) {
    fs.mkdirSync(paths.dataDir, { recursive: true });
  }
  if (!fs.existsSync(paths.bugUploadsDir)) {
    fs.mkdirSync(paths.bugUploadsDir, { recursive: true });
  }
  if (migratedForDataDir === paths.dataDir) return;
  migratedForDataDir = paths.dataDir;

  // One-time safe migration from legacy .cache directory so no historical reports or configs are lost
  try {
    if (!fs.existsSync(paths.bugReportsFile) && fs.existsSync(paths.legacyBugReportsFile)) {
      const stat = fs.statSync(paths.legacyBugReportsFile);
      if (stat.size > 0) {
        fs.copyFileSync(paths.legacyBugReportsFile, paths.bugReportsFile);
        fs.copyFileSync(paths.legacyBugReportsFile, paths.bugReportsBackupFile);
      }
    }
  } catch {}

  try {
    if (fs.existsSync(paths.legacyBugUploadsDir)) {
      for (const name of fs.readdirSync(paths.legacyBugUploadsDir)) {
        if (!ATTACHMENT_NAME_RE.test(name)) continue;
        const src = path.join(paths.legacyBugUploadsDir, name);
        const dest = path.join(paths.bugUploadsDir, name);
        if (!fs.existsSync(dest)) {
          fs.copyFileSync(src, dest);
        }
      }
    }
  } catch {}

  try {
    if (!fs.existsSync(paths.runtimeConfigFile) && fs.existsSync(paths.legacyRuntimeConfigFile)) {
      const stat = fs.statSync(paths.legacyRuntimeConfigFile);
      if (stat.size > 0) {
        fs.copyFileSync(paths.legacyRuntimeConfigFile, paths.runtimeConfigFile);
        fs.copyFileSync(paths.legacyRuntimeConfigFile, paths.runtimeConfigBackupFile);
      }
    }
  } catch {}

  try {
    if (!fs.existsSync(paths.auditLogFile) && fs.existsSync(paths.legacyAuditLogFile)) {
      const stat = fs.statSync(paths.legacyAuditLogFile);
      if (stat.size > 0) {
        fs.copyFileSync(paths.legacyAuditLogFile, paths.auditLogFile);
      }
    }
  } catch {}
}

function writeJsonAtomicWithBackup(filePath, backupPath, data) {
  ensureDataDirAndMigrate();
  const payload = JSON.stringify(data, null, 2);
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}-${Math.random().toString(36).slice(2, 6)}.tmp`;
  try {
    fs.writeFileSync(tmpPath, payload, 'utf8');
    if (fs.existsSync(filePath)) {
      try {
        const st = fs.statSync(filePath);
        if (st.size > 2) {
          fs.copyFileSync(filePath, backupPath);
        }
      } catch {}
    }
    fs.renameSync(tmpPath, filePath);
    return true;
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {}
    recordServerError({
      source: 'admin',
      level: 'error',
      message: `Failed to persist ${path.basename(filePath)}`,
      details: err?.message || String(err),
    });
    return false;
  }
}

export function saveBugReportAttachment(reportId, index, ext, buffer) {
  ensureDataDirAndMigrate();
  const { bugUploadsDir } = getPaths();
  const safeExt = ['png', 'jpg', 'webp', 'gif'].includes(ext) ? ext : 'jpg';
  const fileName = `${reportId}-${index}.${safeExt}`;
  const fullPath = path.join(bugUploadsDir, fileName);
  fs.writeFileSync(fullPath, buffer);
  return fileName;
}

export function getBugReportAttachmentPath(fileName) {
  if (typeof fileName !== 'string' || !ATTACHMENT_NAME_RE.test(fileName)) {
    return null;
  }
  ensureDataDirAndMigrate();
  const { bugUploadsDir, legacyBugUploadsDir } = getPaths();
  const primaryRoot = path.resolve(bugUploadsDir);
  const primaryFull = path.resolve(primaryRoot, fileName);
  if (!primaryFull.startsWith(primaryRoot + path.sep)) return null;
  if (fs.existsSync(primaryFull)) return primaryFull;

  const legacyRoot = path.resolve(legacyBugUploadsDir);
  const legacyFull = path.resolve(legacyRoot, fileName);
  if (legacyFull.startsWith(legacyRoot + path.sep) && fs.existsSync(legacyFull)) {
    return legacyFull;
  }
  return primaryFull;
}

// ─── 1. Active Streams & FFmpeg Registry ───
const activeStreams = new Map();

export function registerActiveStream(id, info) {
  activeStreams.set(id, {
    id,
    type: info.type || 'direct',
    title: info.title || '',
    fileName: info.fileName || '',
    infoHash: info.infoHash || '',
    pid: info.pid || null,
    clientIp: info.clientIp || '',
    startedAt: Date.now(),
    status: 'running',
    killFn: typeof info.killFn === 'function' ? info.killFn : null,
  });
}

export function updateActiveStream(id, patch) {
  const entry = activeStreams.get(id);
  if (!entry) return;
  Object.assign(entry, patch);
}

export function unregisterActiveStream(id) {
  activeStreams.delete(id);
}

export function listActiveStreams() {
  const now = Date.now();
  return Array.from(activeStreams.values()).map(({ killFn: _killFn, ...rest }) => ({
    ...rest,
    durationSec: Math.max(0, Math.round((now - rest.startedAt) / 1000)),
  }));
}

export function countActiveStreamsByType(type) {
  let count = 0;
  for (const s of activeStreams.values()) {
    if (s.type === type) count += 1;
  }
  return count;
}

export function killActiveStream(id) {
  const entry = activeStreams.get(id);
  if (!entry) return false;
  try {
    if (entry.killFn) {
      entry.killFn();
    } else if (entry.pid) {
      process.kill(entry.pid, 'SIGKILL');
    }
  } catch {}
  activeStreams.delete(id);
  return true;
}

// ─── 2. Backend Error Log Ring Buffer ───
const errorBuffer = [];

function loadJsonlTail(filePath, limit) {
  try {
    if (!fs.existsSync(filePath)) return [];
    const lines = fs.readFileSync(filePath, 'utf8').trim().split(/\r?\n/).filter(Boolean);
    return lines
      .slice(-limit)
      .map((line) => {
        try {
          return JSON.parse(line);
        } catch {
          return null;
        }
      })
      .filter(Boolean);
  } catch {
    return [];
  }
}

errorBuffer.push(...loadJsonlTail(getPaths().errorLogFile, MAX_ERRORS));

export function recordServerError({ source = 'server', level = 'error', message = '', details = '' }) {
  const entry = {
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    ts: Date.now(),
    source: String(source || 'server').slice(0, 40),
    level: level === 'warn' ? 'warn' : 'error',
    message: String(message || 'Unknown error').slice(0, 500),
    details: String(details || '').slice(0, 1200),
  };
  errorBuffer.push(entry);
  if (errorBuffer.length > MAX_ERRORS) {
    errorBuffer.splice(0, errorBuffer.length - MAX_ERRORS);
  }
  try {
    ensureCacheDir();
    fs.appendFileSync(getPaths().errorLogFile, JSON.stringify(entry) + '\n', 'utf8');
  } catch {}
  return entry;
}

export function getServerErrors({ source = '', level = '', limit = 100 } = {}) {
  let list = errorBuffer.slice().reverse();
  if (source) list = list.filter((e) => e.source === source);
  if (level) list = list.filter((e) => e.level === level);
  return list.slice(0, Math.min(MAX_ERRORS, Math.max(1, limit)));
}

export function clearServerErrors() {
  errorBuffer.length = 0;
  try {
    const { errorLogFile } = getPaths();
    if (fs.existsSync(errorLogFile)) fs.unlinkSync(errorLogFile);
  } catch {}
}

// ─── 3. Persistent Bug Reports Store ───
let bugReportsCache = null;

function loadBugReports() {
  if (bugReportsCache) return bugReportsCache;
  ensureDataDirAndMigrate();
  const { bugReportsFile, bugReportsBackupFile } = getPaths();

  if (fs.existsSync(bugReportsFile)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(bugReportsFile, 'utf8'));
      if (Array.isArray(parsed)) {
        bugReportsCache = parsed;
        return bugReportsCache;
      }
    } catch (err) {
      recordServerError({
        source: 'admin',
        level: 'warn',
        message: 'Primary bug-reports.json unreadable, attempting backup recovery',
        details: err?.message || String(err),
      });
    }
  }

  if (fs.existsSync(bugReportsBackupFile)) {
    try {
      const backupParsed = JSON.parse(fs.readFileSync(bugReportsBackupFile, 'utf8'));
      if (Array.isArray(backupParsed)) {
        bugReportsCache = backupParsed;
        try {
          fs.copyFileSync(bugReportsBackupFile, bugReportsFile);
        } catch {}
        return bugReportsCache;
      }
    } catch (err) {
      recordServerError({
        source: 'admin',
        level: 'error',
        message: 'Backup bug-reports.bak.json recovery failed',
        details: err?.message || String(err),
      });
    }
  }

  bugReportsCache = [];
  return bugReportsCache;
}

function saveBugReports(list) {
  bugReportsCache = list.slice(0, MAX_BUG_REPORTS);
  const { bugReportsFile, bugReportsBackupFile } = getPaths();
  writeJsonAtomicWithBackup(bugReportsFile, bugReportsBackupFile, bugReportsCache);
}

export function addBugReportEntry(report) {
  const list = loadBugReports();
  const entry = {
    id:
      typeof report.id === 'string' && /^br-[a-z0-9-]+$/.test(report.id)
        ? report.id
        : `br-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    status: 'new',
    adminNote: '',
    createdAt: Date.now(),
    updatedAt: Date.now(),
    category: String(report.category || 'other').slice(0, 60),
    message: String(report.message || '').slice(0, 2000),
    contact: String(report.contact || '').slice(0, 120),
    userEmail: String(report.userEmail || '').slice(0, 120),
    pageUrl: String(report.pageUrl || '').slice(0, 400),
    attachments: Array.isArray(report.attachments)
      ? report.attachments.filter((f) => typeof f === 'string').slice(0, 3)
      : [],
    meta: report.meta && typeof report.meta === 'object' ? report.meta : {},
    telegramSent: Boolean(report.telegramSent),
  };
  list.unshift(entry);
  saveBugReports(list);
  return entry;
}

export function listBugReports({ status = '' } = {}) {
  const list = loadBugReports();
  if (status && status !== 'all') {
    return list.filter((item) => item.status === status);
  }
  return list;
}

export function getBugReportCounts() {
  const list = loadBugReports();
  const counts = {
    total: list.length,
    new: 0,
    in_progress: 0,
    resolved: 0,
    ignored: 0,
  };
  for (const item of list) {
    if (item.status === 'new') counts.new += 1;
    else if (item.status === 'in_progress') counts.in_progress += 1;
    else if (item.status === 'resolved') counts.resolved += 1;
    else if (item.status === 'ignored') counts.ignored += 1;
  }
  return counts;
}

export function updateBugReportEntry(id, patch) {
  const list = loadBugReports();
  const idx = list.findIndex((item) => item.id === id);
  if (idx === -1) return null;
  const allowedStatuses = new Set(['new', 'in_progress', 'resolved', 'ignored']);
  if (patch.status && allowedStatuses.has(patch.status)) {
    list[idx].status = patch.status;
  }
  if (typeof patch.adminNote === 'string') {
    list[idx].adminNote = patch.adminNote.slice(0, 1000);
  }
  list[idx].updatedAt = Date.now();
  saveBugReports(list);
  return list[idx];
}

export function deleteBugReportEntry(id) {
  const list = loadBugReports();
  const removed = list.find((item) => item.id === id);
  const next = list.filter((item) => item.id !== id);
  if (next.length === list.length) return false;
  if (removed && Array.isArray(removed.attachments)) {
    for (const fileName of removed.attachments) {
      const filePath = getBugReportAttachmentPath(fileName);
      if (filePath && fs.existsSync(filePath)) {
        try {
          fs.unlinkSync(filePath);
        } catch {}
      }
    }
  }
  saveBugReports(next);
  return true;
}

// ─── 4. Server Audit Log ───
let auditBuffer = null;

function getAuditBuffer() {
  if (!auditBuffer) {
    ensureDataDirAndMigrate();
    auditBuffer = loadJsonlTail(getPaths().auditLogFile, MAX_AUDIT);
  }
  return auditBuffer;
}

export function recordServerAudit({ actorUid, actorEmail = '', action, target = '', details = '' }) {
  const buf = getAuditBuffer();
  const entry = {
    id: `aud-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    createdAt: Date.now(),
    actorUid: String(actorUid || ''),
    actorEmail: String(actorEmail || ''),
    action: String(action || '').slice(0, 80),
    target: String(target || '').slice(0, 200),
    details: String(details || '').slice(0, 1000),
  };
  buf.push(entry);
  if (buf.length > MAX_AUDIT) {
    buf.splice(0, buf.length - MAX_AUDIT);
  }
  try {
    ensureDataDirAndMigrate();
    fs.appendFileSync(getPaths().auditLogFile, JSON.stringify(entry) + '\n', 'utf8');
  } catch {}
  return entry;
}

export function listServerAuditLogs(limit = 100) {
  return getAuditBuffer()
    .slice()
    .reverse()
    .slice(0, Math.min(MAX_AUDIT, Math.max(1, limit)));
}

// ─── 5. Runtime Streaming & Feature Config ───
const DEFAULT_RUNTIME_CONFIG = {
  maintenanceMode: false,
  maintenanceBanner: '',
  maxTranscodeStreams: 2,
  directRedirect: process.env.DIRECT_REDIRECT !== '0',
  disableIntroDb: false,
  disableAnimeSkip: false,
  blockedInfoHashes: [],
  updatedAt: 0,
  updatedBy: '',
};

let runtimeConfigCache = null;

export function getRuntimeConfig() {
  if (runtimeConfigCache) return runtimeConfigCache;
  ensureDataDirAndMigrate();
  const { runtimeConfigFile, runtimeConfigBackupFile } = getPaths();

  for (const candidate of [runtimeConfigFile, runtimeConfigBackupFile]) {
    if (!fs.existsSync(candidate)) continue;
    try {
      const parsed = JSON.parse(fs.readFileSync(candidate, 'utf8'));
      runtimeConfigCache = {
        ...DEFAULT_RUNTIME_CONFIG,
        ...parsed,
        blockedInfoHashes: Array.isArray(parsed?.blockedInfoHashes)
          ? parsed.blockedInfoHashes.map((h) => String(h).trim().toLowerCase()).filter(Boolean)
          : [],
      };
      return runtimeConfigCache;
    } catch {}
  }

  runtimeConfigCache = { ...DEFAULT_RUNTIME_CONFIG };
  return runtimeConfigCache;
}

export function updateRuntimeConfig(patch, actorEmail = '') {
  const current = getRuntimeConfig();
  const next = {
    ...current,
    maintenanceMode:
      typeof patch.maintenanceMode === 'boolean' ? patch.maintenanceMode : current.maintenanceMode,
    maintenanceBanner:
      typeof patch.maintenanceBanner === 'string'
        ? patch.maintenanceBanner.trim().slice(0, 500)
        : current.maintenanceBanner,
    maxTranscodeStreams:
      typeof patch.maxTranscodeStreams === 'number' && Number.isFinite(patch.maxTranscodeStreams)
        ? Math.max(0, Math.min(20, Math.round(patch.maxTranscodeStreams)))
        : current.maxTranscodeStreams,
    directRedirect:
      typeof patch.directRedirect === 'boolean' ? patch.directRedirect : current.directRedirect,
    disableIntroDb:
      typeof patch.disableIntroDb === 'boolean' ? patch.disableIntroDb : current.disableIntroDb,
    disableAnimeSkip:
      typeof patch.disableAnimeSkip === 'boolean' ? patch.disableAnimeSkip : current.disableAnimeSkip,
    blockedInfoHashes: Array.isArray(patch.blockedInfoHashes)
      ? Array.from(
          new Set(
            patch.blockedInfoHashes
              .map((h) => String(h).trim().toLowerCase())
              .filter((h) => /^[a-f0-9]{32,64}$/i.test(h))
          )
        ).slice(0, 500)
      : current.blockedInfoHashes,
    updatedAt: Date.now(),
    updatedBy: String(actorEmail || '').slice(0, 120),
  };
  runtimeConfigCache = next;
  const { runtimeConfigFile, runtimeConfigBackupFile } = getPaths();
  writeJsonAtomicWithBackup(runtimeConfigFile, runtimeConfigBackupFile, next);
  return next;
}

export function isInfoHashBlocked(infoHash) {
  if (!infoHash) return false;
  const clean = String(infoHash).trim().toLowerCase();
  return getRuntimeConfig().blockedInfoHashes.includes(clean);
}

// ─── 6. Persistent Site Versions Store ───
let siteVersionsCache = null;

const ALLOWED_CHANGE_TYPES = new Set(['added', 'improved', 'fixed', 'other']);

function sanitizeVersionChanges(rawChanges) {
  if (!Array.isArray(rawChanges)) return [];
  const out = [];
  for (const item of rawChanges.slice(0, 60)) {
    if (!item || typeof item !== 'object') continue;
    const text = String(item.text || '').trim().slice(0, 500);
    if (!text) continue;
    const type = ALLOWED_CHANGE_TYPES.has(item.type) ? item.type : 'other';
    out.push({ type, text });
  }
  return out;
}

function sanitizeReleaseDate(rawDate) {
  const s = String(rawDate || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  return new Date().toISOString().slice(0, 10);
}

function loadSiteVersions() {
  if (siteVersionsCache) return siteVersionsCache;
  ensureDataDirAndMigrate();
  const { versionsFile, versionsBackupFile } = getPaths();

  if (fs.existsSync(versionsFile)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(versionsFile, 'utf8'));
      if (Array.isArray(parsed)) {
        siteVersionsCache = parsed;
        return siteVersionsCache;
      }
    } catch (err) {
      recordServerError({
        source: 'admin',
        level: 'warn',
        message: 'Primary versions.json unreadable, attempting backup recovery',
        details: err?.message || String(err),
      });
    }
  }

  if (fs.existsSync(versionsBackupFile)) {
    try {
      const backupParsed = JSON.parse(fs.readFileSync(versionsBackupFile, 'utf8'));
      if (Array.isArray(backupParsed)) {
        siteVersionsCache = backupParsed;
        try {
          fs.copyFileSync(versionsBackupFile, versionsFile);
        } catch {}
        return siteVersionsCache;
      }
    } catch (err) {
      recordServerError({
        source: 'admin',
        level: 'error',
        message: 'Backup versions.bak.json recovery failed',
        details: err?.message || String(err),
      });
    }
  }

  siteVersionsCache = [];
  return siteVersionsCache;
}

function saveSiteVersions(list) {
  siteVersionsCache = list.slice(0, MAX_SITE_VERSIONS);
  const { versionsFile, versionsBackupFile } = getPaths();
  writeJsonAtomicWithBackup(versionsFile, versionsBackupFile, siteVersionsCache);
}

export function listSiteVersions() {
  return loadSiteVersions().slice();
}

export function getCurrentSiteVersion() {
  const list = loadSiteVersions();
  if (list.length === 0) return null;
  return list.find((v) => v.isCurrent) || list[0] || null;
}

export function createSiteVersion(payload = {}, actorEmail = '') {
  const list = loadSiteVersions();
  const versionTag = String(payload.version || '').trim().slice(0, 40);
  if (!versionTag) {
    throw new Error('Укажите номер версии');
  }
  const title = String(payload.title || '').trim().slice(0, 160);
  const summary = String(payload.summary || '').trim().slice(0, 2000);
  const releaseDate = sanitizeReleaseDate(payload.releaseDate);
  const changes = sanitizeVersionChanges(payload.changes);
  const makeCurrent = payload.isCurrent !== false || list.length === 0;

  if (makeCurrent) {
    for (const v of list) {
      v.isCurrent = false;
    }
  }

  const now = Date.now();
  const entry = {
    id: `ver-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    version: versionTag,
    title,
    summary,
    releaseDate,
    changes,
    isCurrent: Boolean(makeCurrent),
    createdAt: now,
    updatedAt: now,
    authorEmail: String(actorEmail || '').slice(0, 120),
  };

  list.unshift(entry);
  saveSiteVersions(list);
  return entry;
}

export function updateSiteVersion(id, patch = {}, actorEmail = '') {
  const list = loadSiteVersions();
  const idx = list.findIndex((v) => v.id === id);
  if (idx === -1) return null;

  if (typeof patch.version === 'string') {
    const clean = patch.version.trim().slice(0, 40);
    if (!clean) throw new Error('Номер версии не может быть пустым');
    list[idx].version = clean;
  }
  if (typeof patch.title === 'string') {
    list[idx].title = patch.title.trim().slice(0, 160);
  }
  if (typeof patch.summary === 'string') {
    list[idx].summary = patch.summary.trim().slice(0, 2000);
  }
  if (typeof patch.releaseDate === 'string') {
    list[idx].releaseDate = sanitizeReleaseDate(patch.releaseDate);
  }
  if (Array.isArray(patch.changes)) {
    list[idx].changes = sanitizeVersionChanges(patch.changes);
  }
  if (typeof patch.isCurrent === 'boolean') {
    if (patch.isCurrent) {
      for (const v of list) v.isCurrent = false;
      list[idx].isCurrent = true;
    } else {
      list[idx].isCurrent = false;
      if (!list.some((v) => v.isCurrent) && list.length > 0) {
        list[0].isCurrent = true;
      }
    }
  }
  list[idx].updatedAt = Date.now();
  if (actorEmail) {
    list[idx].authorEmail = String(actorEmail).slice(0, 120);
  }

  saveSiteVersions(list);
  return list[idx];
}

export function deleteSiteVersion(id) {
  const list = loadSiteVersions();
  const removed = list.find((v) => v.id === id);
  if (!removed) return false;
  const next = list.filter((v) => v.id !== id);
  if (removed.isCurrent && next.length > 0 && !next.some((v) => v.isCurrent)) {
    next[0].isCurrent = true;
  }
  saveSiteVersions(next);
  return true;
}

export function resetAdminStoreCacheForTests() {
  bugReportsCache = null;
  runtimeConfigCache = null;
  siteVersionsCache = null;
  auditBuffer = null;
  migratedForDataDir = '';
}
