const DEFAULT_ALLOWED_ORIGINS = [
  'https://vdp.thehati.com',
  'https://vdp-thehati.web.app',
  'https://vdp-thehati.firebaseapp.com',
  'http://localhost:3005',
  'http://127.0.0.1:3005',
];

export function getAllowedOrigins() {
  const raw = (process.env.ALLOWED_ORIGINS || '').trim();
  if (!raw) return DEFAULT_ALLOWED_ORIGINS;
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function isTrustedProxyAddress(addr) {
  if (!addr || typeof addr !== 'string') return false;
  const clean = addr.trim().toLowerCase().replace(/^::ffff:/, '');
  if (clean === '127.0.0.1' || clean === '::1') return true;
  if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(clean)) return true;
  if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(clean)) return true;
  const m172 = clean.match(/^172\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/);
  if (m172) {
    const second = Number(m172[1]);
    if (second >= 16 && second <= 31) return true;
  }
  return false;
}

export function getClientIp(req) {
  const socketIp = (req?.socket?.remoteAddress || '').trim();
  const cleanSocketIp = socketIp.replace(/^::ffff:/i, '');

  // Trust CF-Connecting-IP only when explicitly behind Cloudflare
  if (process.env.TRUST_CLOUDFLARE === '1') {
    const cfIp =
      typeof req?.headers?.['cf-connecting-ip'] === 'string'
        ? req.headers['cf-connecting-ip'].trim()
        : '';
    if (cfIp) return cfIp;
  }

  // Trust X-Forwarded-For only when the immediate peer is a local/Docker reverse proxy (Caddy).
  // Use the LAST hop appended by the reverse proxy so client-prepended XFF headers cannot spoof IPs.
  if (!socketIp || isTrustedProxyAddress(socketIp)) {
    const xff =
      typeof req?.headers?.['x-forwarded-for'] === 'string'
        ? req.headers['x-forwarded-for']
        : '';
    if (xff) {
      const parts = xff
        .split(',')
        .map((s) => s.trim().replace(/^::ffff:/i, ''))
        .filter(Boolean);
      if (parts.length > 0) {
        return parts[parts.length - 1];
      }
    }
  }

  return cleanSocketIp || 'unknown';
}

export function applyCorsHeaders(req, res) {
  const origin = typeof req?.headers?.origin === 'string' ? req.headers.origin.trim() : '';
  const allowedOrigins = getAllowedOrigins();
  const wildcard = allowedOrigins.includes('*');
  const isAllowed = !origin || wildcard || allowedOrigins.includes(origin);

  res.setHeader('Vary', 'Origin');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (origin && isAllowed) {
    res.setHeader('Access-Control-Allow-Origin', wildcard ? '*' : origin);
  }
  return { origin, allowed: isAllowed };
}

export function rejectDisallowedOrigin(req, res) {
  const { origin, allowed } = applyCorsHeaders(req, res);
  if (origin && !allowed) {
    res.writeHead(403, {
      'Content-Type': 'application/json; charset=UTF-8',
      'Cache-Control': 'no-store',
    });
    res.end(JSON.stringify({ ok: false, error: 'Origin not allowed' }));
    return true;
  }
  return false;
}

export function createRateLimiter(options = {}) {
  const windowMs =
    options.windowMs ??
    (parseInt(process.env.RATE_LIMIT_WINDOW_MS || '60000', 10) || 60000);
  const maxRequests =
    options.maxRequests ??
    (parseInt(process.env.RATE_LIMIT_MAX || '120', 10) || 120);

  const buckets = new Map();

  function pruneExpired(now) {
    if (buckets.size < 1000) return;
    for (const [key, entry] of buckets) {
      if (entry.resetAt <= now) {
        buckets.delete(key);
      }
    }
  }

  return {
    check(req) {
      const now = Date.now();
      pruneExpired(now);
      const ip = getClientIp(req);
      let entry = buckets.get(ip);
      if (!entry || entry.resetAt <= now) {
        entry = { count: 0, resetAt: now + windowMs };
        buckets.set(ip, entry);
      }
      entry.count += 1;
      const remaining = Math.max(0, maxRequests - entry.count);
      const retryAfterSec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      return {
        allowed: entry.count <= maxRequests,
        remaining,
        retryAfterSec,
      };
    },
  };
}
