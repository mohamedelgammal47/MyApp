import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import './lib/usePWAInstall';
import { initErrorTracker } from './lib/errorTracker';
import App from './App.tsx';
import './index.css';

initErrorTracker();

// Register auto-updating PWA Service Worker in production only (supports installability on phone & smartboard)
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  registerSW({ immediate: true });
} else if (!import.meta.env.PROD && typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
  navigator.serviceWorker
    .getRegistrations()
    .then(regs => Promise.all(regs.map(r => r.unregister())))
    .catch(() => {});
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

