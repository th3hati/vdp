import React, { useEffect, useMemo, useRef, useState } from 'react';
import { deleteUser, sendPasswordResetEmail, type User } from 'firebase/auth';
import {
  IconAlertTriangle,
  IconCheck,
  IconExternalLink,
  IconFlask,
  IconLogout,
  IconPalette,
  IconPlayerPlay,
  IconSearch,
  IconShieldLock,
  IconUser,
  IconUserCheck,
  IconUserCircle,
  IconUserPlus,
  IconUsers,
} from '@tabler/icons-react';
import { auth, getFirebaseAuthErrorMessage } from '../firebase';
import { AudioLangCode, CubCatalogItem, VideoQualityTier } from '../utils/torrentResolver';
import {
  FavoriteCategory,
  WatchProgressEntry,
  getDefaultAudioLang,
  getDefaultVideoQuality,
  getTorboxApiKey,
  getUserRatingsSnapshot,
  setDefaultAudioLang,
  setDefaultVideoQuality,
  setTorboxApiKey,
  subscribeStorageChange,
} from '../utils/storage';
import {
   DEFAULT_PRIVACY_SETTINGS,
  ProfilePrivacySettings,
  PublicUserProfile,
  claimUsernameAndUpdateProfile,
  deleteOwnUserData,
  isBetaTesterAccount,
  normalizeUsername,
  publishOwnProfileSnapshot,
  resolveProfileMediaUrl,
  resolveUserProfileBySlugOrUid,
  searchPublicProfiles,
} from '../utils/profileSync';
import {
  FriendRecord,
  FriendRequestRecord,
  acceptFriendRequest,
  deleteFriendRequest,
  fetchFriendRequests,
  fetchUserFriends,
  sendFriendRequest,
} from '../utils/friendsSync';
import { stopUserCloudSync } from '../utils/cloudSync';
import { FriendAvatar } from './FriendsFeedCard';
import { buildSafeBannerStyle, hasValidGifSignature } from '../utils/urlSafety';
import {
  setBetaDownloadButtonEnabled,
  setJutsuColorMode,
  setLegacyV1Enabled,
  setSiteDesign,
  useBetaDownloadButton,
  useJutsuColorMode,
  usePreferredSiteDesign,
  useSiteDesign,
} from '../utils/testDesign';
import { setSiteLanguage, useI18n } from '../utils/i18n';
import { toggleNewYearTheme, useNewYearTheme } from '../utils/newYearTheme';

export type SettingsTab = 'main' | 'profile' | 'account' | 'player' | 'beta';

export const SETTINGS_TABS: ReadonlyArray<{
  key: SettingsTab;
  label: string;
  labelEn: string;
  labelPl: string;
  labelUk: string;
  betaOnly?: boolean;
}> = [
  { key: 'main', label: 'Основные', labelEn: 'General', labelPl: 'Ogólne', labelUk: 'Основні' },
  { key: 'profile', label: 'Профиль', labelEn: 'Profile', labelPl: 'Profil', labelUk: 'Профіль' },
  { key: 'account', label: 'Аккаунт', labelEn: 'Account', labelPl: 'Konto', labelUk: 'Акаунт' },
  { key: 'player', label: 'Плеер', labelEn: 'Player', labelPl: 'Odtwarzacz', labelUk: 'Плеєр' },
  { key: 'beta', label: 'Бета', labelEn: 'Beta', labelPl: 'Beta', labelUk: 'Бета', betaOnly: true },
];

const AVATAR_PRESETS: { id: string; label: string; labelEn: string; labelPl: string; labelUk: string; color: string; url: string }[] = [
  {
    id: 'amber',
    label: 'Золото',
    labelEn: 'Gold',
    labelPl: 'Złoty',
    labelUk: 'Золото',
    color: '#f5b400',
    url: `data:image/svg+xml;utf8,${encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" fill="#f5b400"/></svg>'
    )}`,
  },
  {
    id: 'violet',
    label: 'Фиолетовый',
    labelEn: 'Violet',
    labelPl: 'Fioletowy',
    labelUk: 'Фіолетовий',
    color: '#a855f7',
    url: `data:image/svg+xml;utf8,${encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" fill="#a855f7"/></svg>'
    )}`,
  },
  {
    id: 'teal',
    label: 'Бирюзовый',
    labelEn: 'Teal',
    labelPl: 'Turkusowy',
    labelUk: 'Бірюзовий',
    color: '#2dd4bf',
    url: `data:image/svg+xml;utf8,${encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" fill="#2dd4bf"/></svg>'
    )}`,
  },
  {
    id: 'orange',
    label: 'Оранжевый',
    labelEn: 'Orange',
    labelPl: 'Pomarańczowy',
    labelUk: 'Помаранчевий',
    color: '#fb923c',
    url: `data:image/svg+xml;utf8,${encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" fill="#fb923c"/></svg>'
    )}`,
  },
  {
    id: 'indigo',
    label: 'Синий',
    labelEn: 'Indigo',
    labelPl: 'Indygo',
    labelUk: 'Синій',
    color: '#6366f1',
    url: `data:image/svg+xml;utf8,${encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" fill="#6366f1"/></svg>'
    )}`,
  },
];

const BANNER_PRESETS: { id: string; label: string; labelEn: string; labelPl: string; labelUk: string; css: string }[] = [
  { id: 'amber', label: 'Золотая ночь', labelEn: 'Golden Night', labelPl: 'Złota noc', labelUk: 'Золота ніч', css: 'linear-gradient(135deg, #423107 0%, #16161a 100%)' },
  { id: 'midnight', label: 'Полночь', labelEn: 'Midnight', labelPl: 'Północ', labelUk: 'Північ', css: 'linear-gradient(135deg, #0d223f 0%, #141418 100%)' },
  { id: 'crimson', label: 'Кинотеатр', labelEn: 'Cinema', labelPl: 'Kino', labelUk: 'Кінотеатр', css: 'linear-gradient(135deg, #3c1022 0%, #151419 100%)' },
  { id: 'emerald', label: 'Изумруд', labelEn: 'Emerald', labelPl: 'Szmaragd', labelUk: 'Смарагд', css: 'linear-gradient(135deg, #0c312a 0%, #14171a 100%)' },
  { id: 'violet', label: 'Неон', labelEn: 'Neon', labelPl: 'Neon', labelUk: 'Неон', css: 'linear-gradient(135deg, #2b1345 0%, #141419 100%)' },
];

const AUDIO_LANG_OPTIONS: { code: AudioLangCode; label: string }[] = [
  { code: 'ru', label: 'Русский' },
  { code: 'uk', label: 'Українська' },
  { code: 'en', label: 'English' },
  { code: 'de', label: 'Deutsch' },
  { code: 'ja', label: '日本語' },
  { code: 'pl', label: 'Polski' },
];

const VIDEO_QUALITY_OPTIONS: VideoQualityTier[] = ['4K', '1080p', '720p', '480p'];

export interface SettingsPanelProps {
  activeTab: SettingsTab;
  onSelectTab: (tab: SettingsTab) => void;
  user: User | null;
  authResolved?: boolean;
  historyList: WatchProgressEntry[];
  favoritesList: CubCatalogItem[];
  favoriteCategories: FavoriteCategory[];
  potatoMode: boolean;
  onTogglePotatoMode: () => void;
  menuLayout: 'attached' | 'floating';
  onSelectMenuLayout: (layout: 'attached' | 'floating') => void;
  onOpenAuthPage: (mode: 'login' | 'register') => void;
  onOpenOwnProfile: () => void;
  onOpenFriends?: () => void;
  onUserUpdated?: (newUsernameOrUid?: string) => void;
  onSignOut?: () => Promise<void> | void;
  onAccountDeleted?: () => void;
}

