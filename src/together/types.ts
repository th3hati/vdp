export type ControlMode = 'everyone' | 'host_only';

export type RoomMediaType = 'movie' | 'tv';

export interface TogetherPlaybackState {
  isPlaying: boolean;
  currentTime: number;
  playbackRate: number;
  updatedAt: number;
  updatedBy: string;
  revision: number;
}

export interface RoomMediaItem {
  id: string;
  tmdbId: number;
  imdbId: string | null;
  mediaType: RoomMediaType;
  title: string;
  poster: string | null;
  season: number | null;
  episode: number | null;
  episodeTitle: string | null;
  streamInfoHash: string | null;
  streamTitle: string | null;
  directUrl: string | null;
  isAnime: boolean;
  addedBy: string;
  addedByName: string;
}

export interface WatchedRoomMediaItem extends RoomMediaItem {
  watchedAt: number;
}

export interface RoomMember {
  uid: string;
  displayName: string;
  photoURL: string | null;
  joinedAt: number;
  lastActive: number;
  currentTime?: number;
  isPlaying?: boolean;
  isDesynced?: boolean;
}

export interface ChatMessageReply {
  id: string;
  senderName: string;
  text: string;
}

export interface ChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  senderPhotoURL: string | null;
  text: string;
  timestamp: number;
  isSystem?: boolean;
  replyTo?: ChatMessageReply | null;
}

export interface FloatingReaction {
  id: string;
  emoji: string;
  senderId: string;
  senderName: string;
  x: number;
  timestamp: number;
}

export interface RoomInvite {
  id: string;
  roomCode: string;
  roomName: string;
  mediaTitle: string | null;
  fromUid: string;
  fromName: string;
  fromPhotoURL: string | null;
  toUid: string;
  createdAt: number;
  expiresAt: number;
}

export interface TogetherRoom {
  id: string;
  name: string;
  hostId: string;
  controlMode: ControlMode;
  currentMedia: RoomMediaItem | null;
  playback: TogetherPlaybackState;
  playlist: RoomMediaItem[];
  history: WatchedRoomMediaItem[];
  createdAt: number;
  updatedAt: number;
}

export interface TogetherUserIdentity {
  uid: string;
  displayName: string;
  photoURL: string | null;
}

export interface TogetherPlayerBridge {
  canControl: boolean;
  remotePlayback: TogetherPlaybackState | null;
  floatingReactions: FloatingReaction[];
  onUserPlaybackAction: (action: {
    isPlaying: boolean;
    currentTime: number;
    playbackRate: number;
  }) => void;
  onPlaybackTick: (snapshot: {
    currentTime: number;
    isPlaying: boolean;
    isDesynced: boolean;
  }) => void;
  onMediaEnded: () => void;
  onSendReaction?: (emoji: string) => void;
}
