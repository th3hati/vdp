import React, { useEffect, useRef, useState } from 'react';
import {
  IconBan,
  IconBookmark,
  IconBookmarkFilled,
  IconCheck,
  IconClock,
  IconEye,
  IconFolderPlus,
  IconPlus,
  IconX,
} from '@tabler/icons-react';
import { CubCatalogItem } from '../utils/torrentResolver';
import {
  FavoriteCategory,
  addItemToFavoriteCategory,
  createFavoriteCategory,
  getFavoriteCategories,
  getItemFavoriteCategoryIds,
  removeItemFromFavoriteCategory,
} from '../utils/storage';
import { useI18n } from '../utils/i18n';
import { useLocalizedTitle } from '../utils/localizedTitles';

const STATUS_OPTIONS = [
  { key: 'watching', label: 'Смотрю', labelEn: 'Watching', labelPl: 'Oglądam', labelUk: 'Дивлюся', icon: <IconEye size={15} stroke={1.85} /> },
  { key: 'planned', label: 'Хочу посмотреть', labelEn: 'Plan to watch', labelPl: 'Planowane', labelUk: 'Хочу подивитися', icon: <IconClock size={15} stroke={1.85} /> },
  { key: 'completed', label: 'Просмотрено', labelEn: 'Completed', labelPl: 'Obejrzane', labelUk: 'Переглянуто', icon: <IconCheck size={15} stroke={2} /> },
  { key: 'dropped', label: 'Брошено', labelEn: 'Dropped', labelPl: 'Porzucone', labelUk: 'Кинуто', icon: <IconBan size={15} stroke={1.85} /> },
] as const;

const STATUS_NAME_SET = new Set(STATUS_OPTIONS.map((o) => o.label.toLowerCase()));

interface FavoriteCategoryModalProps {
  item: CubCatalogItem | null;
  onClose: () => void;
  onChanged: () => void;
}

