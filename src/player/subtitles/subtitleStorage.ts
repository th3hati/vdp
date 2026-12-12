import {
  DEFAULT_SUBTITLE_STYLE,
  type EpisodeSubtitlePref,
  type SubtitleBackgroundMode,
  type SubtitleColorHex,
  type SubtitleFontSize,
  type SubtitleStyleSettings,
} from './subtitleTypes';

const STYLE_STORAGE_KEY = 'vdp_subtitle_style_v1';
const EPISODE_PREFS_STORAGE_KEY = 'vdp_subtitle_prefs_v1';
const MAX_EPISODE_PREFS = 150;

const VALID_FONT_SIZES = new Set<SubtitleFontSize>(['sm', 'md', 'lg', 'xl']);
const VALID_BACKGROUNDS = new Set<SubtitleBackgroundMode>(['none', 'semi', 'solid']);
const VALID_COLORS = new Set<SubtitleColorHex>(['#ffffff', '#ffe566', '#a8f0ff']);

function safeGetStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function roundSubtitleOffset(offsetSec: number): number {
  if (!Number.isFinite(offsetSec)) return 0;
  return Math.round(offsetSec * 20) / 20;
}

export function loadSubtitleStyle(): SubtitleStyleSettings {
  const storage = safeGetStorage();
  if (!storage) return { ...DEFAULT_SUBTITLE_STYLE };
  try {
    const raw = storage.getItem(STYLE_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SUBTITLE_STYLE };
    const parsed = JSON.parse(raw) as Partial<SubtitleStyleSettings>;
    const fontSize = VALID_FONT_SIZES.has(parsed.fontSize as SubtitleFontSize)
      ? (parsed.fontSize as SubtitleFontSize)
      : DEFAULT_SUBTITLE_STYLE.fontSize;
    const background = VALID_BACKGROUNDS.has(parsed.background as SubtitleBackgroundMode)
      ? (parsed.background as SubtitleBackgroundMode)
      : DEFAULT_SUBTITLE_STYLE.background;
    const color = VALID_COLORS.has(parsed.color as SubtitleColorHex)
      ? (parsed.color as SubtitleColorHex)
      : DEFAULT_SUBTITLE_STYLE.color;
    const rawMargin = Number(parsed.bottomMargin);
    const bottomMargin = Number.isFinite(rawMargin)
      ? Math.max(0, Math.min(140, Math.round(rawMargin)))
      : DEFAULT_SUBTITLE_STYLE.bottomMargin;
    const bold = typeof parsed.bold === 'boolean' ? parsed.bold : DEFAULT_SUBTITLE_STYLE.bold;
    return { fontSize, bottomMargin, background, color, bold };
  } catch {
    return { ...DEFAULT_SUBTITLE_STYLE };
  }
}

export function saveSubtitleStyle(style: SubtitleStyleSettings): void {
  const storage = safeGetStorage();
  if (!storage) return;
  try {
    storage.setItem(STYLE_STORAGE_KEY, JSON.stringify(style));
  } catch {
    // Ignore storage quota errors
  }
}

export function buildSubtitleMediaKey(
  imdbId: string | null | undefined,
  tmdbId: number | null | undefined,
  isSeries: boolean,
  season?: number,
  episode?: number
): string | null {
  const idPart = imdbId?.trim() || (typeof tmdbId === 'number' && tmdbId > 0 ? `tmdb:${tmdbId}` : '');
  if (!idPart) return null;
  if (isSeries) {
    const s = typeof season === 'number' && season > 0 ? season : 1;
    const e = typeof episode === 'number' && episode > 0 ? episode : 1;
    return `${idPart}:s${s}:e${e}`;
  }
  return `${idPart}:movie`;
}

function readAllPrefs(): Record<string, EpisodeSubtitlePref> {
  const storage = safeGetStorage();
  if (!storage) return {};
  try {
    const raw = storage.getItem(EPISODE_PREFS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, EpisodeSubtitlePref>) : {};
  } catch {
    return {};
  }
}

export function loadEpisodeSubtitlePref(mediaKey: string | null): EpisodeSubtitlePref | null {
  if (!mediaKey) return null;
  const all = readAllPrefs();
  const pref = all[mediaKey];
  if (!pref || typeof pref !== 'object') return null;
  return {
    trackKey: typeof pref.trackKey === 'string' ? pref.trackKey : null,
    kind: pref.kind,
    lang: pref.lang,
    label: pref.label,
    externalId: pref.externalId,
    subIndex: typeof pref.subIndex === 'number' ? pref.subIndex : undefined,
    offsetSec: roundSubtitleOffset(Number(pref.offsetSec) || 0),
    updatedAt: Number(pref.updatedAt) || 0,
  };
}

export function saveEpisodeSubtitlePref(
  mediaKey: string | null,
  pref: Omit<EpisodeSubtitlePref, 'updatedAt'>
): void {
  if (!mediaKey) return;
  const storage = safeGetStorage();
  if (!storage) return;
  try {
    const all = readAllPrefs();
    all[mediaKey] = {
      ...pref,
      offsetSec: roundSubtitleOffset(pref.offsetSec),
      updatedAt: Date.now(),
    };
    const entries = Object.entries(all);
    if (entries.length > MAX_EPISODE_PREFS) {
      entries.sort((a, b) => (b[1]?.updatedAt || 0) - (a[1]?.updatedAt || 0));
      const trimmed = Object.fromEntries(entries.slice(0, MAX_EPISODE_PREFS));
      storage.setItem(EPISODE_PREFS_STORAGE_KEY, JSON.stringify(trimmed));
      return;
    }
    storage.setItem(EPISODE_PREFS_STORAGE_KEY, JSON.stringify(all));
  } catch {
    // Ignore storage quota errors
  }
}
