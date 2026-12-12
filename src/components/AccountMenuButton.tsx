import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { User } from 'firebase/auth';
import {
  IconLogin,
  IconLogout,
  IconShieldCheck,
  IconUser,
  IconUserCheck,
  IconUserPlus,
} from '@tabler/icons-react';
import { checkIsCurrentUserAdmin } from '../utils/appConfig';
import {
  resolveProfileMediaUrl,
  subscribeProfileAvatarChange,
  subscribeUserProfile,
} from '../utils/profileSync';
import { useI18n } from '../utils/i18n';

interface AccountMenuButtonProps {
  user: User | null;
  isAdmin?: boolean;
  onOpenAuthPage: (mode: 'login' | 'register') => void;
  onOpenAdminPanel?: () => void;
  onSignOut: () => Promise<void> | void;
}

export interface AccountPopoverPosition {
  top: number;
  left: number;
}

export function computeAccountPopoverPosition(
  triggerRect: { left: number; right: number; bottom: number },
  viewportWidth: number,
  popoverWidth = 260,
  margin = 12
): AccountPopoverPosition {
  const safeMaxLeft = Math.max(margin, viewportWidth - popoverWidth - margin);
  const rightAlignedLeft = triggerRect.right - popoverWidth;
  const preferredLeft =
    rightAlignedLeft >= margin ? rightAlignedLeft : Math.max(margin, triggerRect.left);
  return {
    top: triggerRect.bottom + 10,
    left: Math.min(safeMaxLeft, Math.max(margin, preferredLeft)),
  };
}