export const FavoriteCategoryModal: React.FC<FavoriteCategoryModalProps> = ({
  item,
  onClose,
  onChanged,
}) => {
  const { tr, pick } = useI18n();
  const localizedTitle = useLocalizedTitle(item, tr('Без названия', 'Untitled'));
  const [newName, setNewName] = useState('');
  const [categories, setCategories] = useState<FavoriteCategory[]>([]);
  const [itemCatIds, setItemCatIds] = useState<string[]>([]);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const syncLocal = (targetItem: CubCatalogItem) => {
    setCategories(getFavoriteCategories());
    setItemCatIds(getItemFavoriteCategoryIds(targetItem));
  };

  useEffect(() => {
    if (!item) return;
    setNewName('');
    syncLocal(item);
    const timer = window.setTimeout(() => inputRef.current?.focus(), 40);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [item, onClose]);

  if (!item) return null;

  const title = localizedTitle || tr('Без названия', 'Untitled');

  const activeStatusLabel =
    STATUS_OPTIONS.find((opt) => {
      const cat = categories.find(
        (c) => c.name.trim().toLowerCase() === opt.label.toLowerCase()
      );
      return cat ? itemCatIds.includes(cat.id) : false;
    })?.label ?? null;

  const defaultFavCategory = categories.find(
    (c) => c.id === 'default' || c.name.trim().toLowerCase() === 'избранное'
  );
  const isInDefaultFav = defaultFavCategory ? itemCatIds.includes(defaultFavCategory.id) : false;

  const customCategories = categories.filter((c) => {
    const lower = c.name.trim().toLowerCase();
    return !STATUS_NAME_SET.has(lower) && c.id !== 'default' && lower !== 'избранное';
  });

  const handleToggleDefaultFav = () => {
    if (defaultFavCategory) {
      if (isInDefaultFav) {
        removeItemFromFavoriteCategory(item, defaultFavCategory.id);
      } else {
        addItemToFavoriteCategory(item, defaultFavCategory.id);
      }
    } else {
      createFavoriteCategory('Избранное', item);
    }
    syncLocal(item);
    onChanged();
  };

  const handleCreateAndAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) {
      inputRef.current?.focus();
      return;
    }
    createFavoriteCategory(trimmed, item);
    onChanged();
    onClose();
  };

  const handleToggleStatus = (label: (typeof STATUS_OPTIONS)[number]['label']) => {
    const isSame = activeStatusLabel === label;
    for (const opt of STATUS_OPTIONS) {
      const cat = categories.find(
        (c) => c.name.trim().toLowerCase() === opt.label.toLowerCase()
      );
      if (cat && (opt.label !== label || isSame)) {
        removeItemFromFavoriteCategory(item, cat.id);
      }
    }

    if (!isSame) {
      const targetCat = getFavoriteCategories().find(
        (c) => c.name.trim().toLowerCase() === label.toLowerCase()
      );
      if (targetCat) {
        addItemToFavoriteCategory(item, targetCat.id);
      } else {
        createFavoriteCategory(label, item);
      }
    }

    syncLocal(item);
    onChanged();
    onClose();
  };

  const handleToggleCategory = (catId: string) => {
    const isAlreadyIn = itemCatIds.includes(catId);
    if (isAlreadyIn) {
      removeItemFromFavoriteCategory(item, catId);
      syncLocal(item);
      onChanged();
    } else {
      addItemToFavoriteCategory(item, catId);
      onChanged();
      onClose();
    }
  };

  return (
    <div
      className="vdp-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label={tr('В списки', 'Add to lists')}
    >
      <div className="vdp-modal-card vdp-fav-modal-card">
        <div className="vdp-modal-header">
          <div className="vdp-modal-header-left">
            <div className="vdp-modal-title-wrap">
              <h2 className="vdp-modal-title">{tr('В списки', 'Add to lists')}</h2>
              <div className="vdp-modal-subtitle">{title}</div>
            </div>
          </div>
          <button
            type="button"
            className="vdp-modal-icon-btn"
            onClick={onClose}
            aria-label={tr('Закрыть', 'Close')}
          >
            <IconX size={18} stroke={1.85} />
          </button>
        </div>

        <div className="vdp-modal-body">
          <form className="vdp-settings-modal-field" onSubmit={handleCreateAndAdd}>
            <label className="vdp-settings-modal-label" htmlFor="vdp-fav-new-cat-input">
              {tr('Новый список', 'New list')}
            </label>
            <div className="vdp-fav-create-row">
              <input
                ref={inputRef}
                id="vdp-fav-new-cat-input"
                type="text"
                className="vdp-settings-modal-input"
                placeholder={tr('Название списка', 'List name')}
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                maxLength={50}
              />
              <button type="submit" className="vdp-random-action-btn primary vdp-fav-create-btn">
                <IconFolderPlus size={16} stroke={1.85} />
                <span>{tr('Создать', 'Create')}</span>
              </button>
              <button
                type="button"
                className={`vdp-fav-quick-bookmark-btn${isInDefaultFav ? ' active' : ''}`}
                onClick={handleToggleDefaultFav}
                title={
                  isInDefaultFav
                    ? tr('Убрать из Избранного', 'Remove from Favorites')
                    : tr('Добавить в Избранное', 'Add to Favorites')
                }
                aria-label={
                  isInDefaultFav
                    ? tr('Убрать из Избранного', 'Remove from Favorites')
                    : tr('Добавить в Избранное', 'Add to Favorites')
                }
                aria-pressed={isInDefaultFav}
              >
                {isInDefaultFav ? (
                  <IconBookmarkFilled size={18} />
                ) : (
                  <IconBookmark size={18} stroke={1.85} />
                )}
              </button>
            </div>
          </form>

          <div className="vdp-settings-modal-field">
            <span className="vdp-settings-modal-label">
              {tr('Статус просмотра', 'Watch status')}
            </span>
            <div className="vdp-fav-status-grid">
              {STATUS_OPTIONS.map((opt) => {
                const active = activeStatusLabel === opt.label;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    className={`vdp-fav-status-chip${active ? ' active' : ''}`}
                    onClick={() => handleToggleStatus(opt.label)}
                  >
                    {opt.icon}
                    <span>{pick(opt.label, opt.labelEn, opt.labelPl, opt.labelUk)}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {customCategories.length > 0 && (
            <div className="vdp-settings-modal-field">
              <span className="vdp-settings-modal-label">
                {tr('Созданные списки', 'Custom lists')}
              </span>
              <div className="vdp-fav-cat-list">
                {customCategories.map((cat) => {
                  const inCat = itemCatIds.includes(cat.id);
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      className={`vdp-modal-option vdp-fav-cat-option${inCat ? ' is-recommended' : ''}`}
                      onClick={() => handleToggleCategory(cat.id)}
                    >
                      <span className="vdp-modal-option-main">
                        <span className="vdp-modal-option-title">{cat.name}</span>
                        <span className="vdp-modal-pill">{cat.items.length}</span>
                      </span>
                      <span className="vdp-modal-option-meta">
                        {inCat ? (
                          <span className="vdp-fav-cat-status active">
                            <IconCheck size={15} stroke={2} />
                            <span>{tr('В списке', 'In list')}</span>
                          </span>
                        ) : (
                          <span className="vdp-fav-cat-status">
                            <IconPlus size={15} stroke={2} />
                            <span>{tr('Добавить', 'Add')}</span>
                          </span>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
