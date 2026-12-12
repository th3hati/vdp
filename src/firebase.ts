import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import { getSiteLanguage, subscribeSiteLanguage, tr } from './utils/i18n';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || 'AIzaSyAFrS5UzIP3ZR7Xp5zeGRa_EcZF4ghv9AY',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || 'vdp-thehati.firebaseapp.com',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || 'vdp-thehati',
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || 'vdp-thehati.firebasestorage.app',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '360017708943',
  appId: import.meta.env.VITE_FIREBASE_APP_ID || '1:360017708943:web:995877f9d008005adb2dfa',
};

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
auth.languageCode = getSiteLanguage();
subscribeSiteLanguage(() => {
  auth.languageCode = getSiteLanguage();
});
export const db = getFirestore(app);

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export function getFirebaseAuthErrorMessage(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';

  switch (code) {
    case 'auth/invalid-email':
      return tr('Некорректный формат электронной почты.', 'Invalid email address format.');
    case 'auth/user-disabled':
      return tr('Этот аккаунт отключён.', 'This account has been disabled.');
    case 'auth/user-not-found':
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return tr('Неверный email или пароль.', 'Invalid email or password.');
    case 'auth/email-already-in-use':
      return tr(
        'Аккаунт с такой почтой уже зарегистрирован.',
        'An account with this email already exists.'
      );
    case 'auth/weak-password':
      return tr(
        'Пароль слишком простой — минимум 6 символов.',
        'Password is too weak — at least 6 characters.'
      );
    case 'auth/too-many-requests':
      return tr(
        'Слишком много попыток. Попробуйте немного позже.',
        'Too many attempts. Please try again later.'
      );
    case 'auth/popup-closed-by-user':
      return tr('Окно входа через Google было закрыто.', 'Google sign-in popup was closed.');
    case 'auth/popup-blocked':
      return tr(
        'Браузер заблокировал всплывающее окно. Разрешите popup для входа через Google.',
        'The browser blocked the popup. Please allow popups to sign in with Google.'
      );
    case 'auth/unauthorized-domain':
      return tr(
        'Домен не авторизован в настройках Firebase Authentication (Authorized domains).',
        'This domain is not authorized in Firebase Authentication settings.'
      );
    case 'auth/network-request-failed':
      return tr(
        'Ошибка сети. Проверьте подключение к интернету.',
        'Network error. Please check your internet connection.'
      );
    case 'auth/operation-not-allowed':
      return tr(
        'Этот способ входа пока не включён в Firebase Authentication.',
        'This sign-in method is not enabled in Firebase Authentication.'
      );
    case 'auth/requires-recent-login':
      return tr(
        'В целях безопасности выйдите и заново войдите в аккаунт перед выполнением этого действия.',
        'For security reasons, please sign out and sign back in before performing this action.'
      );
    default:
      if (err instanceof Error && err.message) {
        return err.message;
      }
      return tr(
        'Не удалось выполнить операцию. Попробуйте ещё раз.',
        'Operation failed. Please try again.'
      );
  }
}
