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
const TMP_DIR = path.join(os.tmpdir(), 'mosayir_correction_standalone');
const OUT_HTML_PATH = path.resolve(ROOT_DIR, 'public/downloads/jadwal-tashih.html');

async function main() {
  process.env.NODE_ENV = 'production';
  fs.rmSync(TMP_DIR, { recursive: true, force: true });
  fs.mkdirSync(TMP_DIR, { recursive: true });

  await build({
    configFile: false,
    mode: 'production',
    root: ROOT_DIR,
    publicDir: false,
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@': ROOT_DIR,
      },
    },
    build: {
      outDir: TMP_DIR,
      emptyOutDir: true,
      assetsInlineLimit: 10 * 1024 * 1024,
      cssCodeSplit: false,
      rolldownOptions: {
        input: path.resolve(ROOT_DIR, 'src/correctionEntry.tsx'),
        output: {
          format: 'iife',
          codeSplitting: false,
          entryFileNames: 'bundle.js',
          assetFileNames: 'bundle.[ext]',
        },
      },
    },
  });

  const cssPath = path.join(TMP_DIR, 'bundle.css');
  const jsPath = path.join(TMP_DIR, 'bundle.js');
  const cssContent = fs.existsSync(cssPath) ? fs.readFileSync(cssPath, 'utf8') : '';
  const jsContent = fs.readFileSync(jsPath, 'utf8').replace(/<\/(script)/gi, '<\\/$1');
  const safeCss = cssContent.replace(/<\/(style)/gi, '<\\/$1');

  const iconSvgPath = path.resolve(ROOT_DIR, 'public/icon.svg');
  const iconDataUri = fs.existsSync(iconSvgPath)
    ? `data:image/svg+xml;base64,${fs.readFileSync(iconSvgPath).toString('base64')}`
    : '';

  const html = `<!doctype html>
<html lang="ar" dir="rtl" class="dark">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
    <title>جدول التصحيح الجماعي — متوسطة أبو بكر علي بوعمامة 2</title>
    ${iconDataUri ? `<link rel="icon" type="image/svg+xml" href="${iconDataUri}" />` : ''}
    <style>
${safeCss}
    </style>
  </head>
  <body>
    <div id="root"></div>
    <script>
${jsContent}
    </script>
  </body>
</html>`;

  fs.mkdirSync(path.dirname(OUT_HTML_PATH), { recursive: true });
  fs.writeFileSync(OUT_HTML_PATH, html, 'utf8');
  fs.rmSync(TMP_DIR, { recursive: true, force: true });

  console.log(`Built standalone Correction HTML: ${OUT_HTML_PATH} (${(fs.statSync(OUT_HTML_PATH).size / 1024).toFixed(1)} KB)`);
}

main().catch((err) => {
  console.error('Failed to build correction standalone assets:', err);
  process.exit(1);
});
