import { CUB_TMDB_KEY, getAnimeKitsuEpisodeInfo } from './torrentResolver';
import { getCachedGlobalAppConfig } from './appConfig';
import { IS_PROXIED_TMDB, TMDB_API_BASE } from './tmdb';
import { tr } from './i18n';

export interface ContainerChapter {
  startTime: number;
  endTime: number;
  title: string;
}

export type SkipSegmentType = 'op' | 'ed' | 'recap' | 'mixed-op' | 'mixed-ed';

export interface SkipSegment {
  id: string;
  type: SkipSegmentType;
  startTime: number;
  endTime: number;
  source: 'chapter' | 'introdb' | 'aniskip';
  label: string;
}

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');
const malIdCache = new Map<string, number | null>();
const aniSkipCache = new Map<string, SkipSegment[]>();
const introDbCache = new Map<string, SkipSegment[]>();

export function getSkipSegmentLabel(type: SkipSegmentType, isAnime = true): string {
  switch (type) {
    case 'op':
    case 'mixed-op':
      return isAnime
        ? tr('Пропустить опенинг', 'Skip opening')
        : tr('Пропустить заставку', 'Skip intro');
    case 'ed':
    case 'mixed-ed':
      return isAnime
        ? tr('Пропустить эндинг', 'Skip ending')
        : tr('Пропустить титры', 'Skip credits');
    case 'recap':
      return tr('Пропустить повтор', 'Skip recap');
  }
}

export function getSkipSegmentOsdMessage(type: SkipSegmentType): string {
  switch (type) {
    case 'op':
    case 'mixed-op':
      return tr('Опенинг пропущен', 'Opening skipped');
    case 'ed':
    case 'mixed-ed':
      return tr('Эндинг пропущен', 'Ending skipped');
    case 'recap':
      return tr('Повтор пропущен', 'Recap skipped');
  }
}

const OP_CHAPTER_RE =
  /^(op(\s*\d*)?|opening(\s*\d*)?|intro|опенинг(\s*\d*)?|заставка)$/i;
const OP_CHAPTER_BROAD_RE = /(\b(op\s*\d*|opening|intro)\b|(?:опенинг|заставка))/i;
const ED_CHAPTER_RE =
  /^(ed(\s*\d*)?|ending(\s*\d*)?|outro|credits|эндинг(\s*\d*)?|титр[ыа]?)$/i;
const ED_CHAPTER_BROAD_RE = /(\b(ed\s*\d*|ending|outro|credits)\b|(?:эндинг|титр[ыа]?))/i;
const RECAP_CHAPTER_RE =
  /^(recap|previously|повтор|краткое содержание|превью|preview)$/i;
const RECAP_CHAPTER_BROAD_RE = /(\b(recap|preview)\b|(?:повтор|превью))/i;

export function parseChaptersToSkipSegments(
  chapters: ContainerChapter[]
): SkipSegment[] {
  if (!Array.isArray(chapters) || chapters.length === 0) return [];

  const segments: SkipSegment[] = [];
  for (let i = 0; i < chapters.length; i++) {
    const ch = chapters[i];
    const title = (ch.title || '').trim();
    if (!title) continue;

    const dur = ch.endTime - ch.startTime;
    if (!Number.isFinite(dur) || dur < 10 || dur > 300) continue;

    let type: SkipSegmentType | null = null;
    if (
      (OP_CHAPTER_RE.test(title) || OP_CHAPTER_BROAD_RE.test(title)) &&
      dur >= 15 &&
      dur <= 240
    ) {
      type = 'op';
    } else if (
      (ED_CHAPTER_RE.test(title) || ED_CHAPTER_BROAD_RE.test(title)) &&
      dur >= 15 &&
      dur <= 240
    ) {
      type = 'ed';
    } else if (
      RECAP_CHAPTER_RE.test(title) ||
      RECAP_CHAPTER_BROAD_RE.test(title)
    ) {
      type = 'recap';
    }

    if (type) {
      segments.push({
        id: `chapter-${type}-${i}-${Math.round(ch.startTime)}`,
        type,
        startTime: ch.startTime,
        endTime: ch.endTime,
        source: 'chapter',
        label: getSkipSegmentLabel(type),
      });
    }
  }

  return segments.sort((a, b) => a.startTime - b.startTime);
}

