import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  IconAlertTriangle,
  IconArrowLeft,
  IconCheck,
  IconChevronRight,
  IconLanguage,
  IconVolume,
  IconX,
} from '@tabler/icons-react';
import {
  AudioLangCode,
  ContainerAudioTrack,
  CubCatalogItem,
  ResolvedMediaMetadata,
  ResolvedTorrentStream,
  deriveTrackVoiceoverHint,
  fetchTorrentMeta,
  fetchTorrentStreams,
  formatAudioTrackLabel,
  getAvailableLanguages,
  getLocalizedAudioLanguageLabel,
  groupStreamsByVoiceover,
  isStaticHostingOnly,
  localizeVoiceoverLabel,
  matchesContainerAudioLang,
  pickBestStream,
  preloadTorrentInBackend,
  resolveAbsoluteEpisodeNumber,
  shouldUseDebridForStream,
} from '../utils/torrentResolver';
import { animeKitsuCache } from '../utils/anilibria';
import {
  type KodikTranslationOption,
  fetchKodikOptions,
  filterMissingKodikOptions,
  formatKodikOptionDisplayLabel,
} from '../utils/kodik';
import { useI18n } from '../utils/i18n';

export interface PrePlaySelection {
  lang: AudioLangCode;
  stream?: ResolvedTorrentStream;
  audioIndex?: number;
  voiceover?: string;
  voiceoverStreams?: ResolvedTorrentStream[];
  kodikOption?: KodikTranslationOption;
}

interface ProbedTrackOption {
  stream: ResolvedTorrentStream;
  track: ContainerAudioTrack;
}

interface PrePlayAudioModalProps {
  item: CubCatalogItem;
  meta: ResolvedMediaMetadata | null;
  season: number;
  episode: number;
  savedPreferredLang?: AudioLangCode;
  savedPreferredAudioIndex?: number;
  savedPreferredVoiceover?: string;
  onClose: () => void;
  onConfirm: (selection: PrePlaySelection) => void;
}

