import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  initNewYearTheme,
  isNewYearThemeEnabled,
  resetNewYearThemeCacheForTests,
  setNewYearThemeEnabled,
  subscribeNewYearTheme,
  toggleNewYearTheme,
} from './newYearTheme';

function createMockStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
  };
}

describe('newYearTheme', () => {
  const originalLocalStorage = globalThis.localStorage;
  const originalDocument = globalThis.document;
  let mockDataset: Record<string, string>;

  beforeEach(() => {
    resetNewYearThemeCacheForTests();
    mockDataset = {};
    Object.defineProperty(globalThis, 'localStorage', {
      value: createMockStorage(),
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, 'document', {
      value: {
        documentElement: {
          dataset: mockDataset,
        },
      },
      configurable: true,
      writable: true,
    });
  });

  afterEach(() => {
    resetNewYearThemeCacheForTests();
    if (originalLocalStorage === undefined) {
      delete (globalThis as { localStorage?: Storage }).localStorage;
    } else {
      Object.defineProperty(globalThis, 'localStorage', {
        value: originalLocalStorage,
        configurable: true,
        writable: true,
      });
    }
    if (originalDocument === undefined) {
      delete (globalThis as { document?: Document }).document;
    } else {
      Object.defineProperty(globalThis, 'document', {
        value: originalDocument,
        configurable: true,
        writable: true,
      });
    }
  });

  it('is enabled by default when localStorage is empty and sets dataset attribute', () => {
    const enabled = initNewYearTheme();
    expect(enabled).toBe(true);
    expect(isNewYearThemeEnabled()).toBe(true);
    expect(mockDataset.vdpNewYear).toBe('true');
  });

  it('persists disabled state and restores it on re-initialization', () => {
    initNewYearTheme();
    setNewYearThemeEnabled(false);

    expect(isNewYearThemeEnabled()).toBe(false);
    expect(mockDataset.vdpNewYear).toBe('false');
    expect(globalThis.localStorage.getItem('vdp_new_year_theme_v1')).toBe('false');

    resetNewYearThemeCacheForTests();
    mockDataset.vdpNewYear = '';
    const restored = initNewYearTheme();
    expect(restored).toBe(false);
    expect(mockDataset.vdpNewYear).toBe('false');
  });

  it('toggles state and notifies subscribers', () => {
    initNewYearTheme();
    const states: boolean[] = [];
    const unsub = subscribeNewYearTheme(() => {
      states.push(isNewYearThemeEnabled());
    });

    const first = toggleNewYearTheme();
    const second = toggleNewYearTheme();
    unsub();
    toggleNewYearTheme();

    expect(first).toBe(false);
    expect(second).toBe(true);
    expect(states).toEqual([false, true]);
  });

  it('defaults gracefully to true if localStorage.getItem throws', () => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: {
        getItem: () => {
          throw new Error('SecurityError');
        },
        setItem: () => {
          throw new Error('SecurityError');
        },
      },
      configurable: true,
      writable: true,
    });

    const enabled = initNewYearTheme();
    expect(enabled).toBe(true);
    expect(mockDataset.vdpNewYear).toBe('true');
  });
});
