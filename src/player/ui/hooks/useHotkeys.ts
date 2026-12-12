import { useEffect, useRef } from 'react';

export interface HotkeyHandlers {
  onTogglePlay: () => void;
  onSeekStep: (deltaSec: number) => void;
  onVolumeStep: (delta: number) => void;
  onToggleMute: () => void;
  onToggleFullscreen: () => void;
  onTogglePiP: () => void;
  onToggleSubtitles?: () => void;
  onNextEpisode?: () => void;
  onSkipSegment?: () => void;
  isSettingsOpen: boolean;
  onCloseSettings: () => void;
  isSyncEditorOpen?: boolean;
  onCloseSyncEditor?: () => void;
}

export function useHotkeys(handlers: HotkeyHandlers) {
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      const h = handlersRef.current;

      if (e.code === 'Escape') {
        if (h.isSettingsOpen) {
          e.preventDefault();
          h.onCloseSettings();
          return;
        }
        if (h.isSyncEditorOpen && h.onCloseSyncEditor) {
          e.preventDefault();
          h.onCloseSyncEditor();
          return;
        }
      }

      if (
        e.repeat &&
        (e.code === 'Space' ||
          e.code === 'KeyK' ||
          e.code === 'KeyM' ||
          e.code === 'KeyF' ||
          e.code === 'KeyP' ||
          e.code === 'KeyC' ||
          e.code === 'KeyN' ||
          e.code === 'KeyS')
      ) {
        return;
      }

      if (e.code === 'Space' || e.code === 'KeyK') {
        e.preventDefault();
        h.onTogglePlay();
      } else if (e.code === 'ArrowRight' || e.code === 'KeyL') {
        e.preventDefault();
        h.onSeekStep(5);
      } else if (e.code === 'ArrowLeft' || e.code === 'KeyJ') {
        e.preventDefault();
        h.onSeekStep(-5);
      } else if (e.code === 'ArrowUp') {
        e.preventDefault();
        h.onVolumeStep(0.05);
      } else if (e.code === 'ArrowDown') {
        e.preventDefault();
        h.onVolumeStep(-0.05);
      } else if (e.code === 'KeyM') {
        e.preventDefault();
        h.onToggleMute();
      } else if (e.code === 'KeyF') {
        e.preventDefault();
        h.onToggleFullscreen();
      } else if (e.code === 'KeyP') {
        e.preventDefault();
        h.onTogglePiP();
      } else if (e.code === 'KeyC' && h.onToggleSubtitles) {
        e.preventDefault();
        h.onToggleSubtitles();
      } else if (e.code === 'KeyN' && h.onNextEpisode) {
        e.preventDefault();
        h.onNextEpisode();
      } else if (e.code === 'KeyS' && h.onSkipSegment) {
        e.preventDefault();
        h.onSkipSegment();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);
}
