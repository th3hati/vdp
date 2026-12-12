import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyCorsHeaders, rejectDisallowedOrigin } from './httpSecurity.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const TMDB_API_ORIGIN = 'https://api.themoviedb.org';
const FALLBACK_PUBLIC_TMDB_KEY = '4ef0d7355d9ffb5151e987764708ce96';
const SEARCH_PAGE_SIZE = 40;
const MAX_UI_PAGES = 250;
const MAX_DOCS = 25000;
const SEED_INTERVAL_MS = 24 * 60 * 60 * 1000;
const QUERY_CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_QUERY_CACHE = 400;

const EN_TO_RU_MAP = {
  q: 'й', w: 'ц', e: 'у', r: 'к', t: 'е', y: 'н', u: 'г', i: 'ш', o: 'щ', p: 'з',
  '[': 'х', ']': 'ъ', a: 'ф', s: 'ы', d: 'в', f: 'а', g: 'п', h: 'р', j: 'о', k: 'л',
  l: 'д', ';': 'ж', "'": 'э', z: 'я', x: 'ч', c: 'с', v: 'м', b: 'и', n: 'т', m: 'ь',
  ',': 'б', '.': 'ю', '`': 'ё',
};

const RU_TO_EN_MAP = Object.fromEntries(
  Object.entries(EN_TO_RU_MAP).map(([en, ru]) => [ru, en])
);

const TRANSLIT_MULTI = [
  ['shch', 'щ'],
  ['sch', 'щ'],
  ['zh', 'ж'],
  ['kh', 'х'],
  ['ts', 'ц'],
  ['ch', 'ч'],
  ['sh', 'ш'],
  ['yu', 'ю'],
  ['ju', 'ю'],
  ['ya', 'я'],
  ['ja', 'я'],
  ['yo', 'ё'],
  ['jo', 'ё'],
  ['ye', 'е'],
  ['je', 'е'],
  ['ck', 'к'],
  ['ph', 'ф'],
  ['th', 'т'],
  ['oo', 'у'],
  ['ee', 'и'],
];

const TRANSLIT_SINGLE = {
  a: 'а', b: 'б', c: 'к', d: 'д', e: 'е', f: 'ф', g: 'г', h: 'х',
  i: 'и', j: 'й', k: 'к', l: 'л', m: 'м', n: 'н', o: 'о', p: 'п',
  q: 'к', r: 'р', s: 'с', t: 'т', u: 'у', v: 'в', w: 'в', x: 'кс',
  y: 'и', z: 'з',
};

// Popular Russian slang, abbreviations & common colloquial aliases
const SLANG_ALIASES = new Map([
  ['чел паук', 'человек паук'],
  ['спайдермен', 'человек паук'],
  ['спайдер мен', 'человек паук'],
  ['спуди', 'человек паук'],
  ['жч', 'железный человек'],
  ['железный чел', 'железный человек'],
  ['гп', 'гарри поттер'],
  ['гарик', 'гарри поттер'],
  ['гаррик', 'гарри поттер'],
  ['зв', 'звездные войны'],
  ['стар варс', 'звездные войны'],
  ['лотр', 'властелин колец'],
  ['ип', 'игра престолов'],
  ['ввт', 'во все тяжкие'],
  ['брейкинг бэд', 'во все тяжкие'],
  ['брекинг бед', 'во все тяжкие'],
  ['аот', 'атака титанов'],
  ['шингеки', 'атака титанов'],
  ['крд', 'клинок рассекающий демонов'],
  ['демон слеер', 'клинок рассекающий демонов'],
  ['магичка', 'магическая битва'],
  ['жжк', 'магическая битва'],
  ['ванпис', 'ван пис'],
  ['дез нот', 'тетрадь смерти'],
  ['деснот', 'тетрадь смерти'],
  ['осд', 'очень странные дела'],
  ['стренджер сингс', 'очень странные дела'],
  ['каса де папель', 'бумажный дом'],
  ['кальмар', 'игра в кальмара'],
  ['бойз', 'пацаны'],
  ['бетмен', 'бэтмен'],
  ['бэтмэн', 'бэтмен'],
  ['бетмэн', 'бэтмен'],
  ['жокер', 'джокер'],
  ['авенджерс', 'мстители'],
  ['джек воробей', 'пираты карибского моря'],
  ['матрикс', 'матрица'],
  ['шрэк', 'шрек'],
  ['рики морти', 'рик и морти'],
]);

const TMDB_LANG_MAP = {
  ru: 'ru-RU',
  uk: 'uk-UA',
  en: 'en-US',
  pl: 'pl-PL',
};

let cachedEnvTmdbKey = null;

