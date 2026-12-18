import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import JSZip from 'jszip';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const OUT_ZIP_PATH = path.resolve(ROOT_DIR, 'public/downloads/mosayir-project-files.zip');

const INCLUDED_FILES = [
  'index.html',
  'package.json',
  'tsconfig.json',
  'vite.config.ts',
  'metadata.json',
  'server.ts',
  'firestore.rules',
  'firebase-blueprint.json',
  'firebase-applet-config.json',
  'eslint.config.js',
  'public/icon.svg',
  'public/pwa-192x192.png',
  'public/pwa-512x512.png',
  'public/pwa-maskable-512x512.png',
  'public/apple-touch-icon.png',
];

const INCLUDED_DIRS = ['src', 'scripts'];

function addDirToZip(zip, srcDir, zipRelDir) {
  if (!fs.existsSync(srcDir)) return;
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const srcPath = path.join(srcDir, entry.name);
    const relPath = zipRelDir ? `${zipRelDir}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      addDirToZip(zip, srcPath, relPath);
    } else if (entry.isFile()) {
      zip.file(relPath, fs.readFileSync(srcPath));
    }
  }
}

async function main() {
  const zip = new JSZip();

  for (const relFile of INCLUDED_FILES) {
    const srcFile = path.resolve(ROOT_DIR, relFile);
    if (!fs.existsSync(srcFile)) continue;
    zip.file(relFile, fs.readFileSync(srcFile));
  }

  for (const relDir of INCLUDED_DIRS) {
    addDirToZip(zip, path.resolve(ROOT_DIR, relDir), relDir);
  }

  const readmeContent = `ملف تصدير الكود المصدري لتطبيق مسيّر الغيابات
==========================================

أهم الملفات المرفقة داخل هذه الحزمة:
1) src/App.tsx و src/utils/attendanceLogic.ts و src/utils/cloudSyncService.ts
   -> المنطق الكامل لتسجيل الغيابات، المتابعة، الإشعارات، التشفير، والحسابات.
2) src/components/*
   -> جميع واجهات التطبيق (واجهة الأستاذ، التقارير، التلاميذ، الإشعارات، الدخول، إدارة الطاقم).
3) server.ts و firestore.rules و firebase-blueprint.json
   -> إعدادات الخادم وقواعد أمان قاعدة البيانات.

ملاحظة: يتم استيراد قوائم التلاميذ والأساتذة بعد المصادقة فقط عبر لوحة مالك التطبيق.
`;

  zip.file('اقرأني-نقل-المشروع.txt', readmeContent);

  const buf = await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  fs.mkdirSync(path.dirname(OUT_ZIP_PATH), { recursive: true });
  fs.writeFileSync(OUT_ZIP_PATH, buf);

  const stat = fs.statSync(OUT_ZIP_PATH);
  console.log(`Built project export ZIP: ${OUT_ZIP_PATH} (${(stat.size / (1024 * 1024)).toFixed(2)} MB)`);
}

main().catch((err) => {
  console.error('Failed to build project export ZIP:', err);
  process.exit(1);
});
