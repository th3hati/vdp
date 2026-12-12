import type { ExternalSubtitleItem, SubtitleCue, SubtitleFormat } from './subtitleTypes';

const VOICEOVER_TAG_PATTERNS: Array<{ tag: string; re: RegExp }> = [
  { tag: 'LostFilm', re: /\blost[\s._-]*film\b/i },
  { tag: 'Кубик в кубе', re: /\b(?:kubik|кубик(?:\s*в\s*кубе)?)\b/i },
  { tag: 'HDRezka', re: /\b(?:hdrezka|rezka)\b/i },
  { tag: 'RHS', re: /\b(?:rhs|red\s*head\s*sound)\b/i },
  { tag: 'AlexFilm', re: /\balex[\s._-]*film\b/i },
  { tag: 'NewStudio', re: /\bnew[\s._-]*studio\b/i },
  { tag: 'Amedia', re: /\bamedia(?:teka)?\b/i },
  { tag: 'AniDUB', re: /\banidub\b/i },
  { tag: 'AniLibria', re: /\banilibria\b/i },
  { tag: 'Fansub', re: /\bfansub\b/i },
  { tag: 'Netflix', re: /\b(?:netflix|nf)\b/i },
  { tag: 'AppleTV', re: /\b(?:apple[\s._-]*tv\+?|atvp)\b/i },
  { tag: 'AMZN', re: /\b(?:amzn|amazon|prime)\b/i },
  { tag: 'Disney+', re: /\b(?:dsnp|disney\+?)\b/i },
  { tag: 'WEB-DL', re: /\bweb[\s._-]*dl\b/i },
  { tag: 'WEBRip', re: /\bweb[\s._-]*rip\b/i },
  { tag: 'BluRay', re: /\b(?:blu[\s._-]*ray|bd[\s._-]*rip|remux)\b/i },
];

/**
 * Decodes raw subtitle file bytes as UTF-8 first, falling back to Windows-1251 for legacy Cyrillic files.
 */
export function decodeSubtitleBuffer(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    try {
      text = new TextDecoder('windows-1251').decode(bytes);
    } catch {
      text = new TextDecoder('utf-8').decode(bytes);
    }
  }
  return text.replace(/^\uFEFF/, '');
}

function parseFlexibleTimestamp(raw: string): number {
  const clean = raw.trim().replace(',', '.');
  const match = clean.match(/^(?:(\d{1,3}):)?(\d{1,2}):(\d{1,2})(?:\.(\d{1,3}))?$/);
  if (!match) return Number.NaN;
  const hours = match[1] ? Number(match[1]) : 0;
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);
  const msRaw = match[4] ? match[4].padEnd(3, '0').slice(0, 3) : '000';
  const ms = Number(msRaw);
  if (
    !Number.isFinite(hours) ||
    !Number.isFinite(minutes) ||
    !Number.isFinite(seconds) ||
    !Number.isFinite(ms)
  ) {
    return Number.NaN;
  }
  return hours * 3600 + minutes * 60 + seconds + ms / 1000;
}

function parseAssTimestamp(raw: string): number {
  const match = raw.trim().match(/^(\d{1,3}):(\d{2}):(\d{2})[.:](\d{1,3})$/);
  if (!match) return Number.NaN;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);
  const fracRaw = match[4];
  const ms = fracRaw.length === 3 ? Number(fracRaw) : Number(fracRaw.padEnd(2, '0').slice(0, 2)) * 10;
  return hours * 3600 + minutes * 60 + seconds + ms / 1000;
}

function sanitizeCueText(raw: string, isAss = false): string {
  let text = raw;
  if (isAss) {
    text = text
      .replace(/\\N/g, '\n')
      .replace(/\\n/g, '\n')
      .replace(/\\h/g, ' ')
      .replace(/\{[^}]*\}/g, '');
  } else {
    text = text.replace(/\{\\[^}]*\}/g, '');
  }
  text = text
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?[a-zA-Z][^>]*>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ');

  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line, idx, arr) => line.length > 0 || (idx > 0 && idx < arr.length - 1))
    .join('\n')
    .trim();
}

