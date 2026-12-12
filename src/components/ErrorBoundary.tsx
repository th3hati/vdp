import React from 'react';
import { tr } from '../utils/i18n';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = {
    hasError: false,
    errorMessage: '',
  };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error instanceof Error ? error.message : 'Unexpected render error',
    };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo): void {
    console.error('[VDP][ErrorBoundary] Uncaught UI error:', error, info);
  }

  private handleReload = () => {
    window.location.reload();
  };

  private handleGoHome = () => {
    window.location.href = '/';
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <main className="vdp-wip-page" style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 24 }}>
        <div className="vdp-wip-card" style={{ maxWidth: 460, textAlign: 'center' }}>
          <h1 className="vdp-wip-title" style={{ marginBottom: 10 }}>
            {tr('Что-то пошло не так', 'Something went wrong')}
          </h1>
          <p className="vdp-wip-desc" style={{ marginBottom: 20 }}>
            {tr(
              'Произошла непредвиденная ошибка интерфейса. Попробуйте обновить страницу или вернуться на главную.',
              'An unexpected interface error occurred. Try reloading the page or returning home.'
            )}
          </p>
          {this.state.errorMessage && (
            <pre
              style={{
                fontSize: 12,
                opacity: 0.65,
                background: 'rgba(255,255,255,0.05)',
                padding: '8px 12px',
                borderRadius: 8,
                overflowX: 'auto',
                marginBottom: 18,
                textAlign: 'left',
              }}
            >
              {this.state.errorMessage.slice(0, 240)}
            </pre>
          )}
          <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
            <button type="button" className="vdp-btn-primary" onClick={this.handleReload}>
              <span>{tr('Обновить страницу', 'Reload page')}</span>
            </button>
            <button type="button" className="vdp-btn-secondary" onClick={this.handleGoHome}>
              <span>{tr('На главную', 'Go home')}</span>
            </button>
          </div>
        </div>
      </main>
    );
  }
}
