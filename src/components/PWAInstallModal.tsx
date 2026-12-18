import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  Laptop,
  Loader2,
  MonitorDown,
  Smartphone,
  X,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import {
  SHARED_CLOUD_APP_URL,
  isNativeAndroidWebView,
} from '../utils/cloudSyncService';

const INSTALL_DISMISSED_KEY = 'cem_pwa_install_dismissed_v1';

interface PWAInstallPromptProps {
  compact?: boolean;
  routeAutoOnly?: boolean;
  disableAutoOpen?: boolean;
}

export const PWAInstallPrompt: React.FC<PWAInstallPromptProps> = ({
  compact = false,
  routeAutoOnly = false,
  disableAutoOpen = false,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [modalOpen, setModalOpen] = useState<boolean>(false);
  const [justInstalled, setJustInstalled] = useState<boolean>(false);
  const [downloadingHtml, setDownloadingHtml] = useState<boolean>(false);
  const [downloadNote, setDownloadNote] = useState<string | null>(null);
  const [fileProbeState, setFileProbeState] = useState<'idle' | 'checking' | 'online_ready' | 'offline'>('idle');
  const [redirectCountdown, setRedirectCountdown] = useState<number | null>(null);
  const [waitingInstallHook, setWaitingInstallHook] = useState<boolean>(false);
  const redirectCancelledRef = useRef<boolean>(false);

  const isWebView = isNativeAndroidWebView();
  const isFileProtocol =
    typeof window !== 'undefined' && window.location.protocol === 'file:';
  const searchParams =
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
  const isLocalOnlyMode = searchParams?.get('local') === '1';
  const isInstallRoute =
    typeof window !== 'undefined' &&
    (window.location.pathname === '/install' ||
      window.location.pathname === '/install/' ||
      searchParams?.get('install') === '1');
  const isInIframe =
    typeof window !== 'undefined' &&
    (() => {
      try {
        return window.self !== window.top;
      } catch {
        return true;
      }
    })();

  const baseAppOrigin =
    typeof window !== 'undefined' && !isFileProtocol && window.location.origin.startsWith('https://')
      ? window.location.origin
      : SHARED_CLOUD_APP_URL;
  const liveInstallUrl = `${baseAppOrigin}/?install=1`;

  useEffect(() => {
    if (disableAutoOpen || isWebView) return;
    if (isInstallRoute) {
      setModalOpen(true);
      return;
    }
    if (isInstalled) return;
    if (isFileProtocol && !isLocalOnlyMode) {
      try {
        if (sessionStorage.getItem(INSTALL_DISMISSED_KEY) !== '1') {
          setModalOpen(true);
        }
      } catch {
        setModalOpen(true);
      }
      return;
    }
    if (isInstallable) {
      try {
        if (sessionStorage.getItem(INSTALL_DISMISSED_KEY) !== '1') {
          setModalOpen(true);
        }
      } catch {
        setModalOpen(true);
      }
    }
  }, [
    disableAutoOpen,
    isInstalled,
    isWebView,
    isInstallRoute,
    isInstallable,
    isFileProtocol,
    isLocalOnlyMode,
  ]);

  // Brief readiness indicator on /?install=1 while Service Worker registers beforeinstallprompt
  useEffect(() => {
    if (!modalOpen || isFileProtocol || isInstallable || isInstalled || isIOS || isInIframe) {
      setWaitingInstallHook(false);
      return;
    }
    setWaitingInstallHook(true);
    const timer = window.setTimeout(() => setWaitingInstallHook(false), 2400);
    return () => window.clearTimeout(timer);
  }, [modalOpen, isFileProtocol, isInstallable, isInstalled, isIOS, isInIframe]);

  // When opened directly as a local HTML file on PC, verify live PWA availability and auto-launch direct install
  useEffect(() => {
    if (!modalOpen || !isFileProtocol || isLocalOnlyMode || redirectCancelledRef.current) {
      return;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setFileProbeState('offline');
      setRedirectCountdown(null);
      return;
    }

    let cancelled = false;
    setFileProbeState('checking');
    const probeImg = new Image();
    const timeoutId = window.setTimeout(() => {
      if (cancelled) return;
      probeImg.onload = null;
      probeImg.onerror = null;
      setFileProbeState('offline');
    }, 2000);

    probeImg.onload = () => {
      window.clearTimeout(timeoutId);
      if (cancelled || redirectCancelledRef.current) return;
      setFileProbeState('online_ready');
      setRedirectCountdown(2);
    };

    probeImg.onerror = () => {
      window.clearTimeout(timeoutId);
      if (cancelled) return;
      setFileProbeState('offline');
    };

    probeImg.src = `${baseAppOrigin}/apple-touch-icon.png?probe=${Date.now()}`;

    return () => {
      cancelled = true;
      window.clearTimeout(timeoutId);
      probeImg.onload = null;
      probeImg.onerror = null;
    };
  }, [modalOpen, isFileProtocol, isLocalOnlyMode, baseAppOrigin]);

  useEffect(() => {
    if (redirectCountdown === null || redirectCancelledRef.current) return;
    if (redirectCountdown <= 0) {
      window.location.href = liveInstallUrl;
      return;
    }
    const timer = window.setTimeout(() => {
      if (!redirectCancelledRef.current) {
        setRedirectCountdown((prev) => (prev !== null ? prev - 1 : null));
      }
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [redirectCountdown, liveInstallUrl]);

  if (isWebView) {
    return null;
  }

  if (routeAutoOnly && !modalOpen) {
    return null;
  }

  if (!routeAutoOnly && isInstalled && !isInstallRoute) {
    return null;
  }

  const dismissModal = () => {
    redirectCancelledRef.current = true;
    setRedirectCountdown(null);
    setModalOpen(false);
    setDownloadNote(null);
    if (typeof window !== 'undefined' && isInstallRoute) {
      try {
        window.history.replaceState(window.history.state, '', '/');
      } catch {
        // ignore
      }
    }
    try {
      sessionStorage.setItem(INSTALL_DISMISSED_KEY, '1');
    } catch {
      // ignore
    }
  };

  const handleDirectInstall = async () => {
    const ok = await install();
    if (ok) {
      setJustInstalled(true);
      setTimeout(() => dismissModal(), 1800);
    }
  };

  const triggerStandaloneHtmlDownload = async () => {
    const url = `${baseAppOrigin}/downloads/mosayir-alghiyabat.html`;
    setDownloadingHtml(true);
    setDownloadNote(null);
    try {
      const response = await fetch(url, { credentials: 'include', cache: 'no-store' });
      if (!response.ok) {
        throw new Error('HTTP_FAILED');
      }
      const blob = await response.blob();
      if (blob.size < 50 * 1024) {
        throw new Error('INVALID_HTML_FILE');
      }
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = 'mosayir-alghiyabat.html';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 8000);
      setDownloadNote(
        'تم تنزيل ملف mosayir-alghiyabat.html. افتحه بالضغط المزدوج على الكمبيوتر ليثبّت التطبيق مباشرة.'
      );
    } catch {
      setDownloadNote('تعذر تنزيل النسخة المستقلة حاليًا — يمكنك استخدام التثبيت الفوري من المتصفح.');
    } finally {
      setDownloadingHtml(false);
    }
  };

  return (
    <>
      {!routeAutoOnly && (
        <button
          type="button"
          onClick={() => {
            redirectCancelledRef.current = false;
            setModalOpen(true);
          }}
          className={
            compact
              ? 'min-h-[34px] px-2.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/50 text-emerald-200 text-xs font-extrabold flex items-center gap-1.5 whitespace-nowrap transition-colors'
              : 'w-full min-h-[44px] px-3.5 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/50 text-sky-200 text-xs font-extrabold flex items-center justify-center gap-2 transition-colors'
          }
        >
          <MonitorDown className="w-4 h-4 shrink-0" />
          <span>تثبيت التطبيق على الجهاز</span>
        </button>
      )}

      {modalOpen && (
        <div
          dir="rtl"
          className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
        >
          <div className="w-full max-w-md rounded-2xl bg-[#0f172a] border border-slate-700 shadow-2xl p-5 space-y-3.5 max-h-[92dvh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <img
                  src="/pwa-192x192.png"
                  alt="مسيّر الغيابات"
                  className="w-12 h-12 rounded-2xl border border-emerald-400/40 shrink-0 object-cover"
                />
                <div className="min-w-0">
                  <h3 className="text-base font-extrabold text-white">
                    تثبيت تطبيق مسيّر الغيابات
                  </h3>
                  <p className="text-xs font-semibold text-slate-400">
                    يثبّت أيقونة على سطح المكتب أو الهاتف ويفتح كتطبيق مستقل
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="إغلاق"
                onClick={dismissModal}
                className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {justInstalled || (isInstalled && isInstallRoute) ? (
              <div className="rounded-xl bg-emerald-950/60 border border-emerald-500/50 p-4 text-center space-y-2">
                <CheckCircle2 className="w-8 h-8 text-emerald-400 mx-auto" />
                <div className="text-sm font-extrabold text-emerald-200">
                  التطبيق مثبّت وجاهز على جهازك ✓
                </div>
                <p className="text-xs font-semibold text-slate-300">
                  يمكنك فتحه مباشرة من أيقونة «مسيّر الغياب» على سطح المكتب أو قائمة ابدأ.
                </p>
                <button
                  type="button"
                  onClick={dismissModal}
                  className="w-full min-h-[42px] px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold"
                >
                  الدخول إلى التطبيق الآن
                </button>
              </div>
            ) : null}

            {!justInstalled && !(isInstalled && isInstallRoute) && (
              <div className="space-y-2.5">
                {isFileProtocol && (
                  <div className="rounded-xl bg-emerald-950/45 border border-emerald-500/50 p-3.5 space-y-2.5">
                    {fileProbeState === 'checking' && (
                      <div className="flex items-center gap-2 text-xs font-extrabold text-emerald-200">
                        <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                        <span>جاري تهيئة التثبيت المباشر على الكمبيوتر...</span>
                      </div>
                    )}

                    {fileProbeState === 'online_ready' && (
                      <div className="space-y-2">
                        <div className="text-xs font-extrabold text-emerald-200">
                          {redirectCountdown !== null && redirectCountdown > 0
                            ? `جاري فتح نافذة التثبيت المباشر على سطح المكتب خلال ${redirectCountdown} ث...`
                            : 'جاري فتح نافذة التثبيت المباشر...'}
                        </div>
                        <a
                          href={liveInstallUrl}
                          className="w-full min-h-[46px] px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-sm font-extrabold flex items-center justify-center gap-2 shadow-lg transition-colors"
                        >
                          <Laptop className="w-4 h-4 shrink-0" />
                          <span>تثبيت الآن على سطح المكتب وقائمة ابدأ</span>
                        </a>
                        <button
                          type="button"
                          onClick={() => {
                            redirectCancelledRef.current = true;
                            setRedirectCountdown(null);
                            setFileProbeState('offline');
                          }}
                          className="w-full min-h-[38px] px-3 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-bold"
                        >
                          البقاء في الملف المحلي دون إنترنت
                        </button>
                      </div>
                    )}

                    {fileProbeState === 'offline' && (
                      <div className="space-y-2 text-xs font-semibold text-slate-200 leading-relaxed">
                        <div className="font-extrabold text-emerald-300">
                          التثبيت كتطبيق مستقل على الكمبيوتر من هذا الملف:
                        </div>
                        <p>
                          1. لتثبيته تلقائيًا بضغطة زر عبر المتصفح (يتطلب إنترنت):
                        </p>
                        <a
                          href={liveInstallUrl}
                          className="w-full min-h-[44px] px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold flex items-center justify-center gap-2 transition-colors"
                        >
                          <ExternalLink className="w-4 h-4 shrink-0" />
                          <span>فتح التثبيت المباشر على سطح المكتب</span>
                        </a>
                        <p className="text-slate-300 pt-1">
                          2. أو بدون إنترنت في Chrome / Edge: افتح القائمة (⋮ أو …) أعلى اليمين ←
                          «حفظ ومشاركة / التطبيقات» ← «إنشاء اختصار / تثبيت» ثم فعّل «فتح كنافذة».
                        </p>
                      </div>
                    )}
                  </div>
                )}

                {!isFileProtocol && isInstallable && (
                  <button
                    type="button"
                    onClick={handleDirectInstall}
                    className="w-full min-h-[50px] px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-sm font-extrabold flex items-center justify-center gap-2 shadow-lg transition-colors"
                  >
                    <Laptop className="w-4 h-4 shrink-0" />
                    <span>تثبيت فوري الآن على سطح المكتب / الشاشة</span>
                  </button>
                )}

                {!isFileProtocol && !isInstallable && waitingInstallHook && (
                  <div className="rounded-xl bg-emerald-950/40 border border-emerald-500/40 p-3.5 flex items-center justify-center gap-2 text-xs font-extrabold text-emerald-200">
                    <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                    <span>جاري تجهيز زر التثبيت المباشر...</span>
                  </div>
                )}

                {!isFileProtocol && !isInstallable && isInIframe && (
                  <a
                    href={liveInstallUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full min-h-[46px] px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-sm font-extrabold flex items-center justify-center gap-2 shadow-lg transition-colors"
                  >
                    <ExternalLink className="w-4 h-4 shrink-0" />
                    <span>فتح رابط التثبيت الفوري في نافذة مستقلة</span>
                  </a>
                )}

                {!isFileProtocol && (
                  <button
                    type="button"
                    disabled={downloadingHtml}
                    onClick={triggerStandaloneHtmlDownload}
                    className="w-full min-h-[46px] px-4 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 disabled:opacity-60 border border-sky-400/50 text-sky-200 text-xs font-extrabold flex items-center justify-center gap-2 transition-colors"
                  >
                    {downloadingHtml ? (
                      <Loader2 className="w-4 h-4 shrink-0 animate-spin" />
                    ) : (
                      <Download className="w-4 h-4 shrink-0" />
                    )}
                    <span>
                      {downloadingHtml
                        ? 'جاري تنزيل ملف HTML...'
                        : 'تنزيل نسخة الكمبيوتر المستقلة (HTML)'}
                    </span>
                  </button>
                )}

                {downloadNote && (
                  <div className="rounded-xl bg-sky-950/50 border border-sky-500/40 p-3 text-xs font-bold text-sky-200 leading-relaxed">
                    {downloadNote}
                  </div>
                )}

                {!isFileProtocol && !isInstallable && !waitingInstallHook && !isIOS && !isInIframe && (
                  <div className="rounded-xl bg-slate-950 border border-slate-800 p-3 text-xs font-semibold text-slate-300 leading-relaxed space-y-1">
                    <div className="font-extrabold text-emerald-300">
                      التثبيت السريع من متصفح Chrome / Edge:
                    </div>
                    <p>
                      اضغط على أيقونة التثبيت في شريط العنوان بالأعلى، أو افتح القائمة ⋮ ← التطبيقات ←
                      «تثبيت هذا الموقع كتطبيق» (أو «إضافة إلى الشاشة الرئيسية» في الهاتف).
                    </p>
                  </div>
                )}

                {isIOS && (
                  <div className="rounded-xl bg-slate-950 border border-slate-800 p-3 text-xs font-semibold text-slate-300 leading-relaxed space-y-1">
                    <div className="font-extrabold text-sky-300 flex items-center gap-1.5">
                      <Smartphone className="w-3.5 h-3.5" />
                      <span>التثبيت على iPhone / iPad:</span>
                    </div>
                    <p>اضغط على زر المشاركة في Safari ثم اختر «إضافة إلى الشاشة الرئيسية».</p>
                  </div>
                )}

                <button
                  type="button"
                  onClick={dismissModal}
                  className="w-full min-h-[40px] px-3 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 text-xs font-bold"
                >
                  {isInstallRoute || isFileProtocol
                    ? 'الدخول إلى التطبيق الآن'
                    : 'لاحقًا — المتابعة هنا'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
};