function readEnvValueFromFile(filePath, key) {
  try {
    if (!fs.existsSync(filePath)) return '';
    const raw = fs.readFileSync(filePath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const m = trimmed.match(new RegExp(`^${key}\\s*=\\s*(.+)$`));
      if (m) return m[1].trim().replace(/^['"]|['"]$/g, '');
    }
  } catch {}
  return '';
}

function loadServerTmdbKey() {
  const envVal = (process.env.TMDB_API_KEY || '').trim();
  if (envVal) return envVal;
  if (cachedEnvTmdbKey !== null) return cachedEnvTmdbKey;
  const serverEnv = path.join(__dirname, '.env');
  const localEnv = path.resolve(__dirname, '..', '.env.local');
  cachedEnvTmdbKey =
    readEnvValueFromFile(serverEnv, 'TMDB_API_KEY') ||
    readEnvValueFromFile(localEnv, 'TMDB_API_KEY') ||
    FALLBACK_PUBLIC_TMDB_KEY;
  return cachedEnvTmdbKey;
}

function getDataDir() {
  return process.env.VDP_DATA_DIR
    ? path.resolve(process.env.VDP_DATA_DIR)
    : path.join(__dirname, 'data');
}

function getIndexFilePath() {
  return path.join(getDataDir(), 'search-index.json');
}

export function normalizeText(input) {
  return String(input || '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[«»"'`’‘]/g, '')
    .replace(/[-–—_:;.,!?/\\()[\]{}+*&]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Phonetic folding for Russian & Latin strings so common spelling/hearing typos
 * ("шрэк" vs "шрек", "интирстилар" vs "интерстеллар", "аватор" vs "аватар",
 * "опенгеймер" vs "оппенгеймер") fold to the exact same representation.
 */
export function phoneticFold(input) {
  const norm = normalizeText(input);
  if (!norm) return '';
  let out = norm
    // Multi-char Latin combos
    .replace(/ph/g, 'f')
    .replace(/ck/g, 'k')
    .replace(/th/g, 't')
    // Russian vowel & consonant equivalence classes
    .replace(/[о]/g, 'а')
    .replace(/[ёэеийыя]/g, 'и')
    .replace(/[ю]/g, 'у')
    .replace(/[щ]/g, 'ш')
    .replace(/[ъь]/g, '')
    .replace(/[в]/g, 'ф')
    .replace(/[б]/g, 'п')
    .replace(/[г]/g, 'к')
    .replace(/[д]/g, 'т')
    .replace(/[ж]/g, 'ш')
    .replace(/[з]/g, 'с')
    .replace(/[ц]/g, 'с')
    // Latin equivalence classes
    .replace(/[cq]/g, 'k')
    .replace(/[z]/g, 's')
    .replace(/[vw]/g, 'f')
    .replace(/[ye]/g, 'i')
    .replace(/[o]/g, 'a')
    // Collapse consecutive duplicate characters
    .replace(/(.)\1+/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  return out;
}

export function extractYearFromQuery(raw) {
  const trimmed = String(raw || '').trim();
  const match = trimmed.match(/(?:^|\s)((?:19|20)\d{2})(?:\s|$)/);
  if (!match) return { text: trimmed, year: null };
  const yearNum = Number(match[1]);
  const maxYear = new Date().getFullYear() + 5;
  if (yearNum < 1900 || yearNum > maxYear) return { text: trimmed, year: null };
  const withoutYear = trimmed.replace(match[0], ' ').replace(/\s+/g, ' ').trim();
  if (withoutYear.length < 2) return { text: trimmed, year: null };
  return { text: withoutYear, year: yearNum };
}

export function convertKeyboardLayout(text, direction) {
  const map = direction === 'en2ru' ? EN_TO_RU_MAP : RU_TO_EN_MAP;
  let out = '';
  for (const ch of String(text || '').toLowerCase()) {
    out += map[ch] ?? ch;
  }
  return out.trim();
}

export function transliterateLatinToRu(text) {
  let s = String(text || '').toLowerCase().trim();
  for (const [lat, cyr] of TRANSLIT_MULTI) {
    s = s.split(lat).join(cyr);
  }
  let out = '';
  for (const ch of s) {
    out += TRANSLIT_SINGLE[ch] ?? ch;
  }
  return out.trim();
}

function hasLatin(text) {
  return /[a-z]/i.test(text);
}

function hasCyrillic(text) {
  return /[а-яё]/i.test(text);
}

function extractTrigrams(str) {
  const clean = ` ${str.replace(/\s+/g, ' ').trim()} `;
  if (clean.length < 3) return [];
  const out = new Set();
  for (let i = 0; i <= clean.length - 3; i++) {
    const tri = clean.slice(i, i + 3);
    if (tri.trim().length >= 2) out.add(tri);
  }
  return Array.from(out);
}

function diceSimilarity(a, b) {
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return a === b ? 1 : 0;
  const bgA = new Map();
  for (let i = 0; i < a.length - 1; i++) {
    const bg = a.slice(i, i + 2);
    bgA.set(bg, (bgA.get(bg) || 0) + 1);
  }
  const bgB = new Map();
  for (let i = 0; i < b.length - 1; i++) {
    const bg = b.slice(i, i + 2);
    bgB.set(bg, (bgB.get(bg) || 0) + 1);
  }
  let overlap = 0;
  for (const [bg, countA] of bgA.entries()) {
    const countB = bgB.get(bg) || 0;
    if (countB > 0) overlap += Math.min(countA, countB);
  }
  return (2 * overlap) / (a.length - 1 + (b.length - 1));
}

function levenshteinSimilarity(a, b) {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const s1 = a.slice(0, 64);
  const s2 = b.slice(0, 64);
  const m = s1.length;
  const n = s2.length;
  let prev = new Array(n + 1);
  let curr = new Array(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    const c1 = s1.charCodeAt(i - 1);
    for (let j = 1; j <= n; j++) {
      const cost = c1 === s2.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  return Math.max(0, 1 - prev[n] / Math.max(m, n));
}

function fuzzySimilarity(a, b) {
  return Math.max(diceSimilarity(a, b), levenshteinSimilarity(a, b));
}

/**
 * In-memory trigram + phonetic search index with disk persistence.
 */
function isPlayableMediaResult(r) {
  if (!r || !r.id) return false;
  if (r.media_type && r.media_type !== 'movie' && r.media_type !== 'tv') {
    return false;
  }
  if (
    Array.isArray(r.known_for) ||
    typeof r.known_for_department === 'string' ||
    typeof r.gender === 'number'
  ) {
    return false;
  }
  if (r.profile_path && !r.poster_path && !r.backdrop_path && !r.release_date && !r.first_air_date) {
    return false;
  }
  return true;
}

export class CatalogSearchIndex {
  constructor() {
    this.docs = []; // index = docId
    this.keyToDocId = new Map(); // `${media_type}:${id}` -> docId
    this.trigramMap = new Map(); // trigram -> Set<docId>
    this.docMeta = []; // precomputed normalized & phonetic strings per docId
    this.lastSeededAt = 0;
    this.seeding = false;
    this.dirty = false;
    this.saveTimer = null;
    this.initialized = false;
  }

  _computeMeta(doc) {
    const titles = [doc.title, doc.original_title, ...(doc.aliases || [])].filter(Boolean);
    const normTitles = [];
    const phonTitles = [];
    const trigrams = new Set();

    for (const t of titles) {
      const n = normalizeText(t);
      if (n && !normTitles.includes(n)) {
        normTitles.push(n);
        for (const tri of extractTrigrams(n)) trigrams.add(tri);
      }
      const p = phoneticFold(t);
      if (p && !phonTitles.includes(p)) {
        phonTitles.push(p);
        for (const tri of extractTrigrams(p)) trigrams.add(tri);
      }
    }

    return { normTitles, phonTitles, trigrams };
  }

  _removeTrigrams(docId, oldMeta) {
    if (!oldMeta) return;
    for (const tri of oldMeta.trigrams) {
      const set = this.trigramMap.get(tri);
      if (set) {
        set.delete(docId);
        if (set.size === 0) this.trigramMap.delete(tri);
      }
    }
  }

  _addTrigrams(docId, meta) {
    for (const tri of meta.trigrams) {
      let set = this.trigramMap.get(tri);
      if (!set) {
        set = new Set();
        this.trigramMap.set(tri, set);
      }
      set.add(docId);
    }
  }

  upsertItem(raw, { markDirty = true } = {}) {
    if (!isPlayableMediaResult(raw)) return false;
    const mediaType =
      raw.media_type === 'tv' || raw.media_type === 'movie'
        ? raw.media_type
        : raw.first_air_date && !raw.release_date
          ? 'tv'
          : 'movie';
    const title = String(raw.title || raw.name || '').trim();
    const originalTitle = String(raw.original_title || raw.original_name || '').trim();
    if (!title && !originalTitle) return false;

    const key = `${mediaType}:${raw.id}`;
    const existingId = this.keyToDocId.get(key);

    if (existingId !== undefined) {
      const prev = this.docs[existingId];
      const next = {
        ...prev,
        title: title || prev.title,
        original_title: originalTitle || prev.original_title,
        poster_path: raw.poster_path || prev.poster_path || null,
        backdrop_path: raw.backdrop_path || prev.backdrop_path || null,
        release_date: raw.release_date || raw.first_air_date || prev.release_date || '',
        vote_average:
          typeof raw.vote_average === 'number' && raw.vote_average > 0
            ? raw.vote_average
            : prev.vote_average,
        vote_count: Math.max(Number(raw.vote_count || 0), Number(prev.vote_count || 0)),
        popularity: Math.max(Number(raw.popularity || 0), Number(prev.popularity || 0)),
        genre_ids:
          Array.isArray(raw.genre_ids) && raw.genre_ids.length > 0
            ? raw.genre_ids
            : prev.genre_ids,
        original_language: raw.original_language || prev.original_language || '',
        overview: raw.overview || prev.overview || '',
        aliases: prev.aliases || [],
      };
      // Preserve alternate title if a different localized title arrives
      if (
        title &&
        prev.title &&
        normalizeText(title) !== normalizeText(prev.title) &&
        !next.aliases.includes(prev.title) &&
        next.aliases.length < 4
      ) {
        next.aliases = [...next.aliases, prev.title];
      }
      const oldMeta = this.docMeta[existingId];
      const newMeta = this._computeMeta(next);
      this.docs[existingId] = next;
      this.docMeta[existingId] = newMeta;
      this._removeTrigrams(existingId, oldMeta);
      this._addTrigrams(existingId, newMeta);
      if (markDirty) this.scheduleSave();
      return true;
    }

    if (this.docs.length >= MAX_DOCS) {
      return false;
    }

    const doc = {
      id: Number(raw.id),
      media_type: mediaType,
      title: title || originalTitle,
      original_title: originalTitle || title,
      poster_path: raw.poster_path || null,
      backdrop_path: raw.backdrop_path || null,
      release_date: raw.release_date || raw.first_air_date || '',
      vote_average: Number(raw.vote_average || 0),
      vote_count: Number(raw.vote_count || 0),
      popularity: Number(raw.popularity || 0),
      genre_ids: Array.isArray(raw.genre_ids) ? raw.genre_ids : [],
      original_language: raw.original_language || '',
      overview: typeof raw.overview === 'string' ? raw.overview.slice(0, 320) : '',
      aliases: Array.isArray(raw.aliases) ? raw.aliases.slice(0, 4) : [],
    };

    const docId = this.docs.length;
    const meta = this._computeMeta(doc);
    this.docs.push(doc);
    this.docMeta.push(meta);
    this.keyToDocId.set(key, docId);
    this._addTrigrams(docId, meta);
    if (markDirty) this.scheduleSave();
    return true;
  }

  toCatalogItem(doc) {
    if (doc.media_type === 'tv') {
      return {
        id: doc.id,
        media_type: 'tv',
        name: doc.title,
        original_name: doc.original_title,
        poster_path: doc.poster_path,
        backdrop_path: doc.backdrop_path,
        first_air_date: doc.release_date,
        vote_average: doc.vote_average,
        vote_count: doc.vote_count,
        popularity: doc.popularity,
        genre_ids: doc.genre_ids,
        original_language: doc.original_language,
        overview: doc.overview,
      };
    }
    return {
      id: doc.id,
      media_type: 'movie',
      title: doc.title,
      original_title: doc.original_title,
      poster_path: doc.poster_path,
      backdrop_path: doc.backdrop_path,
      release_date: doc.release_date,
      vote_average: doc.vote_average,
      vote_count: doc.vote_count,
      popularity: doc.popularity,
      genre_ids: doc.genre_ids,
      original_language: doc.original_language,
      overview: doc.overview,
    };
  }

  _scoreDoc(doc, meta, variants, extractedYear) {
    let bestTextScore = 0;
    let bestMatchedVariant = null;

    for (const v of variants) {
      const qNorm = v.norm;
      const qPhon = v.phon;
      const qTokens = v.tokens;

      for (const t of meta.normTitles) {
        let s = 0;
        if (t === qNorm) {
          s = 130;
        } else if (t.startsWith(qNorm)) {
          s = 90;
        } else if (t.includes(qNorm)) {
          s = 65;
        } else if (qTokens.length > 0) {
          let hits = 0;
          for (const qt of qTokens) {
            if (t.includes(qt)) hits++;
          }
          const ratio = hits / qTokens.length;
          if (ratio === 1) s = Math.max(s, 60);
          else if (ratio > 0) s = Math.max(s, Math.round(35 * ratio));
        }
        const sim = fuzzySimilarity(qNorm, t);
        if (sim >= 0.55) {
          s = Math.max(s, Math.round(78 * sim));
        }
        s *= v.weight;
        if (s > bestTextScore) {
          bestTextScore = s;
          bestMatchedVariant = v;
        }
      }

      if (qPhon && qPhon.length >= 2) {
        for (const p of meta.phonTitles) {
          let s = 0;
          if (p === qPhon) {
            s = 118;
          } else if (p.startsWith(qPhon)) {
            s = 82;
          } else if (p.includes(qPhon)) {
            s = 58;
          } else {
            const pSim = fuzzySimilarity(qPhon, p);
            if (pSim >= 0.62) {
              s = Math.round(85 * pSim);
            }
          }
          s *= v.weight;
          if (s > bestTextScore) {
            bestTextScore = s;
            bestMatchedVariant = v;
          }
        }
      }
    }

    if (bestTextScore < 32) {
      return null;
    }

    let yearScore = 0;
    if (extractedYear !== null) {
      const y = doc.release_date && doc.release_date.length >= 4 ? Number(doc.release_date.slice(0, 4)) : 0;
      if (y === extractedYear) yearScore = 38;
      else if (y && Math.abs(y - extractedYear) === 1) yearScore = 14;
    }

    const popScore =
      Math.min(22, Math.log10(1 + Math.max(0, doc.popularity || 0)) * 7) +
      Math.min(12, Math.log10(1 + Math.max(0, doc.vote_count || 0)) * 3);
    const posterBonus = doc.poster_path ? 6 : 0;

    return {
      score: bestTextScore + yearScore + popScore + posterBonus,
      textScore: bestTextScore,
      variant: bestMatchedVariant,
    };
  }

  search(rawQuery, limit = SEARCH_PAGE_SIZE) {
    const { text: baseText, year: extractedYear } = extractYearFromQuery(rawQuery);
    const normBase = normalizeText(baseText);
    if (!normBase || normBase.length < 2) {
      return { items: [], bestCanonicalTitle: null, topTextScore: 0, extractedYear };
    }

    const variants = [];
    const seenVariants = new Set();
    const addVariant = (text, reason, weight) => {
      const norm = normalizeText(text);
      if (!norm || norm.length < 2 || seenVariants.has(norm)) return;
      seenVariants.add(norm);
      variants.push({
        raw: text.trim(),
        norm,
        phon: phoneticFold(norm),
        tokens: norm.split(' ').filter(Boolean),
        reason,
        weight,
      });
    };

    // 1. Original query
    addVariant(baseText, 'direct', 1.0);

    // 2. Slang / colloquial expansion
    const slangMatch = SLANG_ALIASES.get(normBase);
    if (slangMatch) {
      addVariant(slangMatch, 'slang', 0.99);
    }

    // 3. Wrong keyboard layout & transliteration
    if (hasLatin(baseText) && !hasCyrillic(baseText)) {
      const en2ru = convertKeyboardLayout(baseText, 'en2ru');
      if (hasCyrillic(en2ru)) addVariant(en2ru, 'layout', 0.97);
      const translit = transliterateLatinToRu(baseText);
      if (hasCyrillic(translit)) addVariant(translit, 'translit', 0.96);
    } else if (hasCyrillic(baseText) && !hasLatin(baseText)) {
      const ru2en = convertKeyboardLayout(baseText, 'ru2en');
      if (hasLatin(ru2en)) addVariant(ru2en, 'layout', 0.97);
    }

    // Collect candidate docIds via trigram inverted index
    const candidateHits = new Map();
    for (const v of variants) {
      const tris = new Set([...extractTrigrams(v.norm), ...extractTrigrams(v.phon)]);
      for (const tri of tris) {
        const postings = this.trigramMap.get(tri);
        if (!postings) continue;
        for (const docId of postings) {
          candidateHits.set(docId, (candidateHits.get(docId) || 0) + 1);
        }
      }
    }

    // Sort candidates by trigram overlap and evaluate top 260
    const topCandidates = Array.from(candidateHits.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 260);

    const scored = [];
    for (const [docId] of topCandidates) {
      const doc = this.docs[docId];
      const meta = this.docMeta[docId];
      const res = this._scoreDoc(doc, meta, variants, extractedYear);
      if (res) {
        scored.push({ doc, ...res });
      }
    }

    scored.sort((a, b) => b.score - a.score);

    const top = scored[0] || null;
    let bestCanonicalTitle = null;
    if (top && top.textScore >= 68) {
      const topNorm = normalizeText(top.doc.title);
      if (topNorm !== normBase) {
        bestCanonicalTitle = top.doc.title;
      } else if (top.variant && top.variant.reason !== 'direct') {
        bestCanonicalTitle = top.doc.title;
      }
    }

    return {
      items: scored.slice(0, limit).map((s) => this.toCatalogItem(s.doc)),
      bestCanonicalTitle,
      topTextScore: top ? top.textScore : 0,
      extractedYear,
      slangExpanded: slangMatch || null,
    };
  }

  loadFromDisk() {
    if (this.initialized) return;
    this.initialized = true;
    const filePath = getIndexFilePath();
    try {
      if (!fs.existsSync(filePath)) return;
      const raw = fs.readFileSync(filePath, 'utf8');
      const parsed = JSON.parse(raw);
      this.lastSeededAt = Number(parsed?.lastSeededAt || 0);
      const list = Array.isArray(parsed?.docs) ? parsed.docs : [];
      for (const doc of list) {
        this.upsertItem(doc, { markDirty: false });
      }
      console.log(`[VDP][SearchIndex] Loaded ${this.docs.length} items from disk`);
    } catch (err) {
      console.warn('[VDP][SearchIndex] Failed to load disk index:', err?.message || err);
    }
  }

  scheduleSave() {
    this.dirty = true;
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.saveToDisk();
    }, 8000);
    if (this.saveTimer.unref) this.saveTimer.unref();
  }

  saveToDisk() {
    if (!this.dirty) return;
    this.dirty = false;
    const dataDir = getDataDir();
    const filePath = getIndexFilePath();
    try {
      if (!fs.existsSync(dataDir)) {
        fs.mkdirSync(dataDir, { recursive: true });
      }
      const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
      const payload = JSON.stringify({
        version: 1,
        lastSeededAt: this.lastSeededAt,
        docs: this.docs,
      });
      fs.writeFileSync(tmp, payload, 'utf8');
      fs.renameSync(tmp, filePath);
    } catch (err) {
      console.warn('[VDP][SearchIndex] Failed to persist index:', err?.message || err);
    }
  }

  getStats() {
    return {
      docs: this.docs.length,
      trigrams: this.trigramMap.size,
      seeding: this.seeding,
      lastSeededAt: this.lastSeededAt,
    };
  }
}

export const catalogSearchIndex = new CatalogSearchIndex();

// Short-TTL response cache for /api/search
const queryResponseCache = new Map();

function getCachedSearch(key) {
  const entry = queryResponseCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.ts > QUERY_CACHE_TTL_MS) {
    queryResponseCache.delete(key);
    return null;
  }
  return entry.payload;
}

function setCachedSearch(key, payload) {
  if (queryResponseCache.size >= MAX_QUERY_CACHE) {
    const oldest = queryResponseCache.keys().next().value;
    if (oldest !== undefined) queryResponseCache.delete(oldest);
  }
  queryResponseCache.set(key, { ts: Date.now(), payload });
}

/**
 * Passively ingest TMDB proxy responses into the local search index.
 */
export function ingestTmdbProxyResponse(tmdbPath, responseText) {
  try {
    if (!responseText || responseText.length < 20) return;
    // Only ingest catalog/search/detail endpoints
    if (!/^3\/(?:movie|tv|search|discover|trending|collection)/.test(tmdbPath)) return;
    const data = JSON.parse(responseText);
    if (!data || typeof data !== 'object') return;

    const inferredType = tmdbPath.startsWith('3/tv') || tmdbPath.startsWith('3/discover/tv')
      ? 'tv'
      : tmdbPath.startsWith('3/movie') || tmdbPath.startsWith('3/discover/movie')
        ? 'movie'
        : null;

    if (Array.isArray(data.results)) {
      for (const row of data.results) {
        if (!row || !row.id) continue;
        if (row.media_type === 'person' && Array.isArray(row.known_for)) {
          for (const kf of row.known_for) {
            if (kf && kf.id && (kf.media_type === 'movie' || kf.media_type === 'tv')) {
              catalogSearchIndex.upsertItem(kf);
            }
          }
        } else if (!row.media_type || row.media_type === 'movie' || row.media_type === 'tv') {
          catalogSearchIndex.upsertItem(inferredType ? { ...row, media_type: inferredType } : row);
        }
      }
    } else if (Array.isArray(data.parts)) {
      for (const part of data.parts) {
        if (part && part.id) catalogSearchIndex.upsertItem({ ...part, media_type: 'movie' });
      }
    } else if (data.id && (data.title || data.name)) {
      catalogSearchIndex.upsertItem(inferredType ? { ...data, media_type: inferredType } : data);
    }
  } catch {}
}

/**
 * Gentle background seeder: fetches top popular & top-rated movies/TV/anime from TMDB
 * so the local typo-tolerant index works immediately out of the box.
 */
export async function seedIndexFromTmdb(force = false) {
  catalogSearchIndex.loadFromDisk();
  if (catalogSearchIndex.seeding) return;
  const age = Date.now() - catalogSearchIndex.lastSeededAt;
  if (!force && catalogSearchIndex.docs.length >= 2000 && age < SEED_INTERVAL_MS) {
    return;
  }

  catalogSearchIndex.seeding = true;
  const apiKey = loadServerTmdbKey();
  const tasks = [];

  const addRange = (endpoint, type, pages, extra = '') => {
    for (let p = 1; p <= pages; p++) {
      tasks.push({ endpoint, type, page: p, extra });
    }
  };

  addRange('/3/trending/all/week', null, 5);
  addRange('/3/movie/popular', 'movie', 30);
  addRange('/3/movie/top_rated', 'movie', 25);
  addRange('/3/tv/popular', 'tv', 25);
  addRange('/3/tv/top_rated', 'tv', 15);
  addRange('/3/discover/movie', 'movie', 15, '&with_genres=16&sort_by=popularity.desc');
  addRange('/3/discover/tv', 'tv', 15, '&with_genres=16&sort_by=popularity.desc');

  let added = 0;
  const CONCURRENCY = 4;
  try {
    for (let i = 0; i < tasks.length; i += CONCURRENCY) {
      const batch = tasks.slice(i, i + CONCURRENCY);
      await Promise.all(
        batch.map(async (t) => {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 7000);
          try {
            const url = `${TMDB_API_ORIGIN}${t.endpoint}?api_key=${apiKey}&language=ru-RU&page=${t.page}${t.extra}`;
            const res = await fetch(url, {
              signal: controller.signal,
              headers: { Accept: 'application/json', 'User-Agent': 'VDP-SearchSeeder/1.0' },
            });
            if (!res.ok) return;
            const data = await res.json();
            if (Array.isArray(data?.results)) {
              for (const row of data.results) {
                if (!row || !row.id) continue;
                if (row.media_type && row.media_type !== 'movie' && row.media_type !== 'tv') continue;
                const ok = catalogSearchIndex.upsertItem(
                  t.type ? { ...row, media_type: t.type } : row,
                  { markDirty: false }
                );
                if (ok) added++;
              }
            }
          } catch {
            // Ignore transient upstream errors during background seeding
          } finally {
            clearTimeout(timer);
          }
        })
      );
      await new Promise((r) => setTimeout(r, 150));
    }
    catalogSearchIndex.lastSeededAt = Date.now();
    catalogSearchIndex.dirty = true;
    catalogSearchIndex.saveToDisk();
    console.log(
      `[VDP][SearchIndex] Seeding complete: ${catalogSearchIndex.docs.length} total docs (${added} processed)`
    );
  } finally {
    catalogSearchIndex.seeding = false;
  }
}

export function initSearchIndex() {
  catalogSearchIndex.loadFromDisk();
  // Start gentle background seeding 3s after boot
  const bootTimer = setTimeout(() => {
    seedIndexFromTmdb(false).catch(() => {});
  }, 3000);
  if (bootTimer.unref) bootTimer.unref();

  // Refresh popular catalog every 24h
  const periodicTimer = setInterval(() => {
    seedIndexFromTmdb(false).catch(() => {});
  }, SEED_INTERVAL_MS);
  if (periodicTimer.unref) periodicTimer.unref();
}

async function fetchTmdbMultiBatchServer(query, lang, uiPage) {
  const apiKey = loadServerTmdbKey();
  const tmdbLang = TMDB_LANG_MAP[lang] || 'ru-RU';
  const p1 = (Math.max(1, uiPage) - 1) * 2 + 1;
  const p2 = p1 + 1;

  const fetchOne = async (page) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5500);
    try {
      const url = `${TMDB_API_ORIGIN}/3/search/multi?api_key=${apiKey}&language=${tmdbLang}&query=${encodeURIComponent(query)}&page=${page}`;
      const res = await fetch(url, {
        signal: controller.signal,
        headers: { Accept: 'application/json', 'User-Agent': 'VDP-Search/1.0' },
      });
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  };

  const first = await fetchOne(p1);
  if (!first) return { items: [], tmdbTotalPages: 0 };

  const tmdbTotalPages = Math.max(0, Number(first.total_pages || 0));
  const pages = [first];
  if (tmdbTotalPages >= p2) {
    const second = await fetchOne(p2);
    if (second) pages.push(second);
  }

  const out = [];
  for (const data of pages) {
    const results = Array.isArray(data?.results) ? data.results : [];
    for (const r of results) {
      if (!r || !r.id) continue;
      if (r.media_type === 'movie' || r.media_type === 'tv') {
        out.push(r);
        catalogSearchIndex.upsertItem(r);
      }
    }
  }
  return { items: out, tmdbTotalPages };
}

async function fetchCubSearchServer(query) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2500);
  try {
    const res = await fetch(
      `https://cub.red/api/catalog/search?query=${encodeURIComponent(query)}&where=catalog`,
      { signal: controller.signal }
    );
    if (!res.ok) return [];
    const data = await res.json();
    const results = Array.isArray(data?.results) ? data.results : [];
    return results
      .filter((r) => isPlayableMediaResult(r))
      .map((r) => ({
        ...r,
        media_type: r.media_type || (r.first_air_date && !r.release_date ? 'tv' : 'movie'),
      }));
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

function scoreMergedItem(item, queryNorm, queryPhon, extractedYear) {
  const titles = [item.title, item.name, item.original_title, item.original_name].filter(Boolean);
  let textScore = 0;
  const qTokens = queryNorm.split(' ').filter(Boolean);

  for (const rawTitle of titles) {
    const t = normalizeText(rawTitle);
    const p = phoneticFold(rawTitle);
    let s = 0;
    if (t === queryNorm) s = 130;
    else if (t.startsWith(queryNorm)) s = 90;
    else if (t.includes(queryNorm)) s = 65;
    else {
      if (qTokens.length > 0) {
        let hits = 0;
        for (const qt of qTokens) {
          if (t.includes(qt)) hits++;
        }
        const ratio = hits / qTokens.length;
        if (ratio === 1) s = Math.max(s, 58);
        else if (ratio > 0) s = Math.max(s, Math.round(32 * ratio));
      }
      s = Math.max(s, Math.round(75 * fuzzySimilarity(queryNorm, t)));
    }

    if (queryPhon && p) {
      if (p === queryPhon) s = Math.max(s, 118);
      else if (p.startsWith(queryPhon)) s = Math.max(s, 80);
      else s = Math.max(s, Math.round(80 * fuzzySimilarity(queryPhon, p)));
    }

    if (s > textScore) textScore = s;
  }

  let yearScore = 0;
  if (extractedYear !== null) {
    const d = item.release_date || item.first_air_date || '';
    const y = d.length >= 4 ? Number(d.slice(0, 4)) : 0;
    if (y === extractedYear) yearScore = 38;
    else if (y && Math.abs(y - extractedYear) === 1) yearScore = 14;
  }

  const popScore =
    Math.min(22, Math.log10(1 + Math.max(0, Number(item.popularity || 0))) * 7) +
    Math.min(12, Math.log10(1 + Math.max(0, Number(item.vote_count || 0))) * 3);
  const posterBonus = item.poster_path ? 6 : 0;

  return textScore + yearScore + popScore + posterBonus;
}

function sendJson(req, res, status, body, cacheControl = 'no-store') {
  applyCorsHeaders(req, res);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=UTF-8',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Cache-Control': cacheControl,
  });
  res.end(JSON.stringify(body));
}

export async function handleSearchRequest(req, res, parsedUrl) {
  if (rejectDisallowedOrigin(req, res)) return;

  if (req.method === 'OPTIONS') {
    applyCorsHeaders(req, res);
    res.writeHead(204, {
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    });
    res.end();
    return;
  }

  if (req.method !== 'GET') {
    sendJson(req, res, 405, { ok: false, error: 'Method not allowed' });
    return;
  }

  if (parsedUrl.pathname === '/api/search/stats') {
    catalogSearchIndex.loadFromDisk();
    sendJson(req, res, 200, { ok: true, ...catalogSearchIndex.getStats() });
    return;
  }

  const startedAt = Date.now();
  const rawQuery = (parsedUrl.searchParams.get('q') || '').trim();
  const lang = (parsedUrl.searchParams.get('lang') || 'ru').trim().toLowerCase();
  const page = Math.max(1, Math.min(MAX_UI_PAGES, parseInt(parsedUrl.searchParams.get('page') || '1', 10) || 1));
  const effectiveOverride = (parsedUrl.searchParams.get('effective') || '').trim();

  if (rawQuery.length < 2) {
    sendJson(req, res, 200, {
      ok: true,
      items: [],
      page,
      totalPages: 0,
      correctedQuery: null,
      effectiveQuery: rawQuery,
      source: 'local',
      tookMs: Date.now() - startedAt,
    });
    return;
  }

  catalogSearchIndex.loadFromDisk();

  const cacheKey = `${lang}:${page}:${effectiveOverride || rawQuery.toLowerCase()}`;
  const cached = getCachedSearch(cacheKey);
  if (cached) {
    sendJson(req, res, 200, { ...cached, cached: true, tookMs: Date.now() - startedAt }, 'public, max-age=180');
    return;
  }

  const { text: baseText, year: extractedYear } = extractYearFromQuery(rawQuery);
  const normBase = normalizeText(baseText);

  // Page 2+ with locked effective query: paginate directly on TMDB
  if (page > 1 && effectiveOverride) {
    const tmdb = await fetchTmdbMultiBatchServer(effectiveOverride, lang, page);
    const totalPages =
      tmdb.tmdbTotalPages > 0
        ? Math.max(1, Math.min(MAX_UI_PAGES, Math.ceil(tmdb.tmdbTotalPages / 2)))
        : tmdb.items.length > 0
          ? 1
          : 0;
    const payload = {
      ok: true,
      items: tmdb.items.slice(0, SEARCH_PAGE_SIZE),
      page,
      totalPages,
      correctedQuery: normalizeText(effectiveOverride) !== normBase ? effectiveOverride : null,
      effectiveQuery: effectiveOverride,
      source: 'tmdb',
      tookMs: Date.now() - startedAt,
    };
    setCachedSearch(cacheKey, payload);
    sendJson(req, res, 200, payload, 'public, max-age=180');
    return;
  }

  // Step 1: Instant local typo-tolerant search (~2-8ms)
  const local = page === 1 ? catalogSearchIndex.search(rawQuery, SEARCH_PAGE_SIZE) : {
    items: [],
    bestCanonicalTitle: null,
    topTextScore: 0,
    extractedYear,
    slangExpanded: null,
  };

  // Decide what query to send to TMDB
  let tmdbQuery = baseText;
  let correctedQuery = null;

  if (local.slangExpanded) {
    tmdbQuery = local.slangExpanded;
    correctedQuery = local.slangExpanded;
  } else if (hasLatin(baseText) && !hasCyrillic(baseText) && local.bestCanonicalTitle && hasCyrillic(local.bestCanonicalTitle)) {
    tmdbQuery = local.bestCanonicalTitle;
    correctedQuery = local.bestCanonicalTitle;
  }

  // Step 2: Fetch TMDB (+ cub.red for RU page 1) in parallel
  const [tmdbPrimary, cubItems] = await Promise.all([
    fetchTmdbMultiBatchServer(tmdbQuery, lang, page),
    lang === 'ru' && page === 1 ? fetchCubSearchServer(tmdbQuery) : Promise.resolve([]),
  ]);

  let tmdbItems = tmdbPrimary.items;
  let tmdbTotalPages = tmdbPrimary.tmdbTotalPages;

  // Step 3: If TMDB returned < 3 results on page 1 and local index recognized a typo
  // (e.g. "шрэк" -> "Шрек", "интирстилар" -> "Интерстеллар", "аватор" -> "Аватар"),
  // query TMDB with the canonical title from local index!
  if (
    page === 1 &&
    tmdbItems.length < 3 &&
    local.bestCanonicalTitle &&
    normalizeText(local.bestCanonicalTitle) !== normalizeText(tmdbQuery)
  ) {
    const tmdbCanonical = await fetchTmdbMultiBatchServer(local.bestCanonicalTitle, lang, 1);
    if (tmdbCanonical.items.length > tmdbItems.length) {
      tmdbItems = tmdbCanonical.items;
      tmdbTotalPages = tmdbCanonical.tmdbTotalPages;
      tmdbQuery = local.bestCanonicalTitle;
      correctedQuery = local.bestCanonicalTitle;
    }
  }

  // Step 4: If still < 3 results and local index didn't have it, try layout/translit fallback on TMDB
  if (page === 1 && tmdbItems.length < 3 && local.items.length === 0) {
    const fallbacks = [];
    if (hasLatin(baseText) && !hasCyrillic(baseText)) {
      fallbacks.push(convertKeyboardLayout(baseText, 'en2ru'));
      fallbacks.push(transliterateLatinToRu(baseText));
    } else if (hasCyrillic(baseText) && !hasLatin(baseText)) {
      fallbacks.push(convertKeyboardLayout(baseText, 'ru2en'));
    }
    for (const fb of fallbacks) {
      if (!fb || normalizeText(fb) === normBase) continue;
      const fbRes = await fetchTmdbMultiBatchServer(fb, lang, 1);
      if (fbRes.items.length > tmdbItems.length) {
        tmdbItems = fbRes.items;
        tmdbTotalPages = fbRes.tmdbTotalPages;
        tmdbQuery = fb;
        correctedQuery = fb;
        break;
      }
    }
  }

  // Step 5: Merge local + TMDB + cub.red, deduplicate, and rank
  const byKey = new Map();
  const addItem = (item) => {
    if (!isPlayableMediaResult(item)) return;
    const type = item.media_type || (item.first_air_date && !item.release_date ? 'tv' : 'movie');
    const key = `${type}:${item.id}`;
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, { ...item, media_type: type });
    } else {
      if (!existing.release_quality && item.release_quality) {
        existing.release_quality = item.release_quality;
      }
      if (!existing.poster_path && item.poster_path) {
        existing.poster_path = item.poster_path;
      }
    }
  };

  for (const it of tmdbItems) addItem(it);
  if (page === 1) {
    for (const it of local.items) addItem(it);
    for (const it of cubItems) addItem(it);
  }

  const queryNorm = normalizeText(tmdbQuery);
  const queryPhon = phoneticFold(tmdbQuery);
  const origNorm = normBase;
  const origPhon = phoneticFold(normBase);

  const merged = Array.from(byKey.values());
  merged.sort((a, b) => {
    const sA = Math.max(
      scoreMergedItem(a, queryNorm, queryPhon, extractedYear),
      scoreMergedItem(a, origNorm, origPhon, extractedYear)
    );
    const sB = Math.max(
      scoreMergedItem(b, queryNorm, queryPhon, extractedYear),
      scoreMergedItem(b, origNorm, origPhon, extractedYear)
    );
    return sB - sA;
  });

  const finalItems = merged.slice(0, SEARCH_PAGE_SIZE);
  const totalPages =
    tmdbTotalPages > 0
      ? Math.max(1, Math.min(MAX_UI_PAGES, Math.ceil(tmdbTotalPages / 2)))
      : finalItems.length > 0
        ? 1
        : 0;

  if (!correctedQuery && local.bestCanonicalTitle && tmdbItems.length === 0 && local.items.length > 0) {
    correctedQuery = local.bestCanonicalTitle;
  }

  const payload = {
    ok: true,
    items: finalItems,
    page,
    totalPages,
    correctedQuery,
    effectiveQuery: tmdbQuery,
    source: tmdbItems.length > 0 && local.items.length > 0 ? 'hybrid' : local.items.length > 0 ? 'local' : 'tmdb',
    localHits: local.items.length,
    tookMs: Date.now() - startedAt,
  };

  setCachedSearch(cacheKey, payload);
  sendJson(req, res, 200, payload, 'public, max-age=180');
}
