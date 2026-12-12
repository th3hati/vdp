import React, { useMemo, useRef, useState } from 'react';
import {
  IconCheck,
  IconChevronLeft,
  IconChevronRight,
  IconClock,
  IconUpload,
} from '@tabler/icons-react';
import { useI18n } from '../../../utils/i18n';
import { matchesCurrentVoiceover } from '../../subtitles/subtitleParser';
import type {
  SubtitleBackgroundMode,
  SubtitleColorHex,
  SubtitleFontSize,
} from '../../subtitles/subtitleTypes';
import type { UseSubtitlesResult } from '../../subtitles/useSubtitles';

interface SubtitlesPopoverProps {
  subtitles: UseSubtitlesResult;
  currentVoiceover?: string | null;
  onOpenSyncEditor: () => void;
  onClose: () => void;
  onOsd: (msg: string) => void;
}

type PopoverScreen = 'main' | 'lang-tracks' | 'all-langs' | 'style';

const PRIMARY_LANGS: Array<{ code: string; labelRu: string; labelEn: string }> = [
  { code: 'en', labelRu: 'Английский', labelEn: 'English' },
  { code: 'ru', labelRu: 'Русский', labelEn: 'Russian' },
  { code: 'uk', labelRu: 'Украинский', labelEn: 'Ukrainian' },
  { code: 'pl', labelRu: 'Польский', labelEn: 'Polish' },
];

const PRIMARY_LANG_CODES = new Set(PRIMARY_LANGS.map((l) => l.code));

const LANG_CODE_ALIASES: Record<string, string> = {
  ru: 'ru', rus: 'ru', russian: 'ru', русский: 'ru',
  en: 'en', eng: 'en', english: 'en', английский: 'en',
  uk: 'uk', ukr: 'uk', ukrainian: 'uk', українська: 'uk',
  pl: 'pl', pol: 'pl', polish: 'pl', polski: 'pl',
  de: 'de', deu: 'de', ger: 'de', german: 'de', deutsch: 'de',
  fr: 'fr', fra: 'fr', fre: 'fr', french: 'fr',
  es: 'es', spa: 'es', spanish: 'es',
  it: 'it', ita: 'it', italian: 'it',
  pt: 'pt', por: 'pt', pob: 'pt', portuguese: 'pt',
  ja: 'ja', jpn: 'ja', jap: 'ja', japanese: 'ja',
  ko: 'ko', kor: 'ko', korean: 'ko',
  zh: 'zh', zho: 'zh', chi: 'zh', chinese: 'zh',
  tr: 'tr', tur: 'tr', turkish: 'tr',
  ar: 'ar', ara: 'ar', arabic: 'ar',
  nl: 'nl', nld: 'nl', dut: 'nl', dutch: 'nl',
  cs: 'cs', ces: 'cs', cze: 'cs', czech: 'cs',
  sv: 'sv', swe: 'sv', swedish: 'sv',
  fi: 'fi', fin: 'fi', finnish: 'fi',
  no: 'no', nor: 'no', nob: 'no', norwegian: 'no',
  da: 'da', dan: 'da', danish: 'da',
  hu: 'hu', hun: 'hu', hungarian: 'hu',
  ro: 'ro', ron: 'ro', rum: 'ro', romanian: 'ro',
  bg: 'bg', bul: 'bg', bulgarian: 'bg',
  el: 'el', ell: 'el', gre: 'el', greek: 'el',
  he: 'he', heb: 'he', hebrew: 'he',
};

const EXTRA_LANG_LABELS: Record<string, string> = {
  de: 'Немецкий',
  fr: 'Французский',
  es: 'Испанский',
  it: 'Итальянский',
  pt: 'Португальский',
  ja: 'Японский',
  ko: 'Корейский',
  zh: 'Китайский',
  tr: 'Турецкий',
  ar: 'Арабский',
  nl: 'Нидерландский',
  cs: 'Чешский',
  sv: 'Шведский',
  fi: 'Финский',
  no: 'Норвежский',
  da: 'Датский',
  hu: 'Венгерский',
  ro: 'Румынский',
  bg: 'Болгарский',
  el: 'Греческий',
  he: 'Иврит',
};

function normalizeUiSubLang(raw?: string): string {
  const clean = String(raw || '').trim().toLowerCase();
  if (!clean) return 'und';
  if (LANG_CODE_ALIASES[clean]) return LANG_CODE_ALIASES[clean];
  const base = clean.split(/[-_\s]/)[0];
  if (LANG_CODE_ALIASES[base]) return LANG_CODE_ALIASES[base];
  return /^[a-z]{2}$/.test(base) ? base : 'und';
}

