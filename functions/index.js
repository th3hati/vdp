import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { onRequest } from 'firebase-functions/v2/https';
import { Resvg } from '@resvg/resvg-js';

initializeApp();
const db = getFirestore();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FONT_REGULAR = path.join(__dirname, 'fonts', 'Roboto-Regular.ttf');
const FONT_BOLD = path.join(__dirname, 'fonts', 'Roboto-Bold.ttf');
const CREATOR_UID = 'TYgWuNdDFJZJCPV8law0HAcBWO12';

let cachedIndexHtml = null;
let cachedIndexHtmlAt = 0;

function escapeXml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function approxTextWidth(text, fontSize) {
  let width = 0;
  for (const ch of String(text || '')) {
    if ('il1|.,:;! '.includes(ch)) width += fontSize * 0.32;
    else if ('mwMWШЩЮЖ@'.includes(ch)) width += fontSize * 0.85;
    else width += fontSize * 0.56;
  }
  return width;
}

async function resolveProfileBySlugOrUid(idOrUsername) {
  const cleaned = decodeURIComponent(String(idOrUsername || '')).trim();
  if (!cleaned) return null;

  const lower = cleaned.toLowerCase().replace(/^@+/, '');
  let targetUid = null;

  if (/^[a-z0-9_-]{3,24}$/.test(lower)) {
    try {
      const unameSnap = await db.collection('usernames').doc(lower).get();
      if (unameSnap.exists) {
        const uid = unameSnap.data()?.uid;
        if (typeof uid === 'string' && uid) targetUid = uid;
      }
    } catch {}
  }

  const candidateUid = targetUid || cleaned;
  const profileSnap = await db.collection('publicProfiles').doc(candidateUid).get();
  if (!profileSnap.exists) return null;
  return profileSnap.data();
}

const ALLOWED_HOSTS = new Set([
  'vdp.thehati.com',
  'vdp-thehati.web.app',
  'vdp-thehati.firebaseapp.com',
]);

function isSafePublicHttpsUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (
      !host ||
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host === 'metadata.google.internal' ||
      host === 'metadata'
    ) {
      return false;
    }
    // Block IPv4 private, loopback, link-local, metadata (169.254.x.x), CGNAT, multicast
    if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) {
      const parts = host.split('.').map(Number);
      if (parts.some((n) => n < 0 || n > 255)) return false;
      const [a, b] = parts;
      if (
        a === 0 ||
        a === 10 ||
        a === 127 ||
        a === 169 && b === 254 ||
        a === 172 && b >= 16 && b <= 31 ||
        a === 192 && b === 168 ||
        a === 100 && b >= 64 && b <= 127 ||
        a >= 224
      ) {
        return false;
      }
    }
    // Block IPv6 loopback, link-local, unique-local, IPv4-mapped
    if (host.includes(':')) {
      if (
        host === '::1' ||
        host === '::' ||
        host.startsWith('fe80:') ||
        host.startsWith('fc') ||
        host.startsWith('fd') ||
        host.startsWith('::ffff:')
      ) {
        return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

async function resolveMediaToDataUri(uid, rawUrl) {
  if (!rawUrl) return '';
  try {
    let resolved = String(rawUrl).trim();
    if (resolved.startsWith('vdp-media://') && uid) {
      const parsed = new URL(resolved.replace('vdp-media://', 'https://vdp-media/'));
      const slot = parsed.hostname === 'banner' ? 'banner' : 'avatar';
      const count = Math.min(40, Math.max(0, Number(parsed.searchParams.get('n') || 0)));
      if (count <= 0) return '';
      const snaps = await Promise.all(
        Array.from({ length: count }, (_, idx) =>
          db.collection('publicProfiles').doc(uid).collection('mediaChunks').doc(`${slot}_${idx}`).get()
        )
      );
      resolved = snaps.map((s) => (s.exists ? String(s.data()?.data || '') : '')).join('');
    }

    if (/^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[a-zA-Z0-9+/=\s]+$/i.test(resolved)) {
      return resolved;
    }

    if (isSafePublicHttpsUrl(resolved)) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 3500);
      try {
        const res = await fetch(resolved, {
          signal: ctrl.signal,
          redirect: 'error',
        });
        if (!res.ok) return '';
        const contentType = (res.headers.get('content-type') || '').toLowerCase();
        if (!/^image\/(?:png|jpeg|jpg|webp|gif)\b/.test(contentType)) return '';
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length > 4 * 1024 * 1024) return '';
        return `data:${contentType.split(';')[0]};base64,${buf.toString('base64')}`;
      } finally {
        clearTimeout(timer);
      }
    }
  } catch {}
  return '';
}