export const AccountMenuButton: React.FC<AccountMenuButtonProps> = ({
  user,
  isAdmin,
  onOpenAuthPage,
  onOpenAdminPanel,
  onSignOut,
}) => {
  const [isAccountMenuOpen, setIsAccountMenuOpen] = useState(false);
  const [avatarError, setAvatarError] = useState(false);
  const [profileAvatarUrl, setProfileAvatarUrl] = useState<string | null>(null);
  const [detectedAdmin, setDetectedAdmin] = useState(false);

  useEffect(() => {
    if (typeof isAdmin === 'boolean') {
      setDetectedAdmin(isAdmin);
      return;
    }
    let cancelled = false;
    if (!user) {
      setDetectedAdmin(false);
      return;
    }
    void checkIsCurrentUserAdmin(user).then((ok) => {
      if (!cancelled) setDetectedAdmin(ok);
    });
    return () => {
      cancelled = true;
    };
  }, [user, isAdmin]);

  const effectivePhotoUrl = profileAvatarUrl ?? '';

  useEffect(() => {
    setAvatarError(false);
  }, [effectivePhotoUrl]);

  useEffect(() => {
    let cancelled = false;
    if (!user?.uid) {
      setProfileAvatarUrl(null);
      return;
    }
    const uid = user.uid;
    const unsubProfile = subscribeUserProfile(uid, (prof) => {
      if (cancelled) return;
      const raw = prof ? prof.photoURL || '' : user.photoURL || '';
      if (!raw) {
        setProfileAvatarUrl('');
        return;
      }
      void resolveProfileMediaUrl(uid, raw)
        .then((resolved) => {
          if (!cancelled) {
            setProfileAvatarUrl(resolved);
          }
        })
        .catch(() => {});
    });

    const unsub = subscribeProfileAvatarChange((changedUid, resolvedUrl) => {
      if (changedUid === uid) {
        setProfileAvatarUrl(resolvedUrl);
      }
    });

    return () => {
      cancelled = true;
      unsubProfile();
      unsub();
    };
  }, [user?.uid, user?.photoURL]);
  const [accountPopoverPos, setAccountPopoverPos] = useState<AccountPopoverPosition | null>(
    null
  );
  const accountMenuRef = useRef<HTMLDivElement | null>(null);
  const accountBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!isAccountMenuOpen) return;
    const updatePosition = () => {
      const rect = accountBtnRef.current?.getBoundingClientRect();
      if (!rect) return;
      const measuredWidth = accountMenuRef.current?.offsetWidth || 260;
      setAccountPopoverPos(
        computeAccountPopoverPosition(rect, window.innerWidth, measuredWidth, 12)
      );
    };
    updatePosition();
    const handleOutsideClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        accountMenuRef.current?.contains(target) ||
        accountBtnRef.current?.contains(target)
      ) {
        return;
      }
      setIsAccountMenuOpen(false);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsAccountMenuOpen(false);
      }
    };
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isAccountMenuOpen]);

  // Re-measure right after the portal mounts so actual popover width (~210px vs 260px fallback) aligns flush under avatar
  useLayoutEffect(() => {
    if (!isAccountMenuOpen || !accountMenuRef.current || !accountBtnRef.current) return;
    const rect = accountBtnRef.current.getBoundingClientRect();
    const measuredWidth = accountMenuRef.current.offsetWidth;
    if (!measuredWidth) return;
    const nextPos = computeAccountPopoverPosition(rect, window.innerWidth, measuredWidth, 12);
    setAccountPopoverPos((prev) =>
      prev && Math.abs(prev.left - nextPos.left) < 1 && Math.abs(prev.top - nextPos.top) < 1
        ? prev
        : nextPos
    );
  }, [isAccountMenuOpen, Boolean(accountPopoverPos)]);

  const { tr } = useI18n();
  const userLabel = user?.displayName || user?.email || tr('Аккаунт', 'Account');

  return (
    <>
      <button
        ref={accountBtnRef}
        type="button"
        className={`vdp-account-btn${isAccountMenuOpen ? ' active' : ''}${user ? ' signed-in' : ''}`}
        onClick={() => setIsAccountMenuOpen((prev) => !prev)}
        aria-haspopup="menu"
        aria-expanded={isAccountMenuOpen}
        aria-label={user ? `${tr('Аккаунт', 'Account')}: ${userLabel}` : tr('Аккаунт', 'Account')}
        title={user ? userLabel : tr('Аккаунт', 'Account')}
      >
        {effectivePhotoUrl && !avatarError ? (
          <img
            src={effectivePhotoUrl}
            alt={userLabel}
            className="vdp-account-avatar-img"
            referrerPolicy="no-referrer"
            onError={() => setAvatarError(true)}
          />
        ) : user ? (
          <IconUserCheck size={17} stroke={1.85} />
        ) : (
          <IconUser size={17} stroke={1.85} />
        )}
      </button>

      {isAccountMenuOpen &&
        accountPopoverPos &&
        createPortal(
          <div
            ref={accountMenuRef}
            className="vdp-account-popover"
            style={{
              top: `${accountPopoverPos.top}px`,
              left: `${accountPopoverPos.left}px`,
              right: 'auto',
            }}
            role="menu"
            aria-label={tr('Меню аккаунта', 'Account menu')}
          >
            {user ? (
              <>
                <div className="vdp-account-popover-user">
                  <div className="vdp-account-popover-name">
                    {user.displayName || tr('Аккаунт', 'Account')}
                  </div>
                  {user.email && <div className="vdp-account-popover-email">{user.email}</div>}
                </div>
                <button
                  type="button"
                  className="vdp-account-popover-btn"
                  role="menuitem"
                  onClick={() => {
                    setIsAccountMenuOpen(false);
                    onOpenAuthPage('login');
                  }}
                >
                  <IconUser size={16} stroke={1.85} />
                  <span>{tr('Аккаунт', 'Account')}</span>
                </button>
                {detectedAdmin && (
                  <button
                    type="button"
                    className="vdp-account-popover-btn"
                    role="menuitem"
                    onClick={() => {
                      setIsAccountMenuOpen(false);
                      if (onOpenAdminPanel) {
                        onOpenAdminPanel();
                      } else {
                        window.dispatchEvent(new CustomEvent('vdp:open-admin'));
                      }
                    }}
                  >
                    <IconShieldCheck size={16} stroke={1.85} />
                    <span>{tr('Админ-панель', 'Admin panel')}</span>
                  </button>
                )}
                <button
                  type="button"
                  className="vdp-account-popover-btn"
                  role="menuitem"
                  onClick={() => {
                    setIsAccountMenuOpen(false);
                    void onSignOut();
                  }}
                >
                  <IconLogout size={16} stroke={1.85} />
                  <span>{tr('Выйти', 'Sign out')}</span>
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="vdp-account-popover-btn"
                  role="menuitem"
                  onClick={() => {
                    setIsAccountMenuOpen(false);
                    onOpenAuthPage('login');
                  }}
                >
                  <IconLogin size={16} stroke={1.85} />
                  <span>{tr('Войти в Аккаунт', 'Sign in')}</span>
                </button>
                <button
                  type="button"
                  className="vdp-account-popover-btn"
                  role="menuitem"
                  onClick={() => {
                    setIsAccountMenuOpen(false);
                    onOpenAuthPage('register');
                  }}
                >
                  <IconUserPlus size={16} stroke={1.85} />
                  <span>{tr('Создать Аккаунт', 'Create account')}</span>
                </button>
              </>
            )}
          </div>,
          document.body
        )}
    </>
  );
};
