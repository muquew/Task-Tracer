import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import { useLanguageStore } from './i18n/ui';
import { registerPwa } from './pwa';
import { initThemeSync } from './store/theme';
import './styles/tokens.css';
import './styles/global.css';

initThemeSync();

/** Root boundary: language lives outside App so the recovery UI still
 * renders (in the user's language) when App itself crashes. */
function Root() {
  const language = useLanguageStore((st) => st.language);
  return (
    <ErrorBoundary language={language}>
      <App />
    </ErrorBoundary>
  );
}

const rootEl = document.getElementById('root');
if (!rootEl) throw new Error('missing #root');
createRoot(rootEl).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);

registerPwa();
