import React, { useEffect, useState } from 'react';
import { IconMovie } from '@tabler/icons-react';
import type { FriendsFeedEntry } from '../utils/friendsSync';
import type { CubCatalogItem } from '../utils/torrentResolver';
import {
  buildOptimizedImgUrl,
  handleImageError,
  handleImageLoad,
  syncImageLoadedState,
} from '../utils/helpers';
import { useLocalizedMedia } from '../utils/localizedTitles';
import { useLiquidGlass } from '../utils/testDesign';

export function getFeedItemDisplayTitle(item: CubCatalogItem): string {
  return item.title || item.name || item.original_title || item.original_name || `ID ${item.id}`;
}

export const FriendAvatar: React.FC<{
  photoURL?: string;
  name: string;
  className?: string;
}> = ({ photoURL, name, className = '' }) => {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [photoURL]);

  const safePhoto =
    photoURL && !photoURL.startsWith('vdp-media://') ? photoURL : '';

  return (
    <div className={`vdp-profile-initial-avatar${className ? ` ${className}` : ''}`}>
      {safePhoto && !failed ? (
        <img
          src={safePhoto}
          alt={name}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
        />
      ) : (
        name.slice(0, 1).toUpperCase()
      )}
    </div>
  );
};

interface FriendsFeedCardProps {
  entry: FriendsFeedEntry;
  onOpenDetail: (item: CubCatalogItem) => void;
}

export const FriendsFeedCard: React.FC<FriendsFeedCardProps> = React.memo(
  ({ entry, onOpenDetail }) => {
    const { title, posterPath } = useLocalizedMedia(
      entry.item,
      getFeedItemDisplayTitle(entry.item),
      true
    );
    const posterUrl = posterPath ? buildOptimizedImgUrl(posterPath, 342) : '';
    const cardLiquidGlass = useLiquidGlass();
    const visibleWatchers = entry.watchers.slice(0, 3);
    const watcherNames = entry.watchers.map((w) => w.name).join(', ');

    return (
      <div
        className="vdp-card"
        onClick={() => onOpenDetail(entry.item)}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onOpenDetail(entry.item);
          }
        }}
        title={`${title} — ${watcherNames}`}
      >
        {cardLiquidGlass && posterPath && (
          <div
            className="vdp-td-card-glow"
            style={{
              backgroundImage: `url("${buildOptimizedImgUrl(posterPath, 185)}")`,
            }}
            aria-hidden="true"
          />
        )}
        <div className="vdp-card-poster-wrap">
          {posterUrl ? (
            <img
              ref={syncImageLoadedState}
              src={posterUrl}
              alt={title}
              className="vdp-card-poster"
              loading="lazy"
              decoding="async"
              onLoad={handleImageLoad}
              onError={(e) => handleImageError(e, 342)}
            />
          ) : (
            <div className="vdp-card-no-poster">
              <IconMovie size={28} stroke={1.5} />
            </div>
          )}
          {visibleWatchers.length > 0 && (
            <>
              <div className="vdp-profile-feed-poster-grad" />
              <div
                className="vdp-profile-feed-watchers"
                style={{ zIndex: 2 }}
                title={watcherNames}
              >
                {visibleWatchers.map((w) => (
                  <FriendAvatar
                    key={w.uid}
                    photoURL={w.photoURL}
                    name={w.name}
                    className="vdp-profile-feed-watcher-av"
                  />
                ))}
              </div>
            </>
          )}
        </div>
        <div className="vdp-card-info">
          <div className="vdp-card-title">{title}</div>
          <div
            className="vdp-card-meta"
            style={{
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {watcherNames}
          </div>
        </div>
      </div>
    );
  }
);