function parseBannerGradientColors(bannerUrl) {
  const s = String(bannerUrl || '');
  const matches = s.match(/#[0-9a-fA-F]{6}/g);
  if (matches && matches.length >= 2) {
    return [matches[0], matches[1]];
  }
  return ['#423107', '#16161a'];
}

function getProfileBadges(profile) {
  const badges = [];
  const uname = String(profile?.username || '').trim().toLowerCase();
  if (profile?.uid === CREATOR_UID || uname === 'thehati') {
    badges.push('creator');
  }
  badges.push('beta');
  return badges;
}

function buildOgSvg({ displayName, username, avatarDataUri, bannerDataUri, bannerRaw, badges }) {
  const safeName = escapeXml(displayName || 'Пользователь');
  const handleText = username ? `@${username}` : 'VDP Профиль';
  const safeHandle = escapeXml(handleText);
  const initial = escapeXml((displayName || 'V').slice(0, 1).toUpperCase());
  const [gradStart, gradEnd] = parseBannerGradientColors(bannerRaw);

  const handleWidth = approxTextWidth(handleText, 30);
  const dotX = 82 + handleWidth + 18;
  let badgeStartX = dotX + 26;

  const badgeSvgParts = badges.map((kind) => {
    const cx = badgeStartX + 18;
    const cy = 532;
    badgeStartX += 46;
    if (kind === 'creator') {
      return `
        <circle cx="${cx}" cy="${cy}" r="18" fill="#f5b400" />
        <path d="M${cx - 8} ${cy + 5} L${cx - 9} ${cy - 4} L${cx - 4} ${cy} L${cx} ${cy - 7} L${cx + 4} ${cy} L${cx + 9} ${cy - 4} L${cx + 8} ${cy + 5} Z"
              fill="none" stroke="#16161a" stroke-width="2.1" stroke-linejoin="round" stroke-linecap="round"/>
      `;
    }
    return `
      <circle cx="${cx}" cy="${cy}" r="18" fill="#0d0d10" stroke="rgba(255,255,255,0.28)" stroke-width="1.5" />
      <path d="M${cx - 6} ${cy + 6} L${cx + 2} ${cy - 2} M${cx + 1} ${cy - 6} A4.5 4.5 0 1 0 ${cx + 6} ${cy - 1} L${cx + 3} ${cy - 3} Z"
            fill="none" stroke="#ffffff" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/>
    `;
  });

  const bannerElement = bannerDataUri
    ? `<image href="${escapeXml(bannerDataUri)}" x="24" y="24" width="1152" height="296" preserveAspectRatio="xMidYMid slice" clip-path="url(#bannerClip)" />`
    : `<rect x="24" y="24" width="1152" height="296" fill="url(#bannerGrad)" clip-path="url(#bannerClip)" />`;

  const avatarElement = avatarDataUri
    ? `<image href="${escapeXml(avatarDataUri)}" x="82" y="226" width="176" height="176" preserveAspectRatio="xMidYMid slice" clip-path="url(#avatarClip)" />`
    : `<circle cx="170" cy="314" r="88" fill="#26262e" />
       <text x="170" y="336" text-anchor="middle" font-family="Roboto" font-weight="700" font-size="68" fill="#ffffff">${initial}</text>`;

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <defs>
    <linearGradient id="bannerGrad" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${escapeXml(gradStart)}" />
      <stop offset="100%" stop-color="${escapeXml(gradEnd)}" />
    </linearGradient>
    <clipPath id="cardClip">
      <rect x="24" y="24" width="1152" height="582" rx="28" ry="28" />
    </clipPath>
    <clipPath id="bannerClip">
      <rect x="24" y="24" width="1152" height="296" />
    </clipPath>
    <clipPath id="avatarClip">
      <circle cx="170" cy="314" r="88" />
    </clipPath>
  </defs>

  <rect width="1200" height="630" fill="#111114" />

  <g clip-path="url(#cardClip)">
    <rect x="24" y="24" width="1152" height="582" fill="#17171b" />
    ${bannerElement}
    <rect x="24" y="320" width="1152" height="286" fill="#17171b" />
  </g>

  <rect x="24" y="24" width="1152" height="582" rx="28" ry="28" fill="none" stroke="rgba(255,255,255,0.10)" stroke-width="2" />

  <circle cx="170" cy="314" r="95" fill="#17171b" />
  ${avatarElement}
  <circle cx="170" cy="314" r="91" fill="none" stroke="#17171b" stroke-width="8" />

  <text x="82" y="478" font-family="Roboto" font-weight="700" font-size="54" fill="#ffffff">${safeName}</text>
  <text x="82" y="542" font-family="Roboto" font-weight="400" font-size="30" fill="#9ca3af">${safeHandle}</text>
  <circle cx="${dotX}" cy="532" r="3.5" fill="#6b7280" />
  ${badgeSvgParts.join('\n')}
</svg>`;
}

async function getBaseIndexHtml(req) {
  const now = Date.now();
  if (cachedIndexHtml && now - cachedIndexHtmlAt < 60_000) {
    return cachedIndexHtml;
  }
  const res = await fetch('https://vdp-thehati.web.app/index.html');
  if (!res.ok) {
    throw new Error(`Failed to fetch index.html: ${res.status}`);
  }
  cachedIndexHtml = await res.text();
  cachedIndexHtmlAt = now;
  return cachedIndexHtml;
}

export const userOg = onRequest(
  { region: 'us-central1', memory: '512MiB', timeoutSeconds: 30 },
  async (req, res) => {
    const reqPath = req.path || '/';

    // 1. OG Image endpoint: /api/og/user/<id>
    const ogMatch = reqPath.match(/^\/api\/og\/user\/([^/]+)\/?$/);
    if (ogMatch) {
      const id = ogMatch[1];
      try {
        const profile = await resolveProfileBySlugOrUid(id);
        const displayName = profile?.displayName || 'Пользователь VDP';
        const username = profile?.username || '';
        const badges = profile ? getProfileBadges(profile) : ['beta'];

        const [avatarDataUri, bannerDataUri] = await Promise.all([
          profile?.photoURL ? resolveMediaToDataUri(profile.uid, profile.photoURL) : '',
          profile?.bannerURL && !String(profile.bannerURL).startsWith('linear-gradient')
            ? resolveMediaToDataUri(profile.uid, profile.bannerURL)
            : '',
        ]);

        const svg = buildOgSvg({
          displayName,
          username,
          avatarDataUri,
          bannerDataUri,
          bannerRaw: profile?.bannerURL || '',
          badges,
        });

        const resvg = new Resvg(svg, {
          fitTo: { mode: 'width', value: 1200 },
          font: {
            fontFiles: [FONT_REGULAR, FONT_BOLD],
            loadSystemFonts: false,
            defaultFontFamily: 'Roboto',
          },
        });
        const pngData = resvg.render();
        const pngBuffer = pngData.asPng();

        res.set('Content-Type', 'image/png');
        res.set('Cache-Control', 'public, max-age=300, s-maxage=600');
        res.status(200).send(pngBuffer);
      } catch (err) {
        console.error('OG image render error:', err);
        res.status(500).send('Failed to render OG image');
      }
      return;
    }

    // 2. HTML Meta Injection for /user/<id> and /user/<id>/<tab>
    const userMatch = reqPath.match(
      /^\/user\/([^/]+)(?:\/(history|ratings|achievements|friends))?\/?$/i
    );
    const userIdOrSlug = userMatch ? userMatch[1] : '';

    try {
      const [html, profile] = await Promise.all([
        getBaseIndexHtml(req),
        userIdOrSlug ? resolveProfileBySlugOrUid(userIdOrSlug) : Promise.resolve(null),
      ]);

      const rawHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
        .split(',')[0]
        .trim()
        .toLowerCase();
      const safeHost = ALLOWED_HOSTS.has(rawHost) ? rawHost : 'vdp.thehati.com';
      const origin = `https://${safeHost}`;
      const slug = profile?.username || profile?.uid || decodeURIComponent(userIdOrSlug);
      const displayName = profile?.displayName || 'Профиль VDP';
      const handleSuffix = profile?.username ? ` (@${profile.username})` : '';
      const title = `${displayName}${handleSuffix} — VDP`;
      const description =
        (profile?.bio && String(profile.bio).trim()) ||
        `Смотрите профиль ${displayName} на VDP`;
      const pageUrl = `${origin}/user/${encodeURIComponent(slug)}`;
      const ogImageUrl = `${origin}/api/og/user/${encodeURIComponent(slug)}`;

      const metaTags = `
    <meta property="og:type" content="profile" />
    <meta property="og:site_name" content="VDP" />
    <meta property="og:title" content="${escapeXml(title)}" />
    <meta property="og:description" content="${escapeXml(description)}" />
    <meta property="og:url" content="${escapeXml(pageUrl)}" />
    <meta property="og:image" content="${escapeXml(ogImageUrl)}" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${escapeXml(title)}" />
    <meta name="twitter:description" content="${escapeXml(description)}" />
    <meta name="twitter:image" content="${escapeXml(ogImageUrl)}" />`;

      const patchedHtml = html
        .replace(/<title>.*?<\/title>/i, `<title>${escapeXml(title)}</title>${metaTags}`);

      res.set('Content-Type', 'text/html; charset=utf-8');
      res.set('Cache-Control', 'public, max-age=60, s-maxage=120');
      res.status(200).send(patchedHtml);
    } catch (err) {
      console.error('User page OG error:', err);
      res.redirect(302, '/');
    }
  }
);
