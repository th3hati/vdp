import { describe, expect, it } from 'vitest';
import { resolveDisplayedQuality } from './qualityDisplay';

describe('resolveDisplayedQuality', () => {
  it('returns explicit transcodeMaxHeight when selected', () => {
    expect(
      resolveDisplayedQuality({
        quality: '1080p',
        activeQuality: '1080p',
        transcodeMaxHeight: 720,
        streamMode: 'transcode',
        videoWidth: 1280,
        videoHeight: 720,
      })
    ).toEqual({
      label: '720p',
      isAutoTranscoded: false,
      activeTranscodeHeight: 720,
    });
  });

  it('shows auto-transcode resolution (default 480p) when server transcodes incompatible video', () => {
    expect(
      resolveDisplayedQuality({
        quality: '1080p',
        activeQuality: '1080p',
        transcodeMaxHeight: null,
        streamMode: 'transcode',
        videoWidth: 0,
        videoHeight: 0,
      })
    ).toEqual({
      label: '480p',
      isAutoTranscoded: true,
      activeTranscodeHeight: 480,
    });

    expect(
      resolveDisplayedQuality({
        quality: '1080p',
        activeQuality: '1080p',
        transcodeMaxHeight: null,
        streamMode: 'transcode',
        videoWidth: 854,
        videoHeight: 480,
      })
    ).toEqual({
      label: '480p',
      isAutoTranscoded: true,
      activeTranscodeHeight: 480,
    });

    expect(
      resolveDisplayedQuality({
        quality: '1080p',
        activeQuality: '1080p',
        transcodeMaxHeight: null,
        streamMode: 'transcode',
        videoWidth: 1146,
        videoHeight: 480,
      })
    ).toEqual({
      label: '480p',
      isAutoTranscoded: true,
      activeTranscodeHeight: 480,
    });
  });

  it('classifies actual decoded dimensions for remux and direct streams (including ultrawide)', () => {
    expect(
      resolveDisplayedQuality({
        quality: '1080p',
        transcodeMaxHeight: null,
        streamMode: 'remux',
        videoWidth: 1920,
        videoHeight: 1080,
      })
    ).toEqual({ label: '1080p', isAutoTranscoded: false, activeTranscodeHeight: null });

    expect(
      resolveDisplayedQuality({
        quality: '1080p',
        transcodeMaxHeight: null,
        streamMode: 'remux',
        videoWidth: 1920,
        videoHeight: 800,
      })
    ).toEqual({ label: '1080p', isAutoTranscoded: false, activeTranscodeHeight: null });

    expect(
      resolveDisplayedQuality({
        quality: '1080p',
        transcodeMaxHeight: null,
        streamMode: 'remux',
        videoWidth: 1280,
        videoHeight: 720,
      })
    ).toEqual({ label: '720p', isAutoTranscoded: false, activeTranscodeHeight: null });

    expect(
      resolveDisplayedQuality({
        quality: '1080p',
        transcodeMaxHeight: null,
        streamMode: 'remux',
        videoWidth: 1280,
        videoHeight: 536,
      })
    ).toEqual({ label: '720p', isAutoTranscoded: false, activeTranscodeHeight: null });

    expect(
      resolveDisplayedQuality({
        quality: '1080p',
        transcodeMaxHeight: null,
        streamMode: 'direct',
        videoWidth: 854,
        videoHeight: 480,
      })
    ).toEqual({ label: '480p', isAutoTranscoded: false, activeTranscodeHeight: null });

    expect(
      resolveDisplayedQuality({
        quality: '4K',
        transcodeMaxHeight: null,
        streamMode: 'remux',
        videoWidth: 3840,
        videoHeight: 1600,
      })
    ).toEqual({ label: '4K', isAutoTranscoded: false, activeTranscodeHeight: null });
  });

  it('uses activeQuality on fallback release before video metadata loads', () => {
    expect(
      resolveDisplayedQuality({
        quality: '1080p',
        activeQuality: '720p',
        transcodeMaxHeight: null,
        streamMode: 'remux',
        videoWidth: 0,
        videoHeight: 0,
      })
    ).toEqual({
      label: '720p',
      isAutoTranscoded: false,
      activeTranscodeHeight: null,
    });
  });
});
