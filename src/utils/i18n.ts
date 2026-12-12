import { useCallback, useSyncExternalStore } from 'react';
import { translateToPolish } from './plTranslations';
import { translateToUkrainian } from './ukTranslations';

export type SiteLanguage = 'ru' | 'uk' | 'en' | 'pl';

const LOCAL_STORAGE_KEY = 'vdp_site_lang_v1';

let cachedLang: SiteLanguage | null = null;
const listeners = new Set<() => void>();

function notifyListeners(): void {
  for (const fn of listeners) {
    fn();
  }
}

function normalizeLanguage(raw: string | null | undefined): SiteLanguage | null {
  if (!raw) return null;
  const v = raw.trim().toLowerCase();
  if (v === 'en' || v.startsWith('en-') || v.startsWith('en_')) return 'en';
  if (v === 'pl' || v.startsWith('pl-') || v.startsWith('pl_')) return 'pl';
  if (v === 'uk' || v === 'ua' || v.startsWith('uk-') || v.startsWith('uk_')) return 'uk';
  if (v === 'ru' || v.startsWith('ru-') || v.startsWith('ru_')) return 'ru';
  return null;
}

function applyLangAttr(lang: SiteLanguage): void {
  if (typeof document !== 'undefined') {
    document.documentElement.lang = lang;
  }
}

export function initSiteLanguage(): SiteLanguage {
  if (typeof window === 'undefined') {
    cachedLang = 'ru';
    return 'ru';
  }

  let lang: SiteLanguage = 'ru';
  try {
    const saved = normalizeLanguage(window.localStorage.getItem(LOCAL_STORAGE_KEY));
    if (saved) {
      lang = saved;
    }
  } catch {
    lang = 'ru';
  }

  cachedLang = lang;
  applyLangAttr(lang);
  return lang;
}

export function getSiteLanguage(): SiteLanguage {
  if (cachedLang === null) {
    initSiteLanguage();
  }
  return cachedLang ?? 'ru';
}

export function setSiteLanguage(lang: SiteLanguage): void {
  if (cachedLang === lang) {
    applyLangAttr(lang);
    return;
  }
  cachedLang = lang;
  try {
    window.localStorage.setItem(LOCAL_STORAGE_KEY, lang);
  } catch {
    // Ignore storage errors
  }
  applyLangAttr(lang);
  notifyListeners();
}

export function subscribeSiteLanguage(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useSiteLanguage(): SiteLanguage {
  return useSyncExternalStore(
    subscribeSiteLanguage,
    getSiteLanguage,
    () => 'ru'
  );
}

export function tr(ru: string, en: string, lang?: SiteLanguage): string {
  const effective = lang ?? getSiteLanguage();
  if (effective === 'en') return en;
  if (effective === 'pl') return translateToPolish(en);
  if (effective === 'uk') return translateToUkrainian(en);
  return ru;
}

export function pickLang(
  ru: string,
  en: string,
  pl: string,
  uk?: string,
  lang?: SiteLanguage
): string {
  const effective = lang ?? getSiteLanguage();
  if (effective === 'en') return en;
  if (effective === 'pl') return pl;
  if (effective === 'uk') return uk ?? translateToUkrainian(en);
  return ru;
}

export function useI18n() {
  const lang = useSiteLanguage();
  const isEn = lang === 'en';
  const isPl = lang === 'pl';
  const isUk = lang === 'uk';
  const trMemo = useCallback((ru: string, en: string) => tr(ru, en, lang), [lang]);
  const pickMemo = useCallback(
    (ru: string, en: string, pl: string, uk?: string) => pickLang(ru, en, pl, uk, lang),
    [lang]
  );
  return {
    lang,
    isEn,
    isPl,
    isUk,
    tr: trMemo,
    pick: pickMemo,
  };
}

export function getTmdbLanguage(lang?: SiteLanguage): 'ru-RU' | 'uk-UA' | 'en-US' | 'pl-PL' {
  const effective = lang ?? getSiteLanguage();
  if (effective === 'en') return 'en-US';
  if (effective === 'pl') return 'pl-PL';
  if (effective === 'uk') return 'uk-UA';
  return 'ru-RU';
}

export function getDateLocale(lang?: SiteLanguage): 'ru-RU' | 'uk-UA' | 'en-US' | 'pl-PL' {
  const effective = lang ?? getSiteLanguage();
  if (effective === 'en') return 'en-US';
  if (effective === 'pl') return 'pl-PL';
  if (effective === 'uk') return 'uk-UA';
  return 'ru-RU';
}

export function localizeBuiltInCategoryName(name: string, lang: SiteLanguage): string {
  if (lang === 'ru') return name;
  const lower = name.trim().toLowerCase();
  if (lang === 'uk') {
    if (lower === 'избранное') return 'Обране';
    if (lower === 'смотрю') return 'Дивлюся';
    if (lower === 'хочу посмотреть') return 'Хочу подивитися';
    if (lower === 'просмотрено') return 'Переглянуто';
    if (lower === 'брошено') return 'Кинуто';
    return name;
  }
  if (lang === 'pl') {
    if (lower === 'избранное') return 'Ulubione';
    if (lower === 'смотрю') return 'Oglądam';
    if (lower === 'хочу посмотреть') return 'Planowane';
    if (lower === 'просмотрено') return 'Obejrzane';
    if (lower === 'брошено') return 'Porzucone';
    return name;
  }
  if (lower === 'избранное') return 'Favorites';
  if (lower === 'смотрю') return 'Watching';
  if (lower === 'хочу посмотреть') return 'Plan to watch';
  if (lower === 'просмотрено') return 'Completed';
  if (lower === 'брошено') return 'Dropped';
  return name;
}
