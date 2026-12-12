import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
const DEFAULT_PROJECT_ID = 'vdp-thehati';

let cachedCerts = null;
let cachedCertsExpiresAt = 0;

function readEnvValueFromFile(filePath, key) {
  try {
    if (!fs.existsSync(filePath)) return '';
    const raw = fs.readFileSync(filePath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const m = trimmed.match(new RegExp(`^${key}\\s*=\\s*(.+)$`));
      if (m) {
        return m[1].trim().replace(/^['"]|['"]$/g, '');
      }
    }
  } catch {}
  return '';
}

function getEnvSetting(key, fallback = '') {
  const localEnvPath = path.resolve(__dirname, '..', '.env.local');
  const serverEnvPath = path.resolve(__dirname, '.env');
  return (
    (process.env[key] || '').trim() ||
    readEnvValueFromFile(serverEnvPath, key) ||
    readEnvValueFromFile(localEnvPath, key) ||
    fallback
  );
}

function parseMaxAgeSec(cacheControlHeader) {
  const m = String(cacheControlHeader || '').match(/max-age=(\d+)/i);
  return m ? Math.max(60, parseInt(m[1], 10)) : 3600;
}

async function fetchGoogleCerts(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && cachedCerts && now < cachedCertsExpiresAt) {
    return cachedCerts;
  }

  const res = await fetch(GOOGLE_CERTS_URL, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch Firebase public certs: HTTP ${res.status}`);
  }
  const certs = await res.json();
  const maxAgeSec = parseMaxAgeSec(res.headers.get('cache-control'));
  cachedCerts = certs;
  cachedCertsExpiresAt = now + maxAgeSec * 1000;
  return certs;
}

function decodeBase64UrlJson(segment) {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const raw = Buffer.from(padded, 'base64').toString('utf8');
  return JSON.parse(raw);
}

/**
 * Verifies a Firebase ID token (RS256 JWT) using Google's public x509 certificates.
 * Zero external npm dependencies.
 */
export async function verifyFirebaseIdToken(idToken) {
  if (!idToken || typeof idToken !== 'string') {
    throw new Error('Missing Firebase ID token');
  }
  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed JWT');
  }

  const [headerB64, payloadB64, signatureB64] = parts;
  let header;
  let payload;
  try {
    header = decodeBase64UrlJson(headerB64);
    payload = decodeBase64UrlJson(payloadB64);
  } catch {
    throw new Error('Invalid JWT encoding');
  }

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported JWT algorithm or missing kid');
  }

  const projectId = getEnvSetting('FIREBASE_PROJECT_ID', DEFAULT_PROJECT_ID);
  const nowSec = Math.floor(Date.now() / 1000);

  if (payload.aud !== projectId) {
    throw new Error('Invalid token audience');
  }
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) {
    throw new Error('Invalid token issuer');
  }
  if (typeof payload.sub !== 'string' || !payload.sub || payload.sub.length > 128) {
    throw new Error('Invalid token subject');
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec - 30) {
    throw new Error('Token expired');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) {
    throw new Error('Token issued in the future');
  }

  let certs = await fetchGoogleCerts(false);
  let pem = certs?.[header.kid];
  if (!pem) {
    certs = await fetchGoogleCerts(true);
    pem = certs?.[header.kid];
  }
  if (!pem) {
    throw new Error('Unknown signing key');
  }

  const signingInput = `${headerB64}.${payloadB64}`;
  const sigNorm = signatureB64.replace(/-/g, '+').replace(/_/g, '/');
  const sigBuf = Buffer.from(sigNorm + '='.repeat((4 - (sigNorm.length % 4)) % 4), 'base64');

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(signingInput);
  verifier.end();
  const isValid = verifier.verify(pem, sigBuf);
  if (!isValid) {
    throw new Error('Invalid token signature');
  }

  return payload;
}

export function isAdminDecodedToken(decoded) {
  if (!decoded || typeof decoded !== 'object') return false;
  if (decoded.admin === true) return true;

  const allowedUids = getEnvSetting('ADMIN_UIDS', '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (allowedUids.length > 0 && allowedUids.includes(decoded.sub)) {
    return true;
  }

  const allowedEmails = getEnvSetting('ADMIN_EMAILS', '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const email = typeof decoded.email === 'string' ? decoded.email.trim().toLowerCase() : '';
  if (email && decoded.email_verified !== false && allowedEmails.includes(email)) {
    return true;
  }

  return false;
}

export async function authenticateAdminRequest(req) {
  const authHeader = String(req?.headers?.authorization || '').trim();
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    return { ok: false, status: 401, error: 'Authorization Bearer token required' };
  }

  try {
    const decoded = await verifyFirebaseIdToken(match[1].trim());
    if (!isAdminDecodedToken(decoded)) {
      return { ok: false, status: 403, error: 'Admin privileges required' };
    }
    return {
      ok: true,
      user: {
        uid: decoded.sub,
        email: typeof decoded.email === 'string' ? decoded.email : '',
        hasAdminClaim: decoded.admin === true,
      },
    };
  } catch (err) {
    return { ok: false, status: 401, error: err?.message || 'Invalid Firebase ID token' };
  }
}
