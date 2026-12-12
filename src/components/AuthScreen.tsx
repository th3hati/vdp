import React, { useEffect, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  updateProfile,
} from 'firebase/auth';
import {
  IconArrowLeft,
  IconCheck,
  IconEye,
  IconEyeOff,
  IconMail,
} from '@tabler/icons-react';
import { auth, getFirebaseAuthErrorMessage, googleProvider } from '../firebase';
import { RobotCheck } from './RobotCheck';
import { SiteFooter, type SiteFooterJutsuNav } from './SiteFooter';
import { useI18n } from '../utils/i18n';

type AuthViewMode = 'login' | 'register' | 'reset';

interface AuthScreenProps {
  initialMode: 'login' | 'register';
  onBack: () => void;
  onAuthSuccess: () => void;
  onOpenBugReport?: () => void;
  onOpenLegal?: () => void;
  currentVersion?: string | null;
  onNavigateVersion?: () => void;
  jutsuNav?: SiteFooterJutsuNav;
}

const GoogleIcon: React.FC = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
    <path
      fill="#EA4335"
      d="M12 10.2v3.9h5.5c-.2 1.3-1.5 3.8-5.5 3.8-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.9 1.5l2.7-2.6C16.9 3.2 14.7 2.2 12 2.2 6.6 2.2 2.2 6.6 2.2 12s4.4 9.8 9.8 9.8c5.7 0 9.4-4 9.4-9.6 0-.6-.1-1.1-.2-1.6H12z"
    />
    <path
      fill="#34A853"
      d="M3.3 7.3l3.2 2.3C7.4 7.4 9.5 6 12 6c1.9 0 3.1.8 3.9 1.5l2.7-2.6C16.9 3.2 14.7 2.2 12 2.2 8.2 2.2 4.9 4.3 3.3 7.3z"
    />
    <path
      fill="#FBBC05"
      d="M12 21.8c2.6 0 4.9-.9 6.5-2.4l-3-2.5c-.8.6-1.9 1-3.5 1-2.6 0-4.8-1.7-5.6-4.1l-3.2 2.5c1.6 3.2 4.9 5.5 8.8 5.5z"
    />
    <path
      fill="#4285F4"
      d="M21.4 12.2c0-.6-.1-1.1-.2-1.6H12v3.9h5.5c-.3 1.4-1.1 2.5-2.1 3.3l3 2.5c1.8-1.7 3-4.2 3-8.1z"
    />
  </svg>
);

