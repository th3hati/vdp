import { describe, expect, it } from 'vitest';
import {
  computeExpectedTime,
  countUnreadChatMessages,
  evaluateDriftSync,
  generateRoomCode,
  isRoomMemberDesynced,
  isSupportedRoomSource,
  isValidRoomCode,
  normalizeRoomCode,
  pickNextHostUid,
  shouldApplyRemotePlayback,
} from './syncMath';
import type { ChatMessage, RoomMember, TogetherPlaybackState } from './types';

describe('syncMath', () => {
  it('normalizes and validates room codes', () => {
    expect(normalizeRoomCode('  room 42!@# ')).toBe('ROOM-42');
    expect(isValidRoomCode('ROOM-42')).toBe(true);
    expect(isValidRoomCode('ABC')).toBe(false);
    expect(isValidRoomCode('ROOM$1')).toBe(false);
    const generated = generateRoomCode();
    expect(isValidRoomCode(generated)).toBe(true);
  });

  it('computes expected time accurately for playing and paused states', () => {
    const base: TogetherPlaybackState = {
      isPlaying: true,
      currentTime: 100,
      playbackRate: 1.5,
      updatedAt: 10_000,
      updatedBy: 'u1',
      revision: 1,
    };

    expect(computeExpectedTime(base, 14_000)).toBeCloseTo(106, 5);
    expect(computeExpectedTime(base, 14_000, 104)).toBe(104);
    expect(computeExpectedTime({ ...base, isPlaying: false }, 20_000)).toBe(100);
  });

  it('evaluates drift thresholds for native and server-seek streams', () => {
    // Нативный поток: порог 1.0 с
    expect(
      evaluateDriftSync({
        localTime: 10,
        expectedTime: 10.9,
        canSeekNatively: true,
        lastRemoteSeekAtMs: 0,
        nowMs: 5000,
      })
    ).toMatchObject({ shouldSeek: false, isDesynced: false });

    expect(
      evaluateDriftSync({
        localTime: 10,
        expectedTime: 11.2,
        canSeekNatively: true,
        lastRemoteSeekAtMs: 0,
        nowMs: 5000,
      })
    ).toMatchObject({ shouldSeek: true, isDesynced: false });

    // Серверный remux/transcode: порог 1.5 с и cooldown 4 с
    expect(
      evaluateDriftSync({
        localTime: 10,
        expectedTime: 11.4,
        canSeekNatively: false,
        lastRemoteSeekAtMs: 0,
        nowMs: 10_000,
      })
    ).toMatchObject({ shouldSeek: false, isDesynced: false });

    expect(
      evaluateDriftSync({
        localTime: 10,
        expectedTime: 13.0,
        canSeekNatively: false,
        lastRemoteSeekAtMs: 8000,
        nowMs: 10_000,
      })
    ).toMatchObject({ shouldSeek: false, isDesynced: true });

    expect(
      evaluateDriftSync({
        localTime: 10,
        expectedTime: 13.0,
        canSeekNatively: false,
        lastRemoteSeekAtMs: 5000,
        nowMs: 10_000,
      })
    ).toMatchObject({ shouldSeek: true, isDesynced: true });
  });

  it('filters remote playback revisions and self-updates', () => {
    const incoming: TogetherPlaybackState = {
      isPlaying: true,
      currentTime: 50,
      playbackRate: 1,
      updatedAt: 1000,
      updatedBy: 'u2',
      revision: 3,
    };

    expect(shouldApplyRemotePlayback(0, { ...incoming, updatedBy: 'u1' }, 'u1', true)).toBe(true);
    expect(shouldApplyRemotePlayback(3, incoming, 'u1', false)).toBe(false);
    expect(shouldApplyRemotePlayback(2, { ...incoming, updatedBy: 'u1' }, 'u1', false)).toBe(false);
    expect(shouldApplyRemotePlayback(2, incoming, 'u1', false)).toBe(true);
  });

  it('picks next active host deterministically', () => {
    const now = 100_000;
    const members: RoomMember[] = [
      { uid: 'u3', displayName: 'Stale', photoURL: null, joinedAt: 10, lastActive: 10_000 },
      { uid: 'u2', displayName: 'B', photoURL: null, joinedAt: 50, lastActive: 95_000 },
      { uid: 'u1', displayName: 'A', photoURL: null, joinedAt: 50, lastActive: 96_000 },
    ];
    expect(pickNextHostUid(members, now)).toBe('u1');
    expect(pickNextHostUid([members[0]], now)).toBeNull();
  });

  it('rejects iframe / Kodik sources and accepts torrent or direct streams', () => {
    expect(isSupportedRoomSource({ isIframe: true, directUrl: 'https://kodik.info/123' })).toBe(
      false
    );
    expect(isSupportedRoomSource({ provider: 'kodik', directUrl: 'https://example.com' })).toBe(
      false
    );
    expect(isSupportedRoomSource({ streamInfoHash: 'abcdef123456' })).toBe(true);
    expect(isSupportedRoomSource({ directUrl: 'https://cdn.example.com/video.m3u8' })).toBe(true);
    expect(isSupportedRoomSource({})).toBe(false);
  });

  it('counts unread non-system messages from other members while chat is collapsed', () => {
    const messages: ChatMessage[] = [
      { id: '1', senderId: 'u2', senderName: 'Друг', senderPhotoURL: null, text: 'Старое', timestamp: 1000 },
      { id: '2', senderId: 'system', senderName: 'Система', senderPhotoURL: null, text: 'Вошёл', timestamp: 2000, isSystem: true },
      { id: '3', senderId: 'u1', senderName: 'Я', senderPhotoURL: null, text: 'Моё', timestamp: 2500 },
      { id: '4', senderId: 'u2', senderName: 'Друг', senderPhotoURL: null, text: 'Новое 1', timestamp: 3000 },
      { id: '5', senderId: 'u3', senderName: 'Друг 2', senderPhotoURL: null, text: 'Новое 2', timestamp: 3500 },
    ];
    expect(countUnreadChatMessages(messages, 1500, 'u1')).toBe(2);
    expect(countUnreadChatMessages(messages, 3500, 'u1')).toBe(0);
  });

  it('detects member desync from explicit flag, time drift, or play/pause mismatch', () => {
    const playback: TogetherPlaybackState = {
      isPlaying: true,
      currentTime: 100,
      playbackRate: 1,
      updatedAt: 10_000,
      updatedBy: 'host',
      revision: 2,
    };

    // No media loaded -> always in sync unless explicitly flagged
    expect(
      isRoomMemberDesynced({ isDesynced: false, currentTime: 0, isPlaying: false }, playback, 15_000, false)
    ).toBe(false);

    // Within threshold at 15s (expected = 105s)
    expect(
      isRoomMemberDesynced({ isDesynced: false, currentTime: 104, isPlaying: true }, playback, 15_000, true)
    ).toBe(false);

    // Drift > 2.5s while playing -> desynced even if member.isDesynced was stale false
    expect(
      isRoomMemberDesynced({ isDesynced: false, currentTime: 91, isPlaying: true }, playback, 15_000, true)
    ).toBe(true);

    // Play/pause split-brain mismatch -> desynced
    expect(
      isRoomMemberDesynced({ isDesynced: false, currentTime: 105, isPlaying: false }, playback, 15_000, true)
    ).toBe(true);

    // Explicit flag -> desynced
    expect(
      isRoomMemberDesynced({ isDesynced: true, currentTime: 105, isPlaying: true }, playback, 15_000, true)
    ).toBe(true);
  });
});