async function fetchArmMalId(
  source: 'themoviedb' | 'imdb' | 'kitsu',
  id: string | number
): Promise<number | null> {
  try {
    const res = await fetch(
      `https://arm.haglund.dev/api/v2/ids?source=${source}&id=${encodeURIComponent(String(id))}`
    );
    if (!res.ok) return null;
    const data = await res.json();
    const entry = Array.isArray(data) ? data[0] : data;
    const malId = entry?.myanimelist;
    return typeof malId === 'number' && malId > 0 ? malId : null;
  } catch {
    return null;
  }
}

async function fetchTmdbSeasonYear(
  tmdbId: number,
  season: number
): Promise<{ year: number | null; name: string }> {
  try {
    const keyPart = IS_PROXIED_TMDB ? '' : `api_key=${CUB_TMDB_KEY}&`;
    const res = await fetch(
      `${TMDB_API_BASE}/tv/${tmdbId}/season/${season}?${keyPart}language=en-US`
    );
    if (!res.ok) return { year: null, name: '' };
    const data = await res.json();
    const airDate = typeof data?.air_date === 'string' ? data.air_date : '';
    const year = airDate ? parseInt(airDate.slice(0, 4), 10) : NaN;
    return {
      year: Number.isFinite(year) ? year : null,
      name: typeof data?.name === 'string' ? data.name : '',
    };
  } catch {
    return { year: null, name: '' };
  }
}

interface AniListMediaNode {
  idMal: number | null;
  seasonYear: number | null;
  format: string | null;
  title?: {
    romaji?: string | null;
    english?: string | null;
    native?: string | null;
  };
}

async function fetchAniListMalId(
  searchTitle: string,
  targetYear: number | null,
  isSeries: boolean,
  season: number
): Promise<number | null> {
  const cleanTitle = searchTitle.trim();
  if (!cleanTitle) return null;

  const query = `
    query ($search: String) {
      Page(page: 1, perPage: 15) {
        media(search: $search, type: ANIME, sort: SEARCH_MATCH) {
          idMal
          seasonYear
          format
          title {
            romaji
            english
            native
          }
        }
      }
    }
  `;

  const searchVariants =
    isSeries && season > 1 ? [`${cleanTitle} Season ${season}`, cleanTitle] : [cleanTitle];

  const allWithMal: AniListMediaNode[] = [];
  for (const variant of searchVariants) {
    try {
      const res = await fetch('https://graphql.anilist.co', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          query,
          variables: { search: variant },
        }),
      });
      if (!res.ok) continue;
      const json = await res.json();
      const list: AniListMediaNode[] = json?.data?.Page?.media || [];
      for (const node of list) {
        if (typeof node.idMal === 'number' && node.idMal > 0 && !allWithMal.some((m) => m.idMal === node.idMal)) {
          allWithMal.push(node);
        }
      }
      if (targetYear && allWithMal.some((m) => m.seasonYear === targetYear)) {
        break;
      }
    } catch {}
  }

  if (allWithMal.length === 0) return null;

  const isSeriesFormat = (fmt: string | null) =>
    fmt === 'TV' || fmt === 'ONA' || fmt === 'TV_SHORT';

  if (targetYear) {
    const exactYearTv = isSeries
      ? allWithMal.find((m) => m.seasonYear === targetYear && isSeriesFormat(m.format))
      : undefined;
    if (exactYearTv?.idMal) return exactYearTv.idMal;

    const exactYear = allWithMal.find((m) => m.seasonYear === targetYear);
    if (exactYear?.idMal) return exactYear.idMal;

    const nearYearTv = isSeries
      ? allWithMal.find(
          (m) => m.seasonYear !== null && Math.abs(m.seasonYear - targetYear) <= 1 && isSeriesFormat(m.format)
        )
      : undefined;
    if (nearYearTv?.idMal) return nearYearTv.idMal;

    const nearYear = allWithMal.find(
      (m) => m.seasonYear !== null && Math.abs(m.seasonYear - targetYear) <= 1
    );
    if (nearYear?.idMal) return nearYear.idMal;
  }

  if (isSeries) {
    const tvMatch = allWithMal.find((m) => isSeriesFormat(m.format));
    if (tvMatch?.idMal) return tvMatch.idMal;
  }

  return allWithMal[0]?.idMal ?? null;
}

export interface ResolveMalIdParams {
  tmdbId: number | null;
  imdbId: string | null;
  isSeries: boolean;
  season: number;
  episode?: number;
  originalTitle?: string;
  title?: string;
  releaseYear?: string;
}

