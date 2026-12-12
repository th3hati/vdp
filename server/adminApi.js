import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { authenticateAdminRequest } from './firebaseAdminAuth.js';
import { applyCorsHeaders } from './httpSecurity.js';
import {
  clearServerErrors,
  createSiteVersion,
  deleteBugReportEntry,
  deleteSiteVersion,
  getBugReportAttachmentPath,
  getBugReportCounts,
  getCurrentSiteVersion,
  getRuntimeConfig,
  getServerErrors,
  killActiveStream,
  listActiveStreams,
  listBugReports,
  listServerAuditLogs,
  listSiteVersions,
  recordServerAudit,
  recordServerError,
  updateBugReportEntry,
  updateRuntimeConfig,
  updateSiteVersion,
} from './adminStore.js';
import { clearImageCache, getImageCacheStats } from './imageProxy.js';
import { clearIntroDbCache, getIntroDbCacheStats } from './introDbProxy.js';
import { clearTmdbCache, getTmdbCacheStats } from './tmdbProxy.js';
import { clearProbeCache, getProbeCacheStats } from './torrentStreamer.js';
import { loadTorboxApiKey, torboxControlTorrent, torboxGetMyList, torboxGetUserMe } from './torboxClient.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const MAX_BODY_BYTES = 64 * 1024;

