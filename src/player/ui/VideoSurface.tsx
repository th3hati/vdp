import React, { useEffect, useRef } from 'react';
import type HlsType from 'hls.js';
import { getTorboxApiKey } from '../../utils/storage';

interface VideoSurfaceProps {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  src: string | null;
  streamGeneration?: number;
  onFatalHlsError?: (mediaErrorCode?: number) => void;
  onClick: () => void;
  onDoubleClick: () => void;
  videoProps: React.VideoHTMLAttributes<HTMLVideoElement>;
}

function isHlsSource(url: string): boolean {
  return url.includes('/api/torrent/hls/') || /\.m3u8(?:\?|$)/i.test(url);
}

export const VideoSurface: React.FC<VideoSurfaceProps> = ({
  videoRef,
  src,
  streamGeneration = 0,
  onFatalHlsError,
  onClick,
  onDoubleClick,
  videoProps,
}) => {
  // Keep callback prop in a ref so Player re-renders never tear down and remount hls.js mid-stream.
  const onFatalHlsErrorRef = useRef(onFatalHlsError);
  onFatalHlsErrorRef.current = onFatalHlsError;

  // Warm the hls.js chunk as soon as the player mounts so playback doesn't wait for chunk download
  useEffect(() => {
    void import('hls.js').catch(() => {});
  }, []);

  // Attach hls.js lazily for HLS streams or set video.src directly for MP4/direct streams.
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !src) return;

    if (!isHlsSource(src)) {
      if (video.getAttribute('src') !== src) {
        video.src = src;
      }
      return () => {
        video.removeAttribute('src');
        video.load();
      };
    }

    let cancelled = false;
    let hlsInstance: HlsType | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;

    void import('hls.js')
      .then(({ default: Hls }) => {
        if (cancelled || !videoRef.current) return;

        if (Hls.isSupported()) {
          const customKey = getTorboxApiKey();
          const hls = new Hls({
            enableWorker: true,
            progressive: true,
            startFragPrefetch: true,
            lowLatencyMode: false,
            maxBufferLength: 45,
            maxMaxBufferLength: 90,
            backBufferLength: 60,
            fragLoadPolicy: {
              default: {
                maxTimeToFirstByteMs: 25000,
                maxLoadTimeMs: 45000,
                timeoutRetry: {
                  maxNumRetry: 3,
                  retryDelayMs: 1000,
                  maxRetryDelayMs: 4000,
                },
                errorRetry: {
                  maxNumRetry: 3,
                  retryDelayMs: 1000,
                  maxRetryDelayMs: 4000,
                },
              },
            },
            manifestLoadPolicy: {
              default: {
                maxTimeToFirstByteMs: 25000,
                maxLoadTimeMs: 30000,
                timeoutRetry: {
                  maxNumRetry: 2,
                  retryDelayMs: 1000,
                  maxRetryDelayMs: 3000,
                },
                errorRetry: {
                  maxNumRetry: 2,
                  retryDelayMs: 1000,
                  maxRetryDelayMs: 3000,
                },
              },
            },
            playlistLoadPolicy: {
              default: {
                maxTimeToFirstByteMs: 20000,
                maxLoadTimeMs: 30000,
                timeoutRetry: {
                  maxNumRetry: 2,
                  retryDelayMs: 1000,
                  maxRetryDelayMs: 3000,
                },
                errorRetry: {
                  maxNumRetry: 2,
                  retryDelayMs: 1000,
                  maxRetryDelayMs: 3000,
                },
              },
            },
            startPosition: 0,
            xhrSetup: customKey
              ? (xhr) => {
                  xhr.setRequestHeader('X-Torbox-Key', customKey);
                }
              : undefined,
          });
          hlsInstance = hls;

          let mediaRecoverAttempts = 0;
          let networkRetries = 0;
          hls.on(Hls.Events.FRAG_LOADED, () => {
            networkRetries = 0;
          });
          hls.on(Hls.Events.ERROR, (_event, data) => {
            if (!data.fatal) return;
            const isManifestError =
              data.details === Hls.ErrorDetails.MANIFEST_LOAD_ERROR ||
              data.details === Hls.ErrorDetails.MANIFEST_LOAD_TIMEOUT ||
              data.details === Hls.ErrorDetails.MANIFEST_PARSING_ERROR;
            if (
              data.type === Hls.ErrorTypes.NETWORK_ERROR &&
              networkRetries < (isManifestError ? 1 : 3)
            ) {
              const delayMs = 1000 * 2 ** networkRetries;
              networkRetries += 1;
              retryTimer = setTimeout(
                () => (isManifestError ? hls.loadSource(src) : hls.startLoad()),
                delayMs
              );
            } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR && mediaRecoverAttempts < 2) {
              mediaRecoverAttempts += 1;
              hls.recoverMediaError();
            } else {
              const fatalCode =
                data.type === Hls.ErrorTypes.MEDIA_ERROR
                  ? 3
                  : isManifestError
                    ? 4
                    : 2;
              hls.destroy();
              if (onFatalHlsErrorRef.current) {
                onFatalHlsErrorRef.current(fatalCode);
              } else {
                video.dispatchEvent(new Event('error'));
              }
            }
          });

          hls.loadSource(src);
          hls.attachMedia(video);
          return;
        }

        if (video.canPlayType('application/vnd.apple.mpegurl')) {
          video.src = src;
        }
      })
      .catch(() => {
        if (!cancelled) {
          if (onFatalHlsErrorRef.current) {
            onFatalHlsErrorRef.current(4);
          } else {
            video.dispatchEvent(new Event('error'));
          }
        }
      });

    return () => {
      cancelled = true;
      if (retryTimer) clearTimeout(retryTimer);
      if (hlsInstance) {
        hlsInstance.destroy();
      } else {
        video.removeAttribute('src');
        video.load();
      }
    };
  }, [src, videoRef, streamGeneration]);

  if (!src) return null;

  return (
    <video
      ref={videoRef}
      className="vdp-video"
      playsInline
      autoPlay
      onClick={onClick}
      onDoubleClick={onDoubleClick}
      {...videoProps}
    />
  );
};
