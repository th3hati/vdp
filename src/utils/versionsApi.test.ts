import { afterEach, describe, expect, it } from 'vitest';
import {
  getCachedSiteVersionsState,
  getSeenSiteVersionKey,
  getVersionNotificationKey,
  hasSeenSiteVersion,
  markSiteVersionSeen,
  notifySiteVersionsChanged,
  subscribeSiteVersionsChange,
  suggestNextVersionTag,
} from './versionsApi';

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

describe('versionsApi helpers', () => {
  const originalLocalStorage = globalThis.localStorage;

  afterEach(() => {
    if (originalLocalStorage === undefined) {
      delete (globalThis as { localStorage?: Storage }).localStorage;
    } else {
      Object.defineProperty(globalThis, 'localStorage', {
        value: originalLocalStorage,
        configurable: true,
        writable: true,
      });
    }
  });

  it('suggests next semantic version tag accurately', () => {
    expect(suggestNextVersionTag(null)).toBe('v1.0.0');
    expect(suggestNextVersionTag('v1.0.0')).toBe('v1.0.1');
    expect(suggestNextVersionTag('2.4.9')).toBe('2.4.10');
    expect(suggestNextVersionTag('v1.3')).toBe('v1.4');
  });

  it('notifies subscribers when versions state changes', () => {
    const events: string[] = [];
    const unsub = subscribeSiteVersionsChange((st) => {
      events.push(st.currentVersion?.version || 'empty');
    });

    notifySiteVersionsChanged({
      currentVersion: {
        id: 'ver-1',
        version: 'v1.2.0',
        title: 'Release',
        summary: '',
        releaseDate: '2026-11-25',
        changes: [],
        isCurrent: true,
        createdAt: 1,
        updatedAt: 1,
      },
      versions: [],
    });

    expect(events).toEqual(['v1.2.0']);
    const cached = getCachedSiteVersionsState();
    // In Node test env without localStorage it returns fallback gracefully, or cached if localStorage exists
    expect(cached).toBeDefined();
    unsub();
  });

  it('tracks seen release version and detects newly pushed versions', () => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: createMockStorage(),
      configurable: true,
      writable: true,
    });

    const v1 = { id: 'ver-1', version: 'v1.2.0' };
    const v2 = { id: 'ver-2', version: 'v1.3.0' };

    expect(getVersionNotificationKey(v1)).toBe('ver-1:v1.2.0');
    expect(getVersionNotificationKey(null)).toBeNull();
    expect(getSeenSiteVersionKey()).toBeNull();
    expect(hasSeenSiteVersion(v1)).toBe(false);

    expect(markSiteVersionSeen(v1)).toBe('ver-1:v1.2.0');
    expect(getSeenSiteVersionKey()).toBe('ver-1:v1.2.0');
    expect(hasSeenSiteVersion(v1)).toBe(true);

    // Once a new version is pushed, it must be detected as unseen again
    expect(hasSeenSiteVersion(v2)).toBe(false);

    markSiteVersionSeen(v2);
    expect(hasSeenSiteVersion(v2)).toBe(true);
  });
});
