import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { build } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const TMP_BUILD_DIR = path.join(os.tmpdir(), 'mosayir_standalone_html');
const OUT_HTML_PATH = path.resolve(ROOT_DIR, 'public/downloads/mosayir-alghiyabat.html');

async function main() {
  process.env.NODE_ENV = 'production';
  fs.rmSync(TMP_BUILD_DIR, { recursive: true, force: true });
  fs.mkdirSync(TMP_BUILD_DIR, { recursive: true });

  await build({
    configFile: false,
    mode: 'production',
    root: ROOT_DIR,
    publicDir: false,
    plugins: [
      {
        name: 'stub-pwa-register-for-standalone-html',
        resolveId(id) {
          if (id === 'virtual:pwa-register') {
            return '\0virtual:pwa-register';
          }
        },
        load(id) {
          if (id === '\0virtual:pwa-register') {
            return 'export function registerSW() { return () => Promise.resolve(); }';
          }
        },
      },
      react(),
      tailwindcss(),
    ],
    resolve: {
      alias: {
        '@': ROOT_DIR,
      },
    },
    build: {
      outDir: TMP_BUILD_DIR,
      emptyOutDir: true,
      assetsInlineLimit: 10 * 1024 * 1024,
      cssCodeSplit: false,
      rolldownOptions: {
        input: path.resolve(ROOT_DIR, 'src/main.tsx'),
        output: {
          format: 'iife',
          codeSplitting: false,
          entryFileNames: 'bundle.js',
          assetFileNames: 'bundle.[ext]',
        },
      },
    },
  });

  const cssPath = path.join(TMP_BUILD_DIR, 'bundle.css');
  const jsPath = path.join(TMP_BUILD_DIR, 'bundle.js');
  const cssContent = fs.existsSync(cssPath) ? fs.readFileSync(cssPath, 'utf8') : '';
  let jsContent = fs.readFileSync(jsPath, 'utf8');

  // Inline local hero & app icon images only when referenced as quoted root-relative paths
  const heroPath = path.resolve(ROOT_DIR, 'src/assets/images/school_attendance_hero_1795940324232.jpg');
  if (fs.existsSync(heroPath)) {
    const heroDataUri = `data:image/jpeg;base64,${fs.readFileSync(heroPath).toString('base64')}`;
    jsContent = jsContent.replace(
      /(["'])\/src\/assets\/images\/school_attendance_hero_1795940324232\.jpg\1/g,
      (_m, q) => `${q}${heroDataUri}${q}`
    );
  }
  const pwaIcon192Path = path.resolve(ROOT_DIR, 'public/pwa-192x192.png');
  const pwaIconDataUri = fs.existsSync(pwaIcon192Path)
    ? `data:image/png;base64,${fs.readFileSync(pwaIcon192Path).toString('base64')}`
    : '';
  if (pwaIconDataUri) {
    jsContent = jsContent.replace(
      /(["'])\/pwa-192x192\.png\1/g,
      (_m, q) => `${q}${pwaIconDataUri}${q}`
    );
  }

  // Safely escape any closing </script occurrences if ever introduced
  jsContent = jsContent.replace(/<\/(script)/gi, '<\\/$1');
  const safeCss = cssContent.replace(/<\/(style)/gi, '<\\/$1');

  const iconSvgPath = path.resolve(ROOT_DIR, 'public/icon.svg');
  const iconDataUri = fs.existsSync(iconSvgPath)
    ? `data:image/svg+xml;base64,${fs.readFileSync(iconSvgPath).toString('base64')}`
    : '';

  const appleTouchPath = path.resolve(ROOT_DIR, 'public/apple-touch-icon.png');
  const appleTouchDataUri = fs.existsSync(appleTouchPath)
    ? `data:image/png;base64,${fs.readFileSync(appleTouchPath).toString('base64')}`
    : '';

  const indexTemplate = fs.readFileSync(path.resolve(ROOT_DIR, 'index.html'), 'utf8');

  let standaloneHtml = indexTemplate
    .replace(
      /<link rel="apple-touch-icon" href="\/apple-touch-icon\.png" \/>/,
      appleTouchDataUri ? `<link rel="apple-touch-icon" href="${appleTouchDataUri}" />` : ''
    )
    .replace(
      /<link rel="icon" type="image\/svg\+xml" href="\/icon\.svg" \/>/,
      [
        pwaIconDataUri ? `<link rel="icon" type="image/png" sizes="192x192" href="${pwaIconDataUri}" />` : '',
        iconDataUri ? `<link rel="icon" type="image/svg+xml" href="${iconDataUri}" />` : '',
      ]
        .filter(Boolean)
        .join('\n    ')
    )
    .replace(
      '</head>',
      () => `  <style>\n${safeCss}\n  </style>\n  </head>`
    )
    .replace(
      /<script type="module" src="\/src\/main\.tsx"><\/script>/,
      () => `  <script>\n${jsContent}\n  </script>`
    );

  fs.mkdirSync(path.dirname(OUT_HTML_PATH), { recursive: true });
  fs.writeFileSync(OUT_HTML_PATH, standaloneHtml, 'utf8');
  fs.rmSync(TMP_BUILD_DIR, { recursive: true, force: true });

  const stat = fs.statSync(OUT_HTML_PATH);
  console.log(`Built standalone HTML: ${OUT_HTML_PATH} (${(stat.size / (1024 * 1024)).toFixed(2)} MB)`);
}

main().catch((err) => {
  console.error('Failed to build standalone HTML:', err);
  process.exit(1);
});
