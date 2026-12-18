import { toCanvas } from 'html-to-image';
import { jsPDF } from 'jspdf';

interface AndroidBridgeApi {
  printPage?: (jobName?: string) => void;
  savePdfBase64?: (base64: string, fileName: string) => boolean;
  shareText?: (text: string, title?: string) => void;
}

function getAndroidBridge(): AndroidBridgeApi | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as { AndroidBridge?: AndroidBridgeApi };
  return win.AndroidBridge || null;
}

function temporarilyForceLightDocument(): () => void {
  if (typeof document === 'undefined') return () => {};
  const html = document.documentElement;
  const body = document.body;
  const rootEl = document.getElementById('root');
  const rootChild = rootEl?.firstElementChild as HTMLElement | null;

  const hadDark = html.classList.contains('dark');
  const bodyDarkClasses = ['bg-[#080c14]', 'text-slate-100'].filter((c) => body.classList.contains(c));
  const childDarkClasses = rootChild
    ? ['bg-[#080c14]', 'text-slate-100'].filter((c) => rootChild.classList.contains(c))
    : [];

  const prevHtmlBg = html.style.backgroundColor;
  const prevHtmlColor = html.style.color;
  const prevHtmlScheme = html.style.colorScheme;
  const prevBodyBg = body.style.backgroundColor;
  const prevBodyColor = body.style.color;
  const prevBodyScheme = body.style.colorScheme;

  if (hadDark) html.classList.remove('dark');
  for (const c of bodyDarkClasses) body.classList.remove(c);
  if (rootChild) {
    for (const c of childDarkClasses) rootChild.classList.remove(c);
  }

  html.style.colorScheme = 'light';
  html.style.backgroundColor = '#ffffff';
  html.style.color = '#000000';
  body.style.colorScheme = 'light';
  body.style.backgroundColor = '#ffffff';
  body.style.color = '#000000';

  const styleOverride = document.createElement('style');
  styleOverride.id = 'pdf-force-light-override';
  styleOverride.textContent = `
    html, body, #root, #root > div, .print-only-container {
      background: #ffffff !important;
      background-color: #ffffff !important;
      color: #000000 !important;
      color-scheme: light !important;
    }
  `;
  document.head.appendChild(styleOverride);

  return () => {
    if (styleOverride.parentNode) styleOverride.parentNode.removeChild(styleOverride);
    if (hadDark) html.classList.add('dark');
    for (const c of bodyDarkClasses) body.classList.add(c);
    if (rootChild) {
      for (const c of childDarkClasses) rootChild.classList.add(c);
    }
    html.style.backgroundColor = prevHtmlBg;
    html.style.color = prevHtmlColor;
    html.style.colorScheme = prevHtmlScheme;
    body.style.backgroundColor = prevBodyBg;
    body.style.color = prevBodyColor;
    body.style.colorScheme = prevBodyScheme;
  };
}

export function triggerPrintOrAndroidPdf(
  jobName = 'تقرير الغيابات اليومي',
  orientation: 'portrait' | 'landscape' = 'portrait'
): void {
  const bridge = getAndroidBridge();
  if (bridge?.printPage) {
    bridge.printPage(jobName);
    return;
  }
  const prevTitle = typeof document !== 'undefined' ? document.title : '';
  if (typeof document !== 'undefined' && jobName) {
    document.title = jobName;
  }

  let styleEl: HTMLStyleElement | null = null;
  if (typeof document !== 'undefined') {
    styleEl = document.createElement('style');
    styleEl.textContent = `@media print { @page { size: A4 ${orientation}; margin: 5mm; } }`;
    document.head.appendChild(styleEl);
  }

  const restoreLight = temporarilyForceLightDocument();
  const cleanup = () => {
    restoreLight();
    if (styleEl && styleEl.parentNode) {
      styleEl.parentNode.removeChild(styleEl);
      styleEl = null;
    }
    if (typeof document !== 'undefined' && prevTitle) {
      document.title = prevTitle;
    }
    window.removeEventListener('afterprint', cleanup);
  };

  window.addEventListener('afterprint', cleanup);
  window.print();
  setTimeout(cleanup, 1500);
}

export function shareTextViaNativeBridgeIfAvailable(text: string, title = 'مشاركة الغيابات'): boolean {
  const bridge = getAndroidBridge();
  if (bridge?.shareText) {
    bridge.shareText(text, title);
    return true;
  }
  return false;
}

