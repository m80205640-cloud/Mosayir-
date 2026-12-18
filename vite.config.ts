import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        useCredentials: true,
        includeAssets: ['icon.svg', 'apple-touch-icon.png', 'pwa-192x192.png', 'pwa-512x512.png', 'pwa-maskable-512x512.png'],
        manifest: {
          id: '/',
          name: 'مسيّر الغيابات والتقرير اليومي — متوسطة أبو بكر علي بوعمامة 2',
          short_name: 'مسيّر الغياب',
          description: 'تطبيق ميداني لتسجيل الغيابات ومتابعة التبرير والإشعارات والتقرير اليومي الرسمي A4.',
          theme_color: '#0b1120',
          background_color: '#080c14',
          display: 'standalone',
          orientation: 'any',
          dir: 'rtl',
          lang: 'ar',
          start_url: '/',
          scope: '/',
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          skipWaiting: true,
          clientsClaim: true,
          cleanupOutdatedCaches: true,
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2,json}'],
          globIgnores: ['downloads/**'],
          navigateFallbackDenylist: [
            /^\/api\//,
            /^\/downloads\//,
            /^\/promo/,
            /^\/video$/,
            /^\/apk$/,
            /^\/pc-app$/i,
            /^\/pc-app-zip$/i,
            /^\/exe$/i,
            /^\/usb$/,
            /^\/pc$/,
            /^\/html$/,
            /^\/app\.html$/i,
            /^\/pc-wifi-sync\.zip$/i,
            /^\/project-export\.zip$/i,
            /^\/school-data\.json$/i,
            /mosayir-alghiyabat\.html$/i,
            /mosayir-project-files\.zip$/i,
            /mosayir-pc-app\.zip$/i,
            /^\/correction-app$/i,
            /^\/correction\.html$/i,
            /^\/jadwal-tashih\.html$/i,
            /^\/correction\.docx$/i,
            /^\/jadwal-tashih\.docx$/i,
            /\.docx$/i,
            /\.exe$/i,
            /\.apk$/i,
            /\.zip$/i,
            /\.mp4$/i,
          ],
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        },
        devOptions: {
          enabled: true,
          type: 'module',
        },
      }),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