export async function resolveMalId(
  params: ResolveMalIdParams
): Promise<number | null> {
  const {
    tmdbId,
    imdbId,
    isSeries,
    season,
    episode = 1,
    originalTitle,
    title,
    releaseYear,
  } = params;

  const cacheKey = `${tmdbId ?? ''}:${imdbId ?? ''}:${isSeries ? season : 0}:${originalTitle || title || ''}`;
  if (malIdCache.has(cacheKey)) {
    return malIdCache.get(cacheKey) ?? null;
  }

  let malId: number | null = null;

  // Prefer Kitsu season-specific ID mapping when available (fixes multi-season & cour anime)
  let hasKitsuMapping = false;
  if (isSeries && (imdbId || tmdbId)) {
    const kitsuInfo = await getAnimeKitsuEpisodeInfo(imdbId, tmdbId, season, episode);
    if (kitsuInfo) {
      hasKitsuMapping = true;
      if (kitsuInfo.kitsuId) {
        malId = await fetchArmMalId('kitsu', kitsuInfo.kitsuId);
      }
    }
  }

  // For season 1 or movies, ARM (IMDb/TMDB -> MAL) is fast and exact
  if (!malId && (!isSeries || season <= 1)) {
    if (imdbId) {
      malId = await fetchArmMalId('imdb', imdbId);
    }
    if (!malId && tmdbId && !isSeries) {
      malId = await fetchArmMalId('themoviedb', tmdbId);
    }
  }

  // For season > 1 or if ARM had no mapping, use TMDB season year (skip if Kitsu split-season) + AniList GraphQL
  if (!malId) {
    let targetYear: number | null = null;
    if (isSeries && tmdbId && season > 0 && !(hasKitsuMapping && season > 1)) {
      const seasonInfo = await fetchTmdbSeasonYear(tmdbId, season);
      targetYear = seasonInfo.year;
    }
    if (!targetYear && releaseYear) {
      const parsed = parseInt(releaseYear, 10);
      if (Number.isFinite(parsed)) targetYear = parsed;
    }

    const candidates = Array.from(
      new Set([originalTitle, title].map((s) => (s || '').trim()).filter(Boolean))
    );
    for (const candidate of candidates) {
      malId = await fetchAniListMalId(candidate, targetYear, isSeries, season);
      if (malId) break;
    }
  }

  if (malId) {
    malIdCache.set(cacheKey, malId);
  }
  return malId;
}

export async function fetchAniSkipSegments(
  malId: number,
  episode: number,
  durationSec = 0
): Promise<SkipSegment[]> {
  const roundedLen = Math.max(0, Math.round(durationSec));
  const lenBucket = roundedLen > 0 ? Math.round(roundedLen / 10) : 0;
  const cacheKey = `${malId}:${episode}:${lenBucket}`;
  if (aniSkipCache.has(cacheKey)) {
    return aniSkipCache.get(cacheKey) || [];
  }

  const params = new URLSearchParams();
  for (const t of ['op', 'ed', 'recap', 'mixed-op', 'mixed-ed']) {
    params.append('types', t);
  }
  params.set('episodeLength', String(roundedLen));

  try {
    const res = await fetch(
      `https://api.aniskip.com/v2/skip-times/${malId}/${episode}?${params.toString()}`
    );
    if (!res.ok) {
      if (res.status === 404 && roundedLen > 0) {
        aniSkipCache.set(cacheKey, []);
      }
      return [];
    }

    const data = await res.json();
    if (!data?.found || !Array.isArray(data.results)) {
      if (roundedLen > 0) {
        aniSkipCache.set(cacheKey, []);
      }
      return [];
    }

    const segments = normalizeAniSkipResults(data.results, durationSec);
    if (segments.length > 0 || roundedLen > 0) {
      aniSkipCache.set(cacheKey, segments);
    }
    return segments;
  } catch {
    return [];
  }
}