export const PrePlayAudioModal: React.FC<PrePlayAudioModalProps> = ({
  item,
  meta,
  season,
  episode,
  savedPreferredLang,
  savedPreferredAudioIndex,
  savedPreferredVoiceover,
  onClose,
  onConfirm,
}) => {
  const { lang: siteLang, tr } = useI18n();
  const [step, setStep] = useState<'language' | 'voiceover'>('language');
  const [loadingStreams, setLoadingStreams] = useState<boolean>(true);
  const [streams, setStreams] = useState<ResolvedTorrentStream[]>([]);
  const [kodikOptions, setKodikOptions] = useState<KodikTranslationOption[]>([]);
  const [streamsError, setStreamsError] = useState<string | null>(null);

  const [selectedLang, setSelectedLang] = useState<AudioLangCode | null>(null);
  const [probingTracks, setProbingTracks] = useState<boolean>(false);
  const [probedTracks, setProbedTracks] = useState<ProbedTrackOption[]>([]);

  const probeReqIdRef = useRef<number>(0);
  const probeAbortRef = useRef<AbortController | null>(null);

  const displayTitle = meta?.title || item.title || item.name || tr('Видео', 'Video');
  const isSeries = Boolean(meta?.isSeries);
  const isAnime = Boolean(
    meta?.genres?.some((g) => /аниме|anime/i.test(g)) ||
      ((meta?.genres?.some((g) => /мультфильм|animation/i.test(g)) || item.genre_ids?.includes(16)) &&
        (meta?.originalLanguage === 'ja' || item.original_language === 'ja'))
  );

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        probeAbortRef.current?.abort();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      probeAbortRef.current?.abort();
    };
  }, [onClose]);

  useEffect(() => {
    let cancelled = false;
    const imdbId = meta?.imdbId;
    const searchTitles = Array.from(
      new Set(
        [meta?.originalTitle, meta?.title, item.original_title, item.original_name, item.title, item.name]
          .filter((t): t is string => Boolean(t && t.trim()))
      )
    );

    if (!imdbId && searchTitles.length === 0) {
      setLoadingStreams(false);
      setStreamsError(
        tr(
          'Не удалось определить IMDb ID для поиска озвучек',
          'Could not determine IMDb ID to search for audio tracks'
        )
      );
      return;
    }

    setLoadingStreams(true);
    setStreamsError(null);
    setKodikOptions([]);

    const kitsuAirDate =
      imdbId && isSeries
        ? animeKitsuCache.get(imdbId)?.episodesBySeason.get(season)?.[0]?.airDate
        : undefined;
    const seasonYear =
      kitsuAirDate && /^\d{4}/.test(kitsuAirDate)
        ? parseInt(kitsuAirDate.slice(0, 4), 10)
        : undefined;

    const rawYear = (meta?.releaseYear || item.release_date || item.first_air_date || '').slice(0, 4);
    const parsedYear = parseInt(rawYear, 10);
    const releaseYear = Number.isFinite(parsedYear) && parsedYear > 1900 ? parsedYear : undefined;

    const torrentsPromise = imdbId
      ? fetchTorrentStreams(imdbId, isSeries, season, episode, searchTitles, isAnime, releaseYear)
      : Promise.resolve([] as ResolvedTorrentStream[]);
    const kodikPromise = fetchKodikOptions({
      imdbId,
      isSeries,
      season,
      episode,
      isAnime,
      searchTitles,
      seasonYear,
    }).catch(() => [] as KodikTranslationOption[]);

    let torrentCount = 0;
    let torrentsSettled = false;
    let kodikSettled = false;

    torrentsPromise
      .then((res) => {
        if (cancelled) return;
        torrentsSettled = true;
        torrentCount = res.length;
        setStreams(res);
        if (res.length > 0 || kodikSettled) {
          setLoadingStreams(false);
        }
      })
      .catch(() => {
        if (cancelled) return;
        torrentsSettled = true;
        torrentCount = 0;
        if (kodikSettled) {
          setStreamsError(
            tr('Ошибка при поиске доступных озвучек', 'Error searching for available audio tracks')
          );
          setLoadingStreams(false);
        }
      });

    kodikPromise.then((kodikRes) => {
      if (cancelled) return;
      kodikSettled = true;
      setKodikOptions(kodikRes);
      if (torrentsSettled) {
        if (torrentCount === 0 && kodikRes.length === 0) {
          setStreamsError(
            isStaticHostingOnly()
              ? tr(
                  'На веб-версии доступны только раздачи из кэша TorBox. Для этого видео они не найдены.',
                  'Only TorBox cached streams are available on the web version. None were found for this title.'
                )
              : tr('Раздачи для этого видео не найдены', 'No streams found for this video')
          );
        }
        setLoadingStreams(false);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [meta?.imdbId, isSeries, season, episode]);

  const availableLanguages = useMemo(() => {
    const base = streams.length > 0 ? getAvailableLanguages(streams) : [];
    if (kodikOptions.length > 0 && !base.includes('ru')) {
      return ['ru' as AudioLangCode, ...base];
    }
    return base;
  }, [kodikOptions.length, streams]);

  const langCounts = useMemo(() => {
    const counts: Partial<Record<AudioLangCode, number>> = {};
    for (const lang of availableLanguages) {
      const torrentCount = streams.filter((s) => s.languages.includes(lang)).length;
      counts[lang] = lang === 'ru' ? torrentCount + kodikOptions.length : torrentCount;
    }
    return counts;
  }, [availableLanguages, kodikOptions.length, streams]);

  const langStreams = useMemo(() => {
    if (!selectedLang) return [];
    const filtered = streams.filter((s) => s.languages.includes(selectedLang));
    return filtered.length > 0 ? filtered : streams;
  }, [streams, selectedLang]);

  const voiceoverGroups = useMemo(() => {
    if (!selectedLang || streams.length === 0) return [];
    const hasNativeForLang = streams.some((s) => s.languages.includes(selectedLang));
    if (!hasNativeForLang && selectedLang === 'ru' && kodikOptions.length > 0) {
      return [];
    }
    return groupStreamsByVoiceover(streams, selectedLang);
  }, [kodikOptions.length, streams, selectedLang]);

  const handleSelectLanguage = (lang: AudioLangCode) => {
    probeAbortRef.current?.abort();
    const controller = new AbortController();
    probeAbortRef.current = controller;

    setSelectedLang(lang);
    setStep('voiceover');
    setProbedTracks([]);

    if (isStaticHostingOnly()) {
      setProbingTracks(false);
      return;
    }

    const pool = streams.filter((s) => s.languages.includes(lang));
    const candidates: ResolvedTorrentStream[] = [];
    const seenHash = new Set<string>();
    const addCandidate = (s?: ResolvedTorrentStream | null) => {
      if (!s || !shouldUseDebridForStream(s) || seenHash.has(s.infoHash) || candidates.length >= 2) return;
      seenHash.add(s.infoHash);
      candidates.push(s);
    };

    const cachedCandidate =
      pool.find((s) => shouldUseDebridForStream(s) && !s.hasExternalAudio) ||
      pool.find((s) => shouldUseDebridForStream(s));
    addCandidate(cachedCandidate);
    addCandidate(pickBestStream(streams, lang, '1080p'));
    if (lang === 'ru') {
      addCandidate(pool.find((s) => !s.hasExternalAudio && s.hasConfirmedRuAudio && s.seeders > 0));
    }
    addCandidate(pool[0] || streams[0]);

    const absEp = isSeries
      ? resolveAbsoluteEpisodeNumber(meta?.imdbId, season, episode, meta?.seasons)
      : undefined;
    const bestForLang = pickBestStream(streams, lang, '1080p');
    if (bestForLang && !candidates.some((c) => c.infoHash === bestForLang.infoHash)) {
      void preloadTorrentInBackend(
        bestForLang.infoHash,
        bestForLang.trackers,
        shouldUseDebridForStream(bestForLang) ? bestForLang.debridUrl : undefined,
        isSeries ? season : undefined,
        isSeries ? episode : undefined,
        bestForLang.fileIdx,
        bestForLang.filename,
        absEp
      );
    }

    if (candidates.length === 0) return;

    const reqId = ++probeReqIdRef.current;
    setProbingTracks(true);

    Promise.allSettled(
      candidates.map(async (cand) => {
        const data = await fetchTorrentMeta(
          cand,
          isSeries ? season : undefined,
          isSeries ? episode : undefined,
          controller.signal,
          absEp
        );
        if (!data || data.ok === false || !Array.isArray(data.audioStreams)) return null;
        return { stream: cand, audioStreams: data.audioStreams as ContainerAudioTrack[] };
      })
    )
      .then((results) => {
        if (probeReqIdRef.current !== reqId || controller.signal.aborted) return;
        const collected: ProbedTrackOption[] = [];
        const seenTrackKeys = new Set<string>();
        for (const r of results) {
          if (r.status !== 'fulfilled' || !r.value) continue;
          const { stream, audioStreams } = r.value;
          for (const track of audioStreams) {
            const trackTitle = (track.title || '').trim();
            const dedupeKey = trackTitle
              ? `${trackTitle.toLowerCase()}|${track.lang}`
              : `${stream.infoHash}:${track.audioIndex}`;
            if (seenTrackKeys.has(dedupeKey)) continue;
            seenTrackKeys.add(dedupeKey);
            collected.push({ stream, track });
          }
        }
        setProbedTracks(collected);
      })
      .catch(() => {})
      .finally(() => {
        if (probeReqIdRef.current === reqId) {
          setProbingTracks(false);
        }
      });
  };

  const handleBackToLanguage = () => {
    probeAbortRef.current?.abort();
    ++probeReqIdRef.current;
    setProbingTracks(false);
    setStep('language');
  };

  const filteredProbedTracks = useMemo(() => {
    if (!selectedLang || probedTracks.length === 0) return [];
    return probedTracks.filter((item) => matchesContainerAudioLang(item.track, selectedLang));
  }, [probedTracks, selectedLang]);

  const missingKodikOptions = useMemo(() => {
    if (selectedLang !== 'ru' || kodikOptions.length === 0) return [];
    // Show all deduplicated allowed Kodik options as online fallback even if a torrent shares the studio name
    return filterMissingKodikOptions(kodikOptions, []);
  }, [kodikOptions, selectedLang]);

  return (
    <div
      className="vdp-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label={
        step === 'language'
          ? tr('Выбрать язык', 'Select language')
          : tr('Выбор озвучки', 'Select audio')
      }
    >
      <div className="vdp-modal-card">
        <div className="vdp-modal-header">
          <div className="vdp-modal-header-left">
            {step === 'voiceover' && (
              <button
                type="button"
                className="vdp-modal-icon-btn"
                onClick={handleBackToLanguage}
                aria-label={tr('Назад к выбору языка', 'Back to language selection')}
              >
                <IconArrowLeft size={18} stroke={1.85} />
              </button>
            )}
            <div className="vdp-modal-title-wrap">
              <h2 className="vdp-modal-title">
                {step === 'language'
                  ? tr('Выбрать язык', 'Select language')
                  : tr('Выбор озвучки', 'Select audio')}
              </h2>
              <div className="vdp-modal-subtitle">
                {displayTitle}
                {isSeries ? ` · S${season}:E${episode}` : ''}
                {step === 'voiceover' && selectedLang
                  ? ` · ${getLocalizedAudioLanguageLabel(selectedLang, siteLang)}`
                  : ''}
              </div>
            </div>
          </div>

          <button
            type="button"
            className="vdp-modal-icon-btn"
            onClick={onClose}
            aria-label={tr('Закрыть', 'Close')}
          >
            <IconX size={18} stroke={1.85} />
          </button>
        </div>

        <div className="vdp-modal-body">
          {loadingStreams && (
            <div className="vdp-modal-state">
              <div className="vdp-spinner" />
              <span>{tr('Поиск доступных языков...', 'Searching available languages...')}</span>
            </div>
          )}

          {!loadingStreams && streamsError && (
            <div className="vdp-modal-state">
              <span>{streamsError}</span>
              <button type="button" className="vdp-btn-secondary" onClick={onClose}>
                {tr('Закрыть', 'Close')}
              </button>
            </div>
          )}

          {!loadingStreams && !streamsError && step === 'language' && (
            <div className="vdp-modal-list">
              {availableLanguages.map((lang) => {
                const count = langCounts[lang] || 0;
                const isKodikOnlyLang = lang === 'ru' && count === 0 && kodikOptions.length > 0;
                const isSaved = savedPreferredLang === lang;
                return (
                  <button
                    key={lang}
                    type="button"
                    className={`vdp-modal-option ${isSaved ? 'is-recommended' : ''}`}
                    onClick={() => handleSelectLanguage(lang)}
                  >
                    <span className="vdp-modal-option-main">
                      <IconLanguage size={18} stroke={1.75} className="vdp-modal-option-icon" />
                      <span className="vdp-modal-option-title">
                        {getLocalizedAudioLanguageLabel(lang, siteLang)}
                      </span>
                      {isSaved && (
                        <span className="vdp-modal-badge">
                          {tr('Ранее выбран', 'Previously selected')}
                        </span>
                      )}
                    </span>
                    <span className="vdp-modal-option-meta">
                      {isKodikOnlyLang ? (
                        <span className="vdp-modal-pill warning">
                          <IconAlertTriangle size={12} stroke={2.1} />
                          <span>Kodik ({kodikOptions.length})</span>
                        </span>
                      ) : (
                        <span>{tr(`${count} разд.`, `${count} src`)}</span>
                      )}
                      <IconChevronRight size={16} stroke={1.75} />
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {!loadingStreams && !streamsError && step === 'voiceover' && selectedLang && (
            <div className="vdp-modal-list">
              {probingTracks && (
                <div className="vdp-modal-probe-hint">
                  <div className="vdp-spinner vdp-spinner-sm" />
                  <span>
                    {tr(
                      'Проверка дорожек озвучки внутри файла...',
                      'Inspecting audio tracks inside the file...'
                    )}
                  </span>
                </div>
              )}

              {filteredProbedTracks.length > 0 && (
                <>
                  <div className="vdp-modal-group-label">
                    {tr('Дорожки озвучки внутри раздач', 'Embedded audio tracks')}
                  </div>
                  {filteredProbedTracks.map(({ stream, track }, idx) => {
                    const isSavedTrack =
                      savedPreferredLang === selectedLang &&
                      savedPreferredAudioIndex === track.audioIndex;
                    const voiceLabel =
                      deriveTrackVoiceoverHint(
                        track.title || '',
                        selectedLang,
                        stream.fullTitle || stream.title
                      ) || undefined;
                    const matchedGroup = voiceLabel
                      ? voiceoverGroups.find(
                          (g) => g.label.toLowerCase() === voiceLabel.toLowerCase()
                        )
                      : undefined;
                    return (
                      <button
                        key={`track-${stream.infoHash}-${track.audioIndex}`}
                        type="button"
                        className={`vdp-modal-option ${isSavedTrack ? 'is-recommended' : ''}`}
                        onClick={() => {
                          probeAbortRef.current?.abort();
                          onConfirm({
                            lang: selectedLang,
                            stream,
                            audioIndex: track.audioIndex,
                            voiceover: voiceLabel,
                            voiceoverStreams: matchedGroup ? matchedGroup.streams : [stream],
                          });
                        }}
                      >
                        <span className="vdp-modal-option-main">
                          <IconVolume size={17} stroke={1.75} className="vdp-modal-option-icon" />
                          <span className="vdp-modal-option-title">
                            {formatAudioTrackLabel(track, idx)}
                          </span>
                          {isSavedTrack && (
                            <span className="vdp-modal-badge">
                              <IconCheck size={12} stroke={2.5} />{' '}
                              {tr('Ранее выбрана', 'Previously selected')}
                            </span>
                          )}
                        </span>
                        <span className="vdp-modal-option-meta">
                          <span className="vdp-modal-pill">{stream.quality}</span>
                          <IconChevronRight size={16} stroke={1.75} />
                        </span>
                      </button>
                    );
                  })}
                </>
              )}

              {voiceoverGroups.length > 0 && (
                <>
                  <div className="vdp-modal-group-label">
                    {filteredProbedTracks.length > 0
                      ? tr('Доступные студии озвучки', 'Available voiceover studios')
                      : tr('Доступные озвучки', 'Available audio tracks')}
                  </div>
                  {voiceoverGroups.map((group) => {
                    const isSavedGroup = Boolean(
                      savedPreferredLang === selectedLang &&
                        savedPreferredVoiceover &&
                        group.label.toLowerCase() === savedPreferredVoiceover.toLowerCase()
                    );
                    return (
                      <button
                        key={group.key}
                        type="button"
                        className={`vdp-modal-option ${isSavedGroup ? 'is-recommended' : ''}`}
                        onClick={() => {
                          probeAbortRef.current?.abort();
                          onConfirm({
                            lang: selectedLang,
                            stream: group.bestStream,
                            voiceover: group.label,
                            voiceoverStreams: group.streams,
                          });
                        }}
                      >
                        <span className="vdp-modal-option-col">
                          <span className="vdp-modal-option-title">
                            <span>{localizeVoiceoverLabel(group.label, siteLang)}</span>
                            {group.hasCached && (
                              <span className="vdp-modal-pill accent">{tr('Кэш', 'Cached')}</span>
                            )}
                            {isSavedGroup && (
                              <span className="vdp-modal-badge">
                                <IconCheck size={12} stroke={2.5} />{' '}
                                {tr('Ранее выбрана', 'Previously selected')}
                              </span>
                            )}
                          </span>
                          <span className="vdp-modal-release-meta">
                            {group.qualities.map((q) => (
                              <span key={q} className="vdp-modal-pill">
                                {q}
                              </span>
                            ))}
                            <span>
                              {tr('Сиды:', 'Seeds:')} {group.maxSeeders}
                            </span>
                          </span>
                        </span>
                        <span className="vdp-modal-option-meta">
                          <IconChevronRight size={16} stroke={1.75} />
                        </span>
                      </button>
                    );
                  })}
                </>
              )}

              {missingKodikOptions.length > 0 && (
                <>
                  <div className="vdp-modal-group-label">
                    {tr('Резервный источник (Kodik)', 'Fallback source (Kodik)')}
                  </div>
                  {missingKodikOptions.map((opt) => {
                    const isSavedKodik = Boolean(
                      savedPreferredLang === selectedLang &&
                        savedPreferredVoiceover &&
                        opt.normalizedLabel.toLowerCase() === savedPreferredVoiceover.toLowerCase()
                    );
                    return (
                      <button
                        key={`kodik-${opt.translationType}-${opt.translationId}`}
                        type="button"
                        className={`vdp-modal-option is-kodik-fallback ${isSavedKodik ? 'is-recommended' : ''}`}
                        title={tr(
                          'Внешний плеер Kodik — резервный источник для отсутствующих озвучек и субтитров',
                          'External Kodik player — fallback source for missing dubs and subtitles'
                        )}
                        onClick={() => {
                          probeAbortRef.current?.abort();
                          onConfirm({
                            lang: selectedLang,
                            voiceover: opt.normalizedLabel,
                            kodikOption: opt,
                          });
                        }}
                      >
                        <span className="vdp-modal-option-col">
                          <span className="vdp-modal-option-title vdp-kodik-option-title">
                            <IconAlertTriangle
                              size={16}
                              stroke={2.1}
                              className="vdp-kodik-warn-icon"
                              aria-hidden="true"
                            />
                            <span>{formatKodikOptionDisplayLabel(opt, siteLang)}</span>
                            {isSavedKodik && (
                              <span className="vdp-modal-badge" style={{ marginLeft: 4 }}>
                                <IconCheck size={12} stroke={2.5} />{' '}
                                {tr('Ранее выбрана', 'Previously selected')}
                              </span>
                            )}
                          </span>
                          <span className="vdp-modal-release-meta">
                            <span className="vdp-modal-pill warning">
                              <IconAlertTriangle size={11} stroke={2.2} />
                              <span>Kodik</span>
                            </span>
                            <span className="vdp-modal-pill accent">
                              {tr('Онлайн', 'Online')}
                            </span>
                            {opt.translationType === 'subtitles' && (
                              <span className="vdp-modal-pill">
                                {tr('Субтитры', 'Subtitles')}
                              </span>
                            )}
                            {opt.quality && (
                              <span className="vdp-modal-pill">{opt.quality}</span>
                            )}
                          </span>
                        </span>
                        <span className="vdp-modal-option-meta">
                          <IconChevronRight size={16} stroke={1.75} />
                        </span>
                      </button>
                    );
                  })}
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
