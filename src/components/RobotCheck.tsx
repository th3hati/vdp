import React, { useEffect, useRef } from 'react';
import { getSiteLanguage } from '../utils/i18n';

declare global {
  interface Window {
    grecaptcha?: {
      render: (
        container: HTMLElement,
        params: {
          sitekey: string;
          theme?: 'dark' | 'light';
          hl?: string;
          callback?: (token: string) => void;
          'expired-callback'?: () => void;
          'error-callback'?: () => void;
        }
      ) => number;
      reset: (widgetId?: number) => void;
    };
  }
}

interface RobotCheckProps {
  verified: boolean;
  onVerifiedChange: (verified: boolean, token?: string | null) => void;
  resetSignal?: number;
}

const RECAPTCHA_SITE_KEY = (import.meta.env.VITE_RECAPTCHA_SITE_KEY || '').trim();

export const RobotCheck: React.FC<RobotCheckProps> = ({
  onVerifiedChange,
  resetSignal = 0,
}) => {
  const recaptchaRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<number | null>(null);

  useEffect(() => {
    if (!RECAPTCHA_SITE_KEY) {
      onVerifiedChange(true, null);
      return;
    }
    if (widgetIdRef.current !== null && window.grecaptcha) {
      try {
        window.grecaptcha.reset(widgetIdRef.current);
      } catch {}
    }
  }, [onVerifiedChange, resetSignal]);

  useEffect(() => {
    if (!RECAPTCHA_SITE_KEY) return;
    let cancelled = false;

    const renderRecaptcha = () => {
      if (cancelled || !recaptchaRef.current || !window.grecaptcha?.render) return;
      if (widgetIdRef.current !== null) return;
      const lang = getSiteLanguage();
      widgetIdRef.current = window.grecaptcha.render(recaptchaRef.current, {
        sitekey: RECAPTCHA_SITE_KEY,
        theme: 'dark',
        hl: lang,
        callback: (token: string) => onVerifiedChange(true, token),
        'expired-callback': () => onVerifiedChange(false, null),
        'error-callback': () => onVerifiedChange(false, null),
      });
    };

    if (window.grecaptcha?.render) {
      renderRecaptcha();
      return () => {
        cancelled = true;
      };
    }

    const existingScript = document.querySelector<HTMLScriptElement>(
      'script[data-vdp-recaptcha="true"]'
    );
    if (!existingScript) {
      const script = document.createElement('script');
      script.src = `https://www.google.com/recaptcha/api.js?render=explicit&hl=${getSiteLanguage()}`;
      script.async = true;
      script.defer = true;
      script.dataset.vdpRecaptcha = 'true';
      document.head.appendChild(script);
    }

    const timer = window.setInterval(() => {
      if (window.grecaptcha?.render) {
        window.clearInterval(timer);
        renderRecaptcha();
      }
    }, 150);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [onVerifiedChange]);

  if (!RECAPTCHA_SITE_KEY) {
    return null;
  }

  return (
    <div className="vdp-robot-check vdp-robot-check-recaptcha">
      <div ref={recaptchaRef} />
    </div>
  );
};