export function normalizeAniSkipResults(
  results: Array<{
    skipId?: string;
    skipType?: string;
    interval?: { startTime?: number; endTime?: number };
  }>,
  durationSec = 0
): SkipSegment[] {
  const raw: SkipSegment[] = [];
  for (const item of results) {
    const type = item?.skipType as SkipSegmentType | undefined;
    const startTime = Number(item?.interval?.startTime);
    const endTime = Number(item?.interval?.endTime);
    if (
      !type ||
      !Number.isFinite(startTime) ||
      !Number.isFinite(endTime) ||
      startTime < 0 ||
      endTime <= startTime ||
      (durationSec > 0 && startTime >= durationSec)
    ) {
      continue;
    }
    raw.push({
      id: String(item.skipId || `aniskip-${type}-${Math.round(startTime)}`),
      type,
      startTime,
      endTime,
      source: 'aniskip',
      label: getSkipSegmentLabel(type),
    });
  }

  const hasExactOp = raw.some((s) => s.type === 'op');
  const hasExactEd = raw.some((s) => s.type === 'ed');

  const filtered = raw.filter((s) => {
    if (s.type === 'mixed-op' && hasExactOp) return false;
    if (s.type === 'mixed-ed' && hasExactEd) return false;
    return true;
  });

  // Deduplicate heavily overlapping segments (e.g. Ep 1 where OP is used as ED)
  const deduped: SkipSegment[] = [];
  for (const seg of filtered) {
    const overlapIdx = deduped.findIndex((existing) => {
      const overlap = Math.min(existing.endTime, seg.endTime) - Math.max(existing.startTime, seg.startTime);
      const minDur = Math.min(existing.endTime - existing.startTime, seg.endTime - seg.startTime);
      return minDur > 0 && overlap / minDur >= 0.75;
    });
    if (overlapIdx === -1) {
      deduped.push(seg);
    } else {
      const existing = deduped[overlapIdx];
      const preferNew =
        (durationSec > 0 && seg.startTime >= durationSec * 0.7 && (seg.type === 'ed' || seg.type === 'mixed-ed')) ||
        (existing.type === 'mixed-op' && seg.type === 'op') ||
        (existing.type === 'mixed-ed' && seg.type === 'ed');
      if (preferNew) {
        deduped[overlapIdx] = seg;
      }
    }
  }

  return deduped.sort((a, b) => a.startTime - b.startTime);
}

interface IntroDbSegmentRaw {
  start_sec?: number;
  end_sec?: number;
  start_ms?: number;
  end_ms?: number;
  confidence?: number;
}

interface IntroDbResponse {
  intro?: IntroDbSegmentRaw | null;
  outro?: IntroDbSegmentRaw | null;
  recap?: IntroDbSegmentRaw | null;
}

function parseIntroDbSegment(
  raw: IntroDbSegmentRaw | null | undefined,
  type: SkipSegmentType,
  isAnime: boolean,
  durationSec: number
): SkipSegment | null {
  if (!raw) return null;
  if (typeof raw.confidence === 'number' && raw.confidence < 1) return null;

  const startTime =
    typeof raw.start_ms === 'number' && Number.isFinite(raw.start_ms)
      ? raw.start_ms / 1000
      : Number(raw.start_sec);
  const endTime =
    typeof raw.end_ms === 'number' && Number.isFinite(raw.end_ms)
      ? raw.end_ms / 1000
      : Number(raw.end_sec);

  if (!Number.isFinite(startTime) || !Number.isFinite(endTime) || endTime <= startTime || startTime < 0) {
    return null;
  }
  if (durationSec > 0 && startTime >= durationSec) {
    return null;
  }

  return {
    id: `introdb-${type}-${Math.round(startTime)}`,
    type,
    startTime,
    endTime,
    source: 'introdb',
    label: getSkipSegmentLabel(type, isAnime),
  };
}

export async function fetchIntroDbSegments(
  imdbId: string | null | undefined,
  isSeries: boolean,
  season: number,
  episode: number,
  isAnime: boolean,
  durationSec = 0
): Promise<SkipSegment[]> {
  const cleanImdb = (imdbId || '').trim();
  if (!/^tt\d+$/.test(cleanImdb)) return [];
  if (import.meta.env.PROD && !API_BASE_URL) return [];

  const cacheKey = `${cleanImdb}:${isSeries ? `${season}:${episode}` : 'movie'}:${isAnime ? '1' : '0'}`;
  if (introDbCache.has(cacheKey)) {
    return (introDbCache.get(cacheKey) || []).filter(
      (s) => durationSec <= 0 || s.startTime < durationSec
    );
  }

  const params = new URLSearchParams({ imdb_id: cleanImdb });
  if (isSeries) {
    params.set('season', String(Math.max(1, season)));
    params.set('episode', String(Math.max(1, episode)));
  } else {
    params.set('is_movie', 'true');
  }

  const endpoint = API_BASE_URL
    ? `${API_BASE_URL}/api/introdb?${params.toString()}`
    : `/api/introdb?${params.toString()}`;

  try {
    const res = await fetch(endpoint);
    if (!res.ok) return [];

    const data: IntroDbResponse = await res.json();
    const candidates = [
      parseIntroDbSegment(data.intro, 'op', isAnime, 0),
      parseIntroDbSegment(data.outro, 'ed', isAnime, 0),
      parseIntroDbSegment(data.recap, 'recap', isAnime, 0),
    ].filter((s): s is SkipSegment => s !== null);

    candidates.sort((a, b) => a.startTime - b.startTime);
    introDbCache.set(cacheKey, candidates);

    return candidates.filter((s) => durationSec <= 0 || s.startTime < durationSec);
  } catch {
    return [];
  }
}

