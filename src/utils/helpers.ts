import React from 'react';

export const PLAYBACK_SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');

export function buildOptimizedImgUrl(path: string | null | undefined, width = 342): string | null {
  if (!path || typeof path !== 'string') return null;
  const clean = path.trim();
  if (!clean) return null;
  if (clean.startsWith('http://') || clean.startsWith('https://')) return clean;
  const normalized = clean.startsWith('/') ? clean : `/${clean}`;
  if (API_BASE_URL) {
    return `${API_BASE_URL}/api/img?p=${encodeURIComponent(normalized)}&w=${width}`;
  }
  if (import.meta.env.PROD) {
    return `https://image.tmdb.org/t/p/w${width}${normalized}`;
  }
  return `/api/img?p=${encodeURIComponent(normalized)}&w=${width}`;
}

const FALLBACK_POSTER_SVG =
  'data:image/svg+xml;charset=utf-8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 342 513"><rect width="342" height="513" fill="#18181f"/><path d="M126 216h90v81h-90z" fill="none" stroke="#3c3c4a" stroke-width="4"/><circle cx="151" cy="242" r="9" fill="#3c3c4a"/><path d="M132 287l28-28 20 18 14-12 16 22z" fill="#3c3c4a"/></svg>'
  );

export function handleImageError(e: React.SyntheticEvent<HTMLImageElement>, width = 342) {
  const target = e.currentTarget;
  const originalSrc = target.getAttribute('src') || '';
  if (!target.dataset.retried && originalSrc.includes('/api/img')) {
    target.dataset.retried = 'true';
    const sep = originalSrc.includes('?') ? '&' : '?';
    target.src = `${originalSrc}${sep}retry=1`;
    return;
  }
  if (!target.dataset.fallbackApplied) {
    target.dataset.fallbackApplied = 'true';
    const match = originalSrc.match(/[?&]p=([^&]+)/);
    if (match) {
      const decodedPath = decodeURIComponent(match[1]);
      target.src = `https://image.tmdb.org/t/p/w${width}${decodedPath.startsWith('/') ? decodedPath : `/${decodedPath}`}`;
      return;
    }
  }
  if (!target.dataset.svgFallbackApplied) {
    target.dataset.svgFallbackApplied = 'true';
    target.classList.add('is-loaded', 'is-fallback');
    target.parentElement?.classList.add('is-loaded');
    target.src = FALLBACK_POSTER_SVG;
  }
}

export function handleImageLoad(e: React.SyntheticEvent<HTMLImageElement>) {
  e.currentTarget.classList.add('is-loaded');
  e.currentTarget.parentElement?.classList.add('is-loaded');
}

export function syncImageLoadedState(img: HTMLImageElement | null) {
  if (img && img.complete && img.naturalWidth > 0) {
    img.classList.add('is-loaded');
    img.parentElement?.classList.add('is-loaded');
  }
}

export function extractVideoFileName(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl, window.location.origin);
    const segments = parsed.pathname.split('/').filter(Boolean);
    if (segments.length > 0) {
      const last = decodeURIComponent(segments[segments.length - 1]);
      if (last.trim()) {
        return last;
      }
    }
    return parsed.hostname || rawUrl;
  } catch {
    const clean = rawUrl.split('?')[0].split('#')[0];
    const parts = clean.split('/').filter(Boolean);
    return parts.length > 0 ? parts[parts.length - 1] : rawUrl;
  }
}

export function parsePositiveIntId(raw: string | number | null | undefined): number | null {
  if (typeof raw === 'number') {
    return Number.isSafeInteger(raw) && raw > 0 ? raw : null;
  }
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const totalSeconds = Math.floor(seconds);
  const hrs = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;

  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  if (hrs > 0) {
    return `${hrs}:${mm}:${ss}`;
  }
  return `${mm}:${ss}`;
}

export function pluralizeRu(n: number, one: string, few: string, many: string): string {
  const abs = Math.abs(n) % 100;
  const last = abs % 10;
  if (abs > 10 && abs < 20) return many;
  if (last > 1 && last < 5) return few;
  if (last === 1) return one;
  return many;
}

export function formatBufferedAhead(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return '(+0 сек)';
  }
  const totalSeconds = Math.floor(seconds);
  if (totalSeconds < 60) {
    return `(+${totalSeconds} сек)`;
  }
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  const minLabel = pluralizeRu(mins, 'минута', 'минуты', 'минут');
  if (secs === 0) {
    return `(+${mins} ${minLabel})`;
  }
  const secLabel = pluralizeRu(secs, 'секунда', 'секунды', 'секунд');
  return `(+${mins} ${minLabel} ${secs} ${secLabel})`;
}