export const SettingsPanel: React.FC<SettingsPanelProps> = ({
  activeTab,
  onSelectTab,
  user,
  authResolved = true,
  historyList,
  favoritesList,
  favoriteCategories,
  potatoMode,
  onTogglePotatoMode,
  menuLayout,
  onSelectMenuLayout,
  onOpenAuthPage,
  onOpenOwnProfile,
  onOpenFriends,
  onUserUpdated,
  onSignOut,
  onAccountDeleted,
}) => {
  const siteDesign = useSiteDesign();
  const preferredSiteDesign = usePreferredSiteDesign();
  const betaDownloadEnabled = useBetaDownloadButton();
  const jutsuColorMode = useJutsuColorMode();
  const newYearTheme = useNewYearTheme();
  const testDesign = siteDesign === 'v2' || siteDesign === 'liquid-glass';
  const isJutsuDesign = siteDesign === 'jutsu';
  const isLegacyV1 = siteDesign === 'v1';
  const { lang, tr, pick } = useI18n();

  // Profile tab state
  const [loadedProfile, setLoadedProfile] = useState<PublicUserProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [displayNameInput, setDisplayNameInput] = useState('');
  const [usernameInput, setUsernameInput] = useState('');
  const [bioInput, setBioInput] = useState('');
  const [photoUrlInput, setPhotoUrlInput] = useState('');
  const [bannerUrlInput, setBannerUrlInput] = useState('');
  const [privacyInput, setPrivacyInput] = useState<ProfilePrivacySettings>(
    DEFAULT_PRIVACY_SETTINGS
  );
  const [showPhotoUrlField, setShowPhotoUrlField] = useState(false);
  const [showBannerUrlField, setShowBannerUrlField] = useState(false);
  const [resolvedAvatarUrl, setResolvedAvatarUrl] = useState('');
  const [resolvedBannerUrl, setResolvedBannerUrl] = useState('');
  const [avatarLoadError, setAvatarLoadError] = useState(false);
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileUploadProgress, setProfileUploadProgress] = useState<number | null>(null);
  const [profileMessage, setProfileMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [shareCopied, setShareCopied] = useState(false);

  // Friends search state inside Profile settings tab
  const [settingsFriendQuery, setSettingsFriendQuery] = useState('');
  const [settingsFriendResults, setSettingsFriendResults] = useState<PublicUserProfile[]>([]);
  const [settingsFriendLoading, setSettingsFriendLoading] = useState(false);
  const [settingsFriendsList, setSettingsFriendsList] = useState<FriendRecord[]>([]);
  const [settingsIncomingReqs, setSettingsIncomingReqs] = useState<FriendRequestRecord[]>([]);
  const [settingsOutgoingReqs, setSettingsOutgoingReqs] = useState<FriendRequestRecord[]>([]);
  const [settingsFriendActionBusy, setSettingsFriendActionBusy] = useState(false);
  const [settingsFriendNotice, setSettingsFriendNotice] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const photoFileInputRef = useRef<HTMLInputElement | null>(null);
  const bannerFileInputRef = useRef<HTMLInputElement | null>(null);

  // Account tab state
  const [ratingsMap, setRatingsMap] = useState<Record<string, number>>(() =>
    getUserRatingsSnapshot()
  );
  const [resetSending, setResetSending] = useState(false);
  const [confirmDeleteAccount, setConfirmDeleteAccount] = useState(false);
  const [accountMessage, setAccountMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Player tab state
  const [defaultAudioLang, setDefaultAudioLangState] = useState<AudioLangCode>(() =>
    getDefaultAudioLang()
  );
  const [defaultVideoQuality, setDefaultVideoQualityState] = useState<VideoQualityTier>(() =>
    getDefaultVideoQuality()
  );
  const [torboxKeyInput, setTorboxKeyInput] = useState<string>(() => getTorboxApiKey());
  const [torboxSaved, setTorboxSaved] = useState(false);

  useEffect(() => {
    return subscribeStorageChange(() => {
      setRatingsMap(getUserRatingsSnapshot());
    });
  }, []);

  // Load current user's public profile when signed in
  useEffect(() => {
    let cancelled = false;
    if (!user?.uid) {
      setLoadedProfile(null);
      setProfileLoading(false);
      return;
    }
    setProfileLoading(true);
    void resolveUserProfileBySlugOrUid(user.uid)
      .then((prof) => {
        if (cancelled) return;
        setLoadedProfile(prof);
        if (prof) {
          setDisplayNameInput(prof.displayName || user.displayName || '');
          setUsernameInput(prof.username || '');
          setBioInput(prof.bio || '');
          setPhotoUrlInput(prof.photoURL || user.photoURL || '');
          setBannerUrlInput(prof.bannerURL || '');
          setPrivacyInput(prof.privacy || DEFAULT_PRIVACY_SETTINGS);
        } else {
          setDisplayNameInput(user.displayName || '');
          setUsernameInput('');
          setBioInput('');
          setPhotoUrlInput(user.photoURL || '');
          setBannerUrlInput('');
          setPrivacyInput(DEFAULT_PRIVACY_SETTINGS);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setDisplayNameInput(user.displayName || '');
          setPhotoUrlInput(user.photoURL || '');
        }
      })
      .finally(() => {
        if (!cancelled) setProfileLoading(false);
      });

    return () => {
      cancelled = true;
    };
    // Only re-fetch when uid changes so unsaved GIF/banner edits are never wiped
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.uid]);

  // Load friend relations & live user search while Profile tab is open
  useEffect(() => {
    if (activeTab !== 'profile' || !user?.uid) return;
    let cancelled = false;
    const uid = user.uid;

    const refreshRelations = () =>
      Promise.all([fetchUserFriends(uid), fetchFriendRequests(uid)])
        .then(([friends, reqs]) => {
          if (cancelled) return;
          setSettingsFriendsList(friends);
          setSettingsIncomingReqs(reqs.incoming);
          setSettingsOutgoingReqs(reqs.outgoing);
        })
        .catch(() => {});

    void refreshRelations();

    setSettingsFriendLoading(true);
    const timer = window.setTimeout(() => {
      void searchPublicProfiles(settingsFriendQuery, uid, 8)
        .then((res) => {
          if (!cancelled) setSettingsFriendResults(res);
        })
        .catch(() => {
          if (!cancelled) setSettingsFriendResults([]);
        })
        .finally(() => {
          if (!cancelled) setSettingsFriendLoading(false);
        });
    }, settingsFriendQuery.trim() ? 220 : 0);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [activeTab, user?.uid, settingsFriendQuery]);

  // Resolve avatar media URL for live preview
  useEffect(() => {
    let cancelled = false;
    const raw = photoUrlInput.trim();
    if (!raw || !user?.uid) {
      setResolvedAvatarUrl(raw);
      return;
    }
    void resolveProfileMediaUrl(user.uid, raw).then((url) => {
      if (!cancelled) {
        setResolvedAvatarUrl(url);
        setAvatarLoadError(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [photoUrlInput, user?.uid]);

  // Resolve banner media URL for live preview
  useEffect(() => {
    let cancelled = false;
    const raw = bannerUrlInput.trim();
    if (!raw || !user?.uid) {
      setResolvedBannerUrl(raw);
      return;
    }
    void resolveProfileMediaUrl(user.uid, raw).then((url) => {
      if (!cancelled) setResolvedBannerUrl(url);
    });
    return () => {
      cancelled = true;
    };
  }, [bannerUrlInput, user?.uid]);

  const hasUnsavedChanges = useMemo(() => {
    if (!user) return false;
    const origPrivacy = loadedProfile?.privacy || DEFAULT_PRIVACY_SETTINGS;
    return (
      displayNameInput.trim() !== (loadedProfile?.displayName || user.displayName || '').trim() ||
      normalizeUsername(usernameInput) !== (loadedProfile?.username || '') ||
      bioInput.trim() !== (loadedProfile?.bio || '').trim() ||
      photoUrlInput.trim() !== (loadedProfile?.photoURL || user.photoURL || '').trim() ||
      bannerUrlInput.trim() !== (loadedProfile?.bannerURL || '').trim() ||
      privacyInput.showHistory !== origPrivacy.showHistory ||
      privacyInput.showRatings !== origPrivacy.showRatings ||
      privacyInput.showFriends !== origPrivacy.showFriends
    );
  }, [
    user,
    loadedProfile,
    displayNameInput,
    usernameInput,
    bioInput,
    photoUrlInput,
    bannerUrlInput,
    privacyInput,
  ]);

  const hasPasswordProvider = Boolean(
    user?.providerData.some((p) => p.providerId === 'password')
  );

  const previewDisplayName =
    displayNameInput.trim() || loadedProfile?.displayName || user?.displayName || tr('Пользователь', 'User');
  const previewSlug =
    normalizeUsername(usernameInput) || loadedProfile?.username || user?.uid || '';

  const bannerStyle: React.CSSProperties = useMemo(
    () => buildSafeBannerStyle(resolvedBannerUrl, BANNER_PRESETS[0].css),
    [resolvedBannerUrl]
  );

  const handleImageFileSelect = (
    e: React.ChangeEvent<HTMLInputElement>,
    maxDim: number,
    onDone: (dataUrl: string) => void
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setProfileMessage(null);

    if (!file.type.startsWith('image/')) {
      setProfileMessage({
        type: 'error',
        text: tr(
          'Файл не поддерживается. Выберите изображение (PNG, JPG, WebP, GIF).',
          'Unsupported file. Choose an image (PNG, JPG, WebP, GIF).'
        ),
      });
      return;
    }

    const MAX_BYTES = 20 * 1024 * 1024;
    if (file.size > MAX_BYTES) {
      setProfileMessage({
        type: 'error',
        text: tr(
          'Файл слишком большой. Максимальный размер — 20 МБ.',
          'File is too large. Maximum size is 20 MB.'
        ),
      });
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => {
      setProfileMessage({
        type: 'error',
        text: tr(
          'Не удалось прочитать файл. Возможно, формат не поддерживается.',
          'Failed to read file. The format may not be supported.'
        ),
      });
    };
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      if (!result) {
        setProfileMessage({
          type: 'error',
          text: tr('Не удалось прочитать файл.', 'Failed to read file.'),
        });
        return;
      }

      if (file.type === 'image/gif') {
        if (!hasValidGifSignature(result)) {
          setProfileMessage({
            type: 'error',
            text: tr(
              'Файл повреждён или не является корректным GIF-изображением.',
              'File is corrupted or is not a valid GIF image.'
            ),
          });
          return;
        }
        onDone(result);
        return;
      }

      const img = new Image();
      img.onerror = () => {
        setProfileMessage({
          type: 'error',
          text: tr(
            'Этот формат изображения не поддерживается браузером (например, HEIC/RAW). Используйте PNG, JPG, WebP или GIF.',
            'This image format is not supported by the browser (e.g. HEIC/RAW). Use PNG, JPG, WebP, or GIF.'
          ),
        });
      };
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          setProfileMessage({
            type: 'error',
            text: tr('Не удалось обработать изображение.', 'Failed to process image.'),
          });
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const mimeOut =
          file.type === 'image/png' ||
          file.type === 'image/webp' ||
          file.type === 'image/svg+xml'
            ? 'image/webp'
            : 'image/jpeg';
        onDone(canvas.toDataURL(mimeOut, 0.9));
      };
      img.src = result;
    };
    reader.readAsDataURL(file);
  };

  const handleSaveProfile = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!auth.currentUser) return;
    setProfileMessage(null);
    setProfileSaving(true);
    setProfileUploadProgress(null);
    try {
      const { username } = await claimUsernameAndUpdateProfile(
        auth.currentUser,
        {
          displayName: displayNameInput,
          username: usernameInput,
          bio: bioInput,
          photoURL: photoUrlInput,
          bannerURL: bannerUrlInput,
          privacy: privacyInput,
        },
        (done, total) => {
          if (total > 0) {
            setProfileUploadProgress(Math.round((done / total) * 100));
          }
        }
      );
      setProfileUploadProgress(null);
      await publishOwnProfileSnapshot(
        auth.currentUser,
        historyList,
        favoritesList,
        favoriteCategories,
        ratingsMap
      );
      const refreshed = await resolveUserProfileBySlugOrUid(auth.currentUser.uid);
      if (refreshed) {
        setLoadedProfile(refreshed);
        setPhotoUrlInput(refreshed.photoURL || photoUrlInput);
        setBannerUrlInput(refreshed.bannerURL || bannerUrlInput);
      }
      const nextRouteId = username || auth.currentUser.uid;
      onUserUpdated?.(nextRouteId);
      setProfileMessage({ type: 'success', text: tr('Изменения сохранены.', 'Changes saved.') });
    } catch (err) {
      setProfileMessage({
        type: 'error',
        text: err instanceof Error ? err.message : getFirebaseAuthErrorMessage(err),
      });
    } finally {
      setProfileSaving(false);
      setProfileUploadProgress(null);
    }
  };

  const handleCopyShareLink = async () => {
    if (!previewSlug) return;
    const shareUrl = `${window.location.origin}/user/${encodeURIComponent(previewSlug)}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setShareCopied(true);
      window.setTimeout(() => setShareCopied(false), 2000);
    } catch {}
  };

  const handleSendPasswordReset = async () => {
    if (!user?.email) return;
    setAccountMessage(null);
    setResetSending(true);
    try {
      await sendPasswordResetEmail(auth, user.email);
      setAccountMessage({
        type: 'success',
        text: tr(
          `Письмо для смены пароля отправлено на ${user.email}.`,
          `Password reset email sent to ${user.email}.`
        ),
      });
    } catch (err) {
      setAccountMessage({ type: 'error', text: getFirebaseAuthErrorMessage(err) });
    } finally {
      setResetSending(false);
    }
  };

  const handleExportData = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      profile: loadedProfile,
      history: historyList,
      favorites: favoriteCategories,
      ratings: ratingsMap,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `vdp-profile-${loadedProfile?.username || user?.uid || 'export'}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDeleteAccount = async () => {
    const current = auth.currentUser;
    if (!current) return;
    setAccountMessage(null);

    // Verify recent sign-in BEFORE deleting Firestore profile/username so we never leave half-deleted accounts
    const lastSignInMs = current.metadata?.lastSignInTime
      ? Date.parse(current.metadata.lastSignInTime)
      : 0;
    if (!lastSignInMs || Date.now() - lastSignInMs > 4.5 * 60 * 1000) {
      setAccountMessage({
        type: 'error',
        text: getFirebaseAuthErrorMessage({ code: 'auth/requires-recent-login' }),
      });
      setConfirmDeleteAccount(false);
      return;
    }

    try {
      const uid = current.uid;
      stopUserCloudSync(true);
      await deleteOwnUserData(uid);
      await deleteUser(current);
      onAccountDeleted?.();
    } catch (err) {
      setAccountMessage({
        type: 'error',
        text: getFirebaseAuthErrorMessage(err),
      });
      setConfirmDeleteAccount(false);
    }
  };

  const handleSelectAudioLang = (lang: AudioLangCode) => {
    setDefaultAudioLangState(lang);
    setDefaultAudioLang(lang);
  };

  const handleSelectVideoQuality = (quality: VideoQualityTier) => {
    setDefaultVideoQualityState(quality);
    setDefaultVideoQuality(quality);
  };

  const handleSaveTorboxKey = (e: React.FormEvent) => {
    e.preventDefault();
    setTorboxApiKey(torboxKeyInput);
    setTorboxSaved(true);
    window.setTimeout(() => setTorboxSaved(false), 2000);
  };

  const isBetaTester = useMemo(
    () => isBetaTesterAccount(user, loadedProfile),
    [user, loadedProfile]
  );

  const visibleTabs = useMemo(
    () => SETTINGS_TABS.filter((tab) => !tab.betaOnly || isBetaTester),
    [isBetaTester]
  );

  const effectiveTab: SettingsTab =
    authResolved && !isBetaTester && activeTab === 'beta' ? 'main' : activeTab;

  useEffect(() => {
    if (!authResolved) return;
    if (!isBetaTester && activeTab === 'beta') {
      onSelectTab('main');
    }
  }, [authResolved, isBetaTester, activeTab, onSelectTab]);

  return (
    <section className="vdp-settings-page" aria-label={tr('Настройки', 'Settings')}>
      <div className="vdp-settings-page-head">
        <div>
          <h1 className="vdp-settings-page-title">{tr('Настройки', 'Settings')}</h1>
          <p className="vdp-settings-page-subtitle">
            {tr(
              'Внешний вид, профиль, аккаунт и параметры плеера',
              'Appearance, language, profile, account, and player settings'
            )}
          </p>
        </div>
      </div>

      <nav
        className="vdp-profile-tabbar vdp-settings-tabbar"
        role="tablist"
        aria-label={tr('Разделы настроек', 'Settings sections')}
      >
        {visibleTabs.map((tab) => {
          const isActive = effectiveTab === tab.key;
          const IconComp =
            tab.key === 'main'
              ? IconPalette
              : tab.key === 'profile'
              ? IconUserCircle
              : tab.key === 'account'
              ? IconShieldLock
              : tab.key === 'beta'
              ? IconFlask
              : IconPlayerPlay;
          return (
            <a
              key={tab.key}
              href={tab.key === 'main' ? '/settings' : `/settings?tab=${tab.key}`}
              role="tab"
              aria-selected={isActive}
              className={`vdp-profile-tabbar-item vdp-settings-tab-item${isActive ? ' active' : ''}`}
              onClick={(e) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                e.preventDefault();
                onSelectTab(tab.key);
              }}
            >
              <IconComp size={16} stroke={1.85} />
              <span>{pick(tab.label, tab.labelEn, tab.labelPl, tab.labelUk)}</span>
            </a>
          );
        })}
      </nav>

      {/* TAB 1: Main (Основные) */}
      {effectiveTab === 'main' && (
        <div className="vdp-settings-stack">
          <section className="vdp-profile-card">
            <h2 className="vdp-profile-card-title">
              {tr('Внешний вид интерфейса', 'Interface appearance')}
            </h2>

            <div className="vdp-settings-modal-field">
              <div className="vdp-toggle-row">
                <div>
                  <span className="vdp-settings-modal-label">{tr('Язык сайта', 'Site language')}</span>
                  <p className="vdp-settings-modal-hint" style={{ margin: '4px 0 0' }}>
                    {tr(
                      'Язык интерфейса и описаний в каталоге',
                      'Interface and catalog metadata language'
                    )}
                  </p>
                </div>
                <div
                  className="vdp-td-segmented"
                  role="radiogroup"
                  aria-label={tr('Язык сайта', 'Site language')}
                >
                  <button
                    type="button"
                    role="radio"
                    aria-checked={lang === 'ru'}
                    className={`vdp-td-segmented-btn${lang === 'ru' ? ' active' : ''}`}
                    onClick={() => setSiteLanguage('ru')}
                  >
                    Русский
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={lang === 'uk'}
                    className={`vdp-td-segmented-btn${lang === 'uk' ? ' active' : ''}`}
                    onClick={() => setSiteLanguage('uk')}
                  >
                    Українська
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={lang === 'en'}
                    className={`vdp-td-segmented-btn${lang === 'en' ? ' active' : ''}`}
                    onClick={() => setSiteLanguage('en')}
                  >
                    English
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={lang === 'pl'}
                    className={`vdp-td-segmented-btn${lang === 'pl' ? ' active' : ''}`}
                    onClick={() => setSiteLanguage('pl')}
                  >
                    Polski
                  </button>
                </div>
              </div>
            </div>

            <div className="vdp-settings-modal-field" style={{ marginTop: 14 }}>
              <div className="vdp-toggle-row">
                <div>
                  <span className="vdp-settings-modal-label">{tr('Оформление сайта', 'Site design')}</span>
                  <p className="vdp-settings-modal-hint" style={{ margin: '4px 0 0' }}>
                    {tr(
                      'Основной — минимализм, Liquid Glass — стекло, Jut.su — стиль jut.su',
                      'Default — minimalism, Liquid Glass — glass, Jut.su — jut.su style'
                    )}
                  </p>
                </div>
                <div
                  className="vdp-td-segmented"
                  role="radiogroup"
                  aria-label={tr('Оформление сайта', 'Site design')}
                >
                  <button
                    type="button"
                    role="radio"
                    aria-checked={siteDesign === 'v2'}
                    className={`vdp-td-segmented-btn${siteDesign === 'v2' ? ' active' : ''}`}
                    onClick={() => setSiteDesign('v2')}
                  >
                    {tr('Основной', 'Default')}
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={siteDesign === 'liquid-glass'}
                    className={`vdp-td-segmented-btn${siteDesign === 'liquid-glass' ? ' active' : ''}`}
                    onClick={() => setSiteDesign('liquid-glass')}
                  >
                    Liquid Glass
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={siteDesign === 'jutsu'}
                    className={`vdp-td-segmented-btn${siteDesign === 'jutsu' ? ' active' : ''}`}
                    onClick={() => setSiteDesign('jutsu')}
                  >
                    Jut.su
                  </button>
                </div>
              </div>
              {siteDesign === 'liquid-glass' && (
                <div className="vdp-settings-warning-banner" role="alert">
                  <IconAlertTriangle size={16} stroke={1.9} style={{ flexShrink: 0, marginTop: 1 }} />
                  <span>
                    {tr(
                      'В стиле Liquid Glass новогоднее оформление может работать некорректно — для лучшего отображения рекомендуем тему «Основной».',
                      'New Year theme may not work properly in Liquid Glass style — for the best look, we recommend the Default design.'
                    )}
                  </span>
                </div>
              )}
            </div>

            {isJutsuDesign && (
              <div className="vdp-settings-modal-field" style={{ marginTop: 14 }}>
                <div className="vdp-toggle-row">
                  <div>
                    <span className="vdp-settings-modal-label">
                      {tr('Цветовая тема Jut.su', 'Jut.su color theme')}
                    </span>
                    <p className="vdp-settings-modal-hint" style={{ margin: '4px 0 0' }}>
                      {tr(
                        'Тёмная или светлая палитра — также переключается луной в шапке',
                        'Dark or light palette — can also be toggled via the moon icon in the header'
                      )}
                    </p>
                  </div>
                  <div
                    className="vdp-td-segmented"
                    role="radiogroup"
                    aria-label={tr('Цветовая тема Jut.su', 'Jut.su color theme')}
                  >
                    <button
                      type="button"
                      role="radio"
                      aria-checked={jutsuColorMode === 'dark'}
                      className={`vdp-td-segmented-btn${jutsuColorMode === 'dark' ? ' active' : ''}`}
                      onClick={() => setJutsuColorMode('dark')}
                    >
                      {tr('Тёмная', 'Dark')}
                    </button>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={jutsuColorMode === 'light'}
                      className={`vdp-td-segmented-btn${jutsuColorMode === 'light' ? ' active' : ''}`}
                      onClick={() => setJutsuColorMode('light')}
                    >
                      {tr('Светлая', 'Light')}
                    </button>
                  </div>
                </div>
              </div>
            )}

            <div className="vdp-settings-modal-field" style={{ marginTop: 14 }}>
              <div className="vdp-toggle-row">
                <div>
                  <span className="vdp-settings-modal-label">
                    {tr('Лёгкий режим', 'Lite Mode')}
                  </span>
                  <p className="vdp-settings-modal-hint" style={{ margin: '4px 0 0' }}>
                    {tr(
                      'Отключает анимации, тени и эффекты размытия для слабых устройств',
                      'Disables animations, shadows, and blur effects for low-end devices'
                    )}
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={potatoMode}
                  className={`vdp-ios-switch ${potatoMode ? 'checked' : ''}`}
                  onClick={onTogglePotatoMode}
                  aria-label={tr(
                    'Лёгкий режим: отключить анимации и эффекты',
                    'Lite mode: disable animations and effects'
                  )}
                >
                  <span className="vdp-ios-switch-knob" />
                </button>
              </div>
            </div>

            <div className="vdp-settings-modal-field" style={{ marginTop: 14 }}>
              <div className="vdp-toggle-row">
                <div>
                  <span className="vdp-settings-modal-label">
                    {tr('Новогоднее оформление', 'New Year theme')}
                  </span>
                  <p className="vdp-settings-modal-hint" style={{ margin: '4px 0 0' }}>
                    {tr(
                      'Снегопад, гирлянда и зимние акценты (скрывается в плеере)',
                      'Snowfall, holiday garland, and winter accents (hidden in player)'
                    )}
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={newYearTheme}
                  className={`vdp-ios-switch ${newYearTheme ? 'checked' : ''}`}
                  onClick={toggleNewYearTheme}
                  aria-label={tr(
                    'Новогоднее оформление: снегопад и гирлянда',
                    'New Year theme: snowfall and garland'
                  )}
                >
                  <span className="vdp-ios-switch-knob" />
                </button>
              </div>
            </div>

            <div className="vdp-settings-modal-field" style={{ marginTop: 14 }}>
              <div className="vdp-toggle-row">
                <div>
                  <span className="vdp-settings-modal-label">{tr('Стиль меню', 'Menu layout')}</span>
                  <p className="vdp-settings-modal-hint" style={{ margin: '4px 0 0' }}>
                    {tr(
                      'Закреплённые панели по краям экрана или плавающие островки',
                      'Docked edge bars or floating islands'
                    )}
                  </p>
                </div>
                {testDesign ? (
                  <div
                    className="vdp-td-segmented"
                    role="radiogroup"
                    aria-label={tr('Стиль меню', 'Menu layout')}
                  >
                    <button
                      type="button"
                      role="radio"
                      aria-checked={menuLayout === 'attached'}
                      className={`vdp-td-segmented-btn${menuLayout === 'attached' ? ' active' : ''}`}
                      onClick={() => onSelectMenuLayout('attached')}
                    >
                      {tr('По краям', 'Docked')}
                    </button>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={menuLayout === 'floating'}
                      className={`vdp-td-segmented-btn${menuLayout === 'floating' ? ' active' : ''}`}
                      onClick={() => onSelectMenuLayout('floating')}
                    >
                      {tr('Плавающие', 'Floating')}
                    </button>
                  </div>
                ) : (
                  <div className="vdp-toggle-group">
                    <span
                      className={`vdp-toggle-text ${menuLayout === 'attached' ? 'active' : ''}`}
                      onClick={() => onSelectMenuLayout('attached')}
                    >
                      {tr('По краям', 'Docked')}
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={menuLayout === 'floating'}
                      className={`vdp-ios-switch ${menuLayout === 'floating' ? 'checked' : ''}`}
                      onClick={() =>
                        onSelectMenuLayout(menuLayout === 'floating' ? 'attached' : 'floating')
                      }
                      aria-label={tr(
                        'Стиль меню: Плавающие / По краям',
                        'Menu layout: Floating / Docked'
                      )}
                    >
                      <span className="vdp-ios-switch-knob" />
                    </button>
                    <span
                      className={`vdp-toggle-text ${menuLayout === 'floating' ? 'active' : ''}`}
                      onClick={() => onSelectMenuLayout('floating')}
                    >
                      {tr('Плавающие', 'Floating')}
                    </span>
                  </div>
                )}
              </div>
            </div>

            <div className="vdp-settings-modal-field" style={{ marginTop: 14 }}>
              <div className="vdp-toggle-row">
                <div>
                  <span className="vdp-settings-modal-label">
                    {tr('Кнопка «Скачать файл» в плеере', 'Player "Download file" button')}
                  </span>
                  <p className="vdp-settings-modal-hint" style={{ margin: '4px 0 0' }}>
                    {tr(
                      'Добавляет в настройки плеера кнопку для скачивания файла текущего эпизода или фильма',
                      'Adds a button in player settings to download the current episode or movie file'
                    )}
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={betaDownloadEnabled}
                  className={`vdp-ios-switch${betaDownloadEnabled ? ' checked' : ''}`}
                  onClick={() => setBetaDownloadButtonEnabled(!betaDownloadEnabled)}
                  aria-label={tr('Кнопка «Скачать файл» в плеере', 'Player "Download file" button')}
                >
                  <span className="vdp-ios-switch-knob" />
                </button>
              </div>
            </div>
          </section>
        </div>
      )}

      {/* TAB 2: Profile (Профиль) */}
      {activeTab === 'profile' && (
        <>
          {!user ? (
            <section className="vdp-profile-card vdp-settings-auth-prompt">
              <h2 className="vdp-profile-card-title">
                {tr('Настройка профиля', 'Profile settings')}
              </h2>
              <p className="vdp-settings-modal-hint" style={{ margin: '0 0 18px' }}>
                {tr(
                  'Войдите в аккаунт, чтобы редактировать имя, короткую ссылку, аватар, баннер и настройки приватности.',
                  'Sign in to edit your display name, short link, avatar, banner, and privacy settings.'
                )}
              </p>
              <div className="vdp-profile-account-actions">
                <button
                  type="button"
                  className="vdp-profile-gold-btn"
                  onClick={() => onOpenAuthPage('login')}
                >
                  {tr('Войти', 'Sign in')}
                </button>
                <button
                  type="button"
                  className="vdp-profile-dark-btn"
                  onClick={() => onOpenAuthPage('register')}
                >
                  {tr('Создать аккаунт', 'Create account')}
                </button>
              </div>
            </section>
          ) : profileLoading ? (
            <section className="vdp-profile-card">
              <div className="vdp-settings-modal-hint">
                {tr('Загрузка данных профиля...', 'Loading profile data...')}
              </div>
            </section>
          ) : (
            <div className="vdp-profile-settings-grid">
              <div className="vdp-profile-col-stack">
                <section className="vdp-profile-card">
                  <h2 className="vdp-profile-card-title">
                    {tr('Публичный профиль', 'Public profile')}
                  </h2>
                  <form className="vdp-auth-form" onSubmit={handleSaveProfile}>
                    <div className="vdp-auth-field">
                      <label className="vdp-auth-label" htmlFor="settings-display-name">
                        {tr('Отображаемое имя', 'Display name')}
                      </label>
                      <input
                        id="settings-display-name"
                        type="text"
                        className="vdp-profile-input"
                        value={displayNameInput}
                        onChange={(e) => setDisplayNameInput(e.target.value)}
                        placeholder={tr('Ваше имя', 'Your name')}
                        maxLength={80}
                      />
                    </div>

                    <div className="vdp-auth-field">
                      <label className="vdp-auth-label" htmlFor="settings-username">
                        {tr('Короткая ссылка', 'Short link')}
                      </label>
                      <div className="vdp-profile-input-row">
                        <input
                          id="settings-username"
                          type="text"
                          className="vdp-profile-input"
                          value={usernameInput}
                          onChange={(e) => setUsernameInput(e.target.value)}
                          placeholder={tr('например: thehati', 'e.g. thehati')}
                          maxLength={24}
                        />
                        <button
                          type="button"
                          className="vdp-profile-dark-btn"
                          onClick={() => void handleCopyShareLink()}
                        >
                          {shareCopied ? tr('Скопировано', 'Copied') : tr('Копировать', 'Copy')}
                        </button>
                      </div>
                      <div className="vdp-profile-setting-desc">
                        {tr(
                          `vdp.thehati.com/user/${previewSlug}. При смене ссылки старая перестанет работать.`,
                          `vdp.thehati.com/user/${previewSlug}. Changing your handle invalidates the old link.`
                        )}
                      </div>
                    </div>

                    <div className="vdp-auth-field">
                      <label className="vdp-auth-label" htmlFor="settings-bio">
                        {tr('О себе', 'Bio')}
                      </label>
                      <textarea
                        id="settings-bio"
                        className="vdp-profile-textarea"
                        rows={3}
                        value={bioInput}
                        onChange={(e) => setBioInput(e.target.value)}
                        placeholder={tr(
                          'Статус, любимые фильмы, город...',
                          'Status, favorite movies, city...'
                        )}
                        maxLength={160}
                      />
                      <div className="vdp-profile-char-counter">{bioInput.length} / 160</div>
                    </div>

                    <div className="vdp-auth-field">
                      <label className="vdp-auth-label">{tr('Аватар', 'Avatar')}</label>
                      <div className="vdp-profile-avatar-presets">
                        {AVATAR_PRESETS.map((preset) => (
                          <button
                            key={preset.id}
                            type="button"
                            className={`vdp-profile-avatar-dot${
                              photoUrlInput === preset.url ? ' active' : ''
                            }`}
                            style={{ background: preset.color }}
                            onClick={() => setPhotoUrlInput(preset.url)}
                            title={pick(preset.label, preset.labelEn, preset.labelPl, preset.labelUk)}
                          />
                        ))}
                      </div>
                      <div className="vdp-profile-avatar-actions">
                        <input
                          ref={photoFileInputRef}
                          type="file"
                          accept="image/*"
                          hidden
                          onChange={(e) =>
                            handleImageFileSelect(e, 512, setPhotoUrlInput)
                          }
                        />
                        <button
                          type="button"
                          className="vdp-profile-dark-btn sm"
                          onClick={() => photoFileInputRef.current?.click()}
                        >
                          {tr('Загрузить фото', 'Upload photo')}
                        </button>
                        <button
                          type="button"
                          className="vdp-profile-dark-btn sm"
                          onClick={() => setShowPhotoUrlField((v) => !v)}
                        >
                          URL
                        </button>
                      </div>
                      {showPhotoUrlField && (
                        <input
                          type="url"
                          className="vdp-profile-input"
                          value={
                            photoUrlInput.startsWith('data:image/') ||
                            photoUrlInput.startsWith('vdp-media://')
                              ? ''
                              : photoUrlInput
                          }
                          onChange={(e) => setPhotoUrlInput(e.target.value)}
                          placeholder="https://example.com/avatar.jpg"
                        />
                      )}
                      {photoUrlInput.trim() !==
                        (loadedProfile?.photoURL || user.photoURL || '').trim() && (
                        <div className="vdp-profile-unsaved-note" style={{ marginTop: 4 }}>
                          {tr(
                            'Новое изображение выбрано — нажмите «Сохранить профиль» справа.',
                            'New image selected — click "Save profile" on the right.'
                          )}
                        </div>
                      )}
                    </div>

                    <div className="vdp-auth-field">
                      <label className="vdp-auth-label">{tr('Баннер', 'Banner')}</label>
                      <div className="vdp-profile-banner-presets">
                        {BANNER_PRESETS.map((b) => (
                          <button
                            key={b.id}
                            type="button"
                            className={`vdp-profile-banner-preset${
                              bannerUrlInput === b.css ? ' active' : ''
                            }`}
                            style={{ background: b.css }}
                            onClick={() => setBannerUrlInput(b.css)}
                            title={pick(b.label, b.labelEn, b.labelPl, b.labelUk)}
                          />
                        ))}
                      </div>
                      <div className="vdp-profile-avatar-actions">
                        <input
                          ref={bannerFileInputRef}
                          type="file"
                          accept="image/*"
                          hidden
                          onChange={(e) =>
                            handleImageFileSelect(e, 1920, setBannerUrlInput)
                          }
                        />
                        <button
                          type="button"
                          className="vdp-profile-dark-btn sm"
                          onClick={() => bannerFileInputRef.current?.click()}
                        >
                          {tr('Загрузить картинку', 'Upload image')}
                        </button>
                        <button
                          type="button"
                          className="vdp-profile-dark-btn sm"
                          onClick={() => setShowBannerUrlField((v) => !v)}
                        >
                          URL
                        </button>
                      </div>
                      {showBannerUrlField && (
                        <input
                          type="url"
                          className="vdp-profile-input"
                          value={
                            bannerUrlInput.startsWith('linear-gradient') ||
                            bannerUrlInput.startsWith('data:image/') ||
                            bannerUrlInput.startsWith('vdp-media://')
                              ? ''
                              : bannerUrlInput
                          }
                          onChange={(e) => setBannerUrlInput(e.target.value)}
                          placeholder="https://example.com/banner.jpg"
                        />
                      )}
                      <div className="vdp-profile-setting-desc">
                        {tr(
                          'Широкая картинка, лучше от 1600×400.',
                          'Wide image recommended, at least 1600×400.'
                        )}
                      </div>
                    </div>
                  </form>
                </section>

                <section className="vdp-profile-card">
                  <div className="vdp-profile-card-head">
                    <h2 className="vdp-profile-card-title">
                      {tr('Поиск и добавление друзей', 'Find & add friends')}
                    </h2>
                    {onOpenFriends && (
                      <button
                        type="button"
                        className="vdp-profile-dark-btn sm"
                        onClick={onOpenFriends}
                      >
                        <IconUsers size={14} stroke={1.9} />
                        <span>{tr('Мои друзья', 'My friends')}</span>
                      </button>
                    )}
                  </div>
                  <div className="vdp-profile-friends-search-wrap" style={{ marginBottom: 10 }}>
                    <IconSearch size={15} className="vdp-profile-friends-search-icon" />
                    <input
                      type="text"
                      className="vdp-profile-input vdp-profile-friends-search"
                      placeholder={tr(
                        'Поиск по имени, @username или ссылке...',
                        'Search by name, @username or link...'
                      )}
                      value={settingsFriendQuery}
                      onChange={(e) => setSettingsFriendQuery(e.target.value)}
                    />
                  </div>
                  {settingsFriendNotice && (
                    <div
                      className={`vdp-auth-alert ${
                        settingsFriendNotice.type === 'success'
                          ? 'vdp-auth-alert-success'
                          : 'vdp-auth-alert-error'
                      }`}
                      style={{ marginBottom: 10 }}
                    >
                      {settingsFriendNotice.text}
                    </div>
                  )}
                  {settingsFriendLoading ? (
                    <div className="vdp-friend-search-empty">
                      {tr('Поиск пользователей...', 'Searching users...')}
                    </div>
                  ) : settingsFriendResults.length === 0 ? (
                    <div className="vdp-friend-search-empty">
                      {settingsFriendQuery.trim()
                        ? tr('Пользователи не найдены.', 'No users found.')
                        : tr('Список пользователей пока пуст.', 'No users found yet.')}
                    </div>
                  ) : (
                    <div className="vdp-friend-search-list">
                      {settingsFriendResults.map((candidate) => {
                        const isAlreadyFriend = settingsFriendsList.some(
                          (f) => f.uid === candidate.uid
                        );
                        const hasIncoming = settingsIncomingReqs.some(
                          (r) => r.fromUid === candidate.uid
                        );
                        const hasOutgoing = settingsOutgoingReqs.some(
                          (r) => r.toUid === candidate.uid
                        );
                        const candName =
                          candidate.displayName || candidate.username || tr('Пользователь', 'User');
                        const refreshAfterAction = async () => {
                          const [friends, reqs] = await Promise.all([
                            fetchUserFriends(user.uid),
                            fetchFriendRequests(user.uid),
                          ]);
                          setSettingsFriendsList(friends);
                          setSettingsIncomingReqs(reqs.incoming);
                          setSettingsOutgoingReqs(reqs.outgoing);
                        };
                        const candSlug =
                          candidate.username ||
                          (candidate.uid === 'demo-qwerty' ? 'qwerty' : candidate.uid);
                        const candHandle =
                          candidate.username ||
                          (candidate.uid === 'demo-qwerty' ? 'qwerty' : '');
                        return (
                          <div key={candidate.uid} className="vdp-friend-search-row">
                            <a
                              href={`/user/${encodeURIComponent(candSlug)}`}
                              className="vdp-friend-search-user"
                              onClick={(e) => {
                                if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
                                  return;
                                }
                                e.preventDefault();
                                window.history.pushState(
                                  null,
                                  '',
                                  `/user/${encodeURIComponent(candSlug)}`
                                );
                                window.dispatchEvent(new PopStateEvent('popstate'));
                              }}
                            >
                              <FriendAvatar
                                photoURL={candidate.photoURL}
                                name={candName}
                                className="vdp-profile-friend-avatar"
                              />
                              <div className="vdp-friend-search-meta">
                                <div className="vdp-friend-search-name">{candName}</div>
                                {candHandle && (
                                  <div className="vdp-friend-search-sub">@{candHandle}</div>
                                )}
                              </div>
                            </a>
                            <div className="vdp-friend-search-actions">
                              {isAlreadyFriend ? (
                                <span className="vdp-friend-status-pill is-friend">
                                  <IconUserCheck size={13} stroke={2.1} />
                                  <span>{tr('В друзьях', 'Friends')}</span>
                                </span>
                              ) : hasIncoming ? (
                                <button
                                  type="button"
                                  className="vdp-profile-gold-btn sm"
                                  disabled={settingsFriendActionBusy}
                                  onClick={async () => {
                                    setSettingsFriendActionBusy(true);
                                    setSettingsFriendNotice(null);
                                    try {
                                      await acceptFriendRequest(candidate.uid, user.uid);
                                      await refreshAfterAction();
                                    } finally {
                                      setSettingsFriendActionBusy(false);
                                    }
                                  }}
                                >
                                  {tr('Принять', 'Accept')}
                                </button>
                              ) : hasOutgoing ? (
                                <button
                                  type="button"
                                  className="vdp-profile-dark-btn sm"
                                  disabled={settingsFriendActionBusy}
                                  onClick={async () => {
                                    setSettingsFriendActionBusy(true);
                                    try {
                                      await deleteFriendRequest(user.uid, candidate.uid);
                                      await refreshAfterAction();
                                    } finally {
                                      setSettingsFriendActionBusy(false);
                                    }
                                  }}
                                >
                                  {tr('Отменить', 'Cancel')}
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  className="vdp-profile-gold-btn sm"
                                  disabled={settingsFriendActionBusy}
                                  onClick={async () => {
                                    setSettingsFriendActionBusy(true);
                                    setSettingsFriendNotice(null);
                                    try {
                                      await sendFriendRequest(user.uid, candidate.uid);
                                      setSettingsFriendNotice({
                                        type: 'success',
                                        text: tr(
                                          `Заявка отправлена пользователю ${candName}.`,
                                          `Friend request sent to ${candName}.`
                                        ),
                                      });
                                      await refreshAfterAction();
                                    } catch (err) {
                                      setSettingsFriendNotice({
                                        type: 'error',
                                        text:
                                          err instanceof Error
                                            ? err.message
                                            : tr(
                                                'Не удалось отправить заявку.',
                                                'Failed to send request.'
                                              ),
                                      });
                                    } finally {
                                      setSettingsFriendActionBusy(false);
                                    }
                                  }}
                                >
                                  <IconUserPlus size={14} stroke={2.1} />
                                  <span>{tr('Добавить', 'Add')}</span>
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>

                <section className="vdp-profile-card">
                  <h2 className="vdp-profile-card-title">{tr('Приватность', 'Privacy')}</h2>
                  <div className="vdp-profile-settings-list">
                    {(
                      [
                        ['showHistory', tr('Показывать историю просмотров', 'Show watch history')],
                        ['showRatings', tr('Показывать оценки', 'Show ratings')],
                        ['showFriends', tr('Показывать список друзей', 'Show friends list')],
                      ] as const
                    ).map(([key, label]) => (
                      <div key={key} className="vdp-profile-setting-row">
                        <div className="vdp-profile-setting-title">{label}</div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={privacyInput[key]}
                          className={`vdp-profile-switch${privacyInput[key] ? ' active' : ''}`}
                          onClick={() =>
                            setPrivacyInput((prev) => ({ ...prev, [key]: !prev[key] }))
                          }
                        >
                          <span className="vdp-profile-switch-thumb" />
                        </button>
                      </div>
                    ))}
                  </div>
                </section>
              </div>

              {/* Right Column: Live Preview + Save */}
              <div className="vdp-profile-col-stack">
                <div className="vdp-profile-preview-card">
                  <div className="vdp-profile-preview-banner" style={bannerStyle} />
                  <div className="vdp-profile-preview-body">
                    <div className="vdp-profile-preview-avatar">
                      {resolvedAvatarUrl && !avatarLoadError ? (
                        <img
                          src={resolvedAvatarUrl}
                          alt={previewDisplayName}
                          referrerPolicy="no-referrer"
                          onError={() => setAvatarLoadError(true)}
                        />
                      ) : (
                        <IconUser size={26} stroke={1.65} />
                      )}
                    </div>
                    <div className="vdp-profile-preview-name">{previewDisplayName}</div>
                    <div className="vdp-profile-preview-sub">
                      @{previewSlug} · {tr('так вас видят другие', 'how others see you')}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  className="vdp-profile-gold-btn full"
                  disabled={profileSaving}
                  onClick={() => void handleSaveProfile()}
                >
                  {profileSaving
                    ? profileUploadProgress !== null
                      ? tr(
                          `Загрузка медиа (${profileUploadProgress}%)...`,
                          `Uploading media (${profileUploadProgress}%)...`
                        )
                      : tr('Сохранение...', 'Saving...')
                    : tr('Сохранить профиль', 'Save profile')}
                </button>

                <button
                  type="button"
                  className="vdp-profile-dark-btn full"
                  onClick={onOpenOwnProfile}
                >
                  <IconExternalLink size={15} stroke={1.85} />
                  <span>{tr('Открыть профиль', 'Open profile')}</span>
                </button>

                {hasUnsavedChanges && (
                  <div className="vdp-profile-unsaved-note">
                    {tr('Есть несохранённые изменения', 'You have unsaved changes')}
                  </div>
                )}

                {profileMessage && (
                  <div
                    className={`vdp-auth-alert ${
                      profileMessage.type === 'success'
                        ? 'vdp-auth-alert-success'
                        : 'vdp-auth-alert-error'
                    }`}
                  >
                    {profileMessage.text}
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      )}

      {/* TAB 3: Account (Аккаунт) */}
      {activeTab === 'account' && (
        <div className="vdp-settings-stack">
          {!user ? (
            <section className="vdp-profile-card vdp-settings-auth-prompt">
              <h2 className="vdp-profile-card-title">{tr('Аккаунт', 'Account')}</h2>
              <p className="vdp-settings-modal-hint" style={{ margin: '0 0 18px' }}>
                {tr(
                  'Войдите или создайте аккаунт для синхронизации истории, списков, оценок и друзей между устройствами.',
                  'Sign in or create an account to sync your history, lists, ratings, and friends across devices.'
                )}
              </p>
              <div className="vdp-profile-account-actions">
                <button
                  type="button"
                  className="vdp-profile-gold-btn"
                  onClick={() => onOpenAuthPage('login')}
                >
                  {tr('Войти', 'Sign in')}
                </button>
                <button
                  type="button"
                  className="vdp-profile-dark-btn"
                  onClick={() => onOpenAuthPage('register')}
                >
                  {tr('Создать аккаунт', 'Create account')}
                </button>
              </div>
            </section>
          ) : (
            <>
              <section className="vdp-profile-card">
                <h2 className="vdp-profile-card-title">
                  {tr('Текущий аккаунт', 'Current account')}
                </h2>
                <div className="vdp-settings-account-summary">
                  <div className="vdp-settings-account-info">
                    <div className="vdp-settings-account-name">
                      {loadedProfile?.displayName || user.displayName || tr('Пользователь', 'User')}
                    </div>
                    {user.email && <div className="vdp-settings-account-email">{user.email}</div>}
                  </div>
                  <div className="vdp-profile-account-actions">
                    <button
                      type="button"
                      className="vdp-profile-dark-btn"
                      onClick={onOpenOwnProfile}
                    >
                      <IconExternalLink size={15} stroke={1.85} />
                      <span>{tr('Перейти в профиль', 'Go to profile')}</span>
                    </button>
                    {onSignOut && (
                      <button
                        type="button"
                        className="vdp-profile-dark-btn"
                        onClick={() => void onSignOut()}
                      >
                        <IconLogout size={15} stroke={1.85} />
                        <span>{tr('Выйти', 'Sign out')}</span>
                      </button>
                    )}
                  </div>
                </div>
              </section>

              <section className="vdp-profile-card">
                <h2 className="vdp-profile-card-title">
                  {tr('Безопасность и данные', 'Security & data')}
                </h2>
                <div className="vdp-profile-account-actions">
                  {hasPasswordProvider && user.email && (
                    <button
                      type="button"
                      className="vdp-profile-dark-btn"
                      disabled={resetSending}
                      onClick={() => void handleSendPasswordReset()}
                    >
                      {resetSending
                        ? tr('Отправка...', 'Sending...')
                        : tr('Сменить пароль', 'Change password')}
                    </button>
                  )}
                  <button
                    type="button"
                    className="vdp-profile-dark-btn"
                    onClick={handleExportData}
                  >
                    {tr('Экспорт данных (JSON)', 'Export data (JSON)')}
                  </button>
                </div>
              </section>

              <section className="vdp-profile-card">
                <h2 className="vdp-profile-card-title">
                  {tr('Удаление аккаунта', 'Delete account')}
                </h2>
                <p className="vdp-settings-modal-hint" style={{ margin: '0 0 14px' }}>
                  {tr(
                    'Удаление аккаунта необратимо. Ваши локальные данные можно предварительно сохранить через экспорт.',
                    'Account deletion is permanent. You can back up your local data via export first.'
                  )}
                </p>
                <div className="vdp-profile-account-actions">
                  {!confirmDeleteAccount ? (
                    <button
                      type="button"
                      className="vdp-profile-danger-outline-btn"
                      onClick={() => setConfirmDeleteAccount(true)}
                    >
                      {tr('Удалить аккаунт', 'Delete account')}
                    </button>
                  ) : (
                    <div className="vdp-profile-confirm-row">
                      <button
                        type="button"
                        className="vdp-profile-danger-outline-btn solid"
                        onClick={() => void handleDeleteAccount()}
                      >
                        {tr('Точно удалить', 'Confirm delete')}
                      </button>
                      <button
                        type="button"
                        className="vdp-profile-dark-btn sm"
                        onClick={() => setConfirmDeleteAccount(false)}
                      >
                        {tr('Отмена', 'Cancel')}
                      </button>
                    </div>
                  )}
                </div>
              </section>

              {accountMessage && (
                <div
                  className={`vdp-auth-alert ${
                    accountMessage.type === 'success'
                      ? 'vdp-auth-alert-success'
                      : 'vdp-auth-alert-error'
                  }`}
                >
                  {accountMessage.text}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* TAB 4: Player (Плеер) */}
      {activeTab === 'player' && (
        <div className="vdp-settings-stack">
          <section className="vdp-profile-card">
            <h2 className="vdp-profile-card-title">
              {tr('Предпочтения воспроизведения', 'Playback preferences')}
            </h2>

            <div className="vdp-settings-modal-field">
              <div className="vdp-toggle-row vdp-settings-row-wrap">
                <div>
                  <span className="vdp-settings-modal-label">
                    {tr('Язык озвучки по умолчанию', 'Default audio language')}
                  </span>
                  <p className="vdp-settings-modal-hint" style={{ margin: '4px 0 0' }}>
                    {tr(
                      'Используется при автоматическом выборе дорожки и раздачи',
                      'Used when automatically selecting an audio track and stream'
                    )}
                  </p>
                </div>
                <div
                  className="vdp-td-segmented vdp-settings-segmented-wrap"
                  role="radiogroup"
                  aria-label={tr('Язык озвучки по умолчанию', 'Default audio language')}
                >
                  {AUDIO_LANG_OPTIONS.map((opt) => (
                    <button
                      key={opt.code}
                      type="button"
                      role="radio"
                      aria-checked={defaultAudioLang === opt.code}
                      className={`vdp-td-segmented-btn${
                        defaultAudioLang === opt.code ? ' active' : ''
                      }`}
                      onClick={() => handleSelectAudioLang(opt.code)}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="vdp-settings-modal-field" style={{ marginTop: 14 }}>
              <div className="vdp-toggle-row vdp-settings-row-wrap">
                <div>
                  <span className="vdp-settings-modal-label">
                    {tr('Качество видео по умолчанию', 'Default video quality')}
                  </span>
                  <p className="vdp-settings-modal-hint" style={{ margin: '4px 0 0' }}>
                    {tr(
                      'Приоритетное разрешение при запуске фильма или серии',
                      'Preferred resolution when starting a movie or episode'
                    )}
                  </p>
                </div>
                <div
                  className="vdp-td-segmented"
                  role="radiogroup"
                  aria-label={tr('Качество видео по умолчанию', 'Default video quality')}
                >
                  {VIDEO_QUALITY_OPTIONS.map((q) => (
                    <button
                      key={q}
                      type="button"
                      role="radio"
                      aria-checked={defaultVideoQuality === q}
                      className={`vdp-td-segmented-btn${
                        defaultVideoQuality === q ? ' active' : ''
                      }`}
                      onClick={() => handleSelectVideoQuality(q)}
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </section>

          <section className="vdp-profile-card">
            <h2 className="vdp-profile-card-title">
              {tr('Источник потоков (TorBox)', 'Stream source (TorBox)')}
            </h2>
            <form className="vdp-auth-form" onSubmit={handleSaveTorboxKey}>
              <div className="vdp-auth-field">
                <label className="vdp-auth-label" htmlFor="settings-torbox-key">
                  {tr('TorBox API ключ (необязательно)', 'TorBox API key (optional)')}
                </label>
                <div className="vdp-profile-input-row">
                  <input
                    id="settings-torbox-key"
                    type="password"
                    className="vdp-profile-input"
                    value={torboxKeyInput}
                    onChange={(e) => setTorboxKeyInput(e.target.value)}
                    placeholder={tr('Введите API ключ TorBox...', 'Enter TorBox API key...')}
                    autoComplete="off"
                  />
                  <button type="submit" className="vdp-profile-gold-btn">
                    {torboxSaved ? (
                      <>
                        <IconCheck size={15} stroke={2.2} />
                        <span>{tr('Сохранено', 'Saved')}</span>
                      </>
                    ) : (
                      tr('Сохранить', 'Save')
                    )}
                  </button>
                </div>
                <div className="vdp-profile-setting-desc">
                  {tr(
                    'Хранится только локально в вашем браузере. Оставьте пустым, чтобы использовать стандартный режим.',
                    'Stored locally in your browser only. Leave blank to use the default mode.'
                  )}
                </div>
              </div>
            </form>
          </section>
        </div>
      )}

      {/* TAB 5: Beta (Бета — только для бета-тестеров) */}
      {effectiveTab === 'beta' && isBetaTester && (
        <div className="vdp-settings-stack">
          <section className="vdp-profile-card">
            <h2 className="vdp-profile-card-title">
              {tr('Экспериментальные и архивные функции', 'Beta & legacy features')}
            </h2>

            <div className="vdp-settings-modal-field">
              <div className="vdp-toggle-row">
                <div>
                  <span className="vdp-settings-modal-label">
                    {tr('Старый дизайн', 'Legacy design')}
                  </span>
                  <p className="vdp-settings-modal-hint" style={{ margin: '4px 0 0' }}>
                    {(() => {
                      const prefLabel =
                        preferredSiteDesign === 'liquid-glass'
                          ? 'Liquid Glass'
                          : preferredSiteDesign === 'jutsu'
                          ? 'Jut.su'
                          : tr('Основной', 'Default');
                      return tr(
                        `Текущий — выбранный вами дизайн (${prefLabel}), V1 — старая классическая версия`,
                        `Current — your selected design (${prefLabel}), V1 — legacy classic version`
                      );
                    })()}
                  </p>
                </div>
                <div
                  className="vdp-td-segmented"
                  role="radiogroup"
                  aria-label={tr('Старый дизайн', 'Legacy design')}
                >
                  <button
                    type="button"
                    role="radio"
                    aria-checked={!isLegacyV1}
                    className={`vdp-td-segmented-btn${!isLegacyV1 ? ' active' : ''}`}
                    onClick={() => setLegacyV1Enabled(false)}
                  >
                    {tr('Текущий', 'Current')}
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={isLegacyV1}
                    className={`vdp-td-segmented-btn${isLegacyV1 ? ' active' : ''}`}
                    onClick={() => setLegacyV1Enabled(true)}
                  >
                    V1
                  </button>
                </div>
              </div>
            </div>
          </section>
        </div>
      )}
    </section>
  );
};
