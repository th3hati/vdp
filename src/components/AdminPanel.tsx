import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  IconActivity,
  IconAlertTriangle,
  IconArrowLeft,
  IconBan,
  IconBug,
  IconCheck,
  IconDatabase,
  IconHistory,
  IconPlayerStop,
  IconRefresh,
  IconSearch,
  IconServer,
  IconSettings,
  IconShieldCheck,
  IconTag,
  IconTrash,
  IconUserOff,
  IconUsers,
} from '@tabler/icons-react';
import {
  type AdminUserProfileItem,
  type AuditLogItem,
  type BugReportCounts,
  type BugReportItem,
  type BugReportStatus,
  type ServerErrorLogItem,
  type ServerRuntimeConfig,
  type SystemMetricsResponse,
  type TorboxAdminResponse,
  adminBanUser,
  adminClearProfileField,
  adminReleaseUsername,
  adminUnbanUser,
  clearAdminCache,
  clearAdminErrors,
  createAdminSiteVersion,
  deleteAdminBugReport,
  deleteAdminSiteVersion,
  deleteAdminTorboxTorrents,
  fetchAdminBugAttachmentObjectUrl,
  fetchAdminBugReports,
  fetchAdminErrors,
  fetchAdminRuntimeConfig,
  fetchAdminSiteVersions,
  fetchAdminSystem,
  fetchAdminTorbox,
  fetchAdminUsersList,
  fetchBannedUsersMap,
  fetchFirestoreAuditLogs,
  fetchServerAuditLogs,
  killAdminStream,
  saveUnifiedAppConfig,
  updateAdminBugReport,
  updateAdminSiteVersion,
} from '../utils/adminApi';
import {
  type SiteVersionChange,
  type SiteVersionChangeType,
  type SiteVersionEntry,
  suggestNextVersionTag,
} from '../utils/versionsApi';
import {
  type BanRecord,
  type GlobalAppConfig,
  type PinnedCatalogItem,
  getAdminPrivacyBypass,
  setAdminPrivacyBypass,
} from '../utils/appConfig';
import { resolveProfileMediaUrl } from '../utils/profileSync';

type AdminTab = 'infra' | 'reports' | 'versions' | 'users' | 'config' | 'audit';

