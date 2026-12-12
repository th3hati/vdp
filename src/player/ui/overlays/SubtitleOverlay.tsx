import React, { useEffect, useMemo, useState } from 'react';
import type { PlayerStore } from '../../core/playerStore';
import { findActiveCues } from '../../subtitles/subtitleParser';
import type { SubtitleCue, SubtitleStyleSettings } from '../../subtitles/subtitleTypes';
import { useStoreSelector } from '../hooks/useStoreSelector';

interface SubtitleOverlayProps {
  store: PlayerStore;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  sourceOffsetSec: number;
  cues: SubtitleCue[];
  offsetSec: number;
  style: SubtitleStyleSettings;
}

export const SubtitleOverlay: React.FC<SubtitleOverlayProps> = ({
  store,
  videoRef,
  sourceOffsetSec,
  cues,
  offsetSec,
  style,
}) => {
  const storeTime = useStoreSelector(store, (s) => s.time);
  const isPlaying = useStoreSelector(store, (s) => s.isPlaying);
  const [liveTime, setLiveTime] = useState(storeTime);

  useEffect(() => {
    setLiveTime(storeTime);
  }, [storeTime]);

  useEffect(() => {
    if (!isPlaying || cues.length === 0) return;
    let rafId = 0;
    let lastSig = '';

    const tick = () => {
      const video = videoRef.current;
      const absTime =
        video && Number.isFinite(video.currentTime)
          ? Math.max(0, video.currentTime + sourceOffsetSec)
          : store.getSnapshot().time;
      const active = findActiveCues(cues, absTime, offsetSec);
      const sig = active.map((c) => c.id).join(',');
      if (sig !== lastSig) {
        lastSig = sig;
        setLiveTime(absTime);
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [cues, isPlaying, offsetSec, sourceOffsetSec, store, videoRef]);

  const activeCues = useMemo(
    () => findActiveCues(cues, liveTime, offsetSec),
    [cues, liveTime, offsetSec]
  );

  if (activeCues.length === 0) return null;

  const overlayStyle = {
    '--vdp-sub-margin': `${style.bottomMargin}px`,
    '--vdp-sub-color': style.color,
  } as React.CSSProperties;

  return (
    <div
      className={`vdp-subtitle-overlay size-${style.fontSize} bg-${style.background}${
        style.bold ? ' is-bold' : ''
      }`}
      style={overlayStyle}
      aria-live="polite"
    >
      <div className="vdp-subtitle-stack">
        {activeCues.map((cue) => {
          const lines = cue.text.split('\n');
          return (
            <div key={cue.id} className="vdp-subtitle-line">
              {lines.map((line, idx) => (
                <React.Fragment key={idx}>
                  {idx > 0 && <br />}
                  {line}
                </React.Fragment>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
};
