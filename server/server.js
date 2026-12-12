import http from 'node:http';
import { handleTorrentRequest } from './torrentStreamer.js';
import { handleImageProxyRequest } from './imageProxy.js';
import { handleIntroDbRequest } from './introDbProxy.js';
import { handleTmdbProxyRequest } from './tmdbProxy.js';
import { handleSearchRequest, initSearchIndex } from './searchIndex.js';
import { handleJacredRequest } from './jacredProxy.js';
import { handleKodikRequest } from './kodikProxy.js';
import { handleSubtitleProxyRequest } from './subtitleProxy.js';
import { handleBugReportRequest } from './bugReport.js';
import {
  handleAdminRequest,
  handlePublicConfigRequest,
  handlePublicVersionsRequest,
} from './adminApi.js';
import { applyCorsHeaders, createRateLimiter, rejectDisallowedOrigin } from './httpSecurity.js';

const PORT = parseInt(process.env.PORT || '3001', 10) || 3001;
const torrentRateLimiter = createRateLimiter();
const hlsRateLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: parseInt(process.env.HLS_RATE_LIMIT_MAX || '1200', 10) || 1200,
});
const proxyRateLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: parseInt(process.env.PROXY_RATE_LIMIT_MAX || '360', 10) || 360,
});
const imageProxyRateLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: parseInt(process.env.IMAGE_RATE_LIMIT_MAX || '1500', 10) || 1500,
});

function checkRateOrReject(limiter, req, res) {
  if (req.method === 'OPTIONS') return false;
  const rate = limiter.check(req);
  if (rate.allowed) return false;
  applyCorsHeaders(req, res);
  res.writeHead(429, {
    'Content-Type': 'application/json; charset=UTF-8',
    'Retry-After': String(rate.retryAfterSec),
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify({ ok: false, error: 'Too many requests, please slow down' }));
  return true;
}

const server = http.createServer(async (req, res) => {
  const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

  if (parsedUrl.pathname.startsWith('/api/')) {
    if (rejectDisallowedOrigin(req, res)) {
      return;
    }
  }

  if (parsedUrl.pathname.startsWith('/api/torrent/')) {
    const limiter = parsedUrl.pathname.startsWith('/api/torrent/hls/')
      ? hlsRateLimiter
      : torrentRateLimiter;
    if (checkRateOrReject(limiter, req, res)) return;
    await handleTorrentRequest(req, res, parsedUrl);
    return;
  }

  if (parsedUrl.pathname === '/api/img') {
    if (checkRateOrReject(imageProxyRateLimiter, req, res)) return;
    await handleImageProxyRequest(req, res, parsedUrl);
    return;
  }

  if (parsedUrl.pathname === '/api/introdb') {
    if (checkRateOrReject(proxyRateLimiter, req, res)) return;
    await handleIntroDbRequest(req, res, parsedUrl);
    return;
  }

  if (parsedUrl.pathname === '/api/search' || parsedUrl.pathname === '/api/search/stats') {
    if (checkRateOrReject(proxyRateLimiter, req, res)) return;
    await handleSearchRequest(req, res, parsedUrl);
    return;
  }

  if (parsedUrl.pathname.startsWith('/api/tmdb/')) {
    if (checkRateOrReject(proxyRateLimiter, req, res)) return;
    await handleTmdbProxyRequest(req, res, parsedUrl);
    return;
  }

  if (parsedUrl.pathname === '/api/jacred/search') {
    if (checkRateOrReject(proxyRateLimiter, req, res)) return;
    await handleJacredRequest(req, res, parsedUrl);
    return;
  }

  if (parsedUrl.pathname === '/api/kodik/search') {
    if (checkRateOrReject(proxyRateLimiter, req, res)) return;
    await handleKodikRequest(req, res, parsedUrl);
    return;
  }

  if (parsedUrl.pathname.startsWith('/api/subtitles/')) {
    if (checkRateOrReject(proxyRateLimiter, req, res)) return;
    await handleSubtitleProxyRequest(req, res, parsedUrl);
    return;
  }

  if (parsedUrl.pathname === '/api/report') {
    await handleBugReportRequest(req, res);
    return;
  }

  if (parsedUrl.pathname === '/api/config/public') {
    await handlePublicConfigRequest(req, res);
    return;
  }

  if (parsedUrl.pathname === '/api/versions') {
    if (checkRateOrReject(proxyRateLimiter, req, res)) return;
    await handlePublicVersionsRequest(req, res);
    return;
  }

  if (parsedUrl.pathname.startsWith('/api/admin/')) {
    await handleAdminRequest(req, res, parsedUrl);
    return;
  }

  if (parsedUrl.pathname === '/healthz') {
    applyCorsHeaders(req, res);
    res.writeHead(200, {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    });
    res.end(req.method === 'HEAD' ? undefined : '{"ok":true}');
    return;
  }

  applyCorsHeaders(req, res);
  res.writeHead(404, {
    'Content-Type': 'text/plain; charset=UTF-8',
  });
  res.end('404 Not Found');
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`VDP API server listening on http://0.0.0.0:${PORT}`);
  initSearchIndex();
});