function formatOffsetShort(offsetSec: number): string {
  const rounded = Math.round(offsetSec * 10) / 10;
  if (rounded === 0) return '0.0с';
  const sign = rounded > 0 ? '+' : '−';
  return `${sign}${Math.abs(rounded).toFixed(1)}с`;
}

const FONT_SIZE_OPTIONS: Array<{ value: SubtitleFontSize; fontSizePx: number }> = [
  { value: 'sm', fontSizePx: 11 },
  { value: 'md', fontSizePx: 14 },
  { value: 'lg', fontSizePx: 17 },
  { value: 'xl', fontSizePx: 20 },
];

const COLOR_OPTIONS: Array<{ value: SubtitleColorHex; labelRu: string; labelEn: string }> = [
  { value: '#ffffff', labelRu: 'Белый', labelEn: 'White' },
  { value: '#ffe566', labelRu: 'Жёлтый', labelEn: 'Yellow' },
  { value: '#a8f0ff', labelRu: 'Голубой', labelEn: 'Cyan' },
];

const BACKGROUND_OPTIONS: Array<{ value: SubtitleBackgroundMode; labelRu: string; labelEn: string }> = [
  { value: 'none', labelRu: 'Нет', labelEn: 'None' },
  { value: 'semi', labelRu: 'Мягкий', labelEn: 'Soft' },
  { value: 'solid', labelRu: 'Чёрный', labelEn: 'Black' },
];

