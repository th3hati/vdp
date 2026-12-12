import { QUALITY_ORDER, isHeavyCodecStream, shouldUseDebridForStream, type ResolvedTorrentStream, type VideoQualityTier } from './torrentResolver';
import { getSiteLanguage, pickLang, type SiteLanguage } from './i18n';

export type AudioLangCode = 'ru' | 'uk' | 'en' | 'de' | 'pl' | 'ja';

// JS \b only knows [A-Za-z0-9_], so \b(анилибрия)\b never matches. Rewrite \b as a Unicode letter/digit boundary.
const UNICODE_WORD_BOUNDARY =
  '(?:(?<![\\p{L}\\p{N}])(?=[\\p{L}\\p{N}])|(?<=[\\p{L}\\p{N}])(?![\\p{L}\\p{N}]))';

export function withUnicodeBoundaries(re: RegExp): RegExp {
  const flags = re.flags.includes('u') ? re.flags : `${re.flags}u`;
  return new RegExp(re.source.replace(/\\b/g, UNICODE_WORD_BOUNDARY), flags);
}

export interface ContainerAudioTrack {
  audioIndex: number;
  codec: string;
  lang: string;
  title: string;
}

export interface ContainerSubtitleTrack {
  subIndex: number;
  codec: string;
  lang: string;
  title: string;
}

export const LANGUAGE_LABELS: Record<AudioLangCode, string> = {
  ru: 'Русский',
  uk: 'Украинский',
  en: 'Английский',
  de: 'Немецкий',
  pl: 'Польский',
  ja: 'Японский',
};

const LOCALIZED_AUDIO_LANGUAGE_LABELS: Record<SiteLanguage, Record<AudioLangCode, string>> = {
  ru: LANGUAGE_LABELS,
  uk: {
    ru: 'Російська',
    uk: 'Українська',
    en: 'Англійська',
    de: 'Німецька',
    pl: 'Польська',
    ja: 'Японська',
  },
  en: {
    ru: 'Russian',
    uk: 'Ukrainian',
    en: 'English',
    de: 'German',
    pl: 'Polish',
    ja: 'Japanese',
  },
  pl: {
    ru: 'Rosyjski',
    uk: 'Ukraiński',
    en: 'Angielski',
    de: 'Niemiecki',
    pl: 'Polski',
    ja: 'Japoński',
  },
};

export function getLocalizedAudioLanguageLabel(
  code: AudioLangCode,
  siteLang?: SiteLanguage
): string {
  const effective = siteLang ?? getSiteLanguage();
  return LOCALIZED_AUDIO_LANGUAGE_LABELS[effective]?.[code] || LANGUAGE_LABELS[code] || code.toUpperCase();
}

const LOCALIZED_VOICEOVER_LABELS: Record<string, { en: string; pl: string; uk: string }> = {
  'Дубляж': { en: 'Dubbed', pl: 'Dubbing', uk: 'Дубляж' },
  'Многоголосый': { en: 'Multi-voice', pl: 'Wielogłosowy', uk: 'Багатоголосий' },
  'Двухголосый': { en: 'Dual-voice', pl: 'Dwugłosowy', uk: 'Двоголосий' },
  'Авторский': { en: 'Author voiceover', pl: 'Autorski', uk: 'Авторський' },
  'Одноголосый': { en: 'Single-voice', pl: 'Jednogłosowy', uk: 'Одноголосий' },
  'Оригинал': { en: 'Original', pl: 'Oryginał', uk: 'Оригінал' },
  'Украинская озвучка': { en: 'Ukrainian audio', pl: 'Ukraiński lektor', uk: 'Українське озвучення' },
  'Английская озвучка': { en: 'English audio', pl: 'Angielska ścieżka', uk: 'Англійське озвучення' },
  'Немецкая озвучка': { en: 'German audio', pl: 'Niemiecka ścieżka', uk: 'Німецьке озвучення' },
  'Польская озвучка': { en: 'Polish audio', pl: 'Polska ścieżka', uk: 'Польське озвучення' },
  'Немецкий дубляж': { en: 'German dub', pl: 'Niemiecki dubbing', uk: 'Німецький дубляж' },
  'Японский': { en: 'Japanese', pl: 'Japoński', uk: 'Японська' },
  'Дубляж Кинопоиск': { en: 'Kinopoisk Dub', pl: 'Dubbing Kinopoisk', uk: 'Дубляж Кінопошук' },
  'SubsPlease (Оригинал)': { en: 'SubsPlease (Original)', pl: 'SubsPlease (Oryginał)', uk: 'SubsPlease (Оригінал)' },
  'Erai-raws (Оригинал)': { en: 'Erai-raws (Original)', pl: 'Erai-raws (Oryginał)', uk: 'Erai-raws (Оригінал)' },
};

