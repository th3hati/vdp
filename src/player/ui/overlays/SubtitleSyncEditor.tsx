import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  IconCheck,
  IconPlayerPauseFilled,
  IconPlayerPlayFilled,
  IconRefresh,
  IconSearch,
  IconX,
} from '@tabler/icons-react';
import { formatTime } from '../../../utils/helpers';
import { useI18n } from '../../../utils/i18n';
import type { PlayerStore } from '../../core/playerStore';
import type { SubtitleCue } from '../../subtitles/subtitleTypes';
import { useStoreSelector } from '../hooks/useStoreSelector';

interface SubtitleSyncEditorProps {
  store: PlayerStore;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  sourceOffsetSec: number;
  cues: SubtitleCue[];
  offsetSec: number;
  trackLabel: string;
  isPlaying: boolean;
  canControl: boolean;
  onTogglePlay: () => void;
  onSeekRelative: (deltaSec: number) => void;
  onSeekTo: (absSec: number) => void;
  onSetOffset: (nextOffset: number) => void;
  onNudgeOffset: (deltaSec: number) => void;
  onSnapCueToTime: (cue: SubtitleCue, targetTimeSec: number) => void;
  onResetOffset: () => void;
  onNotifyHostOnly: () => void;
  onClose: () => void;
}

const ZOOM_WINDOWS = [15, 30, 60] as const;

function formatOffsetBadge(offsetSec: number): string {
  const sign = offsetSec > 0 ? '+' : offsetSec < 0 ? '-' : '';
  return `${sign}${Math.abs(offsetSec).toFixed(2)}с`;
}

