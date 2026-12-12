import React, { useEffect, useMemo, useRef } from 'react';
import { IconBadgeCc, IconSettings } from '@tabler/icons-react';
import { PLAYBACK_SPEEDS } from '../../../utils/helpers';
import {
  AudioLangCode,
  ContainerAudioTrack,
  ResolvedTorrentStream,
  SeriesSeasonInfo,
  TranscodeQualityHeight,
  VideoQualityTier,
  buildTorrentStreamUrl,
  extractVoiceoverLabel,
  formatAudioTrackLabel,
  getAvailableLanguages,
  getAvailableQualitiesForLang,
  getAvailableTranscodeHeights,
  getLocalizedAudioLanguageLabel,
  groupStreamsByVoiceover,
  isStaticHostingOnly,
  localizeVoiceoverLabel,
  pickBestStream,
} from '../../../utils/torrentResolver';
import { useBetaDownloadButton } from '../../../utils/testDesign';
import type { PlayerStore } from '../../core/playerStore';
import type { SessionState } from '../../session/sessionReducer';
import type { UseSubtitlesResult } from '../../subtitles/useSubtitles';
import { useStoreSelector } from '../hooks/useStoreSelector';
import {
  MainMenuList,
  MainMenuRow,
  MenuOptionList,
  OptionGroup,
  SettingsMenuView,
} from './menuViews';
import { resolveDisplayedQuality } from './qualityDisplay';
import { SubtitlesPopover } from './SubtitlesPopover';
import { useI18n } from '../../../utils/i18n';

