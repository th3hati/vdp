import { RefObject, useCallback, useEffect, useState } from 'react';
import { tr } from '../../../utils/i18n';

export function usePictureInPicture(
  videoRef: RefObject<HTMLVideoElement | null>,
  sourceUrl: string | null,
  onOsd: (msg: string) => void
) {
  const [isPiPActive, setIsPiPActive] = useState(false);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const onEnter = () => setIsPiPActive(true);
    const onLeave = () => setIsPiPActive(false);
    video.addEventListener('enterpictureinpicture', onEnter);
    video.addEventListener('leavepictureinpicture', onLeave);
    return () => {
      video.removeEventListener('enterpictureinpicture', onEnter);
      video.removeEventListener('leavepictureinpicture', onLeave);
    };
  }, [sourceUrl, videoRef]);

  const togglePiP = useCallback(async () => {
    const video = videoRef.current;
    if (!video) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
        setIsPiPActive(false);
      } else {
        await video.requestPictureInPicture();
        setIsPiPActive(true);
        onOsd(tr('Режим PiP', 'PiP Mode'));
      }
    } catch (err) {
      console.warn('[VDP][PiP] Error toggling Picture-in-Picture:', err);
    }
  }, [onOsd, videoRef]);

  return { isPiPActive, togglePiP };
}
