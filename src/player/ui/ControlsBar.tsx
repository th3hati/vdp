import React from 'react';
import {
  IconMaximize,
  IconMinimize,
  IconPictureInPicture,
  IconPlayerPauseFilled,
  IconPlayerPlayFilled,
  IconPlayerSkipBackFilled,
  IconPlayerSkipForwardFilled,
} from '@tabler/icons-react';
import type { SkipSegment } from '../../utils/animeSkip';
import type {
  AudioLangCode,
  ContainerAudioTrack,
  ResolvedTorrentStream,
  SeriesSeasonInfo,
  TranscodeQualityHeight,
  VideoQualityTier,
} from '../../utils/torrentResolver';
import type { PlayerStore } from '../core/playerStore';
import type { SessionState } from '../session/sessionReducer';
import type { UseSubtitlesResult } from '../subtitles/useSubtitles';
import type { EpisodeTarget } from './hooks/useEpisodeNavigation';
import { SeekBar } from './SeekBar';
import { TimeDisplay } from './TimeDisplay';
import { VolumeControl } from './VolumeControl';
import { SettingsMenu } from './settings/SettingsMenu';
import type { SettingsMenuView } from './settings/menuViews';
import { useI18n } from '../../utils/i18n';

interface ControlsBarProps {
  store: PlayerStore;
  isPlaying: boolean;
  isSeries: boolean;
  prevEpisodeTarget: EpisodeTarget | null;
  nextEpisodeTarget: EpisodeTarget | null;
  volume: number;
  isMuted: boolean;
  isPiPActive: boolean;
  isFullscreen: boolean;
  skipSegments: SkipSegment[];
  settingsView: SettingsMenuView;
  onChangeSettingsView: (view: SettingsMenuView) => void;
  sessionState: SessionState;
  seriesSeasons: SeriesSeasonInfo[];
  selectedSeason: number;
  selectedEpisode: number;
  episodesList: number[];
  playbackRate: number;
  isAnimeOrHasSkips: boolean;
  autoSkipOpening: boolean;
  canControlPlayback?: boolean;
  hideSeriesNav?: boolean;
  onToggleAutoSkipOpening: () => void;
  onSetPlaybackRate: (rate: number) => void;
  onTogglePlay: () => void;
  onBeginScrub: (absSec: number) => void;
  onScrub: (absSec: number) => void;
  onCommitSeek: (absSec: number) => void;
  onStepSeek: (deltaSec: number) => void;
  onToggleMute: () => void;
  onSetVolume: (nextVol: number) => void;
  onStepVolume: (delta: number) => void;
  onTogglePiP: () => void;
  onToggleFullscreen: () => void;
  onSwitchSeason: (season: number) => void;
  onSwitchEpisode: (episode: number, season?: number) => void;
  onSwitchLanguage: (lang: AudioLangCode) => void;
  onSelectAudioTrack: (track: ContainerAudioTrack) => void;
  onSelectVoiceoverGroup: (
    stream: ResolvedTorrentStream,
    groupStreams: ResolvedTorrentStream[],
    label: string
  ) => void;
  subtitles: UseSubtitlesResult;
  onOpenSyncEditor: () => void;
  onSwitchQuality: (quality: VideoQualityTier) => void;
  onSwitchTranscodeQuality: (maxHeight: TranscodeQualityHeight | null) => void;
  onOsd: (msg: string) => void;
}

