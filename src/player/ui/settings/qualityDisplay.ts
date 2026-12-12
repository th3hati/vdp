import type { TranscodeQualityHeight, VideoQualityTier } from '../../../utils/torrentResolver';
import type { StreamMode } from '../../core/types';

export interface ResolveDisplayedQualityInput {
  quality: VideoQualityTier;
  activeQuality?: VideoQualityTier;
  transcodeMaxHeight: TranscodeQualityHeight | null;
  streamMode?: StreamMode;
  videoWidth: number;
  videoHeight: number;
}

export interface DisplayedQualityInfo {
  label: string;
  isAutoTranscoded: boolean;
  activeTranscodeHeight: TranscodeQualityHeight | null;
}

function mapVideoHeightToTranscodeTier(videoHeight: number): TranscodeQualityHeight {
  if (videoHeight >= 600) return 720;
  if (videoHeight >= 400) return 480;
  if (videoHeight >= 300) return 360;
  if (videoHeight >= 200) return 240;
  return 144;
}

function classifyDecodedResolution(videoWidth: number, videoHeight: number): string {
  if (videoWidth >= 3200 || videoHeight >= 1800) return '4K';
  if (videoWidth >= 1600 || videoHeight >= 900) return '1080p';
  if (videoWidth >= 1100 || videoHeight >= 600) return '720p';
  if (videoWidth >= 700 || videoHeight >= 400) return '480p';
  if (videoHeight >= 300) return '360p';
  if (videoHeight >= 200) return '240p';
  return '144p';
}

export function resolveDisplayedQuality({
  quality,
  activeQuality,
  transcodeMaxHeight,
  streamMode,
  videoWidth,
  videoHeight,
}: ResolveDisplayedQualityInput): DisplayedQualityInfo {
  const nominalQuality = activeQuality || quality;
  const isAutoTranscoded = streamMode === 'transcode' && transcodeMaxHeight === null;

  if (transcodeMaxHeight !== null) {
    return {
      label: `${transcodeMaxHeight}p`,
      isAutoTranscoded: false,
      activeTranscodeHeight: transcodeMaxHeight,
    };
  }

  if (isAutoTranscoded) {
    const heightTier =
      videoHeight > 0 ? mapVideoHeightToTranscodeTier(videoHeight) : 480;
    return {
      label: `${heightTier}p`,
      isAutoTranscoded: true,
      activeTranscodeHeight: heightTier,
    };
  }

  if (videoWidth > 0 && videoHeight > 0) {
    return {
      label: classifyDecodedResolution(videoWidth, videoHeight),
      isAutoTranscoded: false,
      activeTranscodeHeight: null,
    };
  }

  return {
    label: nominalQuality,
    isAutoTranscoded: false,
    activeTranscodeHeight: null,
  };
}