export interface ResolveSkipSegmentsParams extends ResolveMalIdParams {
  episode: number;
  durationSec: number;
  isAnime: boolean;
  chapters?: ContainerChapter[];
}

export async function resolveSkipSegments(
  params: ResolveSkipSegmentsParams
): Promise<SkipSegment[]> {
  const chapterSegments = parseChaptersToSkipSegments(params.chapters || []).map((seg) => ({
    ...seg,
    label: getSkipSegmentLabel(seg.type, params.isAnime),
  }));
  const hasOpChapter = chapterSegments.some(
    (s) => s.type === 'op' || s.type === 'mixed-op'
  );
  const hasEdChapter = chapterSegments.some(
    (s) => s.type === 'ed' || s.type === 'mixed-ed'
  );

  // If chapters already cover both OP and ED, no external call needed
  if (hasOpChapter && hasEdChapter) {
    return chapterSegments;
  }

  const globalCfg = getCachedGlobalAppConfig();

  // Try IntroDB first (indexed by exact IMDb ID + season/episode, works for both anime and TV/movies)
  const introDbSegments =
    params.imdbId && !globalCfg.disableIntroDb
      ? await fetchIntroDbSegments(
          params.imdbId,
          params.isSeries,
          params.season,
          params.episode,
          params.isAnime,
          params.durationSec
        )
      : [];

  const merged: SkipSegment[] = [...chapterSegments];
  let hasOp = hasOpChapter;
  let hasEd = hasEdChapter;
  let hasRecap = chapterSegments.some((s) => s.type === 'recap');

  for (const seg of introDbSegments) {
    const isOp = seg.type === 'op' || seg.type === 'mixed-op';
    const isEd = seg.type === 'ed' || seg.type === 'mixed-ed';
    const isRecap = seg.type === 'recap';
    if (isOp && hasOp) continue;
    if (isEd && hasEd) continue;
    if (isRecap && hasRecap) continue;
    merged.push(seg);
    if (isOp) hasOp = true;
    if (isEd) hasEd = true;
    if (isRecap) hasRecap = true;
  }

  // If not anime, AniSkip is disabled by admin, or both OP and ED are already covered, return now
  if (!params.isAnime || globalCfg.disableAnimeSkip || (hasOp && hasEd)) {
    return merged.sort((a, b) => a.startTime - b.startTime);
  }

  const kitsuInfo = params.isSeries
    ? await getAnimeKitsuEpisodeInfo(params.imdbId, params.tmdbId, params.season, params.episode)
    : null;

  const malId = await resolveMalId(params);
  if (!malId) {
    return merged.sort((a, b) => a.startTime - b.startTime);
  }

  const epNum = params.isSeries
    ? Math.max(1, kitsuInfo?.kitsuEpisode && kitsuInfo.kitsuEpisode > 0 ? kitsuInfo.kitsuEpisode : params.episode)
    : 1;
  const aniSkipSegments = await fetchAniSkipSegments(
    malId,
    epNum,
    params.durationSec
  );

  // Merge: prefer container chapters and IntroDB over AniSkip for the same category
  for (const seg of aniSkipSegments) {
    const isOp = seg.type === 'op' || seg.type === 'mixed-op';
    const isEd = seg.type === 'ed' || seg.type === 'mixed-ed';
    const isRecap = seg.type === 'recap';
    if (isOp && hasOp) continue;
    if (isEd && hasEd) continue;
    if (isRecap && hasRecap) continue;
    merged.push(seg);
  }

  return merged.sort((a, b) => a.startTime - b.startTime);
}
