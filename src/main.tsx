import { StrictMode, Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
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

export type ThemeMode = 'dark' | 'light';

const THEME_STORAGE_KEY = 'cem_theme_mode_v2';

export function getThemeMode(): ThemeMode {
  if (typeof window === 'undefined') return 'light';
  try {
    return localStorage.getItem(THEME_STORAGE_KEY) === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export function applyThemeMode(mode: ThemeMode): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const isLight = mode === 'light';
  try {
    localStorage.setItem(THEME_STORAGE_KEY, mode);
  } catch {
    // ignore storage failures
  }
  document.documentElement.classList.toggle('dark', !isLight);
  document.documentElement.classList.toggle('light', isLight);
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', isLight ? '#f8fafc' : '#0b1120');
  }
}

function initThemeMode(): void {
  applyThemeMode(getThemeMode());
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