function detectFormat(normalizedText: string, hint?: SubtitleFormat): SubtitleFormat {
  if (hint) return hint;
  if (/^\s*WEBVTT(?:\b|\s|$)/i.test(normalizedText)) return 'vtt';
  if (/^\s*\[(?:Script Info|Events)\]/im.test(normalizedText) || /^Dialogue:\s*/im.test(normalizedText)) {
    return 'ass';
  }
  return 'srt';
}

function parseAssText(text: string): Array<Omit<SubtitleCue, 'id'>> {
  const cues: Array<Omit<SubtitleCue, 'id'>> = [];
  const lines = text.split('\n');
  let startIdx = 1;
  let endIdx = 2;
  let textIdx = 9;
  let inEvents = !/\[Events\]/i.test(text);

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith('[')) {
      inEvents = /^\[Events\]$/i.test(line);
      continue;
    }
    if (!inEvents) continue;

    if (/^Format:\s*/i.test(line)) {
      const cols = line
        .replace(/^Format:\s*/i, '')
        .split(',')
        .map((col) => col.trim().toLowerCase());
      const s = cols.indexOf('start');
      const e = cols.indexOf('end');
      const t = cols.indexOf('text');
      if (s >= 0) startIdx = s;
      if (e >= 0) endIdx = e;
      if (t >= 0) textIdx = t;
      continue;
    }

    if (!/^Dialogue:\s*/i.test(line)) continue;
    const payload = line.replace(/^Dialogue:\s*/i, '');
    const parts: string[] = [];
    let cursor = 0;
    for (let col = 0; col < textIdx; col++) {
      const comma = payload.indexOf(',', cursor);
      if (comma === -1) break;
      parts.push(payload.slice(cursor, comma));
      cursor = comma + 1;
    }
    parts.push(payload.slice(cursor));

    if (parts.length <= Math.max(startIdx, endIdx, textIdx)) continue;
    const startSec = parseAssTimestamp(parts[startIdx]);
    const endSec = parseAssTimestamp(parts[endIdx]);
    if (!Number.isFinite(startSec) || !Number.isFinite(endSec) || endSec <= startSec) continue;

    const clean = sanitizeCueText(parts[textIdx], true);
    if (!clean) continue;
    cues.push({ startSec, endSec, text: clean });
  }

  return cues;
}

function parseSrtOrVttText(text: string): Array<Omit<SubtitleCue, 'id'>> {
  const cues: Array<Omit<SubtitleCue, 'id'>> = [];
  const blocks = text.split(/\n{2,}/);

  for (const block of blocks) {
    const lines = block.split('\n').map((l) => l.trimEnd());
    while (lines.length > 0 && !lines[0].trim()) lines.shift();
    if (lines.length === 0) continue;

    const firstTrimmed = lines[0].trim();
    if (
      /^WEBVTT(?:\b|\s|$)/i.test(firstTrimmed) ||
      /^NOTE(?:\b|\s|$)/i.test(firstTrimmed) ||
      /^STYLE(?:\b|\s|$)/i.test(firstTrimmed) ||
      /^REGION(?:\b|\s|$)/i.test(firstTrimmed)
    ) {
      continue;
    }

    let timingLineIdx = -1;
    for (let i = 0; i < Math.min(lines.length, 3); i++) {
      if (lines[i].includes('-->')) {
        timingLineIdx = i;
        break;
      }
    }
    if (timingLineIdx === -1) continue;

    const timingLine = lines[timingLineIdx];
    const arrowPos = timingLine.indexOf('-->');
    const rawStart = timingLine.slice(0, arrowPos).trim();
    const rawEndPart = timingLine.slice(arrowPos + 3).trim();
    const rawEnd = rawEndPart.split(/\s+/)[0] || '';

    const startSec = parseFlexibleTimestamp(rawStart);
    const endSec = parseFlexibleTimestamp(rawEnd);
    if (!Number.isFinite(startSec) || !Number.isFinite(endSec) || endSec <= startSec) continue;

    const rawBody = lines.slice(timingLineIdx + 1).join('\n');
    const clean = sanitizeCueText(rawBody, false);
    if (!clean) continue;

    cues.push({ startSec, endSec, text: clean });
  }

  return cues;
}