export const AuthScreen: React.FC<AuthScreenProps> = ({
  initialMode,
  onBack,
  onAuthSuccess,
  onOpenBugReport,
  onOpenLegal,
  currentVersion,
  onNavigateVersion,
  jutsuNav,
}) => {
  const { tr } = useI18n();
  const [mode, setMode] = useState<AuthViewMode>(initialMode);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [robotVerified, setRobotVerified] = useState(false);
  const [robotResetSignal, setRobotResetSignal] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resetSentEmail, setResetSentEmail] = useState<string | null>(null);

  useEffect(() => {
    setMode(initialMode);
    setError(null);
    setResetSentEmail(null);
    setRobotVerified(false);
    setRobotResetSignal((s) => s + 1);
  }, [initialMode]);

  const switchMode = (nextMode: AuthViewMode) => {
    setMode(nextMode);
    setError(null);
    setResetSentEmail(null);
    setRobotVerified(false);
    setRobotResetSignal((s) => s + 1);
  };

  const handleGoogleAuth = async () => {
    setError(null);
    setGoogleLoading(true);
    try {
      await signInWithPopup(auth, googleProvider);
      onAuthSuccess();
    } catch (err) {
      setError(getFirebaseAuthErrorMessage(err));
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setResetSentEmail(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setError(tr('Введите электронную почту.', 'Enter your email address.'));
      return;
    }

    if (!robotVerified) {
      setError(tr('Подтвердите, что вы не робот.', 'Please confirm you are not a robot.'));
      return;
    }

    if (mode === 'reset') {
      setSubmitting(true);
      try {
        await sendPasswordResetEmail(auth, trimmedEmail);
        setResetSentEmail(trimmedEmail);
      } catch (err) {
        setError(getFirebaseAuthErrorMessage(err));
        setRobotVerified(false);
        setRobotResetSignal((s) => s + 1);
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (!password) {
      setError(tr('Введите пароль.', 'Enter your password.'));
      return;
    }

    if (mode === 'register') {
      const trimmedName = name.trim();
      if (!trimmedName) {
        setError(tr('Введите имя или никнейм.', 'Enter your name or nickname.'));
        return;
      }
      if (password.length < 6) {
        setError(
          tr(
            'Пароль должен содержать минимум 6 символов.',
            'Password must be at least 6 characters.'
          )
        );
        return;
      }
      if (password !== confirmPassword) {
        setError(tr('Пароли не совпадают.', 'Passwords do not match.'));
        return;
      }

      setSubmitting(true);
      try {
        const cred = await createUserWithEmailAndPassword(auth, trimmedEmail, password);
        await updateProfile(cred.user, { displayName: trimmedName });
        onAuthSuccess();
      } catch (err) {
        setError(getFirebaseAuthErrorMessage(err));
        setRobotVerified(false);
        setRobotResetSignal((s) => s + 1);
      } finally {
        setSubmitting(false);
      }
      return;
    }

    setSubmitting(true);
    try {
      await signInWithEmailAndPassword(auth, trimmedEmail, password);
      onAuthSuccess();
    } catch (err) {
      setError(getFirebaseAuthErrorMessage(err));
      setRobotVerified(false);
      setRobotResetSignal((s) => s + 1);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="vdp-wip-page vdp-auth-page">
      <div className="vdp-auth-center-wrap">
        <div className="vdp-wip-card vdp-auth-card">
        <button type="button" className="vdp-wip-back-btn" onClick={onBack}>
          <IconArrowLeft size={16} stroke={1.85} />
          <span>{tr('Назад в каталог', 'Back to catalog')}</span>
        </button>

        {mode !== 'reset' && (
          <div
            className="vdp-auth-tabs"
            role="tablist"
            aria-label={tr('Вход или регистрация', 'Sign in or sign up')}
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'login'}
              className={`vdp-auth-tab${mode === 'login' ? ' active' : ''}`}
              onClick={() => switchMode('login')}
            >
              {tr('Вход', 'Sign in')}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'register'}
              className={`vdp-auth-tab${mode === 'register' ? ' active' : ''}`}
              onClick={() => switchMode('register')}
            >
              {tr('Регистрация', 'Sign up')}
            </button>
          </div>
        )}

        <div className="vdp-auth-heading">
          <h1 className="vdp-wip-title">
            {mode === 'login' && tr('Вход в аккаунт', 'Sign in')}
            {mode === 'register' && tr('Создать аккаунт', 'Create account')}
            {mode === 'reset' && tr('Сброс пароля', 'Reset password')}
          </h1>
          <p className="vdp-wip-desc">
            {mode === 'login' &&
              tr(
                'Войдите через Google или с помощью почты и пароля.',
                'Sign in with Google or using your email and password.'
              )}
            {mode === 'register' &&
              tr(
                'Зарегистрируйтесь через Google или заполните форму ниже.',
                'Sign up with Google or fill out the form below.'
              )}
            {mode === 'reset' &&
              tr(
                'Укажите почту от аккаунта — мы отправим ссылку для сброса пароля.',
                'Enter your account email and we will send a password reset link.'
              )}
          </p>
        </div>

        {mode !== 'reset' && (
          <>
            <button
              type="button"
              className="vdp-auth-google-btn"
              onClick={handleGoogleAuth}
              disabled={googleLoading || submitting}
            >
              <GoogleIcon />
              <span>
                {googleLoading
                  ? tr('Подключение к Google...', 'Connecting to Google...')
                  : mode === 'login'
                    ? tr('Войти через Google', 'Sign in with Google')
                    : tr('Зарегистрироваться через Google', 'Sign up with Google')}
              </span>
            </button>

            <div className="vdp-auth-divider">
              <span>{tr('или', 'or')}</span>
            </div>
          </>
        )}

        <form className="vdp-auth-form" onSubmit={handleSubmit} noValidate>
          {mode === 'register' && (
            <label className="vdp-auth-field">
              <span className="vdp-auth-label">{tr('Имя', 'Name')}</span>
              <input
                type="text"
                className="vdp-auth-input"
                placeholder={tr('Как вас называть', 'How should we call you')}
                value={name}
                onChange={(e) => setName(e.target.value)}
                autoComplete="name"
                disabled={submitting}
              />
            </label>
          )}

          <label className="vdp-auth-field">
            <span className="vdp-auth-label">Email</span>
            <input
              type="email"
              className="vdp-auth-input"
              placeholder="name@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
              disabled={submitting}
            />
          </label>

          {mode !== 'reset' && (
            <div className="vdp-auth-field">
              <div className="vdp-auth-label-row">
                <label className="vdp-auth-label" htmlFor="vdp-auth-password">
                  {tr('Пароль', 'Password')}
                </label>
                {mode === 'login' && (
                  <button
                    type="button"
                    className="vdp-auth-link-btn"
                    onClick={() => switchMode('reset')}
                  >
                    {tr('Забыл пароль?', 'Forgot password?')}
                  </button>
                )}
              </div>
              <div className="vdp-auth-password-wrap">
                <input
                  id="vdp-auth-password"
                  type={showPassword ? 'text' : 'password'}
                  className="vdp-auth-input"
                  placeholder={
                    mode === 'register'
                      ? tr('Минимум 6 символов', 'At least 6 characters')
                      : tr('Введите пароль', 'Enter password')
                  }
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                  disabled={submitting}
                />
                <button
                  type="button"
                  className="vdp-auth-eye-btn"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={
                    showPassword
                      ? tr('Скрыть пароль', 'Hide password')
                      : tr('Показать пароль', 'Show password')
                  }
                >
                  {showPassword ? <IconEyeOff size={17} stroke={1.8} /> : <IconEye size={17} stroke={1.8} />}
                </button>
              </div>
            </div>
          )}

          {mode === 'register' && (
            <label className="vdp-auth-field">
              <span className="vdp-auth-label">{tr('Повторите пароль', 'Confirm password')}</span>
              <input
                type={showPassword ? 'text' : 'password'}
                className="vdp-auth-input"
                placeholder={tr('Повторите пароль', 'Confirm password')}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                autoComplete="new-password"
                disabled={submitting}
              />
            </label>
          )}

          <RobotCheck
            verified={robotVerified}
            onVerifiedChange={(ok) => setRobotVerified(ok)}
            resetSignal={robotResetSignal}
          />

          {error && (
            <div className="vdp-auth-alert vdp-auth-alert-error" role="alert">
              {error}
            </div>
          )}

          {resetSentEmail && (
            <div className="vdp-auth-alert vdp-auth-alert-success" role="status">
              <IconCheck size={16} stroke={2.2} />
              <span>
                {tr('Письмо для сброса пароля отправлено на ', 'Password reset email sent to ')}
                <strong>{resetSentEmail}</strong>
                {tr(
                  '. Проверьте входящие и папку «Спам».',
                  '. Check your inbox and Spam folder.'
                )}
              </span>
            </div>
          )}

          <button
            type="submit"
            className="vdp-auth-submit-btn"
            disabled={submitting || googleLoading}
          >
            {mode === 'reset' && <IconMail size={17} stroke={1.85} />}
            <span>
              {submitting
                ? tr('Подождите...', 'Please wait...')
                : mode === 'login'
                  ? tr('Войти', 'Sign in')
                  : mode === 'register'
                    ? tr('Создать аккаунт', 'Create account')
                    : tr('Отправить письмо для сброса', 'Send reset email')}
            </span>
          </button>

          {mode === 'reset' && (
            <button
              type="button"
              className="vdp-auth-secondary-btn"
              onClick={() => switchMode('login')}
            >
              {tr('Вернуться ко входу', 'Back to sign in')}
            </button>
          )}
        </form>
        </div>
      </div>
      <div className="vdp-auth-footer-wrap">
        <SiteFooter
          onOpenLegal={() => onOpenLegal?.()}
          onOpenBugReport={() => onOpenBugReport?.()}
          currentVersion={currentVersion}
          onNavigateVersion={onNavigateVersion}
          jutsuNav={jutsuNav}
        />
      </div>
    </main>
  );
};