export const SubtitleSyncEditor: React.FC<SubtitleSyncEditorProps> = ({
  store,
  videoRef,
  sourceOffsetSec,
  cues,
  offsetSec,
  trackLabel,
  isPlaying,
  canControl,
  onTogglePlay,
  onSeekRelative,
  onSeekTo,
  onSetOffset,
  onNudgeOffset,
  onSnapCueToTime,
  onResetOffset,
  onNotifyHostOnly,
  onClose,
}) => {
  const { tr } = useI18n();
  const storeTime = useStoreSelector(store, (s) => s.time);
  const [liveTime, setLiveTime] = useState(storeTime);
  const [windowSec, setWindowSec] = useState<(typeof ZOOM_WINDOWS)[number]>(30);
  const [selectedCueId, setSelectedCueId] = useState<number | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [cueFilter, setCueFilter] = useState('');
  const [isDraggingTrack, setIsDraggingTrack] = useState(false);

  const trackRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    pointerId: number;
    startX: number;
    startOffset: number;
    moved: boolean;
    cueId: number | null;
  } | null>(null);

  useEffect(() => {
    setLiveTime(storeTime);
  }, [storeTime]);

  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    const tick = () => {
      const video = videoRef.current;
      const absTime =
        video && Number.isFinite(video.currentTime)
          ? Math.max(0, video.currentTime + sourceOffsetSec)
          : store.getSnapshot().time;
      setLiveTime(absTime);
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [isPlaying, sourceOffsetSec, store, videoRef]);

  const halfWindow = windowSec / 2;
  const viewStart = liveTime - halfWindow;
  const viewEnd = liveTime + halfWindow;

  const visibleCues = useMemo(() => {
    if (cues.length === 0) return [];
    const list: SubtitleCue[] = [];
    for (let i = 0; i < cues.length; i++) {
      const cue = cues[i];
      const effStart = cue.startSec + offsetSec;
      const effEnd = cue.endSec + offsetSec;
      if (effEnd < viewStart - 1) continue;
      if (effStart > viewEnd + 1) break;
      list.push(cue);
    }
    return list;
  }, [cues, offsetSec, viewEnd, viewStart]);

  const ticks = useMemo(() => {
    const step = windowSec === 15 ? 1 : windowSec === 30 ? 5 : 10;
    const firstTick = Math.ceil(viewStart / step) * step;
    const out: Array<{ sec: number; leftPct: number; major: boolean }> = [];
    for (let sec = firstTick; sec <= viewEnd; sec += step) {
      if (sec < 0) continue;
      const leftPct = ((sec - viewStart) / windowSec) * 100;
      out.push({
        sec,
        leftPct,
        major: windowSec === 15 ? sec % 5 === 0 : sec % 10 === 0,
      });
    }
    return out;
  }, [viewEnd, viewStart, windowSec]);

  const nearestCue = useMemo(() => {
    if (cues.length === 0) return null;
    if (selectedCueId !== null) {
      const explicit = cues.find((c) => c.id === selectedCueId);
      if (explicit) return explicit;
    }
    let best = cues[0];
    let bestDist = Math.abs(best.startSec + offsetSec - liveTime);
    for (let i = 1; i < cues.length; i++) {
      const cue = cues[i];
      const dist = Math.abs(cue.startSec + offsetSec - liveTime);
      if (dist < bestDist) {
        best = cue;
        bestDist = dist;
      } else if (cue.startSec + offsetSec > liveTime + bestDist) {
        break;
      }
    }
    return best;
  }, [cues, liveTime, offsetSec, selectedCueId]);

  const pickerCues = useMemo(() => {
    if (!pickerOpen || cues.length === 0) return [];
    const query = cueFilter.trim().toLowerCase();
    if (query) {
      return cues.filter((c) => c.text.toLowerCase().includes(query)).slice(0, 30);
    }
    // Around current unshifted / shifted position (helpful for ±60s drifts)
    const centerCueIdx = Math.max(
      0,
      cues.findIndex((c) => c.endSec + offsetSec >= liveTime)
    );
    const start = Math.max(0, centerCueIdx - 12);
    const end = Math.min(cues.length, centerCueIdx + 18);
    return cues.slice(start, end);
  }, [cueFilter, cues, liveTime, offsetSec, pickerOpen]);

  const handleRulerPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (!canControl) {
      onNotifyHostOnly();
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const targetSec = Math.max(0, viewStart + ratio * windowSec);
    onSeekTo(targetSec);
  };

  const handleTrackPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const target = e.target as HTMLElement | null;
    const cueEl = target?.closest('[data-cue-id]') as HTMLElement | null;
    const cueId = cueEl ? Number(cueEl.dataset.cueId) : null;

    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startOffset: offsetSec,
      moved: false,
      cueId: Number.isFinite(cueId) ? cueId : null,
    };
    setIsDraggingTrack(true);
  };

  const handleTrackPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const width = trackRef.current?.getBoundingClientRect().width || 1;
    const deltaPx = e.clientX - drag.startX;
    if (Math.abs(deltaPx) >= 4) {
      drag.moved = true;
    }
    if (!drag.moved) return;
    const deltaSec = (deltaPx / width) * windowSec;
    onSetOffset(drag.startOffset + deltaSec);
  };

  const handleTrackPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (!drag.moved && drag.cueId !== null) {
      setSelectedCueId((prev) => (prev === drag.cueId ? null : drag.cueId));
    }
    dragStateRef.current = null;
    setIsDraggingTrack(false);
  };

  return (
    <section
      className="vdp-sub-sync-editor"
      aria-label={tr('Редактор синхронизации субтитров', 'Subtitle sync editor')}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      {/* Snap Cue Picker Popover */}
      {pickerOpen && (
        <div className="vdp-sub-snap-picker">
          <div className="vdp-sub-snap-picker-head">
            <IconSearch size={14} />
            <input
              type="text"
              className="vdp-sub-snap-input"
              value={cueFilter}
              onChange={(e) => setCueFilter(e.target.value)}
              placeholder={tr('Найти реплику и привязать к текущему моменту...', 'Find line to snap here...')}
              autoFocus
            />
            <button
              type="button"
              className="vdp-sub-sync-mini-btn"
              onClick={() => setPickerOpen(false)}
              aria-label={tr('Закрыть', 'Close')}
            >
              <IconX size={14} />
            </button>
          </div>
          <div className="vdp-sub-snap-list">
            {pickerCues.map((cue) => (
              <button
                key={cue.id}
                type="button"
                className={`vdp-sub-snap-item${nearestCue?.id === cue.id ? ' is-selected' : ''}`}
                onClick={() => {
                  setSelectedCueId(cue.id);
                  onSnapCueToTime(cue, liveTime);
                  setPickerOpen(false);
                }}
              >
                <span className="vdp-sub-snap-tc">{formatTime(cue.startSec)}</span>
                <span className="vdp-sub-snap-text">{cue.text.replace(/\n/g, ' ')}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Top Toolbar */}
      <div className="vdp-sub-sync-toolbar">
        <div className="vdp-sub-sync-group">
          <button
            type="button"
            className="vdp-sub-sync-btn"
            style={!canControl ? { opacity: 0.55 } : undefined}
            onClick={canControl ? onTogglePlay : onNotifyHostOnly}
            title={tr('Пауза / Плей', 'Play / Pause')}
          >
            {isPlaying ? <IconPlayerPauseFilled size={15} /> : <IconPlayerPlayFilled size={15} />}
          </button>

          <button
            type="button"
            className="vdp-sub-sync-btn"
            style={!canControl ? { opacity: 0.55 } : undefined}
            onClick={() => (canControl ? onSeekRelative(-5) : onNotifyHostOnly())}
            title={tr('Переслушать последние 5 секунд', 'Replay last 5 seconds')}
          >
            -5с
          </button>

          <span className="vdp-sub-sync-track-name" title={trackLabel}>
            {trackLabel}
          </span>
        </div>

        <div className="vdp-sub-sync-group">
          <button
            type="button"
            className="vdp-sub-sync-btn"
            onClick={() => onNudgeOffset(-0.5)}
            title={tr('Субтитры раньше на 0.5с', 'Subtitles 0.5s earlier')}
          >
            -0.5с
          </button>
          <button
            type="button"
            className="vdp-sub-sync-btn"
            onClick={() => onNudgeOffset(-0.1)}
            title={tr('Субтитры раньше на 0.1с', 'Subtitles 0.1s earlier')}
          >
            -0.1с
          </button>

          <span className={`vdp-sub-sync-offset${offsetSec !== 0 ? ' is-shifted' : ''}`}>
            {formatOffsetBadge(offsetSec)}
          </span>

          <button
            type="button"
            className="vdp-sub-sync-btn"
            onClick={() => onNudgeOffset(0.1)}
            title={tr('Субтитры позже на 0.1с', 'Subtitles 0.1s later')}
          >
            +0.1с
          </button>
          <button
            type="button"
            className="vdp-sub-sync-btn"
            onClick={() => onNudgeOffset(0.5)}
            title={tr('Субтитры позже на 0.5с', 'Subtitles 0.5s later')}
          >
            +0.5с
          </button>
        </div>

        <div className="vdp-sub-sync-group">
          {nearestCue && (
            <div className="vdp-sub-sync-snap-wrap">
              <button
                type="button"
                className="vdp-sub-sync-btn is-accent"
                onClick={() => onSnapCueToTime(nearestCue, liveTime)}
                title={tr(
                  `Подтянуть реплику "${nearestCue.text.slice(0, 40)}" сюда`,
                  `Snap "${nearestCue.text.slice(0, 40)}" here`
                )}
              >
                {tr('Подтянуть сюда', 'Snap here')}
              </button>
              <button
                type="button"
                className={`vdp-sub-sync-btn${pickerOpen ? ' is-active' : ''}`}
                onClick={() => setPickerOpen((v) => !v)}
                title={tr('Выбрать реплику из списка', 'Pick subtitle cue from list')}
              >
                <IconSearch size={14} />
              </button>
            </div>
          )}

          <div className="vdp-sub-sync-zoom">
            {ZOOM_WINDOWS.map((sec) => (
              <button
                key={sec}
                type="button"
                className={`vdp-sub-sync-zoom-btn${windowSec === sec ? ' is-active' : ''}`}
                onClick={() => setWindowSec(sec)}
              >
                {sec}с
              </button>
            ))}
          </div>

          <button
            type="button"
            className="vdp-sub-sync-btn"
            onClick={onResetOffset}
            disabled={offsetSec === 0}
            title={tr('Сбросить сдвиг (0.00с)', 'Reset offset (0.00s)')}
          >
            <IconRefresh size={14} />
            <span>0с</span>
          </button>

          <button type="button" className="vdp-sub-sync-done-btn" onClick={onClose}>
            <IconCheck size={14} />
            <span>{tr('Готово', 'Done')}</span>
          </button>
        </div>
      </div>

      {/* Premiere-style Ruler + Draggable Subtitle Clip Lane */}
      <div className="vdp-sub-sync-timeline">
        <div
          className="vdp-sub-sync-ruler"
          onPointerDown={handleRulerPointerDown}
          title={
            canControl
              ? tr('Клик по шкале для перемотки', 'Click ruler to seek')
              : tr('Перемотка доступна только хосту', 'Only host can seek')
          }
        >
          {ticks.map((tick) => (
            <div
              key={tick.sec}
              className={`vdp-sub-sync-tick${tick.major ? ' is-major' : ''}`}
              style={{ left: `${tick.leftPct}%` }}
            >
              {tick.major && <span className="vdp-sub-sync-tick-label">{formatTime(tick.sec)}</span>}
            </div>
          ))}
        </div>

        <div
          ref={trackRef}
          className={`vdp-sub-sync-track${isDraggingTrack ? ' is-dragging' : ''}`}
          onPointerDown={handleTrackPointerDown}
          onPointerMove={handleTrackPointerMove}
          onPointerUp={handleTrackPointerUp}
          onPointerCancel={handleTrackPointerUp}
        >
          {visibleCues.length === 0 ? (
            <div className="vdp-sub-sync-empty-hint">
              {tr(
                'Перетащите дорожку влево/вправо или нажмите поиск для подгона далёких реплик',
                'Drag track left/right or use Search to snap distant subtitle cues'
              )}
            </div>
          ) : (
            visibleCues.map((cue) => {
              const effStart = cue.startSec + offsetSec;
              const effEnd = cue.endSec + offsetSec;
              const leftPct = ((effStart - viewStart) / windowSec) * 100;
              const widthPct = Math.max(0.8, ((effEnd - effStart) / windowSec) * 100);
              const isAtPlayhead = effStart <= liveTime && effEnd >= liveTime;
              const isSelected = selectedCueId === cue.id;
              return (
                <div
                  key={cue.id}
                  data-cue-id={cue.id}
                  className={`vdp-sub-sync-clip${isAtPlayhead ? ' is-current' : ''}${
                    isSelected ? ' is-selected' : ''
                  }`}
                  style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                  title={`${formatTime(effStart)} — ${cue.text.replace(/\n/g, ' ')}`}
                >
                  <span className="vdp-sub-sync-clip-text">{cue.text.replace(/\n/g, ' ')}</span>
                </div>
              );
            })
          )}
        </div>

        {/* Fixed Center Playhead */}
        <div className="vdp-sub-sync-playhead" aria-hidden="true">
          <div className="vdp-sub-sync-playhead-cap">{formatTime(liveTime)}</div>
        </div>
      </div>
    </section>
  );
};