/**
 * Parses SRT, WebVTT, or ASS/SSA subtitle text into sorted plain-text SubtitleCue items.
 */
export function parseSubtitles(rawText: string, formatHint?: SubtitleFormat): SubtitleCue[] {
  if (!rawText || typeof rawText !== 'string') return [];
  const normalized = rawText.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const format = detectFormat(normalized, formatHint);
  const rawCues = format === 'ass' ? parseAssText(normalized) : parseSrtOrVttText(normalized);

  rawCues.sort((a, b) => a.startSec - b.startSec || a.endSec - b.endSec);
  return rawCues.map((cue, idx) => ({
    id: idx + 1,
    startSec: cue.startSec,
    endSec: cue.endSec,
    text: cue.text,
  }));
}

/**
 * Finds all cues active at currentTimeSec (taking offsetSec into account) via binary search.
 */
export function findActiveCues(
  cues: SubtitleCue[],
  currentTimeSec: number,
  offsetSec = 0
): SubtitleCue[] {
  if (!Array.isArray(cues) || cues.length === 0 || !Number.isFinite(currentTimeSec)) {
    return [];
  }

  const target = currentTimeSec - offsetSec;
  let lo = 0;
  let hi = cues.length - 1;
  let rightMostStartIdx = -1;

  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (cues[mid].startSec <= target) {
      rightMostStartIdx = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  if (rightMostStartIdx === -1) return [];

  const active: SubtitleCue[] = [];
  // Scan backwards slightly from upper bound to catch overlapping cues without scanning the whole track.
  const scanStart = Math.max(0, rightMostStartIdx - 12);
  for (let i = scanStart; i <= rightMostStartIdx; i++) {
    const cue = cues[i];
    if (cue.startSec <= target && cue.endSec >= target) {
      active.push(cue);
    }
  }
  return active;
}

export interface SubtitleReleaseMeta {
  voiceoverTag: string;
  releaseLabel: string;
  tags: string[];
  isHearingImpaired: boolean;
  isForced: boolean;
}

/**
 * Extracts studio/voiceover/release metadata from a subtitle filename for grouping and badges.
 */
export function extractSubtitleReleaseMeta(fileName: string): SubtitleReleaseMeta {
  const text = String(fileName || '').trim();
  const tags: string[] = [];
  for (const { tag, re } of VOICEOVER_TAG_PATTERNS) {
    if (re.test(text)) {
      tags.push(tag);
    }
  }
  const isHearingImpaired = /\b(?:sdh|hi)\b|hearing[\s._-]*impaired|глухих/i.test(text);
  const isForced = /\bforced\b|форсир|надписи/i.test(text);
  if (isHearingImpaired) tags.push('SDH');
  if (isForced) tags.push('Forced');

  const voiceoverTag = tags.find((t) => t !== 'SDH' && t !== 'Forced') || '';
  const releaseLabel =
    tags.length > 0
      ? tags.join(' · ')
      : text.replace(/\.(?:srt|vtt|ass|ssa|gz)$/i, '').slice(0, 64);

  return {
    voiceoverTag,
    releaseLabel,
    tags,
    isHearingImpaired,
    isForced,
  };
}

/**
 * Checks whether an external subtitle release tag matches the active voiceover/studio.
 */
export function matchesCurrentVoiceover(
  item: Pick<ExternalSubtitleItem, 'fileName' | 'voiceoverTag' | 'releaseLabel'>,
  currentVoiceover?: string | null
): boolean {
  const voice = String(currentVoiceover || '').trim().toLowerCase();
  if (!voice) return false;
  if (item.voiceoverTag && item.voiceoverTag.toLowerCase() === voice) return true;
  const hay = `${item.fileName} ${item.releaseLabel} ${item.voiceoverTag}`.toLowerCase();
  const normalizedVoice = voice.replace(/\s+/g, '');
  if (normalizedVoice.length >= 3 && hay.replace(/\s+/g, '').includes(normalizedVoice)) {
    return true;
  }
  return false;
}