interface AdminPanelProps {
  user: User;
  globalConfig: GlobalAppConfig;
  embedded?: boolean;
  onBack: () => void;
  onOpenProfile?: (uid: string) => void;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val.toFixed(val >= 10 || idx === 0 ? 0 : 1)} ${units[idx]}`;
}

function formatDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0s';
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

function formatDateTime(ts: number | string | null | undefined): string {
  if (!ts) return '—';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export const AdminPanel: React.FC<AdminPanelProps> = ({
  user,
  globalConfig,
  embedded = false,
  onBack,
  onOpenProfile,
}) => {
  const [activeTab, setActiveTab] = useState<AdminTab>('infra');
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const showToast = useCallback((type: 'ok' | 'err', text: string) => {
    setToast({ type, text });
    setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 3500);
  }, []);

  // ─── Tab 1: Infra, Streams, Cache, TorBox ───
  const [systemData, setSystemData] = useState<SystemMetricsResponse | null>(null);
  const [torboxData, setTorboxData] = useState<TorboxAdminResponse | null>(null);
  const [torboxError, setTorboxError] = useState<string | null>(null);
  const [infraLoading, setInfraLoading] = useState(false);

  const loadInfra = useCallback(async () => {
    setInfraLoading(true);
    setTorboxError(null);
    try {
      const [sys, tb] = await Promise.all([
        fetchAdminSystem(user),
        fetchAdminTorbox(user).catch((tbErr: any) => {
          setTorboxError(tbErr?.message || 'Ошибка соединения с TorBox');
          return null;
        }),
      ]);
      setSystemData(sys);
      setTorboxData(tb);
    } catch (err: any) {
      showToast('err', err?.message || 'Ошибка загрузки метрик сервера');
    } finally {
      setInfraLoading(false);
    }
  }, [user, showToast]);

  // ─── Tab 2: Bug Reports & Server Errors ───
  const [bugStatusFilter, setBugStatusFilter] = useState<string>('all');
  const [bugReports, setBugReports] = useState<BugReportItem[]>([]);
  const [bugCounts, setBugCounts] = useState<BugReportCounts | null>(null);
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [bugAttachmentUrls, setBugAttachmentUrls] = useState<Record<string, string>>({});
  const [bugAttachmentPreview, setBugAttachmentPreview] = useState<string | null>(null);
  const [errorSourceFilter, setErrorSourceFilter] = useState<string>('');
  const [serverErrors, setServerErrors] = useState<ServerErrorLogItem[]>([]);
  const [reportsLoading, setReportsLoading] = useState(false);

  const loadReportsAndErrors = useCallback(async () => {
    setReportsLoading(true);
    try {
      const [brRes, errRes] = await Promise.all([
        fetchAdminBugReports(user, bugStatusFilter),
        fetchAdminErrors(user, errorSourceFilter),
      ]);
      setBugReports(brRes.reports);
      if (brRes.counts) setBugCounts(brRes.counts);
      setNoteDrafts((prev) => {
        const next = { ...prev };
        for (const r of brRes.reports) {
          if (next[r.id] === undefined) next[r.id] = r.adminNote || '';
        }
        return next;
      });
      setServerErrors(errRes.errors);
    } catch (err: any) {
      showToast('err', err?.message || 'Ошибка загрузки репортов и логов');
    } finally {
      setReportsLoading(false);
    }
  }, [user, bugStatusFilter, errorSourceFilter, showToast]);

  // ─── Tab 3: Users & Moderation ───
  const [userSearch, setUserSearch] = useState('');
  const [usersList, setUsersList] = useState<AdminUserProfileItem[]>([]);
  const [bannedMap, setBannedMap] = useState<Record<string, BanRecord>>({});
  const [usersLoading, setUsersLoading] = useState(false);
  const [banReasonDraft, setBanReasonDraft] = useState<Record<string, string>>({});
  const [privacyBypass, setPrivacyBypass] = useState(() => getAdminPrivacyBypass());
  const [resolvedMediaMap, setResolvedMediaMap] = useState<
    Record<string, { avatar?: string; banner?: string }>
  >({});
  const [brokenAvatarUids, setBrokenAvatarUids] = useState<Record<string, boolean>>({});
  const [mediaPreview, setMediaPreview] = useState<{
    uid: string;
    displayName: string;
    slot: 'avatar' | 'banner';
    url: string;
  } | null>(null);

  const loadUsers = useCallback(async () => {
    setUsersLoading(true);
    try {
      const [list, bans] = await Promise.all([
        fetchAdminUsersList(userSearch),
        fetchBannedUsersMap(),
      ]);
      setUsersList(list);
      setBannedMap(bans);
      // Resolve avatars and banners (including chunked Firestore media), only keeping safe non-gradient image URLs
      void Promise.all(
        list.map(async (u) => {
          const [avatar, banner] = await Promise.all([
            u.photoURL ? resolveProfileMediaUrl(u.uid, u.photoURL).catch(() => '') : Promise.resolve(''),
            u.bannerURL && !u.bannerURL.trim().startsWith('linear-gradient') && !u.bannerURL.trim().startsWith('radial-gradient')
              ? resolveProfileMediaUrl(u.uid, u.bannerURL).catch(() => '')
              : Promise.resolve(''),
          ]);
          return [u.uid, { avatar: avatar || undefined, banner: banner || undefined }] as const;
        })
      ).then((entries) => {
        setResolvedMediaMap(Object.fromEntries(entries));
      });
    } catch (err: any) {
      showToast('err', err?.message || 'Ошибка загрузки пользователей');
    } finally {
      setUsersLoading(false);
    }
  }, [userSearch, showToast]);

  // ─── Tab 4: Config & Feature Flags ───
  const [runtimeCfg, setRuntimeCfg] = useState<ServerRuntimeConfig | null>(null);
  const [cfgDraft, setCfgDraft] = useState({
    maintenanceMode: globalConfig.maintenanceMode,
    maintenanceBanner: globalConfig.maintenanceBanner,
    maxTranscodeStreams: 2,
    directRedirect: false,
    disableIntroDb: globalConfig.disableIntroDb,
    disableAnimeSkip: globalConfig.disableAnimeSkip,
    blockedInfoHashes: globalConfig.blockedInfoHashes,
    hiddenTmdbIds: globalConfig.hiddenTmdbIds,
    pinnedCatalogItems: globalConfig.pinnedCatalogItems,
  });
  const [newHashInput, setNewHashInput] = useState('');
  const [newHiddenIdInput, setNewHiddenIdInput] = useState('');
  const [newPinned, setNewPinned] = useState<{ id: string; media_type: 'movie' | 'tv'; title: string }>({
    id: '',
    media_type: 'movie',
    title: '',
  });
  const [cfgSaving, setCfgSaving] = useState(false);

  const loadConfig = useCallback(async () => {
    try {
      const res = await fetchAdminRuntimeConfig(user);
      setRuntimeCfg(res.config);
      setCfgDraft({
        maintenanceMode: globalConfig.maintenanceMode || res.config.maintenanceMode,
        maintenanceBanner: globalConfig.maintenanceBanner || res.config.maintenanceBanner,
        maxTranscodeStreams: res.config.maxTranscodeStreams,
        directRedirect: res.config.directRedirect,
        disableIntroDb: globalConfig.disableIntroDb || res.config.disableIntroDb,
        disableAnimeSkip: globalConfig.disableAnimeSkip || res.config.disableAnimeSkip,
        blockedInfoHashes: Array.from(
          new Set([...(globalConfig.blockedInfoHashes || []), ...(res.config.blockedInfoHashes || [])])
        ),
        hiddenTmdbIds: globalConfig.hiddenTmdbIds || [],
        pinnedCatalogItems: globalConfig.pinnedCatalogItems || [],
      });
    } catch (err: any) {
      showToast('err', err?.message || 'Ошибка загрузки конфигурации');
    }
  }, [user, globalConfig, showToast]);

  // ─── Tab 5: Audit Logs ───
  const [auditSource, setAuditSource] = useState<'server' | 'firestore'>('server');
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);

  const loadAudit = useCallback(async () => {
    setAuditLoading(true);
    try {
      if (auditSource === 'server') {
        const res = await fetchServerAuditLogs(user);
        setAuditLogs(res.logs);
      } else {
        const logs = await fetchFirestoreAuditLogs();
        setAuditLogs(logs);
      }
    } catch (err: any) {
      showToast('err', err?.message || 'Ошибка загрузки аудит-лога');
    } finally {
      setAuditLoading(false);
    }
  }, [user, auditSource, showToast]);

  // ─── Tab: Site Versions ───
  const todayIso = () => new Date().toISOString().slice(0, 10);
  const [siteVersions, setSiteVersions] = useState<SiteVersionEntry[]>([]);
  const [versionsLoading, setVersionsLoading] = useState(false);
  const [versionSaving, setVersionSaving] = useState(false);
  const [editingVersionId, setEditingVersionId] = useState<string | null>(null);
  const [verNumber, setVerNumber] = useState('');
  const [verTitle, setVerTitle] = useState('');
  const [verSummary, setVerSummary] = useState('');
  const [verDate, setVerDate] = useState(() => todayIso());
  const [verIsCurrent, setVerIsCurrent] = useState(true);
  const [verChanges, setVerChanges] = useState<SiteVersionChange[]>([
    { type: 'added', text: '' },
  ]);

  const resetVersionForm = useCallback((latestList?: SiteVersionEntry[]) => {
    const list = latestList || [];
    const cur = list.find((v) => v.isCurrent) || list[0] || null;
    setEditingVersionId(null);
    setVerNumber(cur ? suggestNextVersionTag(cur.version) : '');
    setVerTitle('');
    setVerSummary('');
    setVerDate(todayIso());
    setVerIsCurrent(true);
    setVerChanges([{ type: 'added', text: '' }]);
  }, []);

  const loadVersions = useCallback(async () => {
    setVersionsLoading(true);
    try {
      const res = await fetchAdminSiteVersions(user);
      setSiteVersions(res.versions);
      setVerNumber((prev) => {
        if (prev.trim() || editingVersionId) return prev;
        return res.currentVersion ? suggestNextVersionTag(res.currentVersion.version) : '';
      });
    } catch (err: any) {
      showToast('err', err?.message || 'Ошибка загрузки версий сайта');
    } finally {
      setVersionsLoading(false);
    }
  }, [user, editingVersionId, showToast]);

  const handleSubmitVersion = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedVer = verNumber.trim();
    if (!trimmedVer) {
      showToast('err', 'Укажите номер версии (например, v1.0.0)');
      return;
    }
    const cleanChanges = verChanges
      .map((c) => ({ type: c.type, text: c.text.trim() }))
      .filter((c) => c.text.length > 0);

    setVersionSaving(true);
    try {
      if (editingVersionId) {
        const res = await updateAdminSiteVersion(user, editingVersionId, {
          version: trimmedVer,
          title: verTitle.trim(),
          summary: verSummary.trim(),
          releaseDate: verDate,
          changes: cleanChanges,
          isCurrent: verIsCurrent,
        });
        setSiteVersions(res.versions);
        resetVersionForm(res.versions);
        showToast('ok', `Версия ${trimmedVer} обновлена`);
      } else {
        const res = await createAdminSiteVersion(user, {
          version: trimmedVer,
          title: verTitle.trim(),
          summary: verSummary.trim(),
          releaseDate: verDate,
          changes: cleanChanges,
          isCurrent: verIsCurrent,
        });
        setSiteVersions(res.versions);
        resetVersionForm(res.versions);
        showToast('ok', `Версия ${trimmedVer} опубликована`);
      }
    } catch (err: any) {
      showToast('err', err?.message || 'Ошибка сохранения версии');
    } finally {
      setVersionSaving(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'infra') void loadInfra();
    if (activeTab === 'reports') void loadReportsAndErrors();
    if (activeTab === 'versions') void loadVersions();
    if (activeTab === 'users') void loadUsers();
    if (activeTab === 'config') void loadConfig();
    if (activeTab === 'audit') void loadAudit();
  }, [activeTab, loadInfra, loadReportsAndErrors, loadVersions, loadUsers, loadConfig, loadAudit]);

  const userStats = useMemo(() => {
    const now = Date.now();
    const dayAgo = now - 86400 * 1000;
    const weekAgo = now - 7 * 86400 * 1000;
    let active24h = 0;
    let active7d = 0;
    for (const u of usersList) {
      if (u.updatedAt >= dayAgo) active24h += 1;
      if (u.updatedAt >= weekAgo) active7d += 1;
    }
    return {
      loaded: usersList.length,
      active24h,
      active7d,
      banned: Object.keys(bannedMap).length,
    };
  }, [usersList, bannedMap]);

  const handleSaveConfig = async () => {
    setCfgSaving(true);
    try {
      const result = await saveUnifiedAppConfig(
        user,
        {
          maintenanceMode: cfgDraft.maintenanceMode,
          maintenanceBanner: cfgDraft.maintenanceBanner,
          maxTranscodeStreams: cfgDraft.maxTranscodeStreams,
          directRedirect: cfgDraft.directRedirect,
          disableIntroDb: cfgDraft.disableIntroDb,
          disableAnimeSkip: cfgDraft.disableAnimeSkip,
          blockedInfoHashes: cfgDraft.blockedInfoHashes,
        },
        {
          maintenanceMode: cfgDraft.maintenanceMode,
          maintenanceBanner: cfgDraft.maintenanceBanner,
          disableIntroDb: cfgDraft.disableIntroDb,
          disableAnimeSkip: cfgDraft.disableAnimeSkip,
          blockedInfoHashes: cfgDraft.blockedInfoHashes,
          hiddenTmdbIds: cfgDraft.hiddenTmdbIds,
          pinnedCatalogItems: cfgDraft.pinnedCatalogItems,
          updatedAt: Date.now(),
        }
      );
      setRuntimeCfg(result.serverConfig);
      showToast(
        'ok',
        result.firestoreSaved
          ? 'Настройки сохранены на сервере и в Firestore'
          : 'Сохранено на сервере (Firestore требует custom claim admin: true)'
      );
    } catch (err: any) {
      showToast('err', err?.message || 'Ошибка сохранения настроек');
    } finally {
      setCfgSaving(false);
    }
  };

  return (
    <div className={`vdp-admin-page${embedded ? ' embedded' : ''}`}>
      {!embedded && (
        <header className="vdp-admin-header">
          <div className="vdp-admin-header-left">
            <button type="button" className="vdp-admin-back-btn" onClick={onBack}>
              <IconArrowLeft size={17} />
              <span>Назад</span>
            </button>
            <div className="vdp-admin-title-wrap">
              <IconShieldCheck size={20} className="vdp-admin-title-icon" />
              <h1 className="vdp-admin-title">Админ-панель VDP</h1>
            </div>
          </div>
          <div className="vdp-admin-header-right">
            <span className="vdp-admin-actor">{user.email || user.uid}</span>
          </div>
        </header>
      )}

      {toast && (
        <div className={`vdp-admin-toast ${toast.type === 'err' ? 'error' : 'ok'}`}>
          {toast.text}
        </div>
      )}

      <nav className="vdp-admin-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'infra'}
          className={`vdp-admin-tab ${activeTab === 'infra' ? 'active' : ''}`}
          onClick={() => setActiveTab('infra')}
        >
          <IconServer size={16} />
          <span>Инфраструктура</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'reports'}
          className={`vdp-admin-tab ${activeTab === 'reports' ? 'active' : ''}`}
          onClick={() => setActiveTab('reports')}
        >
          <IconBug size={16} />
          <span>Баги и логи</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'versions'}
          className={`vdp-admin-tab ${activeTab === 'versions' ? 'active' : ''}`}
          onClick={() => setActiveTab('versions')}
        >
          <IconTag size={16} />
          <span>Версии</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'users'}
          className={`vdp-admin-tab ${activeTab === 'users' ? 'active' : ''}`}
          onClick={() => setActiveTab('users')}
        >
          <IconUsers size={16} />
          <span>Пользователи</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'config'}
          className={`vdp-admin-tab ${activeTab === 'config' ? 'active' : ''}`}
          onClick={() => setActiveTab('config')}
        >
          <IconSettings size={16} />
          <span>Настройки</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'audit'}
          className={`vdp-admin-tab ${activeTab === 'audit' ? 'active' : ''}`}
          onClick={() => setActiveTab('audit')}
        >
          <IconHistory size={16} />
          <span>Аудит</span>
        </button>
      </nav>

      <main className="vdp-admin-content">
        {/* ─── TAB 1: INFRASTRUCTURE ─── */}
        {activeTab === 'infra' && (
          <div className="vdp-admin-section-stack">
            <div className="vdp-admin-toolbar">
              <h2 className="vdp-admin-section-title">Состояние VPS и стриминга</h2>
              <button
                type="button"
                className="vdp-admin-btn"
                onClick={() => void loadInfra()}
                disabled={infraLoading}
              >
                <IconRefresh size={15} />
                <span>{infraLoading ? 'Обновление...' : 'Обновить'}</span>
              </button>
            </div>

            {systemData && (
              <>
                <div className="vdp-admin-cards-grid">
                  <div className="vdp-admin-card">
                    <div className="vdp-admin-card-label">CPU & Load Avg</div>
                    <div className="vdp-admin-card-value">
                      {systemData.system.loadAvg.map((v) => v.toFixed(2)).join(' / ')}
                    </div>
                    <div className="vdp-admin-card-sub">
                      Ядер: {systemData.system.cpuCount} · {systemData.system.platform} ({systemData.system.arch})
                    </div>
                  </div>

                  <div className="vdp-admin-card">
                    <div className="vdp-admin-card-label">RAM / Swap</div>
                    <div className="vdp-admin-card-value">
                      {formatBytes(systemData.system.memory.usedBytes)} /{' '}
                      {formatBytes(systemData.system.memory.totalBytes)}
                    </div>
                    <div className="vdp-admin-card-sub">
                      Swap: {formatBytes(systemData.system.memory.swapUsedBytes)} /{' '}
                      {formatBytes(systemData.system.memory.swapTotalBytes)}
                    </div>
                  </div>

                  <div className="vdp-admin-card">
                    <div className="vdp-admin-card-label">Диск</div>
                    <div className="vdp-admin-card-value">
                      {systemData.system.disk
                        ? `${formatBytes(systemData.system.disk.usedBytes)} / ${formatBytes(systemData.system.disk.totalBytes)}`
                        : '—'}
                    </div>
                    <div className="vdp-admin-card-sub">
                      Свободно:{' '}
                      {systemData.system.disk ? formatBytes(systemData.system.disk.freeBytes) : '—'}
                    </div>
                  </div>

                  <div className="vdp-admin-card">
                    <div className="vdp-admin-card-label">vdp-api Uptime</div>
                    <div className="vdp-admin-card-value">
                      {formatDuration(systemData.system.uptimeSec)}
                    </div>
                    <div className="vdp-admin-card-sub">
                      Node {systemData.system.nodeVersion} · RSS {formatBytes(systemData.system.processMemory.rss)}
                    </div>
                  </div>
                </div>

                {/* Active Streams & FFmpeg */}
                <div className="vdp-admin-panel-box">
                  <div className="vdp-admin-box-head">
                    <h3>
                      <IconActivity size={16} /> Активные стримы и FFmpeg ({systemData.streams.length})
                    </h3>
                  </div>
                  {systemData.streams.length === 0 ? (
                    <div className="vdp-admin-empty">Активных FFmpeg/стрим сессий сейчас нет.</div>
                  ) : (
                    <div className="vdp-admin-table-wrap">
                      <table className="vdp-admin-table">
                        <thead>
                          <tr>
                            <th>Режим</th>
                            <th>Файл</th>
                            <th>PID</th>
                            <th>Длительность</th>
                            <th>IP</th>
                            <th>Действие</th>
                          </tr>
                        </thead>
                        <tbody>
                          {systemData.streams.map((s) => (
                            <tr key={s.id}>
                              <td>
                                <span className={`vdp-admin-badge mode-${s.type}`}>{s.type}</span>
                              </td>
                              <td className="vdp-admin-mono">{s.fileName || s.infoHash || s.id}</td>
                              <td className="vdp-admin-mono">{s.pid ?? '—'}</td>
                              <td>{formatDuration(s.durationSec)}</td>
                              <td className="vdp-admin-mono">{s.clientIp || '—'}</td>
                              <td>
                                <button
                                  type="button"
                                  className="vdp-admin-btn danger sm"
                                  onClick={async () => {
                                    await killAdminStream(user, s.id);
                                    showToast('ok', `Стрим ${s.id} остановлен`);
                                    void loadInfra();
                                  }}
                                >
                                  <IconPlayerStop size={14} />
                                  <span>Убить</span>
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                {/* Cache Management */}
                <div className="vdp-admin-panel-box">
                  <div className="vdp-admin-box-head">
                    <h3>
                      <IconDatabase size={16} /> Кэш сервера
                    </h3>
                    <button
                      type="button"
                      className="vdp-admin-btn danger sm"
                      onClick={async () => {
                        await clearAdminCache(user, 'all');
                        showToast('ok', 'Весь кэш очищен');
                        void loadInfra();
                      }}
                    >
                      <IconTrash size={14} />
                      <span>Очистить всё</span>
                    </button>
                  </div>
                  <div className="vdp-admin-cache-grid">
                    <div className="vdp-admin-cache-row">
                      <div>
                        <strong>Постеры (/api/img)</strong>
                        <div className="vdp-admin-muted">
                          {systemData.cache.images.files} файлов ·{' '}
                          {formatBytes(systemData.cache.images.totalBytes)}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="vdp-admin-btn sm"
                        onClick={async () => {
                          await clearAdminCache(user, 'images');
                          showToast('ok', 'Кэш изображений очищен');
                          void loadInfra();
                        }}
                      >
                        Очистить
                      </button>
                    </div>
                    <div className="vdp-admin-cache-row">
                      <div>
                        <strong>IntroDB (память)</strong>
                        <div className="vdp-admin-muted">
                          {systemData.cache.introdb.entries} / {systemData.cache.introdb.maxEntries} записей
                        </div>
                      </div>
                      <button
                        type="button"
                        className="vdp-admin-btn sm"
                        onClick={async () => {
                          await clearAdminCache(user, 'introdb');
                          showToast('ok', 'Кэш IntroDB очищен');
                          void loadInfra();
                        }}
                      >
                        Очистить
                      </button>
                    </div>
                    {systemData.cache.tmdb && (
                      <div className="vdp-admin-cache-row">
                        <div>
                          <strong>TMDB API (память)</strong>
                          <div className="vdp-admin-muted">
                            {systemData.cache.tmdb.entries} / {systemData.cache.tmdb.maxEntries} записей
                          </div>
                        </div>
                        <button
                          type="button"
                          className="vdp-admin-btn sm"
                          onClick={async () => {
                            await clearAdminCache(user, 'tmdb');
                            showToast('ok', 'Кэш TMDB очищен');
                            void loadInfra();
                          }}
                        >
                          Очистить
                        </button>
                      </div>
                    )}
                    <div className="vdp-admin-cache-row">
                      <div>
                        <strong>MediaProbe (память)</strong>
                        <div className="vdp-admin-muted">{systemData.cache.probe.entries} записей</div>
                      </div>
                      <button
                        type="button"
                        className="vdp-admin-btn sm"
                        onClick={async () => {
                          await clearAdminCache(user, 'probe');
                          showToast('ok', 'Кэш MediaProbe очищен');
                          void loadInfra();
                        }}
                      >
                        Очистить
                      </button>
                    </div>
                  </div>
                </div>
              </>
            )}

            {/* TorBox Management */}
            <div className="vdp-admin-panel-box">
              <div className="vdp-admin-box-head">
                <h3>TorBox ({torboxData?.torrents?.length ?? 0})</h3>
                {torboxData?.torrents && torboxData.torrents.length > 0 && (
                  <button
                    type="button"
                    className="vdp-admin-btn danger sm"
                    onClick={async () => {
                      const ids = torboxData.torrents.map((t) => t.id);
                      if (!ids.length) return;
                      await deleteAdminTorboxTorrents(user, ids);
                      showToast('ok', `Удалено раздач: ${ids.length}`);
                      void loadInfra();
                    }}
                  >
                    <IconTrash size={14} />
                    <span>Удалить все ({torboxData.torrents.length})</span>
                  </button>
                )}
              </div>
              {torboxError ? (
                <div className="vdp-admin-empty">Не удалось загрузить TorBox: {torboxError}</div>
              ) : !torboxData ? (
                <div className="vdp-admin-empty">Загрузка статуса TorBox...</div>
              ) : !torboxData.configured ? (
                <div className="vdp-admin-empty">TORBOX_API_KEY не настроен на сервере.</div>
              ) : (
                <>
                  {torboxData.user && (
                    <div className="vdp-admin-torbox-meta">
                      <span>Аккаунт: {torboxData.user.email || '—'}</span>
                      <span>План: {torboxData.user.plan ?? '—'}</span>
                      <span>
                        Подписка: {torboxData.user.isSubscribed ? 'Активна' : 'Неактивна'}
                      </span>
                      <span>Скачано: {formatBytes(torboxData.user.totalDownloaded)}</span>
                    </div>
                  )}
                  {torboxData.torrents.length === 0 ? (
                    <div className="vdp-admin-empty">Список торрентов TorBox пуст.</div>
                  ) : (
                    <div className="vdp-admin-table-wrap">
                      <table className="vdp-admin-table">
                        <thead>
                          <tr>
                            <th>ID</th>
                            <th>Название</th>
                            <th>Размер</th>
                            <th>Статус</th>
                            <th>Действие</th>
                          </tr>
                        </thead>
                        <tbody>
                          {torboxData.torrents.map((t) => (
                            <tr key={t.id}>
                              <td className="vdp-admin-mono">{t.id}</td>
                              <td className="vdp-admin-truncate" title={t.name}>
                                {t.name}
                              </td>
                              <td>{formatBytes(t.size)}</td>
                              <td>
                                {t.downloadState || (t.cached ? 'cached' : 'active')} (
                                {Math.round((t.progress || 0) * 100)}%)
                              </td>
                              <td>
                                <button
                                  type="button"
                                  className="vdp-admin-btn danger sm"
                                  onClick={async () => {
                                    await deleteAdminTorboxTorrents(user, [t.id]);
                                    showToast('ok', `Раздача #${t.id} удалена`);
                                    void loadInfra();
                                  }}
                                >
                                  <IconTrash size={14} />
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        )}

        {/* ─── TAB 2: BUG REPORTS & ERRORS ─── */}
        {activeTab === 'reports' && (
          <div className="vdp-admin-section-stack">
            <div className="vdp-admin-toolbar">
              <h2 className="vdp-admin-section-title">
                Баг-репорты (
                {bugStatusFilter === 'all' || !bugCounts
                  ? bugReports.length
                  : `${bugReports.length} из ${bugCounts.total}`}
                )
              </h2>
              <div className="vdp-admin-toolbar-actions">
                <select
                  className="vdp-admin-select"
                  value={bugStatusFilter}
                  onChange={(e) => setBugStatusFilter(e.target.value)}
                >
                  <option value="all">
                    Все статусы{bugCounts ? ` (${bugCounts.total})` : ''}
                  </option>
                  <option value="new">
                    Новые{bugCounts ? ` (${bugCounts.new})` : ''}
                  </option>
                  <option value="in_progress">
                    В работе{bugCounts ? ` (${bugCounts.in_progress})` : ''}
                  </option>
                  <option value="resolved">
                    Решены{bugCounts ? ` (${bugCounts.resolved})` : ''}
                  </option>
                  <option value="ignored">
                    Игнор{bugCounts ? ` (${bugCounts.ignored})` : ''}
                  </option>
                </select>
                <button
                  type="button"
                  className="vdp-admin-btn"
                  onClick={() => void loadReportsAndErrors()}
                  disabled={reportsLoading}
                >
                  <IconRefresh size={15} />
                  <span>Обновить</span>
                </button>
              </div>
            </div>

            {bugReports.length === 0 ? (
              <div className="vdp-admin-empty">Баг-репортов с таким фильтром нет.</div>
            ) : (
              <div className="vdp-admin-list">
                {bugReports.map((r) => (
                  <div key={r.id} className="vdp-admin-report-card">
                    <div className="vdp-admin-report-head">
                      <div className="vdp-admin-report-badges">
                        <span className={`vdp-admin-badge status-${r.status}`}>{r.status}</span>
                        <span className="vdp-admin-badge">{r.category || 'other'}</span>
                        {r.telegramSent && <span className="vdp-admin-badge">TG ✓</span>}
                      </div>
                      <span className="vdp-admin-muted">{formatDateTime(r.createdAt)}</span>
                    </div>
                    <p className="vdp-admin-report-msg">{r.message}</p>
                    {Array.isArray(r.attachments) && r.attachments.length > 0 && (
                      <div className="vdp-admin-report-attachments">
                        {r.attachments.map((fileName) => {
                          const objUrl = bugAttachmentUrls[fileName];
                          return (
                            <button
                              key={fileName}
                              type="button"
                              className="vdp-admin-report-att-btn"
                              onClick={async () => {
                                try {
                                  const url =
                                    objUrl || (await fetchAdminBugAttachmentObjectUrl(user, fileName));
                                  if (!objUrl) {
                                    setBugAttachmentUrls((prev) => ({ ...prev, [fileName]: url }));
                                  }
                                  setBugAttachmentPreview(url);
                                } catch {
                                  showToast('err', 'Не удалось загрузить скриншот');
                                }
                              }}
                            >
                              {objUrl ? (
                                <img src={objUrl} alt={fileName} />
                              ) : (
                                <span>Открыть фото ({fileName.split('.').pop()?.toUpperCase()})</span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}
                    <div className="vdp-admin-report-meta">
                      {r.userEmail && <span>Email: {r.userEmail}</span>}
                      {r.contact && <span>Контакт: {r.contact}</span>}
                      {r.pageUrl && <span className="vdp-admin-mono">{r.pageUrl}</span>}
                    </div>
                    <div className="vdp-admin-report-controls">
                      <select
                        className="vdp-admin-select"
                        value={r.status}
                        onChange={async (e) => {
                          const status = e.target.value as BugReportStatus;
                          await updateAdminBugReport(user, r.id, { status });
                          showToast('ok', 'Статус обновлён');
                          void loadReportsAndErrors();
                        }}
                      >
                        <option value="new">new</option>
                        <option value="in_progress">in_progress</option>
                        <option value="resolved">resolved</option>
                        <option value="ignored">ignored</option>
                      </select>
                      <input
                        type="text"
                        className="vdp-admin-input"
                        placeholder="Заметка администратора..."
                        value={noteDrafts[r.id] ?? ''}
                        onChange={(e) =>
                          setNoteDrafts((prev) => ({ ...prev, [r.id]: e.target.value }))
                        }
                      />
                      <button
                        type="button"
                        className="vdp-admin-btn sm"
                        onClick={async () => {
                          await updateAdminBugReport(user, r.id, {
                            adminNote: noteDrafts[r.id] ?? '',
                          });
                          showToast('ok', 'Заметка сохранена');
                          void loadReportsAndErrors();
                        }}
                      >
                        <IconCheck size={14} />
                      </button>
                      <button
                        type="button"
                        className="vdp-admin-btn danger sm"
                        title="Удалить баг-репорт"
                        onClick={async () => {
                          if (!window.confirm('Удалить этот баг-репорт безвозвратно?')) {
                            return;
                          }
                          await deleteAdminBugReport(user, r.id);
                          showToast('ok', 'Репорт удалён');
                          void loadReportsAndErrors();
                        }}
                      >
                        <IconTrash size={14} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="vdp-admin-toolbar" style={{ marginTop: 12 }}>
              <h2 className="vdp-admin-section-title">Ошибки бэкенда ({serverErrors.length})</h2>
              <div className="vdp-admin-toolbar-actions">
                <select
                  className="vdp-admin-select"
                  value={errorSourceFilter}
                  onChange={(e) => setErrorSourceFilter(e.target.value)}
                >
                  <option value="">Все источники</option>
                  <option value="ffmpeg">ffmpeg</option>
                  <option value="torbox">torbox</option>
                  <option value="bugreport">bugreport</option>
                  <option value="admin">admin</option>
                </select>
                <button
                  type="button"
                  className="vdp-admin-btn danger sm"
                  onClick={async () => {
                    await clearAdminErrors(user);
                    showToast('ok', 'Лог ошибок очищен');
                    void loadReportsAndErrors();
                  }}
                >
                  <IconTrash size={14} />
                  <span>Очистить</span>
                </button>
              </div>
            </div>

            {serverErrors.length === 0 ? (
              <div className="vdp-admin-empty">Ошибок бэкенда не зафиксировано.</div>
            ) : (
              <div className="vdp-admin-list">
                {serverErrors.map((err) => (
                  <div key={err.id} className="vdp-admin-error-row">
                    <div className="vdp-admin-report-head">
                      <div className="vdp-admin-report-badges">
                        <span className={`vdp-admin-badge level-${err.level}`}>{err.level}</span>
                        <span className="vdp-admin-badge">{err.source}</span>
                      </div>
                      <span className="vdp-admin-muted">{formatDateTime(err.ts)}</span>
                    </div>
                    <div className="vdp-admin-error-msg">{err.message}</div>
                    {err.details && <div className="vdp-admin-mono vdp-admin-muted">{err.details}</div>}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ─── TAB 3: USERS & MODERATION ─── */}
        {activeTab === 'users' && (
          <div className="vdp-admin-section-stack">
            <div className="vdp-admin-cards-grid">
              <div className="vdp-admin-card">
                <div className="vdp-admin-card-label">Загружено профилей</div>
                <div className="vdp-admin-card-value">{userStats.loaded}</div>
              </div>
              <div className="vdp-admin-card">
                <div className="vdp-admin-card-label">Активны за 24ч</div>
                <div className="vdp-admin-card-value">{userStats.active24h}</div>
              </div>
              <div className="vdp-admin-card">
                <div className="vdp-admin-card-label">Активны за 7д</div>
                <div className="vdp-admin-card-value">{userStats.active7d}</div>
              </div>
              <div className="vdp-admin-card">
                <div className="vdp-admin-card-label">Заблокировано</div>
                <div className="vdp-admin-card-value">{userStats.banned}</div>
              </div>
            </div>

            <div className="vdp-admin-toolbar">
              <div className="vdp-admin-search-wrap">
                <IconSearch size={15} />
                <input
                  type="text"
                  className="vdp-admin-input"
                  placeholder="Поиск по UID, @username или имени..."
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void loadUsers();
                  }}
                />
              </div>
              <button
                type="button"
                className="vdp-admin-btn"
                onClick={() => void loadUsers()}
                disabled={usersLoading}
              >
                <IconRefresh size={15} />
                <span>{usersLoading ? 'Поиск...' : 'Найти'}</span>
              </button>
              <label className="vdp-admin-toggle-row vdp-admin-bypass-toggle">
                <input
                  type="checkbox"
                  checked={privacyBypass}
                  onChange={(e) => {
                    const next = e.target.checked;
                    setPrivacyBypass(next);
                    setAdminPrivacyBypass(next);
                    showToast(
                      'ok',
                      next
                        ? 'Режим обхода приватности включён'
                        : 'Режим обхода приватности выключен'
                    );
                  }}
                />
                <span>Обход приватности</span>
              </label>
            </div>

            <div className="vdp-admin-list">
              {usersList.map((u) => {
                const ban = bannedMap[u.uid];
                const media = resolvedMediaMap[u.uid] || {};
                const openUserProfile = () => {
                  const target = u.username || u.uid;
                  if (onOpenProfile) {
                    onOpenProfile(target);
                  } else {
                    window.dispatchEvent(new CustomEvent('vdp:open-profile', { detail: target }));
                  }
                };
                return (
                  <div key={u.uid} className="vdp-admin-user-card">
                    {media.banner && (
                      <button
                        type="button"
                        className="vdp-admin-user-banner-btn"
                        title="Открыть баннер"
                        onClick={() =>
                          setMediaPreview({
                            uid: u.uid,
                            displayName: u.displayName,
                            slot: 'banner',
                            url: media.banner!,
                          })
                        }
                      >
                        <img src={media.banner} alt="" referrerPolicy="no-referrer" className="vdp-admin-user-banner-img" />
                      </button>
                    )}
                    <div className="vdp-admin-user-head">
                      <div className="vdp-admin-user-identity">
                        <button
                          type="button"
                          className="vdp-admin-user-avatar-btn"
                          title={media.avatar ? 'Открыть иконку' : 'Нет иконки'}
                          disabled={!media.avatar}
                          onClick={() => {
                            if (media.avatar) {
                              setMediaPreview({
                                uid: u.uid,
                                displayName: u.displayName,
                                slot: 'avatar',
                                url: media.avatar,
                              });
                            }
                          }}
                        >
                          {media.avatar && !brokenAvatarUids[u.uid] ? (
                            <img
                              src={media.avatar}
                              alt=""
                              referrerPolicy="no-referrer"
                              className="vdp-admin-user-avatar-img"
                              onError={() =>
                                setBrokenAvatarUids((prev) => ({ ...prev, [u.uid]: true }))
                              }
                            />
                          ) : (
                            <span>{(u.displayName || 'U').slice(0, 1).toUpperCase()}</span>
                          )}
                        </button>
                        <div>
                          <strong>{u.displayName}</strong>{' '}
                          {u.username && <span className="vdp-admin-muted">@{u.username}</span>}
                          {ban && <span className="vdp-admin-badge level-error">ЗАБАНЕН</span>}
                          <div className="vdp-admin-mono vdp-admin-muted">{u.uid}</div>
                        </div>
                      </div>
                      <div className="vdp-admin-muted">
                        Обновлён: {formatDateTime(u.updatedAt)}
                      </div>
                    </div>
                    {u.privacy && (
                      <div className="vdp-admin-report-badges" style={{ marginBottom: 8 }}>
                        <span className="vdp-admin-badge">
                          История: {u.privacy.showHistory === false ? 'скрыта' : 'открыта'}
                        </span>
                        <span className="vdp-admin-badge">
                          Оценки: {u.privacy.showRatings === false ? 'скрыты' : 'открыты'}
                        </span>
                        <span className="vdp-admin-badge">
                          Друзья: {u.privacy.showFriends === false ? 'скрыты' : 'открыты'}
                        </span>
                      </div>
                    )}
                    {u.bio && <p className="vdp-admin-user-bio">{u.bio}</p>}
                    {ban && (
                      <div className="vdp-admin-ban-note">
                        Причина бана: {ban.reason} ({formatDateTime(ban.bannedAt)})
                      </div>
                    )}
                    <div className="vdp-admin-user-actions">
                      <button
                        type="button"
                        className="vdp-admin-btn primary sm"
                        onClick={openUserProfile}
                      >
                        Открыть профиль
                      </button>
                      {u.bio && (
                        <button
                          type="button"
                          className="vdp-admin-btn sm"
                          onClick={async () => {
                            try {
                              await adminClearProfileField(user, u.uid, 'bio');
                              showToast('ok', 'Bio очищено');
                              void loadUsers();
                            } catch (err: any) {
                              showToast('err', err?.message || 'Нет прав Firestore (нужен claim admin: true)');
                            }
                          }}
                        >
                          Сбросить Bio
                        </button>
                      )}
                      {u.photoURL && (
                        <button
                          type="button"
                          className="vdp-admin-btn sm"
                          onClick={async () => {
                            try {
                              await adminClearProfileField(user, u.uid, 'photoURL');
                              showToast('ok', 'Аватар удалён');
                              void loadUsers();
                            } catch (err: any) {
                              showToast('err', err?.message || 'Нет прав Firestore');
                            }
                          }}
                        >
                          Удалить аватар
                        </button>
                      )}
                      {u.bannerURL && (
                        <button
                          type="button"
                          className="vdp-admin-btn sm"
                          onClick={async () => {
                            try {
                              await adminClearProfileField(user, u.uid, 'bannerURL');
                              showToast('ok', 'Баннер удалён');
                              void loadUsers();
                            } catch (err: any) {
                              showToast('err', err?.message || 'Нет прав Firestore');
                            }
                          }}
                        >
                          Удалить баннер
                        </button>
                      )}
                      {u.username && (
                        <button
                          type="button"
                          className="vdp-admin-btn sm"
                          onClick={async () => {
                            try {
                              await adminReleaseUsername(user, u.uid, u.username!);
                              showToast('ok', `Никнейм @${u.username} освобождён`);
                              void loadUsers();
                            } catch (err: any) {
                              showToast('err', err?.message || 'Нет прав Firestore');
                            }
                          }}
                        >
                          <IconUserOff size={14} />
                          <span>Освободить @{u.username}</span>
                        </button>
                      )}
                      {ban ? (
                        <button
                          type="button"
                          className="vdp-admin-btn sm"
                          onClick={async () => {
                            try {
                              await adminUnbanUser(user, u.uid);
                              showToast('ok', 'Пользователь разблокирован');
                              void loadUsers();
                            } catch (err: any) {
                              showToast('err', err?.message || 'Нет прав Firestore');
                            }
                          }}
                        >
                          Разбанить
                        </button>
                      ) : (
                        <div className="vdp-admin-ban-inline">
                          <input
                            type="text"
                            className="vdp-admin-input sm"
                            placeholder="Причина бана..."
                            value={banReasonDraft[u.uid] ?? ''}
                            onChange={(e) =>
                              setBanReasonDraft((prev) => ({ ...prev, [u.uid]: e.target.value }))
                            }
                          />
                          <button
                            type="button"
                            className="vdp-admin-btn danger sm"
                            onClick={async () => {
                              try {
                                await adminBanUser(user, u.uid, banReasonDraft[u.uid] || '');
                                showToast('ok', 'Пользователь заблокирован');
                                void loadUsers();
                              } catch (err: any) {
                                showToast('err', err?.message || 'Нет прав Firestore');
                              }
                            }}
                          >
                            <IconBan size={14} />
                            <span>Забанить</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ─── TAB 4: CONFIG & FEATURE FLAGS ─── */}
        {activeTab === 'config' && (
          <div className="vdp-admin-section-stack">
            <div className="vdp-admin-toolbar">
              <h2 className="vdp-admin-section-title">Конфигурация, рубильники и контент</h2>
              <button
                type="button"
                className="vdp-admin-btn primary"
                onClick={() => void handleSaveConfig()}
                disabled={cfgSaving}
              >
                <IconCheck size={15} />
                <span>{cfgSaving ? 'Сохранение...' : 'Сохранить изменения'}</span>
              </button>
            </div>

            <div className="vdp-admin-panel-box">
              <h3>Режим обслуживания (Maintenance Mode)</h3>
              <label className="vdp-admin-toggle-row">
                <input
                  type="checkbox"
                  checked={cfgDraft.maintenanceMode}
                  onChange={(e) =>
                    setCfgDraft((p) => ({ ...p, maintenanceMode: e.target.checked }))
                  }
                />
                <span>Показывать глобальный баннер техобслуживания</span>
              </label>
              <input
                type="text"
                className="vdp-admin-input"
                placeholder="Текст баннера (например: Идут работы на сервере стриминга...)"
                value={cfgDraft.maintenanceBanner}
                onChange={(e) =>
                  setCfgDraft((p) => ({ ...p, maintenanceBanner: e.target.value }))
                }
              />
            </div>

            <div className="vdp-admin-panel-box">
              <h3>Стриминг и источники плеера</h3>
              <div className="vdp-admin-form-grid">
                <label className="vdp-admin-field">
                  <span>Макс. одновременных transcode-потоков</span>
                  <input
                    type="number"
                    min={0}
                    max={20}
                    className="vdp-admin-input"
                    value={cfgDraft.maxTranscodeStreams}
                    onChange={(e) =>
                      setCfgDraft((p) => ({
                        ...p,
                        maxTranscodeStreams: Math.max(0, Math.min(20, Number(e.target.value) || 0)),
                      }))
                    }
                  />
                </label>
                <label className="vdp-admin-toggle-row">
                  <input
                    type="checkbox"
                    checked={cfgDraft.directRedirect}
                    onChange={(e) =>
                      setCfgDraft((p) => ({ ...p, directRedirect: e.target.checked }))
                    }
                  />
                  <span>302 Redirect для direct-стримов (DIRECT_REDIRECT)</span>
                </label>
                <label className="vdp-admin-toggle-row">
                  <input
                    type="checkbox"
                    checked={cfgDraft.disableIntroDb}
                    onChange={(e) =>
                      setCfgDraft((p) => ({ ...p, disableIntroDb: e.target.checked }))
                    }
                  />
                  <span>Отключить IntroDB (пропуск заставок)</span>
                </label>
                <label className="vdp-admin-toggle-row">
                  <input
                    type="checkbox"
                    checked={cfgDraft.disableAnimeSkip}
                    onChange={(e) =>
                      setCfgDraft((p) => ({ ...p, disableAnimeSkip: e.target.checked }))
                    }
                  />
                  <span>Отключить AnimeSkip</span>
                </label>
              </div>
            </div>

            <div className="vdp-admin-panel-box">
              <h3>Чёрный список торрентов (infoHash)</h3>
              <div className="vdp-admin-inline-add">
                <input
                  type="text"
                  className="vdp-admin-input vdp-admin-mono"
                  placeholder="40-символьный SHA1 infoHash..."
                  value={newHashInput}
                  onChange={(e) => setNewHashInput(e.target.value)}
                />
                <button
                  type="button"
                  className="vdp-admin-btn sm"
                  onClick={() => {
                    const clean = newHashInput.trim().toLowerCase();
                    if (!/^[a-f0-9]{32,64}$/.test(clean)) {
                      showToast('err', 'Введите корректный infoHash');
                      return;
                    }
                    setCfgDraft((p) => ({
                      ...p,
                      blockedInfoHashes: Array.from(new Set([...p.blockedInfoHashes, clean])),
                    }));
                    setNewHashInput('');
                  }}
                >
                  Добавить
                </button>
              </div>
              <div className="vdp-admin-chips">
                {cfgDraft.blockedInfoHashes.map((h) => (
                  <span key={h} className="vdp-admin-chip vdp-admin-mono">
                    {h}
                    <button
                      type="button"
                      onClick={() =>
                        setCfgDraft((p) => ({
                          ...p,
                          blockedInfoHashes: p.blockedInfoHashes.filter((x) => x !== h),
                        }))
                      }
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            </div>

            <div className="vdp-admin-panel-box">
              <h3>Скрытые TMDB ID</h3>
              <div className="vdp-admin-inline-add">
                <input
                  type="number"
                  className="vdp-admin-input"
                  placeholder="TMDB ID (например: 12345)"
                  value={newHiddenIdInput}
                  onChange={(e) => setNewHiddenIdInput(e.target.value)}
                />
                <button
                  type="button"
                  className="vdp-admin-btn sm"
                  onClick={() => {
                    const id = parseInt(newHiddenIdInput, 10);
                    if (!Number.isFinite(id) || id <= 0) return;
                    setCfgDraft((p) => ({
                      ...p,
                      hiddenTmdbIds: Array.from(new Set([...p.hiddenTmdbIds, id])),
                    }));
                    setNewHiddenIdInput('');
                  }}
                >
                  Скрыть
                </button>
              </div>
              <div className="vdp-admin-chips">
                {cfgDraft.hiddenTmdbIds.map((id) => (
                  <span key={id} className="vdp-admin-chip">
                    TMDB #{id}
                    <button
                      type="button"
                      onClick={() =>
                        setCfgDraft((p) => ({
                          ...p,
                          hiddenTmdbIds: p.hiddenTmdbIds.filter((x) => x !== id),
                        }))
                      }
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            </div>

            <div className="vdp-admin-panel-box">
              <h3>Закреплённые тайтлы (Curated)</h3>
              <div className="vdp-admin-inline-add">
                <input
                  type="number"
                  className="vdp-admin-input"
                  placeholder="TMDB ID"
                  value={newPinned.id}
                  onChange={(e) => setNewPinned((p) => ({ ...p, id: e.target.value }))}
                />
                <select
                  className="vdp-admin-select"
                  value={newPinned.media_type}
                  onChange={(e) =>
                    setNewPinned((p) => ({ ...p, media_type: e.target.value as 'movie' | 'tv' }))
                  }
                >
                  <option value="movie">movie</option>
                  <option value="tv">tv</option>
                </select>
                <input
                  type="text"
                  className="vdp-admin-input"
                  placeholder="Название"
                  value={newPinned.title}
                  onChange={(e) => setNewPinned((p) => ({ ...p, title: e.target.value }))}
                />
                <button
                  type="button"
                  className="vdp-admin-btn sm"
                  onClick={() => {
                    const id = parseInt(newPinned.id, 10);
                    if (!Number.isFinite(id) || id <= 0 || !newPinned.title.trim()) return;
                    const item: PinnedCatalogItem = {
                      id,
                      media_type: newPinned.media_type,
                      title: newPinned.title.trim(),
                    };
                    setCfgDraft((p) => ({
                      ...p,
                      pinnedCatalogItems: [
                        ...p.pinnedCatalogItems.filter((x) => x.id !== id),
                        item,
                      ],
                    }));
                    setNewPinned({ id: '', media_type: 'movie', title: '' });
                  }}
                >
                  Закрепить
                </button>
              </div>
              <div className="vdp-admin-chips">
                {cfgDraft.pinnedCatalogItems.map((item) => (
                  <span key={`${item.media_type}-${item.id}`} className="vdp-admin-chip">
                    {item.title} ({item.media_type} #{item.id})
                    <button
                      type="button"
                      onClick={() =>
                        setCfgDraft((p) => ({
                          ...p,
                          pinnedCatalogItems: p.pinnedCatalogItems.filter((x) => x.id !== item.id),
                        }))
                      }
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            </div>

            {runtimeCfg && (
              <div className="vdp-admin-muted">
                Последнее обновление на сервере: {formatDateTime(runtimeCfg.updatedAt)}{' '}
                {runtimeCfg.updatedBy ? `(${runtimeCfg.updatedBy})` : ''}
              </div>
            )}
          </div>
        )}

        {/* ─── TAB 5: AUDIT LOG ─── */}
        {activeTab === 'audit' && (
          <div className="vdp-admin-section-stack">
            <div className="vdp-admin-toolbar">
              <h2 className="vdp-admin-section-title">Журнал действий администраторов</h2>
              <div className="vdp-admin-toolbar-actions">
                <select
                  className="vdp-admin-select"
                  value={auditSource}
                  onChange={(e) => setAuditSource(e.target.value as 'server' | 'firestore')}
                >
                  <option value="server">Сервер (vdp-api)</option>
                  <option value="firestore">Firestore (adminAuditLogs)</option>
                </select>
                <button
                  type="button"
                  className="vdp-admin-btn"
                  onClick={() => void loadAudit()}
                  disabled={auditLoading}
                >
                  <IconRefresh size={15} />
                  <span>Обновить</span>
                </button>
              </div>
            </div>

            {auditLogs.length === 0 ? (
              <div className="vdp-admin-empty">Записей аудита пока нет.</div>
            ) : (
              <div className="vdp-admin-table-wrap">
                <table className="vdp-admin-table">
                  <thead>
                    <tr>
                      <th>Время</th>
                      <th>Админ</th>
                      <th>Действие</th>
                      <th>Цель</th>
                      <th>Детали</th>
                    </tr>
                  </thead>
                  <tbody>
                    {auditLogs.map((log) => (
                      <tr key={log.id}>
                        <td>{formatDateTime(log.createdAt)}</td>
                        <td>{log.actorEmail || log.actorUid}</td>
                        <td>
                          <span className="vdp-admin-badge">{log.action}</span>
                        </td>
                        <td className="vdp-admin-mono">{log.target || '—'}</td>
                        <td className="vdp-admin-muted">{log.details || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* ─── TAB: SITE VERSIONS ─── */}
        {activeTab === 'versions' && (
          <div className="vdp-admin-section-stack">
            <div className="vdp-admin-toolbar">
              <h2 className="vdp-admin-section-title">
                Версии сайта ({siteVersions.length})
              </h2>
              <div className="vdp-admin-toolbar-actions">
                <a
                  href="/version"
                  target="_blank"
                  rel="noreferrer"
                  className="vdp-admin-btn"
                  style={{ textDecoration: 'none' }}
                >
                  <span>Открыть /version ↗</span>
                </a>
                <button
                  type="button"
                  className="vdp-admin-btn"
                  onClick={() => void loadVersions()}
                  disabled={versionsLoading}
                >
                  <IconRefresh size={15} />
                  <span>Обновить</span>
                </button>
              </div>
            </div>

            <form className="vdp-admin-panel-box" onSubmit={handleSubmitVersion}>
              <div className="vdp-admin-box-head">
                <h3>
                  <IconTag size={16} />{' '}
                  {editingVersionId
                    ? 'Редактирование версии'
                    : 'Добавить следующую версию'}
                </h3>
                {editingVersionId && (
                  <button
                    type="button"
                    className="vdp-admin-btn sm"
                    onClick={() => resetVersionForm(siteVersions)}
                  >
                    Отменить редактирование
                  </button>
                )}
              </div>

              <div className="vdp-admin-version-grid">
                <label className="vdp-admin-field">
                  <span>Номер версии *</span>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <input
                      type="text"
                      className="vdp-admin-input"
                      placeholder="Например: v1.0.0"
                      value={verNumber}
                      onChange={(e) => setVerNumber(e.target.value)}
                      maxLength={40}
                      required
                    />
                    {siteVersions.length > 0 && (
                      <button
                        type="button"
                        className="vdp-admin-btn sm"
                        onClick={() => {
                          const cur =
                            siteVersions.find((v) => v.isCurrent) || siteVersions[0];
                          setVerNumber(suggestNextVersionTag(cur?.version));
                        }}
                        title="Подставить следующий номер"
                      >
                        След.
                      </button>
                    )}
                  </div>
                </label>

                <label className="vdp-admin-field">
                  <span>Дата релиза</span>
                  <input
                    type="date"
                    className="vdp-admin-input"
                    value={verDate}
                    onChange={(e) => setVerDate(e.target.value)}
                  />
                </label>

                <label className="vdp-admin-field vdp-admin-version-span2">
                  <span>Заголовок релиза</span>
                  <input
                    type="text"
                    className="vdp-admin-input"
                    placeholder="Например: Глобальный футер, система версий и фиксы плеера"
                    value={verTitle}
                    onChange={(e) => setVerTitle(e.target.value)}
                    maxLength={160}
                  />
                </label>

                <label className="vdp-admin-field vdp-admin-version-span2">
                  <span>Краткое описание (необязательно)</span>
                  <textarea
                    className="vdp-admin-textarea"
                    rows={2}
                    placeholder="Общее описание обновления..."
                    value={verSummary}
                    onChange={(e) => setVerSummary(e.target.value)}
                    maxLength={2000}
                  />
                </label>
              </div>

              <div className="vdp-admin-field" style={{ marginTop: 14 }}>
                <span>Список изменений</span>
                <div className="vdp-admin-version-changes">
                  {verChanges.map((chg, idx) => (
                    <div key={idx} className="vdp-admin-version-change-row">
                      <select
                        className="vdp-admin-select"
                        value={chg.type}
                        onChange={(e) => {
                          const nextType = e.target.value as SiteVersionChangeType;
                          setVerChanges((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, type: nextType } : item
                            )
                          );
                        }}
                      >
                        <option value="added">Новое</option>
                        <option value="improved">Улучшено</option>
                        <option value="fixed">Исправлено</option>
                        <option value="other">Другое</option>
                      </select>
                      <input
                        type="text"
                        className="vdp-admin-input"
                        placeholder="Опишите изменение..."
                        value={chg.text}
                        onChange={(e) => {
                          const val = e.target.value;
                          setVerChanges((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, text: val } : item
                            )
                          );
                        }}
                        maxLength={500}
                      />
                      {verChanges.length > 1 && (
                        <button
                          type="button"
                          className="vdp-admin-btn danger sm"
                          onClick={() =>
                            setVerChanges((prev) => prev.filter((_, i) => i !== idx))
                          }
                          title="Удалить пункт"
                        >
                          <IconTrash size={14} />
                        </button>
                      )}
                    </div>
                  ))}
                  <div>
                    <button
                      type="button"
                      className="vdp-admin-btn sm"
                      onClick={() =>
                        setVerChanges((prev) => [...prev, { type: 'added', text: '' }])
                      }
                    >
                      + Добавить пункт изменений
                    </button>
                  </div>
                </div>
              </div>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: 12,
                  marginTop: 16,
                }}
              >
                <label
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 8,
                    fontSize: 13,
                    cursor: 'pointer',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={verIsCurrent}
                    onChange={(e) => setVerIsCurrent(e.target.checked)}
                  />
                  <span>Сделать текущей версией (отображать в футере)</span>
                </label>

                <button
                  type="submit"
                  className="vdp-admin-btn primary"
                  disabled={versionSaving}
                >
                  <IconCheck size={15} />
                  <span>
                    {versionSaving
                      ? 'Сохранение...'
                      : editingVersionId
                        ? 'Сохранить версию'
                        : 'Опубликовать версию'}
                  </span>
                </button>
              </div>
            </form>

            {siteVersions.length === 0 ? (
              <div className="vdp-admin-empty">
                Версии ещё не добавлены. Опубликуйте первую версию с помощью формы выше.
              </div>
            ) : (
              <div className="vdp-admin-list">
                {siteVersions.map((v) => (
                  <div key={v.id} className="vdp-admin-report-card">
                    <div className="vdp-admin-report-head">
                      <div className="vdp-admin-report-badges">
                        <span className="vdp-admin-badge">{v.version}</span>
                        {v.isCurrent && (
                          <span className="vdp-admin-badge status-resolved">Текущая</span>
                        )}
                        {v.releaseDate && (
                          <span className="vdp-admin-muted">{v.releaseDate}</span>
                        )}
                      </div>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {!v.isCurrent && (
                          <button
                            type="button"
                            className="vdp-admin-btn sm"
                            onClick={async () => {
                              const res = await updateAdminSiteVersion(user, v.id, {
                                isCurrent: true,
                              });
                              setSiteVersions(res.versions);
                              showToast('ok', `${v.version} установлена как текущая`);
                            }}
                          >
                            Сделать текущей
                          </button>
                        )}
                        <button
                          type="button"
                          className="vdp-admin-btn sm"
                          onClick={() => {
                            setEditingVersionId(v.id);
                            setVerNumber(v.version);
                            setVerTitle(v.title || '');
                            setVerSummary(v.summary || '');
                            setVerDate(v.releaseDate || todayIso());
                            setVerIsCurrent(Boolean(v.isCurrent));
                            setVerChanges(
                              v.changes.length > 0
                                ? v.changes.map((c) => ({ ...c }))
                                : [{ type: 'added', text: '' }]
                            );
                          }}
                        >
                          Изменить
                        </button>
                        <button
                          type="button"
                          className="vdp-admin-btn danger sm"
                          onClick={async () => {
                            if (
                              !window.confirm(`Удалить версию ${v.version} безвозвратно?`)
                            ) {
                              return;
                            }
                            const res = await deleteAdminSiteVersion(user, v.id);
                            setSiteVersions(res.versions);
                            if (editingVersionId === v.id) {
                              resetVersionForm(res.versions);
                            }
                            showToast('ok', `Версия ${v.version} удалена`);
                          }}
                        >
                          <IconTrash size={14} />
                        </button>
                      </div>
                    </div>
                    {v.title && (
                      <div style={{ fontWeight: 600, fontSize: 14, marginTop: 4 }}>
                        {v.title}
                      </div>
                    )}
                    {v.summary && <p className="vdp-admin-report-msg">{v.summary}</p>}
                    {v.changes.length > 0 && (
                      <ul
                        style={{
                          margin: '6px 0 0',
                          paddingLeft: 18,
                          fontSize: 13,
                          opacity: 0.88,
                        }}
                      >
                        {v.changes.map((c, idx) => (
                          <li key={idx}>
                            <strong>[{c.type}]</strong> {c.text}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </main>

      {bugAttachmentPreview && (
        <div
          className="vdp-admin-media-modal-backdrop"
          onClick={() => setBugAttachmentPreview(null)}
        >
          <div
            className="vdp-admin-media-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="vdp-admin-box-head">
              <strong>Вложение из баг-репорта</strong>
              <button
                type="button"
                className="vdp-admin-btn sm"
                onClick={() => setBugAttachmentPreview(null)}
              >
                Закрыть
              </button>
            </div>
            <img
              src={bugAttachmentPreview}
              alt="Bug report screenshot"
              className="vdp-admin-media-preview-img banner"
            />
          </div>
        </div>
      )}

      {mediaPreview && (
        <div
          className="vdp-admin-media-modal-backdrop"
          onClick={() => setMediaPreview(null)}
        >
          <div
            className="vdp-admin-media-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="vdp-admin-box-head">
              <strong>
                {mediaPreview.displayName} —{' '}
                {mediaPreview.slot === 'avatar' ? 'Иконка (аватар)' : 'Баннер'}
              </strong>
              <button
                type="button"
                className="vdp-admin-btn sm"
                onClick={() => setMediaPreview(null)}
              >
                Закрыть
              </button>
            </div>
            <img
              src={mediaPreview.url}
              alt=""
              className={`vdp-admin-media-preview-img ${mediaPreview.slot}`}
            />
            <div className="vdp-admin-user-actions">
              <button
                type="button"
                className="vdp-admin-btn danger sm"
                onClick={async () => {
                  try {
                    await adminClearProfileField(
                      user,
                      mediaPreview.uid,
                      mediaPreview.slot === 'avatar' ? 'photoURL' : 'bannerURL'
                    );
                    showToast(
                      'ok',
                      mediaPreview.slot === 'avatar' ? 'Аватар удалён' : 'Баннер удалён'
                    );
                    setMediaPreview(null);
                    void loadUsers();
                  } catch (err: any) {
                    showToast('err', err?.message || 'Ошибка удаления');
                  }
                }}
              >
                <IconTrash size={14} />
                <span>
                  {mediaPreview.slot === 'avatar' ? 'Удалить иконку' : 'Удалить баннер'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