export async function exportSheetsToPdf(
  sheetElements: HTMLElement[],
  fileName: string,
  orientation: 'portrait' | 'landscape' = 'portrait'
): Promise<'saved-android' | 'saved-browser'> {
  const validSheets = sheetElements.filter(Boolean);
  if (validSheets.length === 0) {
    throw new Error('لا توجد صفحات صالحة للتصدير.');
  }

  const isLandscape = orientation === 'landscape';
  const doc = new jsPDF({
    orientation,
    unit: 'mm',
    format: 'a4',
    compress: true,
  });
  const titleWithoutExt = fileName.replace(/\.pdf$/i, '');
  doc.setProperties({ title: titleWithoutExt });

  const pageWidth = isLandscape ? 297 : 210;
  const pageHeight = isLandscape ? 210 : 297;
  const fallbackTargetW = isLandscape ? 1122 : 794;
  const fallbackTargetH = isLandscape ? 790 : 1118;

  const restoreLight = temporarilyForceLightDocument();
  try {
    for (let i = 0; i < validSheets.length; i++) {
      const el = validSheets[i];
      const targetWidth = Math.max(Math.ceil(el.scrollWidth), Math.ceil(el.offsetWidth), fallbackTargetW);
      const targetHeight = Math.max(Math.ceil(el.scrollHeight), Math.ceil(el.offsetHeight), fallbackTargetH);

      const rawCanvas = await toCanvas(el, {
        pixelRatio: 2,
        width: targetWidth,
        height: targetHeight,
        backgroundColor: '#ffffff',
        skipFonts: true,
        cacheBust: false,
        style: {
          direction: 'rtl',
          background: '#ffffff',
          backgroundColor: '#ffffff',
          color: '#000000',
          colorScheme: 'light',
          margin: '0px',
          marginTop: '0px',
          marginRight: '0px',
          marginBottom: '0px',
          marginLeft: '0px',
          marginInlineStart: '0px',
          marginInlineEnd: '0px',
          transform: 'none',
          position: 'static',
          boxShadow: 'none',
          border: 'none',
          width: `${targetWidth}px`,
          minHeight: `${targetHeight}px`,
        },
      });

      // Composite onto an explicit opaque white canvas so transparent or dark-composited pixels never turn black in JPEG
      const whiteCanvas = document.createElement('canvas');
      whiteCanvas.width = rawCanvas.width;
      whiteCanvas.height = rawCanvas.height;
      const wCtx = whiteCanvas.getContext('2d', { alpha: false });
      if (wCtx) {
        wCtx.fillStyle = '#ffffff';
        wCtx.fillRect(0, 0, whiteCanvas.width, whiteCanvas.height);
        wCtx.drawImage(rawCanvas, 0, 0);
      }
      const dataUrl = (wCtx ? whiteCanvas : rawCanvas).toDataURL('image/jpeg', 0.96);

      if (i > 0) doc.addPage();

      const imgProps = doc.getImageProperties(dataUrl);
      const a4Aspect = pageHeight / pageWidth;
      const imgAspect = imgProps.height / imgProps.width;

      if (imgAspect <= a4Aspect * 1.15) {
        const ratio = Math.min(pageWidth / imgProps.width, pageHeight / imgProps.height);
        const renderWidth = imgProps.width * ratio;
        const renderHeight = imgProps.height * ratio;
        const xOffset = (pageWidth - renderWidth) / 2;
        doc.addImage(dataUrl, 'JPEG', xOffset, 0, renderWidth, renderHeight, undefined, 'FAST');
      } else {
        const srcCanvas = wCtx ? whiteCanvas : rawCanvas;
        const sliceHeightPx = Math.floor(srcCanvas.width * a4Aspect);
        let yPx = 0;
        let pageSliceIdx = 0;
        while (yPx < srcCanvas.height) {
          if (pageSliceIdx > 0) doc.addPage();
          const curSliceH = Math.min(sliceHeightPx, srcCanvas.height - yPx);
          const sliceCanvas = document.createElement('canvas');
          sliceCanvas.width = srcCanvas.width;
          sliceCanvas.height = curSliceH;
          const sCtx = sliceCanvas.getContext('2d', { alpha: false });
          if (sCtx) {
            sCtx.fillStyle = '#ffffff';
            sCtx.fillRect(0, 0, sliceCanvas.width, sliceCanvas.height);
            sCtx.drawImage(srcCanvas, 0, yPx, srcCanvas.width, curSliceH, 0, 0, srcCanvas.width, curSliceH);
            const sliceUrl = sliceCanvas.toDataURL('image/jpeg', 0.96);
            const renderHeightMm = (curSliceH / srcCanvas.width) * pageWidth;
            doc.addImage(sliceUrl, 'JPEG', 0, 0, pageWidth, renderHeightMm, undefined, 'FAST');
          }
          yPx += curSliceH;
          pageSliceIdx += 1;
        }
      }
    }
  } finally {
    restoreLight();
  }

  const bridge = getAndroidBridge();
  if (bridge?.savePdfBase64) {
    const dataUri = doc.output('datauristring');
    const base64 = dataUri.split(',')[1] || '';
    const ok = bridge.savePdfBase64(base64, fileName);
    if (ok) return 'saved-android';
  }

  doc.save(fileName);
  return 'saved-browser';
}
