import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { User } from 'firebase/auth';

const { mockDocRef, mockDoc, mockUpdateDoc, mockRunTransaction } = vi.hoisted(() => {
  const ref = { path: 'publicProfiles/user-1' };
  return {
    mockDocRef: ref,
    mockDoc: vi.fn((..._args: unknown[]) => ref),
    mockUpdateDoc: vi.fn(),
    mockRunTransaction: vi.fn(),
  };
});

vi.mock('../firebase', () => ({
  auth: { currentUser: null },
  db: { __mockDb: true },
}));

vi.mock('firebase/firestore', () => ({
  collection: vi.fn(),
  deleteDoc: vi.fn(),
  doc: mockDoc,
  getDoc: vi.fn(),
  getDocs: vi.fn(),
  limit: vi.fn(),
  onSnapshot: vi.fn(),
  orderBy: vi.fn(),
  query: vi.fn(),
  runTransaction: mockRunTransaction,
  setDoc: vi.fn(),
  updateDoc: mockUpdateDoc,
  where: vi.fn(),
}));

import {
  buildProfileSnapshotUpdatePayload,
  publishOwnProfileSnapshot,
  resetProfileSnapshotSyncStateForTests,
  type PublicProfileStats,
} from './profileSync';
import type { WatchProgressEntry } from './storage';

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

function makeUser(uid = 'user-1'): User {
  return {
    uid,
    displayName: 'Test User',
    email: 'test@example.com',
    photoURL: '',
    metadata: { creationTime: '2026-01-01T00:00:00.000Z' },
  } as unknown as User;
}

function makeHistoryEntry(id: number, currentTime: number): WatchProgressEntry {
  return {
    mediaKey: `movie:${id}`,
    item: {
      id,
      title: `Movie ${id}`,
      media_type: 'movie',
    },
    isSeries: false,
    season: 1,
    episode: 1,
    currentTime,
    duration: 3600,
    updatedAt: 1796498000000 + currentTime,
    episodesProgress: {},
  };
}

describe('profileSync snapshot updates', () => {
  const originalLocalStorageDesc = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');

  beforeEach(() => {
    installMemoryLocalStorage();
    resetProfileSnapshotSyncStateForTests();
    vi.clearAllMocks();
  });

  afterEach(() => {
    if (originalLocalStorageDesc) {
      Object.defineProperty(globalThis, 'localStorage', originalLocalStorageDesc);
    }
  });

  it('builds dot-notation stats payload and omits false sticky achievement flags', () => {
    const rawStats: PublicProfileStats = {
      episodesWatched: 12,
      achievementsCount: 1,
      watchHours: 5,
      titlesCount: 4,
      favoritesCount: 2,
      ratingsCount: 3,
      watchingCount: 1,
      plannedCount: 2,
      completedCount: 1,
      droppedCount: 0,
      activeDays: 3,
      streakDays: 2,
      weekMinutes: 120,
      weeklyActivity: [10, 20, 30, 0, 0, 0, 60],
      categoriesSummary: [],
      topGenres: [],
      watchingNowItems: [],
      wantToWatchItems: [],
      hasTenRating: true,
      hasNightWatch: false,
      hasEarlyWatch: true,
      visitedCreator: false,
    };

    const payload = buildProfileSnapshotUpdatePayload(rawStats, [], [], 1234567890);

    expect(payload.updatedAt).toBe(1234567890);
    expect(payload.online).toBe(true);
    expect(payload['stats.episodesWatched']).toBe(12);
    expect(payload['stats.hasTenRating']).toBe(true);
    expect(payload['stats.hasEarlyWatch']).toBe(true);
    expect('stats.hasNightWatch' in payload).toBe(false);
    expect('stats.visitedCreator' in payload).toBe(false);
    expect('stats' in payload).toBe(false);
  });

  it('uses updateDoc without runTransaction when publicProfiles doc exists', async () => {
    mockUpdateDoc.mockResolvedValueOnce(undefined);

    await publishOwnProfileSnapshot(
      makeUser('user-1'),
      [makeHistoryEntry(101, 300)],
      [],
      [],
      { 'movie:101': 9 }
    );

    expect(mockUpdateDoc).toHaveBeenCalledTimes(1);
    expect(mockUpdateDoc).toHaveBeenCalledWith(
      mockDocRef,
      expect.objectContaining({
        online: true,
        'stats.ratingsCount': 1,
      })
    );
    expect(mockRunTransaction).not.toHaveBeenCalled();
  });

  it('falls back to runTransaction only when updateDoc rejects with not-found', async () => {
    mockUpdateDoc.mockRejectedValueOnce(Object.assign(new Error('No document'), { code: 'not-found' }));
    const txGet = vi.fn().mockResolvedValueOnce({ exists: () => false });
    const txSet = vi.fn();
    const txUpdate = vi.fn();
    mockRunTransaction.mockImplementationOnce(async (_db, fn) =>
      fn({ get: txGet, set: txSet, update: txUpdate })
    );

    await publishOwnProfileSnapshot(
      makeUser('user-1'),
      [makeHistoryEntry(102, 420)],
      [],
      [],
      {}
    );

    expect(mockUpdateDoc).toHaveBeenCalledTimes(1);
    expect(mockRunTransaction).toHaveBeenCalledTimes(1);
    expect(txGet).toHaveBeenCalledWith(mockDocRef);
    expect(txSet).toHaveBeenCalledTimes(1);
    expect(txUpdate).not.toHaveBeenCalled();
  });

  it('serializes and coalesces concurrent writes and deduplicates identical payloads within 30s', async () => {
    let activeWrites = 0;
    let maxConcurrentWrites = 0;
    let releaseFirstWrite!: () => void;
    const firstWriteStarted = new Promise<void>((resolve) => {
      mockUpdateDoc.mockImplementationOnce(
        () =>
          new Promise<void>((res) => {
            activeWrites += 1;
            maxConcurrentWrites = Math.max(maxConcurrentWrites, activeWrites);
            resolve();
            releaseFirstWrite = () => {
              activeWrites -= 1;
              res();
            };
          })
      );
    });
    mockUpdateDoc.mockImplementation(async () => {
      activeWrites += 1;
      maxConcurrentWrites = Math.max(maxConcurrentWrites, activeWrites);
      await Promise.resolve();
      activeWrites -= 1;
    });

    const user = makeUser('user-1');
    const p1 = publishOwnProfileSnapshot(user, [makeHistoryEntry(1, 100)], [], [], {});
    await firstWriteStarted;

    // Two overlapping calls while the first is in-flight should coalesce to only the latest payload
    const p2 = publishOwnProfileSnapshot(user, [makeHistoryEntry(1, 200)], [], [], {});
    const p3 = publishOwnProfileSnapshot(user, [makeHistoryEntry(1, 300)], [], [], {});

    releaseFirstWrite();
    await Promise.all([p1, p2, p3]);

    expect(maxConcurrentWrites).toBe(1);
    expect(mockUpdateDoc).toHaveBeenCalledTimes(2);
    const secondCallPayload = mockUpdateDoc.mock.calls[1][1] as {
      recentHistory: Array<{ currentTime: number }>;
    };
    expect(secondCallPayload.recentHistory[0].currentTime).toBe(300);

    // Repeating the identical snapshot within 30s should be skipped
    await publishOwnProfileSnapshot(user, [makeHistoryEntry(1, 300)], [], [], {});
    expect(mockUpdateDoc).toHaveBeenCalledTimes(2);
  });
});