export function localizeVoiceoverLabel(label: string, siteLang?: SiteLanguage): string {
  const effective = siteLang ?? getSiteLanguage();
  if (effective === 'ru') return label;
  const mapped = LOCALIZED_VOICEOVER_LABELS[label];
  if (mapped) {
    return mapped[effective];
  }
  const trackMatch = label.match(/^Дорожка #(\d+)$/);
  if (trackMatch) {
    const n = trackMatch[1];
    return pickLang(`Дорожка #${n}`, `Track #${n}`, `Ścieżka #${n}`, `Доріжка #${n}`, effective);
  }
  return label;
}

export function parseLanguages(rawTitle: string, filename = '', isAnime = false): AudioLangCode[] {
  const combined = `${rawTitle}\n${filename}`;
  const langs = new Set<AudioLangCode>();

  const hasRuFlag = rawTitle.includes('🇷🇺');
  const hasUkFlag = rawTitle.includes('🇺🇦');
  const hasEnFlag = rawTitle.includes('🇬🇧') || rawTitle.includes('🇺🇸');
  const hasDeFlag = rawTitle.includes('🇩🇪');
  const hasPlFlag = rawTitle.includes('🇵🇱');
  const hasJaFlag = rawTitle.includes('🇯🇵');

  const hasExplicitJaTrackerOrSub =
    /\b(nyaasi|nekobt|animetosho|tokyotosho|anidex|subsplease|erai-raws|vcb-studio|tsundere-raws)\b/i.test(
      combined
    ) || /\b(jap\+sub|jap\s+sub)\b/i.test(combined);
  const isAnimeTrackerOrGroup =
    hasExplicitJaTrackerOrSub ||
    (isAnime &&
      /\b(vodes|judas|ember|dubs-empire|anilibria|studioband|anidub|shiza|wakanim|crunchyroll|jam\s*club|dream\s*cast|raws)\b/i.test(
        combined
      ));

  const hasMultiAudioOrDub =
    /\b(multi[\s._-]*(audio|dub)|russian\s+dub)\b/i.test(combined);
  const hasDualAudio = /\bdual[\s._-]*audio\b/i.test(combined);
  const hasMultiSubs =
    /\b(multi[\s._-]*subs?|multiple\s+subtitles?|subtitles?)\b/i.test(combined);
  const isRawSubGroup = /\b(subsplease|erai-raws|tsundere-raws|horriblesubs)\b/i.test(combined);

  const hasRuStudioOrTracker =
    /\b(rus\((?:int|ext|ext\/int|int\/ext)\)|russian\s+dub|anilibria|anidub|studioband|studio\s*band|shiza|wakanim|crunchyroll|jam\s*club|dream\s*cast|force\s*media|flarrow|anifilm|aniplague|anistar|animaunt|animevost|kansai|reanimedia|sofcj)\b/i.test(
      combined
    ) ||
    /(дубляж|многоголос|двухголос|одноголос)/i.test(combined) ||
    /⚙️\s*(Rutracker|Rutor|Kinozal|NNM)/i.test(rawTitle);

  const hasExplicitRuDubTag =
    hasRuStudioOrTracker ||
    (!hasMultiSubs && !isRawSubGroup && /\b(rus|russian)\b/i.test(combined));

  const combinedWithoutDeSubs = combined.replace(
    /\b(?:ger|deu|german|deutsch(?:e[rn]?)?)[\s._-]*(?:sub(?:s|bed|titles?)?|ut|untertitel)\b|\bgersubs?\b/gi,
    ' '
  );
  const hasDeSubTag = combinedWithoutDeSubs !== combined;
  const hasExplicitDeDubTag =
    /\b(ger[\s._-]*dub(?:bed)?|gerdub|german[\s._-]*dub(?:bed)?|deu[\s._-]*dub|deutsch(?:e[rn]?)?[\s._-]*(?:dub|synchro)|german[\s._-]*(?:dl|ml|ac3|eac3|dts|aac|ld|md))\b/i.test(
      combinedWithoutDeSubs
    );
  const hasDeAudioKeyword =
    hasExplicitDeDubTag ||
    (!hasMultiSubs &&
      !isRawSubGroup &&
      /\b(ger|deu|german|deutsch|deutsche|deutscher|synchro)\b/i.test(combinedWithoutDeSubs));
  const hasDeAudio =
    hasDeAudioKeyword || (hasDeFlag && !hasDeSubTag && !hasMultiSubs && !isRawSubGroup);

  const hasJapSubOnly =
    /\[\s*jap\s*\+?\s*sub\s*\]/i.test(rawTitle) && !/\brus\b/i.test(rawTitle);
  const hasCyrillicSubOnlyTag =
    (/\b(subtitles?|subs?)\b/i.test(combined) ||
      /(субтитр|без\s+перевода|(?:^|[^а-яА-ЯёЁ])суб(?:[^а-яА-ЯёЁ]|$))/i.test(combined)) &&
    !hasExplicitRuDubTag;

  // 1. NyaaSi / Raw releases that only carry Multi-Subs without any multi-audio dub
  if ((hasMultiSubs && !hasMultiAudioOrDub && !hasDualAudio && !hasExplicitRuDubTag && !hasDeAudio) || hasJapSubOnly) {
    langs.add(isAnimeTrackerOrGroup || hasJapSubOnly ? 'ja' : 'en');
    return Array.from(langs);
  }

  // 2. Anime "Dual Audio" (NyaaSi / nekoBT) without "Multi Audio" / "Multi Dub" is Original (JP) + English
  if ((isAnime || hasExplicitJaTrackerOrSub) && hasDualAudio && !hasMultiAudioOrDub && !hasExplicitRuDubTag && !hasDeAudio) {
    langs.add('ja');
    langs.add('en');
    return Array.from(langs);
  }

  if (
    hasRuFlag ||
    hasExplicitRuDubTag ||
    /\b(rutracker|rutor|kinozal|nnm)\b/i.test(combined) ||
    (/[а-яА-ЯёЁ]/.test(combined) && !hasJapSubOnly && !hasCyrillicSubOnlyTag)
  ) {
    langs.add('ru');
  }

  if (
    hasUkFlag ||
    withUnicodeBoundaries(/\b(ukr|ukrainian|ua|укр|українськ|украинск|toloka|hurtom)\b/i).test(combined) ||
    /[іІїЇєЄґҐ]/.test(combined)
  ) {
    langs.add('uk');
  }

  if (hasDeAudio) {
    langs.add('de');
  }

  if (hasPlFlag || /\b(pol|polish|lektor|dubbing\s*pl|napisy\s*pl)\b/i.test(combined)) {
    langs.add('pl');
  }

  if (
    hasJaFlag ||
    isAnimeTrackerOrGroup ||
    ((isAnime || hasExplicitJaTrackerOrSub) && hasDualAudio) ||
    /\b(jap|jpn|japanese)\b/i.test(combined)
  ) {
    langs.add('ja');
  }

  if (
    hasEnFlag ||
    hasMultiAudioOrDub ||
    (hasDualAudio && langs.size < 2) ||
    /\b(eng|english|rarbg|yts|1337x)\b/i.test(combined) ||
    (!langs.has('ru') && !langs.has('uk') && !langs.has('de') && !langs.has('pl') && !langs.has('ja'))
  ) {
    langs.add('en');
  }

  return Array.from(langs);
}


export function matchesContainerAudioLang(
  track: ContainerAudioTrack,
  lang: AudioLangCode
): boolean {
  const langCode = (track.lang || '').trim().toLowerCase().split(/[-_]/)[0];
  const title = (track.title || '').trim().toLowerCase();

  if (lang === 'ru') {
    if (langCode === 'ru' || langCode === 'rus' || langCode === 'russian') return true;
    const cleanTitle = title.replace(/\(\s*внешняя\s*\)/gi, '').trim();
    const isExplicitNonRuCode =
      /^(en|eng|english|ja|jpn|jap|japanese|uk|ukr|ua|ukrainian|pl|pol|polish|de|ger|deu|german|fr|fre|fra|es|spa|it|ita|ko|kor|zh|chi|zho)$/.test(
        langCode
      );
    if (isExplicitNonRuCode) {
      return /[а-яА-ЯёЁ]/.test(cleanTitle) && !/немецк|япон|украин|україн|польск|английск/i.test(cleanTitle);
    }
    return (
      /[а-яА-ЯёЁ]/.test(cleanTitle) ||
      /\b(ru|rus|russian|russ|anilibria|studioband|studio\s*band|anidub|jam\s*club|dream\s*cast|shiza|tvshows|crunchyroll|amber|force\s*media|flarrow|hdrezka|lostfilm|kubik|alexfilm|newstudio|baibako|rhs|red\s*head\s*sound|animevost|anistar|animaunt)\b/i.test(
        cleanTitle
      )
    );
  }
  if (lang === 'uk') {
    if (langCode === 'uk' || langCode === 'ukr' || langCode === 'ua' || langCode === 'ukrainian') {
      return true;
    }
    return /[іІїЇєЄґҐ]/.test(title) || /(укр|україн|украин)/i.test(title) || /\b(uk|ukr|ua|ukrainian|toloka|hurtom)\b/i.test(title);
  }
  if (lang === 'en') {
    if (langCode === 'en' || langCode === 'eng' || langCode === 'english') return true;
    return /\b(en|eng|english)\b/i.test(title) || ((langCode === 'und' || !langCode) && /\b(orig|original)\b/i.test(title));
  }
  if (lang === 'de') {
    if (langCode === 'de' || langCode === 'ger' || langCode === 'deu' || langCode === 'german') {
      return true;
    }
    const isExplicitNonDeCode =
      /^(en|eng|english|ru|rus|russian|ja|jpn|jap|japanese|uk|ukr|ua|ukrainian|pl|pol|polish|fr|fre|fra|es|spa|it|ita|pt|por|ko|kor|zh|chi|zho)$/.test(
        langCode
      );
    if (isExplicitNonDeCode) {
      return /немецк/i.test(title) || /\b(ger|deu|german|deutsch|deutsche|deutscher|gerdub)\b/i.test(title);
    }
    return (
      /немецк/i.test(title) ||
      /^\s*\[?de\]?\s*$/i.test(title) ||
      /\b(ger|deu|german|deutsch|deutsche|deutscher|gerdub|synchro|kaze|kazé|peppermint|animoon|leonine|polyband|nipponart)\b/i.test(
        title
      )
    );
  }
  if (lang === 'ja') {
    if (langCode === 'ja' || langCode === 'jpn' || langCode === 'jap' || langCode === 'japanese') {
      return true;
    }
    return /япон/i.test(title) || /\b(ja|jpn|japanese|jap)\b/i.test(title);
  }
  if (lang === 'pl') {
    if (langCode === 'pl' || langCode === 'pol' || langCode === 'polish') return true;
    return /\b(pl|pol|polish|lektor|polski)\b/i.test(title);
  }
  return false;
}

export function formatAudioTrackLabel(track: ContainerAudioTrack, index: number): string {
  const parts: string[] = [];
  if (track.title) {
    parts.push(track.title);
  }
  if (track.lang) {
    const langUpper = track.lang.toUpperCase();
    if (!parts.some((p) => p.toUpperCase().includes(langUpper))) {
      parts.push(langUpper);
    }
  }
  if (track.codec) {
    parts.push(`(${track.codec.toUpperCase()})`);
  }
  if (parts.length === 0) {
    return pickLang(
      `Дорожка #${index + 1}`,
      `Track #${index + 1}`,
      `Ścieżka #${index + 1}`,
      `Доріжка #${index + 1}`
    );
  }
  return parts.join(' ');
}

export interface VoiceoverGroup {
  key: string;
  label: string;
  streams: ResolvedTorrentStream[];
  qualities: VideoQualityTier[];
  bestStream: ResolvedTorrentStream;
  maxSeeders: number;
  hasCached: boolean;
}

interface VoiceoverPattern {
  pattern: RegExp;
  label: string;
  langs?: AudioLangCode[];
}

const KNOWN_VOICEOVER_PATTERNS: VoiceoverPattern[] = ([
  // Аниме-студии (RU)
  { pattern: /\b(anilibria|анилибрия)\b/i, label: 'AniLibria', langs: ['ru'] },
  { pattern: /(студийная\s*банда|\bstudioband\b|\bstudio\s*band\b)/i, label: 'Студийная Банда', langs: ['ru'] },
  { pattern: /(\bjam\s*club\b|\[jam\])/i, label: 'JAM CLUB', langs: ['ru'] },
  { pattern: /\b(dream\s*cast|dreamcast)\b/i, label: 'Dream Cast', langs: ['ru'] },
  { pattern: /\b(crunchyroll|кранчиролл)\b/i, label: 'Crunchyroll' },
  { pattern: /\b(shiza|шиза)\b/i, label: 'SHIZA Project', langs: ['ru'] },
  { pattern: /\b(anidub|анидаб)\b/i, label: 'AniDUB', langs: ['ru'] },
  { pattern: /\b(force\s*media|forcemedia)\b/i, label: 'Force Media', langs: ['ru'] },
  { pattern: /\b(flarrow\s*films?|flarrow)\b/i, label: 'Flarrow Films', langs: ['ru'] },
  { pattern: /\b(wakanim|ваканим)\b/i, label: 'Wakanim', langs: ['ru', 'de'] },
  { pattern: /\b(amber|амбер)\b/i, label: 'Amber', langs: ['ru'] },
  { pattern: /\b(anifilm|анифильм)\b/i, label: 'AniFilm', langs: ['ru'] },
  { pattern: /\b(aniplague)\b/i, label: 'AniPlague', langs: ['ru'] },
  { pattern: /\b(anistar|анистар)\b/i, label: 'AniStar', langs: ['ru'] },
  { pattern: /\b(animaunt|анимаунт)\b/i, label: 'AniMaunt', langs: ['ru'] },
  { pattern: /\b(anirise)\b/i, label: 'AniRise', langs: ['ru'] },
  { pattern: /\b(anibaza|анибаза)\b/i, label: 'AniBaza', langs: ['ru'] },
  { pattern: /\b(anijoy)\b/i, label: 'AniJoy', langs: ['ru'] },
  { pattern: /\b(animevost|анимевост)\b/i, label: 'AnimeVost', langs: ['ru'] },
  { pattern: /\b(kansai|кансай)\b/i, label: 'Kansai Studio', langs: ['ru'] },
  { pattern: /(студия\s*deep\b|\[deep\])/i, label: 'DEEP', langs: ['ru'] },
  { pattern: /\b(amazing\s*dubbing)\b/i, label: 'Amazing Dubbing', langs: ['ru'] },
  { pattern: /\b(aerochannelekat|aeroce)\b/i, label: 'AEROChannelEkat & Риша', langs: ['ru'] },
  { pattern: /\b(moonwalkers)\b/i, label: 'MoonWalkers', langs: ['ru'] },
  { pattern: /\b(soer)\b/i, label: 'Soer', langs: ['ru'] },
  { pattern: /\b(reanimedia|реанимедиа)\b/i, label: 'Реанимедиа', langs: ['ru'] },
  { pattern: /\b(mc\s*entertainment)\b/i, label: 'MC Entertainment', langs: ['ru'] },
  { pattern: /\b(св-?дубль|sv-?dubl)\b/i, label: 'СВ-Дубль', langs: ['ru'] },
  { pattern: /\b(кириллица|kirillitsa)\b/i, label: 'Кириллица', langs: ['ru'] },
  { pattern: /\b(onibaku)\b/i, label: 'Onibaku', langs: ['ru'] },
  { pattern: /\b(persona99)\b/i, label: 'Persona99', langs: ['ru'] },
  { pattern: /\b(cuba77)\b/i, label: 'Cuba77', langs: ['ru'] },
  { pattern: /\b(ancord)\b/i, label: 'Ancord', langs: ['ru'] },
  { pattern: /\b(youmiteru)\b/i, label: 'youmiteru', langs: ['ru'] },
  { pattern: /\b(koshara)\b/i, label: 'Koshara', langs: ['ru'] },
  { pattern: /\b(haronmedia)\b/i, label: 'HaronMedia', langs: ['ru'] },
  { pattern: /\b(fumodub)\b/i, label: 'FumoDub', langs: ['ru'] },
  { pattern: /\b(sofcj-raws|sofcj)\b/i, label: 'Дубляж Кинопоиск', langs: ['ru'] },
  // Кино/сериальные студии (RU)
  { pattern: /\b(lostfilm|лостфильм)\b/i, label: 'LostFilm', langs: ['ru'] },
  { pattern: /\b(hdrezka|rezka)\b/i, label: 'HDRezka Studio', langs: ['ru'] },
  { pattern: /\b(red\s*head\s*sound|rhs)\b/i, label: 'Red Head Sound', langs: ['ru'] },
  { pattern: /(кубик\s*в\s*кубе|\bkubik\b)/i, label: 'Кубик в кубе', langs: ['ru'] },
  { pattern: /\bnewstudio\b/i, label: 'NewStudio', langs: ['ru'] },
  { pattern: /\btvshows\b/i, label: 'TVShows', langs: ['ru'] },
  { pattern: /\balexfilm\b/i, label: 'AlexFilm', langs: ['ru'] },
  { pattern: /\bjaskier\b/i, label: 'Jaskier', langs: ['ru'] },
  { pattern: /\bbaibako\b/i, label: 'BaibaKo', langs: ['ru'] },
  { pattern: /\bcoldfilm\b/i, label: 'ColdFilm', langs: ['ru'] },
  { pattern: /\bkerob\b/i, label: 'Kerob', langs: ['ru'] },
  { pattern: /\bviruseproject\b/i, label: 'ViruseProject', langs: ['ru'] },
  { pattern: /\brudub\b/i, label: 'RuDub', langs: ['ru'] },
  { pattern: /\boctopus\b/i, label: 'Octopus', langs: ['ru'] },
  { pattern: /\b(пифагор|pifagor)\b/i, label: 'Пифагор', langs: ['ru'] },
  { pattern: /\b(мосфильм|mosfilm)\b/i, label: 'Мосфильм', langs: ['ru'] },
  { pattern: /\b(невафильм|nevafilm)\b/i, label: 'Невафильм', langs: ['ru'] },
  // Украинские студии
  { pattern: /\b(аманогава|amanogawa)\b/i, label: 'Аманогава', langs: ['uk'] },
  { pattern: /\b(unimay)\b/i, label: 'Unimay', langs: ['uk'] },
  { pattern: /\b(fanvoxua)\b/i, label: 'FanVoxUA', langs: ['uk'] },
  { pattern: /\b(inaridub)\b/i, label: 'InariDub', langs: ['uk'] },
  { pattern: /\b(glass\s*moon)\b/i, label: 'Glass Moon', langs: ['uk'] },
  { pattern: /(так\s*треба\s*продакшн)/i, label: 'Так Треба Продакшн', langs: ['uk'] },
  { pattern: /(цікава\s*ідея)/i, label: 'Цікава Ідея', langs: ['uk'] },
  { pattern: /\bdniprofilm\b/i, label: 'DniproFilm', langs: ['uk'] },
  { pattern: /(1\+1)/i, label: '1+1', langs: ['uk'] },
  { pattern: /(2\+2)/i, label: '2+2', langs: ['uk'] },
  { pattern: /\buafix\b/i, label: 'UAFix', langs: ['uk'] },
  // Немецкие студии и релизы
  { pattern: /\b(kaz[eé])\b/i, label: 'KAZÉ', langs: ['de'] },
  { pattern: /\b(peppermint(?:\s*anime)?)\b/i, label: 'Peppermint Anime', langs: ['de'] },
  { pattern: /\b(ksm(?:\s*anime)?)\b/i, label: 'KSM Anime', langs: ['de'] },
  { pattern: /\b(animoon)\b/i, label: 'AniMoon', langs: ['de'] },
  { pattern: /\b(leonine|universum\s*anime)\b/i, label: 'Leonine', langs: ['de'] },
  { pattern: /\b(polyband)\b/i, label: 'Polyband', langs: ['de'] },
  { pattern: /\b(nipponart)\b/i, label: 'Nipponart', langs: ['de'] },
  { pattern: /\b(ger[\s._-]*dub(?:bed)?|gerdub|german[\s._-]*dub(?:bed)?|deu[\s._-]*dub|deutsch(?:e[rn]?)?[\s._-]*(?:dub|synchro))\b/i, label: 'Немецкий дубляж', langs: ['de'] },
  { pattern: /\bgerman[\s._-]*dl\b/i, label: 'German DL', langs: ['de'] },
  { pattern: /\bgerman[\s._-]*ml\b/i, label: 'German ML', langs: ['de'] },
  // Польские
  { pattern: /\blektor\b/i, label: 'Lektor PL', langs: ['pl'] },
  { pattern: /\bdubbing\s*pl\b/i, label: 'Dubbing PL', langs: ['pl'] },
  // Английские / Японские релиз-группы
  { pattern: /\b(funimation)\b/i, label: 'Funimation', langs: ['en'] },
  { pattern: /\b(aniplex)\b/i, label: 'Aniplex', langs: ['en', 'ja'] },
  { pattern: /\b(sentai)\b/i, label: 'Sentai Filmworks', langs: ['en'] },
  { pattern: /\b(dubs-empire)\b/i, label: 'Dubs-Empire', langs: ['en', 'ru'] },
  { pattern: /\b(toonshub)\b/i, label: 'ToonsHub', langs: ['en', 'ru'] },
  { pattern: /\b(subsplease)\b/i, label: 'SubsPlease (Оригинал)', langs: ['ja'] },
  { pattern: /\b(erai-raws)\b/i, label: 'Erai-raws (Оригинал)', langs: ['ja'] },
  { pattern: /\b(judas)\b/i, label: 'Judas', langs: ['en', 'ja'] },
  { pattern: /\b(breeze)\b/i, label: 'Breeze', langs: ['en', 'ja', 'ru'] },
  { pattern: /\b(ember)\b/i, label: 'EMBER', langs: ['en', 'ja'] },
] satisfies VoiceoverPattern[]).map((p) => ({ ...p, pattern: withUnicodeBoundaries(p.pattern) }));

const GENERIC_VOICEOVER_PATTERNS: Array<{ pattern: RegExp; label: string }> = [
  { pattern: /(дубляж|\bdub\b|\bдб\b)/i, label: 'Дубляж' },
  { pattern: /(многоголос|\bmvo\b|\bпм\b)/i, label: 'Многоголосый' },
  { pattern: /(двухголос|\bdvo\b)/i, label: 'Двухголосый' },
  { pattern: /(авторск|\bavo\b|\bлп\b)/i, label: 'Авторский' },
  { pattern: /(одноголос|\bvo\b)/i, label: 'Одноголосый' },
  { pattern: /(оригинал|\boriginal\b|\borig\b)/i, label: 'Оригинал' },
].map((p) => ({ ...p, pattern: withUnicodeBoundaries(p.pattern) }));

const FALLBACK_VOICEOVER_LABELS: Record<AudioLangCode, string> = {
  ru: 'Оригинал',
  uk: 'Украинская озвучка',
  en: 'Английская озвучка',
  de: 'Немецкая озвучка',
  pl: 'Польская озвучка',
  ja: 'Японский',
};

const GENERIC_VOICEOVER_LABELS = new Set(GENERIC_VOICEOVER_PATTERNS.map((p) => p.label));

const BARE_TRACK_LANG_WORDS_RE =
  /^(?:ru|rus|russian|рус|русск(?:ий|ая|ое)?|uk|ukr|ua|ukrainian|укр|українськ(?:а|ий|е)?|украинск(?:ая|ий|ое)?|en|eng|english|английск(?:ая|ий|ое)?|de|deu|ger|german|deutsch(?:e[rn]?)?|немецк(?:ая|ий|ое)?|pl|pol|polish|polski|польск(?:ая|ий|ое)?|ja|jpn|jap|japanese|японск(?:ий|ая|ое)?|und|unk|mul|audio|sound|track|дорожка|звук|stereo|стерео)$/i;

export function isFallbackVoiceoverLabel(label: string, lang: AudioLangCode): boolean {
  return label === (FALLBACK_VOICEOVER_LABELS[lang] || 'Оригинал');
}

/**
 * Infers a studio voiceover name from a torrent stream title ONLY when a single
 * unambiguous studio tag is matched (skips multi-dub packs and generic tags like Dub/MVO).
 */
export function inferSingleStudioFromStreamTitle(
  streamTitle: string,
  lang: AudioLangCode
): string | null {
  const title = (streamTitle || '').trim();
  if (!title) return null;
  const labels = extractVoiceoverLabels(title, lang);
  if (labels.length !== 1) return null;
  const only = labels[0];
  if (isFallbackVoiceoverLabel(only, lang) || GENERIC_VOICEOVER_LABELS.has(only)) {
    return null;
  }
  return only;
}

/**
 * Extracts a durable voiceover/studio hint when the user selects a specific container audio track.
 * Unlike simple studio allowlists, this preserves unrecognized studio/author titles (e.g. "AniLot")
 * so subsequent episodes can re-locate the matching track even when infoHash or track index changes.
 */
export function deriveTrackVoiceoverHint(
  trackTitle: string,
  lang: AudioLangCode,
  fallbackStreamTitle?: string
): string | null {
  const raw = (trackTitle || '').trim();
  if (raw) {
    const knownLabels = extractVoiceoverLabels(raw, lang);
    const firstKnown = knownLabels[0];
    if (firstKnown && !isFallbackVoiceoverLabel(firstKnown, lang)) {
      return firstKnown;
    }

    const cleaned = raw
      .replace(/\(\s*внешняя\s*\)/gi, ' ')
      .replace(/^\s*(?:track|дорожка)\s*#?\d+\s*[.):\-]*\s*/i, ' ')
      .replace(/^\s*\d{1,2}\s*[.):\-]+\s*/, ' ')
      .replace(
        /[\(\[](?:aac|ac-?3|e-?ac-?3|eac3|flac|mp3|opus|dts(?:-hd)?|vorbis|pcm|truehd|atmos|2\.0|5\.1|7\.1|\d+\s*kbps|cbr|vbr)[^\)\]]*[\)\]]/gi,
        ' '
      )
      .replace(/^[\s\-–—:|/()\[\]]+|[\s\-–—:|/()\[\]]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();

    if (cleaned.length >= 2 && !BARE_TRACK_LANG_WORDS_RE.test(cleaned)) {
      return cleaned;
    }
  }

  if (fallbackStreamTitle) {
    return inferSingleStudioFromStreamTitle(fallbackStreamTitle, lang);
  }
  return null;
}

