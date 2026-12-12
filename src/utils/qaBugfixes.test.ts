import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parsePositiveIntId } from './helpers';
import { getDateLocale, localizeBuiltInCategoryName } from './i18n';
import {
  addItemToFavoriteCategory,
  clearAllSyncedLocalData,
  createFavoriteCategory,
  getFavoriteCategories,
  getUniqueLibraryCount,
  isExplicitFavorite,
  isFavorite,
} from './storage';
import { computeAccountPopoverPosition } from '../components/AccountMenuButton';
import type { CubCatalogItem } from './torrentResolver';

function installMemoryLocalStorage() {
  const store = new Map<string, string>();
  const mockStorage: Storage = {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
  Object.defineProperty(globalThis, 'localStorage', {
    value: mockStorage,
    configurable: true,
    writable: true,
  });
}

describe('BUGfixes unit tests (T044)', () => {
  const originalLocalStorageDesc = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');

  beforeEach(() => {
    installMemoryLocalStorage();
    clearAllSyncedLocalData();
  });

  afterEach(() => {
    if (originalLocalStorageDesc) {
      Object.defineProperty(globalThis, 'localStorage', originalLocalStorageDesc);
    }
  });

  it('validates detail route IDs cleanly and rejects NaN / malformed strings', () => {
    expect(parsePositiveIntId('550')).toBe(550);
    expect(parsePositiveIntId(95479)).toBe(95479);
    expect(parsePositiveIntId('invalid_abc')).toBeNull();
    expect(parsePositiveIntId('NaN')).toBeNull();
    expect(parsePositiveIntId('0')).toBeNull();
    expect(parsePositiveIntId('-12')).toBeNull();
    expect(parsePositiveIntId('12abc')).toBeNull();
    expect(parsePositiveIntId(null)).toBeNull();
  });

  it('localizes built-in watch list category names and date locales across supported languages', () => {
    expect(localizeBuiltInCategoryName('Хочу посмотреть', 'en')).toBe('Plan to watch');
    expect(localizeBuiltInCategoryName('Смотрю', 'uk')).toBe('Дивлюся');
    expect(localizeBuiltInCategoryName('Просмотрено', 'pl')).toBe('Obejrzane');
    expect(localizeBuiltInCategoryName('Мой топ', 'en')).toBe('Мой топ');
    expect(getDateLocale('en')).toBe('en-US');
    expect(getDateLocale('ru')).toBe('ru-RU');
  });

  it('separates explicit favorites from watch-status lists and deduplicates library count', () => {
    const movie: CubCatalogItem = { id: 550, title: 'Fight Club', media_type: 'movie' };
    const plannedCat = createFavoriteCategory('Хочу посмотреть');
    addItemToFavoriteCategory(movie, plannedCat.id);

    expect(isFavorite(movie)).toBe(true);
    expect(isExplicitFavorite(movie)).toBe(false);
    expect(getUniqueLibraryCount(getFavoriteCategories())).toBe(1);

    const favCat = getFavoriteCategories()[0];
    addItemToFavoriteCategory(movie, favCat.id);
    expect(isExplicitFavorite(movie)).toBe(true);
    expect(getUniqueLibraryCount(getFavoriteCategories())).toBe(1);
  });

  it('clamps AccountMenuButton popover horizontally inside viewport for both Jut.su (left) and V2 (right)', () => {
    const jutsuPos = computeAccountPopoverPosition(
      { left: 16, right: 52, bottom: 80 },
      1280,
      260,
      12
    );
    expect(jutsuPos.top).toBe(90);
    expect(jutsuPos.left).toBe(16);

    const v2Pos = computeAccountPopoverPosition(
      { left: 1210, right: 1246, bottom: 50 },
      1280,
      260,
      12
    );
    expect(v2Pos.left).toBe(1246 - 260);
    expect(v2Pos.left + 260).toBeLessThanOrEqual(1280 - 12);

    const tinyViewport = computeAccountPopoverPosition(
      { left: 2, right: 30, bottom: 40 },
      320,
      260,
      12
    );
    expect(tinyViewport.left).toBe(12);
  });
});
