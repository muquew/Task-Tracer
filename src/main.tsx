import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { PwaPrompt, registerPwa } from './pwa';
import { initThemeSync } from './store/theme';
import './styles/tokens.css';
import './styles/global.css';

initThemeSync();

const rootEl = document.getElementById('root');
if (!rootEl) throw new Error('missing #root');
createRoot(rootEl).render(
  <StrictMode>
    <App />
    <PwaPrompt />
  </StrictMode>,
);

registerPwa();
