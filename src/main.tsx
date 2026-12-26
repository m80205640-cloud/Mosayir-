import { StrictMode, Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import '@fontsource/ibm-plex-sans-arabic/400.css';
import '@fontsource/ibm-plex-sans-arabic/500.css';
import '@fontsource/ibm-plex-sans-arabic/600.css';
import '@fontsource/ibm-plex-sans-arabic/700.css';
import '@fontsource/cairo/400.css';
import '@fontsource/cairo/600.css';
import '@fontsource/cairo/700.css';
import '@fontsource/cairo/800.css';
import '@fontsource/ibm-plex-mono/500.css';
import '@fontsource/ibm-plex-mono/700.css';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import './index.css';

const CorrectionApp = lazy(() =>
  import('./CorrectionApp.tsx').then((m) => ({ default: m.CorrectionApp }))
);

function enforceHttpsAndNoMixedContent(): void {
  if (typeof window === 'undefined') return;
  const { protocol, hostname, href } = window.location;
  const isLocalHost =
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '0.0.0.0' ||
    hostname.endsWith('.local');

  if (protocol === 'http:' && !isLocalHost) {
    window.location.replace(href.replace(/^http:/i, 'https:'));
    return;
  }

  if (protocol === 'https:' && !isLocalHost && typeof document !== 'undefined') {
    const existing = document.querySelector('meta[http-equiv="Content-Security-Policy"]');
    if (!existing) {
      const meta = document.createElement('meta');
      meta.httpEquiv = 'Content-Security-Policy';
      meta.content = 'upgrade-insecure-requests';
      document.head.appendChild(meta);
    }
  }
}

const THEME_STORAGE_KEYS = ['cem_theme_mode_v1', 'cem_theme_mode_v2'];

function initThemeMode(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  try {
    for (const key of THEME_STORAGE_KEYS) {
      localStorage.removeItem(key);
    }
  } catch {
    // ignore storage failures
  }
  document.documentElement.classList.add('dark');
  document.documentElement.classList.remove('light');
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', '#0b1120');
  }
}

enforceHttpsAndNoMixedContent();
initThemeMode();

const isStandaloneCorrectionRoute =
  typeof window !== 'undefined' &&
  (window.location.pathname === '/correction' ||
    window.location.pathname === '/correction/');

if (!isStandaloneCorrectionRoute && typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  const updateSW = registerSW({
    immediate: true,
    onNeedRefresh() {
      void updateSW(true);
    },
    onRegisteredSW(_swUrl, registration) {
      if (registration) {
        void registration.update().catch(() => {});
      }
    },
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      {isStandaloneCorrectionRoute ? (
        <Suspense
          fallback={
            <div className="min-h-dvh flex items-center justify-center text-sm text-slate-400">
              جاري التحميل...
            </div>
          }
        >
          <CorrectionApp />
        </Suspense>
      ) : (
        <App />
      )}
    </ErrorBoundary>
  </StrictMode>
);
