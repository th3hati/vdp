export interface SubtitleCue {
  id: number;
  startSec: number;
  endSec: number;
  text: string;
}

export type SubtitleFormat = 'srt' | 'vtt' | 'ass';
export type SubtitleProvider = 'opensubtitles' | 'wyzie' | 'subdl';

export interface ExternalSubtitleItem {
  id: string;
  provider: SubtitleProvider;
  lang: string;
  langLabel: string;
  fileName: string;
  releaseLabel: string;
  voiceoverTag: string;
  isHearingImpaired: boolean;
  isAutoTranslated?: boolean;
  format: SubtitleFormat;
  downloadUrl: string;
}

export type ActiveSubtitleKind = 'external' | 'local' | 'embedded';

export interface ActiveSubtitleTrack {
  kind: ActiveSubtitleKind;
  key: string;
  label: string;
  lang: string;
  provider?: SubtitleProvider;
  fileName?: string;
  externalId?: string;
  subIndex?: number;
  url?: string;
}

export type SubtitleFontSize = 'sm' | 'md' | 'lg' | 'xl';
export type SubtitleBackgroundMode = 'none' | 'semi' | 'solid';
export type SubtitleColorHex = '#ffffff' | '#ffe566' | '#a8f0ff';

export interface SubtitleStyleSettings {
  fontSize: SubtitleFontSize;
  bottomMargin: number;
  background: SubtitleBackgroundMode;
  color: SubtitleColorHex;
  bold: boolean;
}

export const DEFAULT_SUBTITLE_STYLE: SubtitleStyleSettings = {
  fontSize: 'md',
  bottomMargin: 36,
  background: 'none',
  color: '#ffffff',
  bold: true,
};

export interface EpisodeSubtitlePref {
  trackKey: string | null;
  kind?: ActiveSubtitleKind;
  lang?: string;
  label?: string;
  externalId?: string;
  subIndex?: number;
  offsetSec: number;
  updatedAt: number;
}