export function extractVoiceoverLabels(title: string, lang: AudioLangCode): string[] {
  const labels: string[] = [];
  const seen = new Set<string>();

  for (const { pattern, label, langs } of KNOWN_VOICEOVER_PATTERNS) {
    if (langs && !langs.includes(lang)) continue;
    if (pattern.test(title) && !seen.has(label)) {
      seen.add(label);
      labels.push(label);
    }
  }

  if (labels.length > 0) {
    return labels;
  }

  for (const { pattern, label } of GENERIC_VOICEOVER_PATTERNS) {
    if (pattern.test(title)) {
      return [label];
    }
  }

  return [FALLBACK_VOICEOVER_LABELS[lang] || 'Оригинал'];
}

export function extractVoiceoverLabel(title: string, lang: AudioLangCode): string {
  return extractVoiceoverLabels(title, lang)[0];
}

export function groupStreamsByVoiceover(
  streams: ResolvedTorrentStream[],
  lang: AudioLangCode
): VoiceoverGroup[] {
  const filtered = streams.filter((s) => s.languages.includes(lang));
  const pool = filtered.length > 0 ? filtered : streams;

  const groupsMap = new Map<string, ResolvedTorrentStream[]>();
  for (const s of pool) {
    const labels = extractVoiceoverLabels(s.fullTitle || s.title, lang);
    for (const label of labels) {
      const list = groupsMap.get(label);
      if (list) {
        if (!list.some((existing) => existing.infoHash === s.infoHash)) {
          list.push(s);
        }
      } else {
        groupsMap.set(label, [s]);
      }
    }
  }

  const groups: VoiceoverGroup[] = [];
  for (const [label, groupStreams] of groupsMap.entries()) {
    const qualitySet = new Set<VideoQualityTier>();
    let maxSeeders = 0;
    let hasCached = false;
    for (const s of groupStreams) {
      qualitySet.add(s.quality);
      if (s.seeders > maxSeeders) maxSeeders = s.seeders;
      if (shouldUseDebridForStream(s)) hasCached = true;
    }

    const qualities = QUALITY_ORDER.filter((q) => qualitySet.has(q));
    const internalPool =
      lang === 'ru' && groupStreams.some((s) => !s.hasExternalAudio)
        ? groupStreams.filter((s) => !s.hasExternalAudio)
        : groupStreams;
    // Skip HEVC/10-bit when the group has a cached alternative: the server can't transcode it in real time
    const lightCached = internalPool.filter((s) => !isHeavyCodecStream(s) && shouldUseDebridForStream(s));
    const preferredPool = lightCached.length > 0 ? lightCached : internalPool;
    const bestStream =
      preferredPool.find((s) => s.quality === '1080p' && shouldUseDebridForStream(s)) ||
      preferredPool.find((s) => shouldUseDebridForStream(s)) ||
      preferredPool.find((s) => s.quality === '1080p' && s.seeders > 0) ||
      preferredPool.find((s) => s.quality === '1080p') ||
      preferredPool[0];

    groups.push({
      key: `${lang}:${label}`,
      label,
      streams: groupStreams,
      qualities: qualities.length > 0 ? qualities : [bestStream.quality],
      bestStream,
      maxSeeders,
      hasCached,
    });
  }

  groups.sort((a, b) => {
    if (a.hasCached !== b.hasCached) return a.hasCached ? -1 : 1;
    return b.maxSeeders - a.maxSeeders;
  });

  return groups;
}

