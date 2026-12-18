import express from 'express';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';
const INBOX_FILE = path.resolve(__dirname, '.sync-inbox.json');
const MAX_INBOX_ITEMS = 60;

interface SyncPacketBody {
  v: number;
  date: string;
  sender: string;
  createdAt: string;
  scopeLabel?: string;
  sa: unknown[];
  dc?: unknown[];
  cc?: unknown[];
  ta?: unknown[];
  sup?: unknown[];
}

interface InboxRecord {
  id: string;
  receivedAt: string;
  packet: SyncPacketBody;
}

function loadInboxFromDisk(): InboxRecord[] {
  try {
    if (!fs.existsSync(INBOX_FILE)) return [];
    const raw = fs.readFileSync(INBOX_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveInboxToDisk(items: InboxRecord[]): void {
  try {
    fs.writeFileSync(INBOX_FILE, JSON.stringify(items.slice(-MAX_INBOX_ITEMS), null, 2), 'utf8');
  } catch {
    // Ignore disk write failure on read-only filesystem
  }
}

function getLocalLanUrls(port: number): string[] {
  const urls: string[] = [];
  const ifaces = os.networkInterfaces();
  for (const list of Object.values(ifaces)) {
    if (!list) continue;
    for (const iface of list) {
      if (iface.family === 'IPv4' && !iface.internal) {
        urls.push(`http://${iface.address}:${port}`);
      }
    }
  }
  return Array.from(new Set(urls));
}

function isAllowedSyncOrigin(origin: string | undefined): string | null {
  if (!origin) return null;
  if (
    origin === 'capacitor://localhost' ||
    origin === 'ionic://localhost' ||
    origin === 'http://localhost' ||
    origin.startsWith('http://localhost:') ||
    origin.startsWith('http://127.0.0.1:')
  ) {
    return origin;
  }
  try {
    const parsed = new URL(origin);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    const host = parsed.hostname;
    if (
      host.startsWith('192.168.') ||
      host.startsWith('10.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      host.endsWith('.run.app')
    ) {
      return origin;
    }
  } catch {
    return null;
  }
  return null;
}

function validateSyncPacket(input: unknown): SyncPacketBody | null {
  if (!input || typeof input !== 'object') return null;
  const p = input as Record<string, unknown>;
  if (p.v !== 1) return null;
  if (typeof p.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(p.date)) return null;
  if (typeof p.sender !== 'string' || p.sender.trim().length === 0 || p.sender.length > 80) {
    return null;
  }
  if (!Array.isArray(p.sa) || p.sa.length > 2000) return null;
  if (p.dc !== undefined && (!Array.isArray(p.dc) || p.dc.length > 2000)) return null;
  if (p.cc !== undefined && (!Array.isArray(p.cc) || p.cc.length > 200)) return null;
  if (p.ta !== undefined && (!Array.isArray(p.ta) || p.ta.length > 200)) return null;
  if (p.sup !== undefined && (!Array.isArray(p.sup) || p.sup.length > 100)) return null;

  return {
    v: 1,
    date: p.date,
    sender: p.sender.trim().slice(0, 80),
    createdAt:
      typeof p.createdAt === 'string' && p.createdAt.length <= 40
        ? p.createdAt
        : new Date().toISOString(),
    scopeLabel:
      typeof p.scopeLabel === 'string' ? p.scopeLabel.trim().slice(0, 120) : undefined,
    sa: p.sa,
    dc: p.dc,
    cc: p.cc,
    ta: p.ta,
    sup: p.sup,
  };
}


async function startServer() {
  const app = express();
  let inbox: InboxRecord[] = loadInboxFromDisk();

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    const forwardedProto = req.headers['x-forwarded-proto'];
    const isHttps =
      req.secure ||
      (typeof forwardedProto === 'string' && forwardedProto.split(',')[0].trim() === 'https');
    if (isHttps) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  app.use('/api/sync', express.json({ limit: '512kb' }));

  app.use('/api/sync', (req, res, next) => {
    const allowedOrigin = isAllowedSyncOrigin(req.headers.origin) || req.headers.origin || '*';
    res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Access-Control-Request-Private-Network'
    );
    res.setHeader('Access-Control-Allow-Private-Network', 'true');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.get(
    ['/pc-app-zip', '/pc-installer.zip', '/mosayir-pc-app.zip', '/downloads/mosayir-pc-app.zip'],
    (_req, res) => {
      const htmlPath = path.resolve(__dirname, 'public/downloads/mosayir-alghiyabat.html');
      if (!fs.existsSync(htmlPath)) {
        res.status(404).send('ملف تثبيت التطبيق (HTML) غير متوفر حالياً.');
        return;
      }
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="mosayir-alghiyabat.html"');
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      res.sendFile(htmlPath, { cacheControl: false });
    }
  );

  app.get(
    ['/correction-app', '/correction.html', '/jadwal-tashih.html', '/downloads/jadwal-tashih.html'],
    (_req, res) => {
      const htmlPath = path.resolve(__dirname, 'public/downloads/jadwal-tashih.html');
      if (!fs.existsSync(htmlPath)) {
        res.status(404).send('تطبيق جدول التصحيح المستقل غير متوفر حالياً.');
        return;
      }
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="jadwal-tashih.html"');
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      res.sendFile(htmlPath, { cacheControl: false });
    }
  );

  app.get(
    ['/correction.docx', '/jadwal-tashih.docx', '/downloads/jadwal-tashih.docx'],
    (_req, res) => {
      const docxPath = path.resolve(__dirname, 'public/downloads/jadwal-tashih.docx');
      if (!fs.existsSync(docxPath)) {
        res.status(404).send('ملف Word لجدول التصحيح غير متوفر حالياً.');
        return;
      }
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      );
      res.setHeader('Content-Disposition', 'attachment; filename="jadwal-tashih.docx"');
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      res.sendFile(docxPath, { cacheControl: false });
    }
  );

  app.get(
    ['/usb', '/pc', '/html', '/app.html', '/mosayir-alghiyabat.html', '/downloads/mosayir-alghiyabat.html'],
    (_req, res) => {
      const htmlPath = path.resolve(__dirname, 'public/downloads/mosayir-alghiyabat.html');
      if (!fs.existsSync(htmlPath)) {
        res.status(404).send('ملف HTML غير متوفر حالياً.');
        return;
      }
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="mosayir-alghiyabat.html"');
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      res.sendFile(htmlPath, { cacheControl: false });
    }
  );


  app.get('/api/sync/info', (_req, res) => {
    const last = inbox[inbox.length - 1];
    res.json({
      ok: true,
      lanUrls: getLocalLanUrls(PORT),
      pendingCount: inbox.length,
      lastReceivedAt: last ? last.receivedAt : null,
      lastSender: last ? last.packet.sender : null,
    });
  });

  app.get('/api/sync/inbox', (_req, res) => {
    res.json({
      ok: true,
      items: inbox,
    });
  });

  app.get('/api/sync/push-code', (req, res) => {
    const rawCode = typeof req.query.c === 'string' ? req.query.c : '';
    const match = rawCode.trim().match(/AB2SYNC1:([A-Za-z0-9_-]+)/);
    let packet: SyncPacketBody | null = null;
    if (match) {
      try {
        const b64 = match[1].replace(/-/g, '+').replace(/_/g, '/');
        const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4));
        const json = Buffer.from(b64 + pad, 'base64').toString('utf8');
        packet = validateSyncPacket(JSON.parse(json));
      } catch {
        packet = null;
      }
    }
    if (!packet) {
      res
        .status(400)
        .type('html')
        .send(
          '<!doctype html><html dir="rtl" lang="ar"><body style="font-family:sans-serif;background:#0f172a;color:#fda4af;padding:32px;text-align:center"><h2>بيانات المزامنة غير صالحة</h2></body></html>'
        );
      return;
    }

    const record: InboxRecord = {
      id: `sync_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      receivedAt: new Date().toISOString(),
      packet,
    };
    inbox = [...inbox.slice(-(MAX_INBOX_ITEMS - 1)), record];
    saveInboxToDisk(inbox);

    const safeSender = packet.sender.replace(/[<>&"']/g, '');
    res
      .status(200)
      .type('html')
      .send(
        `<!doctype html><html dir="rtl" lang="ar"><meta name="viewport" content="width=device-width,initial-scale=1"><body style="font-family:sans-serif;background:#020617;color:#f8fafc;padding:32px;text-align:center"><div style="max-width:420px;margin:40px auto;background:#0f172a;border:1px solid #10b981;border-radius:18px;padding:24px"><h2 style="color:#34d399;margin-top:0">✓ تمت المزامنة مع الكمبيوتر بنجاح</h2><p>المرسل: ${safeSender}</p><p style="color:#94a3b8;font-size:14px">تظهر الغيابات الآن تلقائياً على شاشة الكمبيوتر للطباعة.</p></div></body></html>`
      );
  });

  app.post('/api/sync/push', (req, res) => {
    const packet = validateSyncPacket(req.body?.packet ?? req.body);
    if (!packet) {
      res.status(400).json({ ok: false, error: 'بيانات حزمة المزامنة غير صالحة.' });
      return;
    }

    const record: InboxRecord = {
      id: `sync_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      receivedAt: new Date().toISOString(),
      packet,
    };

    inbox = [...inbox.slice(-(MAX_INBOX_ITEMS - 1)), record];
    saveInboxToDisk(inbox);

    res.json({
      ok: true,
      id: record.id,
      receivedAt: record.receivedAt,
      pendingCount: inbox.length,
    });
  });

  app.post('/api/sync/ack', (req, res) => {
    const ids = req.body?.ids;
    if (Array.isArray(ids)) {
      const idSet = new Set(ids.filter((x): x is string => typeof x === 'string'));
      inbox = inbox.filter((item) => !idSet.has(item.id));
    } else if (req.body?.clearAll === true) {
      inbox = [];
    }
    saveInboxToDisk(inbox);
    res.json({ ok: true, pendingCount: inbox.length });
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
      plugins: [
        {
          name: 'disable-hmr-client-ws',
          transform(code, id) {
            if (id.includes('vite/dist/client/client.mjs')) {
              return code.replace(
                /const transport = normalizeModuleRunnerTransport\(\(\(\) => \{[\s\S]*?\}\)\(\)\);/,
                'const transport = normalizeModuleRunnerTransport({ connect() {}, disconnect() {}, send() {} });'
              );
            }
          },
        },
      ],
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    const lan = getLocalLanUrls(PORT);
    console.log(`Attendance server running on http://localhost:${PORT}`);
    if (lan.length > 0) {
      console.log(`Local Wi-Fi LAN URLs: ${lan.join(' | ')}`);
    }
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
