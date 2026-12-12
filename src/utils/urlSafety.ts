import type React from 'react';

const SAFE_GRADIENT_RE =
  /^(?:linear-gradient|radial-gradient)\(\s*(?:[a-z0-9\s%.,#-]+)\)$/i;

const FORBIDDEN_CSS_TOKENS_RE = /url\s*\(|expression\s*\(|javascript:|;|[{}<>\\`"']/i;

const SAFE_DATA_IMAGE_HEADER_RE =
  /^data:image\/(?:png|jpeg|jpg|webp|gif)(?:;[a-z0-9._=-]+)*;base64,/i;

const SAFE_SOLID_PRESET_SVG_RE =
  /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 120 120"><rect width="120" height="120" fill="#[0-9a-fA-F]{6}"\/><\/svg>$/;

const SAFE_GRADIENT_GLYPH_SVG_RE =
  /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 120 120"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#[0-9a-fA-F]{6}"\/><stop offset="100%" stop-color="#[0-9a-fA-F]{6}"\/><\/linearGradient><\/defs><rect width="120" height="120" fill="url\(#g\)"\/><text x="60" y="72" text-anchor="middle" font-family="[A-Za-z0-9,_-]+" font-weight="\d{3}" font-size="\d{2}" fill="#[0-9a-fA-F]{6}">[A-Za-z0-9А-Яа-яЁё?!]{1,3}<\/text><\/svg>$/;

const trustedMediaBlobUrls = new Set<string>();

/**
 * Registers a same-origin blob: URL created locally from already-sanitized media bytes
 * (e.g., chunked vdp-media:// avatars/banners loaded from IndexedDB or Firestore).
 */
export function registerTrustedMediaBlobUrl(url: string): string {
  if (url && url.startsWith('blob:')) {
    trustedMediaBlobUrls.add(url);
  }
  return url;
}

export function isTrustedMediaBlobUrl(url: string): boolean {
  return trustedMediaBlobUrls.has(url);
}

function isSafePresetSvgDataUrl(raw: string): boolean {
  const prefix = 'data:image/svg+xml;utf8,';
  if (!raw.toLowerCase().startsWith(prefix)) return false;
  try {
    const decoded = decodeURIComponent(raw.slice(prefix.length));
    return SAFE_SOLID_PRESET_SVG_RE.test(decoded) || SAFE_GRADIENT_GLYPH_SVG_RE.test(decoded);
  } catch {
    return false;
  }
}

/**
 * Validates user-supplied image URLs (photoURL, bannerURL, custom photo blocks)
 * to prevent javascript:/data:text/html XSS, CSS breakouts, and insecure http:// trackers.
 */
export function sanitizeUserImageUrl(raw: string | null | undefined): string {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';

  if (trimmed.startsWith('blob:')) {
    return trustedMediaBlobUrls.has(trimmed) ? trimmed : '';
  }

  if (trimmed.startsWith('vdp-media://')) {
    return /^vdp-media:\/\/(?:avatar|banner)\?[a-z0-9=&_-]+$/i.test(trimmed) ? trimmed : '';
  }

  if (trimmed.toLowerCase().startsWith('data:')) {
    if (isSafePresetSvgDataUrl(trimmed)) {
      return trimmed;
    }
    const headerMatch = trimmed.match(SAFE_DATA_IMAGE_HEADER_RE);
    if (headerMatch) {
      const body = trimmed.slice(headerMatch[0].length);
      if (body.length > 0 && !/[^A-Za-z0-9+/=\s]/.test(body)) {
        return trimmed;
      }
    }
    return '';
  }

  if (trimmed.startsWith('/api/img?')) {
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return '';
    return parsed.toString();
  } catch {
    return '';
  }
}

export function isSafeCssGradient(raw: string | null | undefined): boolean {
  if (!raw || typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (trimmed.length > 240) return false;
  if (FORBIDDEN_CSS_TOKENS_RE.test(trimmed)) return false;
  return SAFE_GRADIENT_RE.test(trimmed);
}

export function sanitizeBannerOrImageValue(raw: string | null | undefined): string {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (isSafeCssGradient(trimmed)) return trimmed;
  return sanitizeUserImageUrl(trimmed);
}

export function escapeCssUrl(url: string): string {
  return url.replace(/[\r\n"()\\]/g, (ch) => `\\${ch.charCodeAt(0).toString(16)} `);
}

export function buildSafeBannerStyle(
  rawBanner: string | null | undefined,
  fallbackCss: string
): React.CSSProperties {
  const trimmed = (rawBanner || '').trim();
  if (!trimmed) {
    return { background: fallbackCss };
  }
  if (isSafeCssGradient(trimmed)) {
    return { background: trimmed };
  }
  const safeUrl = sanitizeUserImageUrl(trimmed);
  if (!safeUrl) {
    return { background: fallbackCss };
  }
  return {
    backgroundImage: `url("${escapeCssUrl(safeUrl)}")`,
    backgroundSize: 'cover',
    backgroundPosition: 'center',
    backgroundRepeat: 'no-repeat',
  };
}

/**
 * Validates ?url=... direct playback parameter so arbitrary javascript:/data:/file: URIs
 * can never be assigned to <video src>.
 */
export function sanitizeDirectPlaybackUrl(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/api/torrent/')) {
    return trimmed;
  }
  try {
    const u = new URL(trimmed);
    if (u.protocol === 'https:') return u.toString();
    if (
      u.protocol === 'http:' &&
      (u.hostname === 'localhost' || u.hostname === '127.0.0.1')
    ) {
      return u.toString();
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Verifies that a base64 GIF data URL actually begins with GIF87a or GIF89a magic bytes.
 */
export function hasValidGifSignature(dataUrl: string): boolean {
  const m = dataUrl.match(/^data:image\/gif(?:;[a-z0-9._=-]+)*;base64,([A-Za-z0-9+/=\s]{1,32})/i);
  if (!m) return false;
  const prefix = m[1].replace(/\s+/g, '').slice(0, 8);
  // "GIF87a" -> "R0lGODdh", "GIF89a" -> "R0lGODlh"
  return prefix === 'R0lGODlh' || prefix === 'R0lGODdh';
}