function sendJson(req, res, status, payload) {
  applyCorsHeaders(req, res);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=UTF-8',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(payload));
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function readLinuxMemInfo() {
  try {
    if (process.platform !== 'linux' || !fs.existsSync('/proc/meminfo')) return null;
    const raw = fs.readFileSync('/proc/meminfo', 'utf8');
    const map = {};
    for (const line of raw.split('\n')) {
      const m = line.match(/^(\w+):\s+(\d+)\s+kB/i);
      if (m) {
        map[m[1]] = Number(m[2]) * 1024;
      }
    }
    if (!map.MemTotal) return null;
    const memTotal = map.MemTotal;
    const memAvailable = map.MemAvailable ?? map.MemFree ?? 0;
    const swapTotal = map.SwapTotal ?? 0;
    const swapFree = map.SwapFree ?? 0;
    return {
      totalBytes: memTotal,
      usedBytes: Math.max(0, memTotal - memAvailable),
      freeBytes: memAvailable,
      swapTotalBytes: swapTotal,
      swapUsedBytes: Math.max(0, swapTotal - swapFree),
    };
  } catch {
    return null;
  }
}

function getDiskStats() {
  try {
    if (typeof fs.statfsSync !== 'function') return null;
    const st = fs.statfsSync(__dirname);
    const totalBytes = Number(st.blocks) * Number(st.bsize);
    const freeBytes = Number(st.bavail) * Number(st.bsize);
    return {
      totalBytes,
      freeBytes,
      usedBytes: Math.max(0, totalBytes - freeBytes),
    };
  } catch {
    return null;
  }
}

export async function handlePublicConfigRequest(req, res) {
  if (req.method === 'OPTIONS') {
    applyCorsHeaders(req, res);
    res.writeHead(204, {
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Max-Age': '86400',
    });
    res.end();
    return;
  }
  const cfg = getRuntimeConfig();
  sendJson(req, res, 200, {
    ok: true,
    config: {
      maintenanceMode: cfg.maintenanceMode,
      maintenanceBanner: cfg.maintenanceBanner,
      disableIntroDb: cfg.disableIntroDb,
      disableAnimeSkip: cfg.disableAnimeSkip,
      blockedInfoHashes: cfg.blockedInfoHashes,
      updatedAt: cfg.updatedAt,
    },
  });
}

export async function handlePublicVersionsRequest(req, res) {
  if (req.method === 'OPTIONS') {
    applyCorsHeaders(req, res);
    res.writeHead(204, {
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Max-Age': '86400',
    });
    res.end();
    return;
  }
  if (req.method !== 'GET') {
    sendJson(req, res, 405, { ok: false, error: 'Method not allowed' });
    return;
  }
  sendJson(req, res, 200, {
    ok: true,
    currentVersion: getCurrentSiteVersion(),
    versions: listSiteVersions(),
  });
}

export async function handleAdminRequest(req, res, parsedUrl) {
  if (req.method === 'OPTIONS') {
    applyCorsHeaders(req, res);
    res.writeHead(204, {
      'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Max-Age': '86400',
    });
    res.end();
    return;
  }

  const pathname = parsedUrl.pathname;
  const authResult = await authenticateAdminRequest(req);
  if (!authResult.ok) {
    if (pathname === '/api/admin/me' && req.method === 'GET' && authResult.status === 403) {
      sendJson(req, res, 200, { ok: false, isAdmin: false });
      return;
    }
    sendJson(req, res, authResult.status, { ok: false, error: authResult.error });
    return;
  }

  const adminUser = authResult.user;

  try {
    if (pathname === '/api/admin/me' && req.method === 'GET') {
      sendJson(req, res, 200, { ok: true, isAdmin: true, user: adminUser });
      return;
    }

    if (pathname === '/api/admin/system' && req.method === 'GET') {
      const linuxMem = readLinuxMemInfo();
      const totalMem = linuxMem ? linuxMem.totalBytes : os.totalmem();
      const freeMem = linuxMem ? linuxMem.freeBytes : os.freemem();
      const usedMem = linuxMem ? linuxMem.usedBytes : Math.max(0, totalMem - freeMem);
      const imageCache = await getImageCacheStats();
      const introDbCache = getIntroDbCacheStats();
      const tmdbCache = getTmdbCacheStats();
      const probeCache = getProbeCacheStats();

      sendJson(req, res, 200, {
        ok: true,
        system: {
          hostname: os.hostname(),
          platform: os.platform(),
          arch: os.arch(),
          nodeVersion: process.version,
          uptimeSec: Math.round(process.uptime()),
          osUptimeSec: Math.round(os.uptime()),
          cpuCount: os.cpus().length,
          loadAvg: os.loadavg(),
          memory: {
            totalBytes: totalMem,
            usedBytes: usedMem,
            freeBytes: freeMem,
            swapTotalBytes: linuxMem?.swapTotalBytes ?? 0,
            swapUsedBytes: linuxMem?.swapUsedBytes ?? 0,
          },
          processMemory: process.memoryUsage(),
          disk: getDiskStats(),
        },
        streams: listActiveStreams(),
        cache: {
          images: imageCache,
          introdb: introDbCache,
          tmdb: tmdbCache,
          probe: probeCache,
        },
      });
      return;
    }

    if (pathname === '/api/admin/streams/kill' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const id = typeof body?.id === 'string' ? body.id.trim() : '';
      if (!id) {
        sendJson(req, res, 400, { ok: false, error: 'Missing stream id' });
        return;
      }
      const killed = killActiveStream(id);
      if (killed) {
        recordServerAudit({
          actorUid: adminUser.uid,
          actorEmail: adminUser.email,
          action: 'stream.kill',
          target: id,
        });
      }
      sendJson(req, res, 200, { ok: true, killed });
      return;
    }

    if (pathname === '/api/admin/cache/clear' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const target = typeof body?.target === 'string' ? body.target : 'all';
      const result = {};
      if (target === 'images' || target === 'all') {
        result.images = await clearImageCache();
      }
      if (target === 'introdb' || target === 'all') {
        result.introdb = clearIntroDbCache();
      }
      if (target === 'tmdb' || target === 'all') {
        result.tmdb = clearTmdbCache();
      }
      if (target === 'probe' || target === 'all') {
        result.probe = clearProbeCache();
      }
      recordServerAudit({
        actorUid: adminUser.uid,
        actorEmail: adminUser.email,
        action: 'cache.clear',
        target,
        details: JSON.stringify(result),
      });
      sendJson(req, res, 200, { ok: true, result });
      return;
    }

    if (pathname === '/api/admin/torbox' && req.method === 'GET') {
      const apiKey = loadTorboxApiKey();
      if (!apiKey) {
        sendJson(req, res, 200, {
          ok: true,
          configured: false,
          user: null,
          torrents: [],
        });
        return;
      }
      const [user, torrents] = await Promise.all([
        torboxGetUserMe(apiKey).catch((err) => {
          recordServerError({ source: 'torbox', level: 'warn', message: err?.message || 'user/me failed' });
          return null;
        }),
        torboxGetMyList(apiKey).catch((err) => {
          recordServerError({ source: 'torbox', level: 'error', message: err?.message || 'mylist failed' });
          return [];
        }),
      ]);
      sendJson(req, res, 200, {
        ok: true,
        configured: true,
        user: user
          ? {
              email: user.email || '',
              plan: user.plan ?? null,
              isSubscribed: Boolean(user.is_subscribed),
              premiumExpiresAt: user.premium_expires_at || null,
              totalDownloaded: user.total_downloaded ?? 0,
            }
          : null,
        torrents: (torrents || []).map((t) => ({
          id: t.id,
          name: t.name || 'Unnamed torrent',
          hash: t.hash || '',
          size: t.size || 0,
          progress: t.progress ?? 0,
          downloadState: t.download_state || '',
          cached: Boolean(t.cached),
          active: Boolean(t.active),
          createdAt: t.created_at || null,
          updatedAt: t.updated_at || null,
          filesCount: Array.isArray(t.files) ? t.files.length : 0,
        })),
      });
      return;
    }

    if (pathname === '/api/admin/torbox/delete' && req.method === 'POST') {
      const apiKey = loadTorboxApiKey();
      if (!apiKey) {
        sendJson(req, res, 400, { ok: false, error: 'TorBox API key is not configured' });
        return;
      }
      const body = await readJsonBody(req);
      const ids = Array.isArray(body?.torrentIds)
        ? body.torrentIds.map((id) => Number(id)).filter((id) => Number.isFinite(id) && id > 0)
        : [];
      if (ids.length === 0) {
        sendJson(req, res, 400, { ok: false, error: 'No valid torrentIds provided' });
        return;
      }
      const deleted = [];
      const failed = [];
      for (const tid of ids.slice(0, 50)) {
        try {
          await torboxControlTorrent(tid, 'delete', apiKey);
          deleted.push(tid);
        } catch (err) {
          failed.push({ id: tid, error: err?.message || 'Delete failed' });
        }
      }
      recordServerAudit({
        actorUid: adminUser.uid,
        actorEmail: adminUser.email,
        action: 'torbox.delete',
        target: deleted.join(','),
        details: failed.length ? `failed=${JSON.stringify(failed)}` : '',
      });
      sendJson(req, res, 200, { ok: true, deleted, failed });
      return;
    }

    if (pathname === '/api/admin/bug-reports' && req.method === 'GET') {
      const status = parsedUrl.searchParams.get('status') || 'all';
      sendJson(req, res, 200, {
        ok: true,
        reports: listBugReports({ status }),
        counts: getBugReportCounts(),
      });
      return;
    }

    if (pathname === '/api/admin/bug-reports/attachment' && req.method === 'GET') {
      const fileName = parsedUrl.searchParams.get('file') || '';
      const filePath = getBugReportAttachmentPath(fileName);
      if (!filePath || !fs.existsSync(filePath)) {
        sendJson(req, res, 404, { ok: false, error: 'Attachment not found' });
        return;
      }
      const ext = path.extname(filePath).toLowerCase();
      const mime =
        ext === '.png'
          ? 'image/png'
          : ext === '.webp'
          ? 'image/webp'
          : ext === '.gif'
          ? 'image/gif'
          : 'image/jpeg';
      applyCorsHeaders(req, res);
      res.writeHead(200, {
        'Content-Type': mime,
        'Cache-Control': 'private, max-age=3600',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(fs.readFileSync(filePath));
      return;
    }

    if (pathname === '/api/admin/bug-reports' && req.method === 'PATCH') {
      const body = await readJsonBody(req);
      const id = typeof body?.id === 'string' ? body.id.trim() : '';
      if (!id) {
        sendJson(req, res, 400, { ok: false, error: 'Missing report id' });
        return;
      }
      const updated = updateBugReportEntry(id, {
        status: body?.status,
        adminNote: body?.adminNote,
      });
      if (!updated) {
        sendJson(req, res, 404, { ok: false, error: 'Report not found' });
        return;
      }
      recordServerAudit({
        actorUid: adminUser.uid,
        actorEmail: adminUser.email,
        action: 'bugReport.update',
        target: id,
        details: `status=${updated.status}`,
      });
      sendJson(req, res, 200, { ok: true, report: updated });
      return;
    }

    if (pathname === '/api/admin/bug-reports' && req.method === 'DELETE') {
      const id = parsedUrl.searchParams.get('id') || '';
      const deleted = deleteBugReportEntry(id);
      if (deleted) {
        recordServerAudit({
          actorUid: adminUser.uid,
          actorEmail: adminUser.email,
          action: 'bugReport.delete',
          target: id,
        });
      }
      sendJson(req, res, 200, { ok: true, deleted });
      return;
    }

    if (pathname === '/api/admin/errors' && req.method === 'GET') {
      const source = parsedUrl.searchParams.get('source') || '';
      const level = parsedUrl.searchParams.get('level') || '';
      const limit = parseInt(parsedUrl.searchParams.get('limit') || '100', 10) || 100;
      sendJson(req, res, 200, { ok: true, errors: getServerErrors({ source, level, limit }) });
      return;
    }

    if (pathname === '/api/admin/errors/clear' && req.method === 'POST') {
      clearServerErrors();
      recordServerAudit({
        actorUid: adminUser.uid,
        actorEmail: adminUser.email,
        action: 'errors.clear',
        target: 'server',
      });
      sendJson(req, res, 200, { ok: true });
      return;
    }

    if (pathname === '/api/admin/config' && req.method === 'GET') {
      sendJson(req, res, 200, { ok: true, config: getRuntimeConfig() });
      return;
    }

    if (pathname === '/api/admin/config' && req.method === 'PUT') {
      const body = await readJsonBody(req);
      const config = updateRuntimeConfig(body || {}, adminUser.email || adminUser.uid);
      recordServerAudit({
        actorUid: adminUser.uid,
        actorEmail: adminUser.email,
        action: 'config.update',
        target: 'runtimeConfig',
        details: JSON.stringify({
          maintenanceMode: config.maintenanceMode,
          maxTranscodeStreams: config.maxTranscodeStreams,
          directRedirect: config.directRedirect,
          disableIntroDb: config.disableIntroDb,
          disableAnimeSkip: config.disableAnimeSkip,
          blockedCount: config.blockedInfoHashes.length,
        }),
      });
      sendJson(req, res, 200, { ok: true, config });
      return;
    }

    if (pathname === '/api/admin/audit' && req.method === 'GET') {
      const limit = parseInt(parsedUrl.searchParams.get('limit') || '100', 10) || 100;
      sendJson(req, res, 200, { ok: true, logs: listServerAuditLogs(limit) });
      return;
    }

    if (pathname === '/api/admin/versions' && req.method === 'GET') {
      sendJson(req, res, 200, {
        ok: true,
        currentVersion: getCurrentSiteVersion(),
        versions: listSiteVersions(),
      });
      return;
    }

    if (pathname === '/api/admin/versions' && req.method === 'POST') {
      const body = await readJsonBody(req);
      let created;
      try {
        created = createSiteVersion(body || {}, adminUser.email || adminUser.uid);
      } catch (validationErr) {
        sendJson(req, res, 400, {
          ok: false,
          error: validationErr?.message || 'Некорректные данные версии',
        });
        return;
      }
      recordServerAudit({
        actorUid: adminUser.uid,
        actorEmail: adminUser.email,
        action: 'version.create',
        target: created.version,
        details: created.title || '',
      });
      sendJson(req, res, 200, {
        ok: true,
        version: created,
        currentVersion: getCurrentSiteVersion(),
        versions: listSiteVersions(),
      });
      return;
    }

    if (pathname === '/api/admin/versions' && req.method === 'PATCH') {
      const body = await readJsonBody(req);
      const id = typeof body?.id === 'string' ? body.id.trim() : '';
      if (!id) {
        sendJson(req, res, 400, { ok: false, error: 'Missing version id' });
        return;
      }
      let updated;
      try {
        updated = updateSiteVersion(id, body || {}, adminUser.email || adminUser.uid);
      } catch (validationErr) {
        sendJson(req, res, 400, {
          ok: false,
          error: validationErr?.message || 'Некорректные данные версии',
        });
        return;
      }
      if (!updated) {
        sendJson(req, res, 404, { ok: false, error: 'Version not found' });
        return;
      }
      recordServerAudit({
        actorUid: adminUser.uid,
        actorEmail: adminUser.email,
        action: 'version.update',
        target: updated.version,
        details: `isCurrent=${updated.isCurrent}`,
      });
      sendJson(req, res, 200, {
        ok: true,
        version: updated,
        currentVersion: getCurrentSiteVersion(),
        versions: listSiteVersions(),
      });
      return;
    }

    if (pathname === '/api/admin/versions' && req.method === 'DELETE') {
      const id = parsedUrl.searchParams.get('id') || '';
      const deleted = deleteSiteVersion(id);
      if (deleted) {
        recordServerAudit({
          actorUid: adminUser.uid,
          actorEmail: adminUser.email,
          action: 'version.delete',
          target: id,
        });
      }
      sendJson(req, res, 200, {
        ok: true,
        deleted,
        currentVersion: getCurrentSiteVersion(),
        versions: listSiteVersions(),
      });
      return;
    }

    sendJson(req, res, 404, { ok: false, error: 'Admin endpoint not found' });
  } catch (err) {
    recordServerError({
      source: 'admin',
      level: 'error',
      message: err?.message || 'Admin API error',
      details: pathname,
    });
    sendJson(req, res, 500, { ok: false, error: err?.message || 'Internal server error' });
  }
}