export const ControlsBar: React.FC<ControlsBarProps> = ({
  store,
  isPlaying,
  isSeries,
  prevEpisodeTarget,
  nextEpisodeTarget,
  volume,
  isMuted,
  isPiPActive,
  isFullscreen,
  skipSegments,
  settingsView,
  onChangeSettingsView,
  sessionState,
  seriesSeasons,
  selectedSeason,
  selectedEpisode,
  episodesList,
  playbackRate,
  isAnimeOrHasSkips,
  autoSkipOpening,
  canControlPlayback = true,
  hideSeriesNav = false,
  onToggleAutoSkipOpening,
  onSetPlaybackRate,
  onTogglePlay,
  onBeginScrub,
  onScrub,
  onCommitSeek,
  onStepSeek,
  onToggleMute,
  onSetVolume,
  onStepVolume,
  onTogglePiP,
  onToggleFullscreen,
  onSwitchSeason,
  onSwitchEpisode,
  onSwitchLanguage,
  onSelectAudioTrack,
  onSelectVoiceoverGroup,
  subtitles,
  onOpenSyncEditor,
  onSwitchQuality,
  onSwitchTranscodeQuality,
  onOsd,
}) => {
  const { tr } = useI18n();
  const notifyHostOnly = () => {
    onOsd(tr('Управляет только ведущий комнаты', 'Only the room host controls playback'));
  };
  return (
  <footer className="vdp-bottom-bar">
    <SeekBar
      store={store}
      skipSegments={skipSegments}
      disabled={!canControlPlayback}
      onDisabledAttempt={notifyHostOnly}
      onBeginScrub={onBeginScrub}
      onScrub={onScrub}
      onCommitSeek={onCommitSeek}
      onStepSeek={onStepSeek}
    />

    <div className="vdp-controls-row">
      <div className="vdp-controls-left">
        {isSeries && !hideSeriesNav && prevEpisodeTarget && (
          <button
            type="button"
            className="vdp-icon-btn vdp-mobile-hide-transport"
            onClick={() => onSwitchEpisode(prevEpisodeTarget.episode, prevEpisodeTarget.season)}
            title={tr(
              `Предыдущая серия (S${prevEpisodeTarget.season}:E${prevEpisodeTarget.episode})`,
              `Previous episode (S${prevEpisodeTarget.season}:E${prevEpisodeTarget.episode})`
            )}
            aria-label={tr('Предыдущая серия', 'Previous episode')}
          >
            <IconPlayerSkipBackFilled size={18} />
          </button>
        )}

        <button
          type="button"
          className="vdp-icon-btn vdp-mobile-hide-transport"
          onClick={canControlPlayback ? onTogglePlay : notifyHostOnly}
          style={!canControlPlayback ? { opacity: 0.5 } : undefined}
          title={
            !canControlPlayback
              ? tr('Управляет только ведущий комнаты', 'Only the room host controls playback')
              : isPlaying
                ? tr('Пауза (Space)', 'Pause (Space)')
                : tr('Воспроизвести (Space)', 'Play (Space)')
          }
          aria-label={isPlaying ? tr('Пауза', 'Pause') : tr('Воспроизвести', 'Play')}
        >
          {isPlaying ? <IconPlayerPauseFilled size={20} /> : <IconPlayerPlayFilled size={20} />}
        </button>

        {isSeries && !hideSeriesNav && nextEpisodeTarget && (
          <button
            type="button"
            className="vdp-icon-btn vdp-mobile-hide-transport"
            onClick={() => onSwitchEpisode(nextEpisodeTarget.episode, nextEpisodeTarget.season)}
            title={tr(
              `Следующая серия (S${nextEpisodeTarget.season}:E${nextEpisodeTarget.episode})`,
              `Next episode (S${nextEpisodeTarget.season}:E${nextEpisodeTarget.episode})`
            )}
            aria-label={tr('Следующая серия', 'Next episode')}
          >
            <IconPlayerSkipForwardFilled size={18} />
          </button>
        )}

        <VolumeControl
          volume={volume}
          isMuted={isMuted}
          onToggleMute={onToggleMute}
          onSetVolume={onSetVolume}
          onStepVolume={onStepVolume}
        />

        <TimeDisplay store={store} />
      </div>

      <div className="vdp-controls-right">
        <SettingsMenu
          store={store}
          view={settingsView}
          onChangeView={onChangeSettingsView}
          sessionState={sessionState}
          isSeries={isSeries}
          seriesSeasons={seriesSeasons}
          selectedSeason={selectedSeason}
          selectedEpisode={selectedEpisode}
          episodesList={episodesList}
          playbackRate={playbackRate}
          isAnimeOrHasSkips={isAnimeOrHasSkips}
          autoSkipOpening={autoSkipOpening}
          onToggleAutoSkipOpening={onToggleAutoSkipOpening}
          onSetPlaybackRate={(rate) => {
            if (!canControlPlayback) {
              notifyHostOnly();
              return;
            }
            onSetPlaybackRate(rate);
          }}
          onSwitchSeason={onSwitchSeason}
          onSwitchEpisode={onSwitchEpisode}
          onSwitchLanguage={onSwitchLanguage}
          onSelectAudioTrack={onSelectAudioTrack}
          onSelectVoiceoverGroup={onSelectVoiceoverGroup}
          subtitles={subtitles}
          onOpenSyncEditor={onOpenSyncEditor}
          onSwitchQuality={onSwitchQuality}
          onSwitchTranscodeQuality={onSwitchTranscodeQuality}
          onOsd={onOsd}
        />

        <button
          type="button"
          className={`vdp-icon-btn vdp-pip-btn ${isPiPActive ? 'active' : ''}`}
          onClick={onTogglePiP}
          title={tr('Картинка в картинке (P)', 'Picture-in-Picture (P)')}
          aria-label={tr('Картинка в картинке', 'Picture-in-Picture')}
        >
          <IconPictureInPicture size={20} stroke={1.75} />
        </button>

        <button
          type="button"
          className="vdp-icon-btn"
          onClick={onToggleFullscreen}
          title={
            isFullscreen
              ? tr('Выйти из полноэкранного режима (F)', 'Exit fullscreen (F)')
              : tr('На весь экран (F)', 'Fullscreen (F)')
          }
          aria-label={
            isFullscreen
              ? tr('Выйти из полноэкранного режима', 'Exit fullscreen')
              : tr('На весь экран', 'Fullscreen')
          }
        >
          {isFullscreen ? <IconMinimize size={20} stroke={1.75} /> : <IconMaximize size={20} stroke={1.75} />}
        </button>
      </div>
    </div>
  </footer>
  );
};
