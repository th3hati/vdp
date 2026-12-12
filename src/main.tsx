import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { initTestDesignFlag } from './utils/testDesign';
import { initSiteLanguage } from './utils/i18n';
import { initNewYearTheme } from './utils/newYearTheme';
import { ErrorBoundary } from './components/ErrorBoundary';
import App from './App';
import './index.css';
import './test-design.css';
import './jutsu-design.css';
import './new-year-theme.css';

initTestDesignFlag();
initSiteLanguage();
initNewYearTheme();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>
);
