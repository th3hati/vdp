import React from 'react';
import { IconCheck, IconChevronLeft, IconChevronRight } from '@tabler/icons-react';
import { useI18n } from '../../../utils/i18n';

export type SettingsMenuView =
  | 'closed'
  | 'main'
  | 'audio'
  | 'quality'
  | 'subtitles'
  | 'speed';

export const MenuHeader: React.FC<{ title: string; onBack: () => void }> = ({
  title,
  onBack,
}) => {
  const { tr } = useI18n();
  return (
    <div className="vdp-settings-header">
      <button
        type="button"
        className="vdp-settings-back"
        onClick={onBack}
        aria-label={tr('Назад', 'Back')}
      >
        <IconChevronLeft size={16} stroke={1.75} />
      </button>
      <span className="vdp-settings-title">{title}</span>
    </div>
  );
};

export interface OptionItem {
  key: string;
  label: string;
  selected: boolean;
  meta?: string;
  onSelect: () => void;
}

export interface OptionGroup {
  key: string;
  label?: string;
  items: OptionItem[];
}

export const MenuOptionList: React.FC<{
  title: string;
  onBack: () => void;
  groups: OptionGroup[];
}> = ({ title, onBack, groups }) => (
  <>
    <MenuHeader title={title} onBack={onBack} />
    <div className="vdp-settings-scroll">
      {groups.map((group) => (
        <React.Fragment key={group.key}>
          {group.label && <div className="vdp-settings-group-label">{group.label}</div>}
          {group.items.map((item) => (
            <button
              key={item.key}
              type="button"
              className="vdp-settings-item"
              onClick={item.onSelect}
            >
              <span className="vdp-settings-item-label">
                <span className="vdp-settings-check">
                  {item.selected && <IconCheck size={15} stroke={2} />}
                </span>
                {item.label}
              </span>
              {item.meta && <span className="vdp-settings-submeta">{item.meta}</span>}
            </button>
          ))}
        </React.Fragment>
      ))}
    </div>
  </>
);

export interface MainMenuRow {
  key: string;
  label: string;
  value: string;
  valueTitle?: string;
  hasChevron?: boolean;
  onClick: () => void;
}

export const MainMenuList: React.FC<{ rows: MainMenuRow[] }> = ({ rows }) => (
  <>
    {rows.map((row) => (
      <button
        key={row.key}
        type="button"
        className="vdp-settings-item"
        onClick={row.onClick}
      >
        <span className="vdp-settings-item-label">{row.label}</span>
        <span className="vdp-settings-item-value">
          {row.valueTitle ? (
            <span className="vdp-settings-item-value-text" title={row.valueTitle}>
              {row.value}
            </span>
          ) : (
            row.value
          )}
          {row.hasChevron !== false && <IconChevronRight size={15} stroke={1.75} />}
        </span>
      </button>
    ))}
  </>
);
