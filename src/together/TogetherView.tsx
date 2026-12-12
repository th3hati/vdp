import React from 'react';
import type { WatchProgressEntry } from '../utils/storage';
import type { CubCatalogItem } from '../utils/torrentResolver';
import { TogetherLobby } from './TogetherLobby';
import { useTogetherRoomContext } from './TogetherRoomContext';
import { TogetherRoomView } from './TogetherRoomView';
import type { RoomInvite } from './types';
import './together.css';

interface TogetherViewProps {
  incomingInvites: RoomInvite[];
  favoritesList: CubCatalogItem[];
  userHistoryList: WatchProgressEntry[];
  onDismissInvite: (inviteId: string) => void;
}

export const TogetherView: React.FC<TogetherViewProps> = ({
  incomingInvites,
  favoritesList,
  userHistoryList,
  onDismissInvite,
}) => {
  const {
    activeRoomCode,
    identity,
    lobbyError,
    clearLobbyError,
    enterRoom,
    launchCatalogItemInRoom,
  } = useTogetherRoomContext();

  return (
    <div className="vdp-together-container">
      {activeRoomCode ? (
        <TogetherRoomView
          favoritesList={favoritesList}
          userHistoryList={userHistoryList}
        />
      ) : (
        <TogetherLobby
          user={identity}
          incomingInvites={incomingInvites}
          initialError={lobbyError}
          favoritesList={favoritesList}
          userHistoryList={userHistoryList}
          onEnterRoom={(code) => {
            clearLobbyError();
            enterRoom(code);
          }}
          onQuickStartWithItem={(item, code) =>
            launchCatalogItemInRoom(item, { targetRoomCode: code, mode: 'play' })
          }
          onDismissInvite={onDismissInvite}
        />
      )}
    </div>
  );
};