interface SettingsMenuProps {
  store: PlayerStore;
  view: SettingsMenuView;
  onChangeView: (view: SettingsMenuView) => void;
  sessionState: SessionState;
  isSeries: boolean;
  seriesSeasons: SeriesSeasonInfo[];
  selectedSeason: number;
  selectedEpisode: number;
  episodesList: number[];
  playbackRate: number;
  isAnimeOrHasSkips: boolean;
  autoSkipOpening: boolean;
  onToggleAutoSkipOpening: () => void;
  onSetPlaybackRate: (rate: number) => void;
  onSwitchSeason: (season: number) => void;
  onSwitchEpisode: (episode: number) => void;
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

const TRANSCODE_META_LABELS: Record<TranscodeQualityHeight, { ru: string; en: string }> = {
  720: { ru: '~2.5 Мбит/с', en: '~2.5 Mbps' },
  480: { ru: '~1.1 Мбит/с', en: '~1.1 Mbps' },
  360: { ru: '~0.6 Мбит/с', en: '~0.6 Mbps' },
  240: { ru: '~0.35 Мбит/с', en: '~0.35 Mbps' },
  144: { ru: '~0.2 Мбит/с', en: '~0.2 Mbps' },
};

export const SettingsMenu: React.FC<SettingsMenuProps> = ({
  store,
  view,
  onChangeView,
  sessionState,
  isSeries,
  seriesSeasons,
  selectedSeason,
  selectedEpisode,
  episodesList,
  playbackRate,
  isAnimeOrHasSkips,
  autoSkipOpening,
  onToggleAutoSkipOpening,
  onSetPlaybackRate,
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
  const { lang: siteLang, tr } = useI18n();
  const betaDownloadEnabled = useBetaDownloadButton();
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (view === 'closed') return;
    const handleOutsideClick = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        onChangeView('closed');
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [onChangeView, view]);

  const {
    active,
    streams,
    voiceover,
    voiceoverPool,
    lang,
    quality,
    transcodeMaxHeight,
    audioIndex,
    container,
  } = sessionState;

  const videoWidth = useStoreSelector(store, (s) => s.videoWidth);
  const videoHeight = useStoreSelector(store, (s) => s.videoHeight);
  const displayedQuality = useMemo(
    () =>
      resolveDisplayedQuality({
        quality,
        activeQuality: active?.quality,
        transcodeMaxHeight,
        streamMode: sessionState.source?.mode,
        videoWidth,
        videoHeight,
      }),
    [active?.quality, quality, sessionState.source?.mode, transcodeMaxHeight, videoHeight, videoWidth]
  );

  const canServerTranscode =
    !isStaticHostingOnly() && Boolean(active) && sessionState.source?.mode !== 'external';

  const isOpen = view !== 'closed';

  const currentAudioLabel = useMemo(() => {
    const selectedContainerTrack =
      audioIndex !== null
        ? container.audio.find((tr) => tr.audioIndex === audioIndex) ?? null
        : null;
    if (selectedContainerTrack) {
      return formatAudioTrackLabel(selectedContainerTrack, audioIndex ?? 0);
    }
    if (voiceover && voiceover.trim()) {
      return localizeVoiceoverLabel(voiceover.trim(), siteLang);
    }
    if (active) {
      const raw = extractVoiceoverLabel(active.fullTitle || active.title, lang);
      return raw
        ? localizeVoiceoverLabel(raw, siteLang)
        : getLocalizedAudioLanguageLabel(lang, siteLang);
    }
    return getLocalizedAudioLanguageLabel(lang, siteLang);
  }, [active, audioIndex, container.audio, lang, siteLang, voiceover]);

  const availableLanguages = useMemo(
    () => (isOpen ? getAvailableLanguages(streams, container.probedLangs) : []),
    [container.probedLangs, isOpen, streams]
  );

  const effectiveQualityStreams = voiceoverPool.length > 0 ? voiceoverPool : streams;
  const availableQualities = useMemo(
    () => (isOpen ? getAvailableQualitiesForLang(effectiveQualityStreams, lang) : []),
    [effectiveQualityStreams, isOpen, lang]
  );

  const availableTranscodeHeights = useMemo(
    () =>
      isOpen && canServerTranscode
        ? getAvailableTranscodeHeights(availableQualities, active?.quality)
        : [],
    [active?.quality, availableQualities, canServerTranscode, isOpen]
  );

  const voiceoverGroups = useMemo(
    () => (isOpen ? groupStreamsByVoiceover(streams, lang) : []),
    [isOpen, lang, streams]
  );

  const qualityCandidates = useMemo(() => {
    if (!isOpen) return [];
    return availableQualities.map((q) => ({
      quality: q,
      candidate: pickBestStream(effectiveQualityStreams, lang, q, undefined, true),
    }));
  }, [availableQualities, effectiveQualityStreams, isOpen, lang]);

  const mainRows = useMemo<MainMenuRow[]>(() => {
    const rows: MainMenuRow[] = [
      {
        key: 'audio',
        label: tr('Озвучка', 'Audio'),
        value: currentAudioLabel,
        valueTitle: currentAudioLabel,
        onClick: () => onChangeView('audio'),
      },
      {
        key: 'speed',
        label: tr('Скорость', 'Speed'),
        value: playbackRate === 1 ? tr('Обычная', 'Normal') : `${playbackRate}x`,
        onClick: () => onChangeView('speed'),
      },
    ];
    if (isAnimeOrHasSkips) {
      rows.push({
        key: 'auto-skip',
        label: tr('Автопропуск опенинга', 'Auto-skip intro'),
        value: autoSkipOpening ? tr('Вкл', 'On') : tr('Выкл', 'Off'),
        hasChevron: false,
        onClick: onToggleAutoSkipOpening,
      });
    }
    if (betaDownloadEnabled) {
      rows.push({
        key: 'download-file',
        label: tr('Скачать файл', 'Download file'),
        value: active?.quality || '↓',
        hasChevron: false,
        onClick: () => {
          const directUrl =
            active?.debridUrl ||
            (active
              ? buildTorrentStreamUrl(
                  active,
                  lang,
                  0,
                  isSeries ? selectedSeason : undefined,
                  isSeries ? selectedEpisode : undefined,
                  audioIndex ?? undefined,
                  voiceover || undefined,
                  false
                )
              : sessionState.source?.url || '');

          if (!directUrl || directUrl.includes('.m3u8')) {
            onOsd(tr('Файл недоступен для скачивания', 'File is not available for download'));
            return;
          }

          const rawTitle = (active?.fullTitle || active?.title || 'video').replace(/[\\/:*?"<>|]+/g, '_');
          const epSuffix = isSeries ? `_S${String(selectedSeason).padStart(2, '0')}E${String(selectedEpisode).padStart(2, '0')}` : '';
          const a = document.createElement('a');
          a.href = directUrl;
          a.download = `${rawTitle}${epSuffix}`;
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);

          onOsd(tr('Начато скачивание файла', 'Download started'));
          onChangeView('closed');
        },
      });
    }
    return rows;
  }, [
    active,
    audioIndex,
    autoSkipOpening,
    betaDownloadEnabled,
    currentAudioLabel,
    isAnimeOrHasSkips,
    isSeries,
    lang,
    onChangeView,
    onOsd,
    onToggleAutoSkipOpening,
    playbackRate,
    selectedEpisode,
    selectedSeason,
    sessionState.source?.url,
    siteLang,
    tr,
    voiceover,
  ]);

  const viewConfig = useMemo<{ title: string; groups: OptionGroup[] } | null>(() => {
    switch (view) {
      case 'speed':
        return {
          title: tr('Скорость воспроизведения', 'Playback speed'),
          groups: [
            {
              key: 'speeds',
              items: PLAYBACK_SPEEDS.map((spd) => ({
                key: String(spd),
                label: spd === 1 ? tr('1x (Обычная)', '1x (Normal)') : `${spd}x`,
                selected: playbackRate === spd,
                onSelect: () => {
                  onSetPlaybackRate(spd);
                  onChangeView('closed');
                  onOsd(tr(`Скорость: ${spd}x`, `Speed: ${spd}x`));
                },
              })),
            },
          ],
        };

      case 'audio': {
        const groups: OptionGroup[] = [];
        if (container.audio.length > 0) {
          groups.push({
            key: 'container-tracks',
            label: tr('Дорожки в файле', 'Embedded tracks'),
            items: container.audio.map((track, idx) => {
              const label = formatAudioTrackLabel(track, idx);
              return {
                key: `track-${track.audioIndex}`,
                label,
                meta: track.codec ? track.codec.toUpperCase() : undefined,
                selected: audioIndex === track.audioIndex,
                onSelect: () => {
                  onSelectAudioTrack(track);
                  onChangeView('closed');
                  onOsd(tr(`Озвучка: ${label}`, `Audio: ${label}`));
                },
              };
            }),
          });
        }
        if (voiceoverGroups.length > 0) {
          const activeVoiceLower = (voiceover || '').trim().toLowerCase();
          const hasVoiceoverMatch =
            Boolean(activeVoiceLower) &&
            voiceoverGroups.some((g) => g.label.toLowerCase() === activeVoiceLower);
          groups.push({
            key: 'voiceovers',
            label: tr('Озвучка / Студия', 'Audio / Studio'),
            items: voiceoverGroups.map((group) => {
              const displayLabel = localizeVoiceoverLabel(group.label, siteLang);
              const isSelected =
                audioIndex === null &&
                Boolean(active) &&
                (hasVoiceoverMatch
                  ? group.label.toLowerCase() === activeVoiceLower
                  : group.streams.some((s) => s.infoHash === active!.infoHash));
              return {
                key: group.key,
                label: displayLabel,
                meta: group.bestStream.quality,
                selected: isSelected,
                onSelect: () => {
                  onSelectVoiceoverGroup(group.bestStream, group.streams, group.label);
                  onChangeView('closed');
                  onOsd(tr(`Озвучка: ${displayLabel}`, `Audio: ${displayLabel}`));
                },
              };
            }),
          });
        }
        if (availableLanguages.length > 1) {
          groups.push({
            key: 'langs',
            label: tr('Язык', 'Language'),
            items: availableLanguages.map((code) => {
              const langLabel = getLocalizedAudioLanguageLabel(code, siteLang);
              return {
                key: code,
                label: langLabel,
                selected: lang === code,
                onSelect: () => {
                  onSwitchLanguage(code);
                  onChangeView('closed');
                  onOsd(tr(`Язык: ${langLabel}`, `Language: ${langLabel}`));
                },
              };
            }),
          });
        }
        return { title: tr('Озвучка', 'Audio'), groups };
      }

      case 'quality': {
        const hasTranscodeOptions = canServerTranscode && availableTranscodeHeights.length > 0;
        const effectiveQuality = active?.quality || quality;

        const groups: OptionGroup[] = [
          {
            key: 'qualities',
            label: hasTranscodeOptions
              ? tr('Оригинал', 'Original')
              : undefined,
            items: qualityCandidates.map(({ quality: q, candidate }) => {
              const isSelected =
                transcodeMaxHeight === null &&
                !displayedQuality.isAutoTranscoded &&
                effectiveQuality === q;
              return {
                key: `orig-${q}`,
                label: q,
                meta: candidate?.sizeText,
                selected: isSelected,
                onSelect: () => {
                  onChangeView('closed');
                  if (isSelected) return;
                  if (q === effectiveQuality && transcodeMaxHeight !== null) {
                    onSwitchTranscodeQuality(null);
                  } else {
                    onSwitchQuality(q);
                  }
                  onOsd(tr(`Качество: ${q}`, `Quality: ${q}`));
                },
              };
            }),
          },
        ];
        if (hasTranscodeOptions) {
          groups.push({
            key: 'server-transcode',
            label: tr('Сжатие (тот же файл)', 'Compressed (same video)'),
            items: availableTranscodeHeights.map((h) => {
              const isSelected = displayedQuality.activeTranscodeHeight === h;
              return {
                key: `tx-${h}`,
                label: `${h}p`,
                meta: tr(TRANSCODE_META_LABELS[h].ru, TRANSCODE_META_LABELS[h].en),
                selected: isSelected,
                onSelect: () => {
                  onChangeView('closed');
                  if (isSelected) return;
                  onSwitchTranscodeQuality(h);
                  onOsd(
                    tr(
                      `Качество: ${h}p (сжатие)`,
                      `Quality: ${h}p (compressed)`
                    )
                  );
                },
              };
            }),
          });
        }
        return {
          title: tr('Качество', 'Quality'),
          groups,
        };
      }

      default:
        return null;
    }
  }, [
    active,
    audioIndex,
    availableLanguages,
    availableTranscodeHeights,
    container.audio,
    displayedQuality.activeTranscodeHeight,
    displayedQuality.isAutoTranscoded,
    lang,
    onChangeView,
    onOsd,
    onSelectAudioTrack,
    onSelectVoiceoverGroup,
    onSetPlaybackRate,
    onSwitchLanguage,
    onSwitchQuality,
    onSwitchTranscodeQuality,
    playbackRate,
    quality,
    qualityCandidates,
    canServerTranscode,
    siteLang,
    tr,
    transcodeMaxHeight,
    view,
    voiceoverGroups,
  ]);

  const isSubtitlesOpen = view === 'subtitles';
  const isQualityOpen = view === 'quality';
  const isSettingsOpen = isOpen && !isSubtitlesOpen && !isQualityOpen;
  const hasActiveSubtitles = subtitles.activeTrack !== null;

  return (
    <div ref={wrapRef} className="vdp-player-menus-group">
      {/* Standalone Subtitles Button */}
      <div className="vdp-settings-wrap">
        <button
          type="button"
          className={`vdp-icon-btn vdp-cc-btn ${isSubtitlesOpen || hasActiveSubtitles ? 'active' : ''}`}
          onClick={() => onChangeView(isSubtitlesOpen ? 'closed' : 'subtitles')}
          title={tr('Субтитры (C)', 'Subtitles (C)')}
          aria-label={tr('Субтитры', 'Subtitles')}
        >
          <IconBadgeCc size={20} stroke={1.75} />
          {hasActiveSubtitles && <span className="vdp-cc-active-dot" aria-hidden="true" />}
        </button>

        {isSubtitlesOpen && (
          <SubtitlesPopover
            subtitles={subtitles}
            currentVoiceover={currentAudioLabel}
            onOpenSyncEditor={onOpenSyncEditor}
            onClose={() => onChangeView('closed')}
            onOsd={onOsd}
          />
        )}
      </div>

      {/* Standalone Quality Button */}
      <div className="vdp-settings-wrap">
        <button
          type="button"
          className={`vdp-quality-btn ${
            isQualityOpen || transcodeMaxHeight !== null || displayedQuality.isAutoTranscoded
              ? 'active'
              : ''
          }`}
          onClick={() => onChangeView(isQualityOpen ? 'closed' : 'quality')}
          title={
            transcodeMaxHeight !== null
              ? tr(
                  `Качество видео: ${transcodeMaxHeight}p (сжатие)`,
                  `Video quality: ${transcodeMaxHeight}p (compressed)`
                )
              : displayedQuality.isAutoTranscoded
                ? tr(
                    `Качество видео: ${displayedQuality.label} (автосжатие для совместимости)`,
                    `Video quality: ${displayedQuality.label} (auto-transcoded for compatibility)`
                  )
                : tr('Качество видео', 'Video quality')
          }
          aria-label={tr('Качество видео', 'Video quality')}
        >
          {displayedQuality.label}
        </button>

        {isQualityOpen && viewConfig && (
          <div className="vdp-settings-popover">
            <div className="vdp-settings-header">
              <span className="vdp-settings-title">{viewConfig.title}</span>
            </div>
            <div className="vdp-settings-scroll">
              {viewConfig.groups.map((group) => (
                <React.Fragment key={group.key}>
                  {group.label && <div className="vdp-settings-group-label">{group.label}</div>}
                  {group.items.map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      className="vdp-settings-item"
                      onClick={item.onSelect}
                    >
                      <span className="vdp-settings-item-label">
                        <span className="vdp-settings-check">
                          {item.selected && <span className="vdp-settings-dot" />}
                        </span>
                        {item.label}
                      </span>
                      {item.meta && <span className="vdp-settings-submeta">{item.meta}</span>}
                    </button>
                  ))}
                </React.Fragment>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Main Settings Button */}
      <div className="vdp-settings-wrap">
        <button
          type="button"
          className={`vdp-icon-btn ${isSettingsOpen ? 'active' : ''}`}
          onClick={() => onChangeView(isSettingsOpen ? 'closed' : 'main')}
          title={tr('Настройки', 'Settings')}
          aria-label={tr('Настройки', 'Settings')}
        >
          <IconSettings size={20} stroke={1.75} />
        </button>

        {isSettingsOpen && (
          <div className="vdp-settings-popover">
            {view === 'main' && <MainMenuList rows={mainRows} />}
            {viewConfig && (
              <MenuOptionList
                title={viewConfig.title}
                onBack={() => onChangeView('main')}
                groups={viewConfig.groups}
              />
            )}
          </div>
        )}
      </div>
    </div>
  );
};