export const SubtitlesPopover: React.FC<SubtitlesPopoverProps> = ({
  subtitles,
  currentVoiceover,
  onOpenSyncEditor,
  onClose,
  onOsd,
}) => {
  const { tr } = useI18n();
  const [screen, setScreen] = useState<PopoverScreen>('main');
  const [prevScreenBeforeStyle, setPrevScreenBeforeStyle] = useState<PopoverScreen>('main');
  const [activeLangCode, setActiveLangCode] = useState<string>('ru');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const {
    activeTrack,
    offsetSec,
    style,
    externalTracks,
    embeddedTracks,
    isSearchingExternal,
    isLoadingTrack,
    error,
    selectExternalTrack,
    loadLocalFile,
    selectEmbeddedTrack,
    disableSubtitles,
    nudgeOffset,
    updateStyle,
    resetStyle,
  } = subtitles;

  const activeTrackLang = useMemo(
    () => (activeTrack && activeTrack.kind !== 'local' ? normalizeUiSubLang(activeTrack.lang) : null),
    [activeTrack]
  );

  const activeProviderLabel = useMemo(() => {
    if (!activeTrack) return '';
    if (activeTrack.kind === 'embedded') return tr('Видео', 'Video');
    if (activeTrack.kind === 'local') return tr('Файл', 'File');
    if (activeTrack.provider === 'opensubtitles') return 'OS';
    if (activeTrack.provider === 'subdl') return 'SubDL';
    return 'Wyzie';
  }, [activeTrack, tr]);

  const langStats = useMemo(() => {
    const counts = new Map<string, { code: string; label: string; count: number }>();

    const addLang = (rawLang: string | undefined, fallbackLabel?: string) => {
      const code = normalizeUiSubLang(rawLang);
      const prev = counts.get(code);
      if (prev) {
        prev.count += 1;
        return;
      }
      const primary = PRIMARY_LANGS.find((l) => l.code === code);
      const label = primary
        ? tr(primary.labelRu, primary.labelEn)
        : EXTRA_LANG_LABELS[code] ||
          fallbackLabel ||
          (code === 'und' ? tr('Другие', 'Other') : code.toUpperCase());
      counts.set(code, { code, label, count: 1 });
    };

    for (const sub of embeddedTracks) {
      addLang(sub.lang);
    }
    for (const item of externalTracks) {
      addLang(item.lang, item.langLabel);
    }
    return counts;
  }, [embeddedTracks, externalTracks, tr]);

  const primaryLanguageRows = useMemo(() => {
    return PRIMARY_LANGS.map((opt) => ({
      code: opt.code,
      label: tr(opt.labelRu, opt.labelEn),
      count: langStats.get(opt.code)?.count || 0,
    })).filter((row) => row.count > 0 || activeTrackLang === row.code);
  }, [activeTrackLang, langStats, tr]);

  const extraLanguages = useMemo(() => {
    const list = Array.from(langStats.values()).filter((l) => !PRIMARY_LANG_CODES.has(l.code));
    return list.sort((a, b) => {
      if (a.code === 'und') return 1;
      if (b.code === 'und') return -1;
      if (a.code === 'de') return -1;
      if (b.code === 'de') return 1;
      return b.count - a.count;
    });
  }, [langStats]);

  const allLanguages = useMemo(() => {
    const primary = PRIMARY_LANGS.map((opt) => ({
      code: opt.code,
      label: tr(opt.labelRu, opt.labelEn),
      count: langStats.get(opt.code)?.count || 0,
    })).filter((l) => l.count > 0);
    return [...primary, ...extraLanguages];
  }, [extraLanguages, langStats, tr]);

  const filteredEmbeddedTracks = useMemo(
    () => embeddedTracks.filter((sub) => normalizeUiSubLang(sub.lang) === activeLangCode),
    [activeLangCode, embeddedTracks]
  );

  const filteredExternalTracks = useMemo(() => {
    const list = externalTracks.filter(
      (item) => normalizeUiSubLang(item.lang) === activeLangCode
    );
    return [...list].sort((a, b) => {
      const aAuto = a.isAutoTranslated ? 1 : 0;
      const bAuto = b.isAutoTranslated ? 1 : 0;
      if (aAuto !== bAuto) return aAuto - bAuto;
      const aMatch = matchesCurrentVoiceover(a, currentVoiceover) ? 1 : 0;
      const bMatch = matchesCurrentVoiceover(b, currentVoiceover) ? 1 : 0;
      return bMatch - aMatch;
    });
  }, [activeLangCode, currentVoiceover, externalTracks]);

  const activeLangTitle = useMemo(() => {
    const primary = PRIMARY_LANGS.find((l) => l.code === activeLangCode);
    if (primary) return tr(primary.labelRu, primary.labelEn);
    return langStats.get(activeLangCode)?.label || activeLangCode.toUpperCase();
  }, [activeLangCode, langStats, tr]);

  const openStyleScreen = () => {
    setPrevScreenBeforeStyle(screen === 'style' ? 'main' : screen);
    setScreen('style');
  };

  const openLangTracks = (langCode: string) => {
    setActiveLangCode(langCode);
    setScreen('lang-tracks');
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const ok = await loadLocalFile(file);
    if (ok) onClose();
  };

  const renderFooter = (withStepper: boolean) => (
    <div className="vdp-sub-footer-divider">
      <input
        ref={fileInputRef}
        type="file"
        accept=".srt,.vtt,.ass,.ssa"
        className="vdp-sub-file-input"
        onChange={(e) => {
          void handleFileChange(e);
        }}
      />
      <button
        type="button"
        className="vdp-settings-item"
        onClick={() => fileInputRef.current?.click()}
      >
        <span className="vdp-settings-item-label">
          <span className="vdp-settings-check">
            <IconUpload size={15} stroke={1.8} />
          </span>
          {tr('Загрузить файл', 'Upload file')}
        </span>
      </button>

      {withStepper ? (
        <div className={`vdp-settings-item vdp-sub-timing-row${!activeTrack ? ' is-disabled' : ''}`}>
          <button
            type="button"
            className="vdp-settings-item-label vdp-sub-timing-btn"
            disabled={!activeTrack}
            onClick={() => {
              onClose();
              onOpenSyncEditor();
            }}
          >
            <span className="vdp-settings-check">
              <IconClock size={15} stroke={1.8} />
            </span>
            {tr('Тайминг', 'Timing')}
          </button>

          <div className="vdp-sub-stepper">
            <button
              type="button"
              className="vdp-sub-step-btn"
              disabled={!activeTrack}
              onClick={() => nudgeOffset(-0.5)}
              aria-label={tr('Раньше на 0.5с', 'Earlier 0.5s')}
            >
              −
            </button>
            <button
              type="button"
              className="vdp-sub-step-val"
              disabled={!activeTrack}
              onClick={() => {
                onClose();
                onOpenSyncEditor();
              }}
              title={tr('Открыть редактор тайминга', 'Open sync editor')}
            >
              {formatOffsetShort(offsetSec)}
            </button>
            <button
              type="button"
              className="vdp-sub-step-btn"
              disabled={!activeTrack}
              onClick={() => nudgeOffset(0.5)}
              aria-label={tr('Позже на 0.5с', 'Later 0.5s')}
            >
              +
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          className="vdp-settings-item"
          disabled={!activeTrack}
          onClick={() => {
            onClose();
            onOpenSyncEditor();
          }}
        >
          <span className="vdp-settings-item-label">
            <span className="vdp-settings-check">
              <IconClock size={15} stroke={1.8} />
            </span>
            {tr('Тайминг', 'Timing')}
          </span>
          <span className="vdp-settings-item-value">
            <span className="vdp-settings-submeta">{formatOffsetShort(offsetSec)}</span>
            <IconChevronRight size={15} stroke={1.75} />
          </span>
        </button>
      )}
    </div>
  );

  /* ─── Screen 3: Параметры (Style) ─── */
  if (screen === 'style') {
    return (
      <div className="vdp-settings-popover vdp-sub-menu-popover">
        <div className="vdp-settings-header vdp-sub-header-split">
          <div className="vdp-sub-header-left">
            <button
              type="button"
              className="vdp-settings-back"
              onClick={() => setScreen(prevScreenBeforeStyle)}
              aria-label={tr('Назад', 'Back')}
            >
              <IconChevronLeft size={16} stroke={1.75} />
            </button>
            <span className="vdp-settings-title">{tr('Параметры', 'Options')}</span>
          </div>
          <button type="button" className="vdp-sub-header-link" onClick={resetStyle}>
            {tr('Сбросить', 'Reset')}
          </button>
        </div>

        <div className="vdp-sub-style-body">
          <div className="vdp-sub-style-line">
            <span className="vdp-sub-style-name">{tr('Размер', 'Size')}</span>
            <div className="vdp-sub-btn-group">
              {FONT_SIZE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  className={`vdp-sub-size-btn${style.fontSize === opt.value ? ' is-active' : ''}`}
                  style={{ fontSize: `${opt.fontSizePx}px` }}
                  onClick={() => updateStyle({ fontSize: opt.value })}
                >
                  A
                </button>
              ))}
            </div>
          </div>

          <div className="vdp-sub-style-line">
            <span className="vdp-sub-style-name">{tr('Фон', 'Background')}</span>
            <div className="vdp-sub-btn-group">
              {BACKGROUND_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  className={`vdp-sub-bg-btn${style.background === opt.value ? ' is-active' : ''}`}
                  onClick={() => updateStyle({ background: opt.value })}
                >
                  {tr(opt.labelRu, opt.labelEn)}
                </button>
              ))}
            </div>
          </div>

          <div className="vdp-sub-style-line">
            <span className="vdp-sub-style-name">{tr('Цвет', 'Color')}</span>
            <div className="vdp-sub-swatch-group">
              {COLOR_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  className={`vdp-sub-swatch${style.color === opt.value ? ' is-active' : ''}`}
                  style={{ background: opt.value }}
                  title={tr(opt.labelRu, opt.labelEn)}
                  aria-label={tr(opt.labelRu, opt.labelEn)}
                  onClick={() => updateStyle({ color: opt.value })}
                />
              ))}
            </div>
          </div>

          <div className="vdp-sub-style-slider-wrap">
            <div className="vdp-sub-style-line">
              <span className="vdp-sub-style-name">{tr('Отступ снизу', 'Bottom margin')}</span>
              <span className="vdp-settings-submeta">{style.bottomMargin}px</span>
            </div>
            <input
              type="range"
              min={0}
              max={120}
              step={2}
              value={style.bottomMargin}
              onChange={(e) => updateStyle({ bottomMargin: Number(e.target.value) })}
              className="vdp-sub-slider"
            />
          </div>
        </div>
      </div>
    );
  }

  /* ─── Screen 2: Tracks of Selected Language ─── */
  if (screen === 'lang-tracks') {
    return (
      <div className="vdp-settings-popover vdp-sub-menu-popover">
        <div className="vdp-settings-header vdp-sub-header-split">
          <div className="vdp-sub-header-left">
            <button
              type="button"
              className="vdp-settings-back"
              onClick={() => setScreen('main')}
              aria-label={tr('Назад', 'Back')}
            >
              <IconChevronLeft size={16} stroke={1.75} />
            </button>
            <span className="vdp-settings-title">{activeLangTitle}</span>
          </div>
          <button type="button" className="vdp-sub-header-link" onClick={openStyleScreen}>
            {tr('Параметры', 'Options')}
          </button>
        </div>

        <div className="vdp-settings-scroll">
          {filteredEmbeddedTracks.map((sub) => {
            const label =
              sub.title ||
              `${activeLangTitle}${sub.subIndex >= 1000 ? '' : ` #${sub.subIndex + 1}`}`;
            const isSelected =
              activeTrack?.kind === 'embedded' && activeTrack.subIndex === sub.subIndex;
            return (
              <button
                key={`emb-${sub.subIndex}`}
                type="button"
                className={`vdp-settings-item${isSelected ? ' is-selected-row' : ''}`}
                disabled={isLoadingTrack}
                onClick={async () => {
                  const ok = await selectEmbeddedTrack(sub.subIndex);
                  if (ok) {
                    onOsd(tr(`Субтитры: ${label}`, `Subtitles: ${label}`));
                  }
                }}
              >
                <span className="vdp-settings-item-label vdp-sub-label-wrap">
                  <span className="vdp-settings-check">
                    {isSelected && <IconCheck size={15} stroke={2} />}
                  </span>
                  <span className="vdp-sub-track-name">{label}</span>
                </span>
                <span className="vdp-sub-tag">
                  {sub.subIndex >= 1000 ? (sub.codec || 'SRT').toUpperCase() : tr('Видео', 'Video')}
                </span>
              </button>
            );
          })}

          {filteredExternalTracks.map((item) => {
            const isSelected =
              activeTrack?.kind === 'external' && activeTrack.externalId === item.id;
            const providerLabel =
              item.provider === 'opensubtitles'
                ? 'OS'
                : item.provider === 'subdl'
                  ? 'SubDL'
                  : 'Wyzie';
            const displayName = item.isAutoTranslated
              ? `${activeLangTitle} (${tr('авто', 'auto')})`
              : item.releaseLabel || item.fileName;

            return (
              <button
                key={item.id}
                type="button"
                className={`vdp-settings-item${isSelected ? ' is-selected-row' : ''}`}
                disabled={isLoadingTrack}
                onClick={async () => {
                  const ok = await selectExternalTrack(item);
                  if (ok) {
                    onOsd(tr(`Субтитры: ${activeLangTitle}`, `Subtitles: ${activeLangTitle}`));
                  }
                }}
              >
                <span className="vdp-settings-item-label vdp-sub-label-wrap">
                  <span className="vdp-settings-check">
                    {isSelected && <IconCheck size={15} stroke={2} />}
                  </span>
                  <span className="vdp-sub-track-name" title={item.fileName}>
                    {displayName}
                  </span>
                </span>
                <span className="vdp-sub-tags-right">
                  {item.isAutoTranslated && (
                    <span className="vdp-sub-tag is-auto">
                      {tr('Автоперевод', 'Auto')}
                    </span>
                  )}
                  <span className="vdp-sub-tag">{providerLabel}</span>
                </span>
              </button>
            );
          })}

          {filteredEmbeddedTracks.length === 0 && filteredExternalTracks.length === 0 && (
            <div className="vdp-sub-empty-note">
              {isSearchingExternal
                ? tr('Поиск субтитров...', 'Searching subtitles...')
                : tr('Нет дорожек для этого языка', 'No tracks for this language')}
            </div>
          )}
        </div>

        {renderFooter(true)}
      </div>
    );
  }

  /* ─── Screen 4: All Languages ─── */
  if (screen === 'all-langs') {
    return (
      <div className="vdp-settings-popover vdp-sub-menu-popover">
        <div className="vdp-settings-header vdp-sub-header-split">
          <div className="vdp-sub-header-left">
            <button
              type="button"
              className="vdp-settings-back"
              onClick={() => setScreen('main')}
              aria-label={tr('Назад', 'Back')}
            >
              <IconChevronLeft size={16} stroke={1.75} />
            </button>
            <span className="vdp-settings-title">{tr('Все языки', 'All languages')}</span>
          </div>
          <button type="button" className="vdp-sub-header-link" onClick={openStyleScreen}>
            {tr('Параметры', 'Options')}
          </button>
        </div>

        <div className="vdp-settings-scroll">
          {allLanguages.map((langInfo) => {
            const isSelected = activeTrackLang === langInfo.code;
            return (
              <button
                key={langInfo.code}
                type="button"
                className={`vdp-settings-item${isSelected ? ' is-selected-row' : ''}`}
                onClick={() => openLangTracks(langInfo.code)}
              >
                <span className="vdp-settings-item-label">
                  <span className="vdp-settings-check">
                    {isSelected && <IconCheck size={15} stroke={2} />}
                  </span>
                  {langInfo.label}
                </span>
                <span className="vdp-settings-item-value">
                  <span className="vdp-settings-submeta">
                    {isSelected && activeProviderLabel
                      ? `${langInfo.count} · ${activeProviderLabel}`
                      : langInfo.count}
                  </span>
                  <IconChevronRight size={15} stroke={1.75} />
                </span>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  /* ─── Screen 1: Main Subtitles View ─── */
  return (
    <div className="vdp-settings-popover vdp-sub-menu-popover">
      <div className="vdp-settings-header vdp-sub-header-split">
        <span className="vdp-settings-title">{tr('Субтитры', 'Subtitles')}</span>
        <button type="button" className="vdp-sub-header-link" onClick={openStyleScreen}>
          {tr('Параметры', 'Options')}
        </button>
      </div>

      <div className="vdp-settings-scroll">
        <button
          type="button"
          className={`vdp-settings-item${activeTrack === null ? ' is-selected-row' : ''}`}
          onClick={() => {
            disableSubtitles();
            onClose();
            onOsd(tr('Субтитры: Выкл', 'Subtitles: Off'));
          }}
        >
          <span className="vdp-settings-item-label">
            <span className="vdp-settings-check">
              {activeTrack === null && <IconCheck size={15} stroke={2} />}
            </span>
            {tr('Выкл.', 'Off')}
          </span>
        </button>

        {activeTrack?.kind === 'local' && (
          <div className="vdp-settings-item is-selected-row">
            <span className="vdp-settings-item-label vdp-sub-label-wrap">
              <span className="vdp-settings-check">
                <IconCheck size={15} stroke={2} />
              </span>
              <span className="vdp-sub-track-name">{activeTrack.label}</span>
            </span>
            <span className="vdp-sub-tag">{tr('Файл', 'File')}</span>
          </div>
        )}

        {primaryLanguageRows.map((row) => {
          const isSelected = activeTrackLang === row.code;
          return (
            <button
              key={row.code}
              type="button"
              className={`vdp-settings-item${isSelected ? ' is-selected-row' : ''}`}
              onClick={() => openLangTracks(row.code)}
            >
              <span className="vdp-settings-item-label">
                <span className="vdp-settings-check">
                  {isSelected && <IconCheck size={15} stroke={2} />}
                </span>
                {row.label}
              </span>
              <span className="vdp-settings-submeta">
                {isSelected && activeProviderLabel
                  ? `${row.count} · ${activeProviderLabel}`
                  : row.count}
              </span>
            </button>
          );
        })}

        {activeTrackLang && !PRIMARY_LANG_CODES.has(activeTrackLang) && (
          <button
            type="button"
            className="vdp-settings-item is-selected-row"
            onClick={() => openLangTracks(activeTrackLang)}
          >
            <span className="vdp-settings-item-label">
              <span className="vdp-settings-check">
                <IconCheck size={15} stroke={2} />
              </span>
              {langStats.get(activeTrackLang)?.label || activeTrackLang.toUpperCase()}
            </span>
            <span className="vdp-settings-submeta">
              {`${langStats.get(activeTrackLang)?.count || 1} · ${activeProviderLabel}`}
            </span>
          </button>
        )}

        {extraLanguages.length > 0 && (
          <button
            type="button"
            className="vdp-settings-item"
            onClick={() => setScreen('all-langs')}
          >
            <span className="vdp-settings-item-label">
              <span className="vdp-settings-check" />
              {tr('Все языки', 'All languages')}
            </span>
            <span className="vdp-settings-item-value">
              <span className="vdp-settings-submeta">{extraLanguages.length}</span>
              <IconChevronRight size={15} stroke={1.75} />
            </span>
          </button>
        )}

        {isSearchingExternal && primaryLanguageRows.length === 0 && (
          <div className="vdp-sub-empty-note">
            {tr('Поиск субтитров...', 'Searching subtitles...')}
          </div>
        )}

        {!isSearchingExternal &&
          error &&
          primaryLanguageRows.length === 0 &&
          extraLanguages.length === 0 && (
            <div className="vdp-sub-empty-note">{error}</div>
          )}
      </div>

      {renderFooter(false)}
    </div>
  );
};
