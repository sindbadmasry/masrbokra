// غيّر رقم الإصدار عند أي تحديث للملفات ليتم مسح الكاش القديم
const CACHE_NAME = 'masrbokra-v13.1';
const RUNTIME_CACHE = 'masrbokra-runtime-v1';
// غيّر الرقم عند تحديث js/vendor/ocr أو js/vendor/pdfjs
const ENGINE_CACHE = 'masrbokra-engines-v1';

// ملفات التطبيق الأساسية ليعمل بدون إنترنت
const APP_SHELL = [
  './',
  './index.html',
  './css/style.css',
  './css/ui.css',
  './css/finance.css',
  './js/app.js',
  './js/data.js',
  './js/logic.js',
  './js/finance.js',
  './js/finance/defaults.js',
  './js/finance/ledger.js',
  './js/finance/models.js',
  './js/finance/workbook.js',
  './js/finance/ui.js',
  './js/finance/cash.js',
  './js/finance/settle.js',
  './js/finance/funderclaim.js',
  './js/finance/claimletter.js',
  './js/finance/cloud.js',
  './js/finance/people.js',
  './js/finance/brooke.js',
  './js/finance/reports.js',
  './js/finance/settings.js',
  './js/finance/importer.js',
  './js/finance/importui.js',
  './js/office.js',
  './js/documents.js',
  './js/doctemplates.js',
  './js/doclibrary.js',
  './js/docutil.js',
  './js/ooxml.js',
  './js/report.js',
  './js/reportlogic.js',
  './js/reportadjust.js',
  './js/reportdata.js',
  './js/xlsxpreview.js',
  './js/sendfile.js',
  './js/docscan.js',
  './js/scanimage.js',
  './js/scanworker.js',
  './js/ocr.js',
  './js/digits.js',
  './js/ocrlayout.js',
  './js/docpdf.js',
  './js/vendor/pdf-lib.js',
  './js/reportdataui.js',
  './js/checkinlogic.js',
  './js/checkin.js',
  './js/perf.js',
  './js/sharedlogic.js',
  './js/perflogic.js',
  './js/perflibrary.js',
  './images/doc-logo.png',
  './img/home-newyear.jpg',
  './img/home-newyear-wide.jpg',
  './img/logo-mark.jpg',
  './js/firebase-config.js',
  './js/vendor/firebase.js',
  './manifest.json',
  './logo.jpg',
  './icon-192x192.png',
  './icon-512x512.png'
];

// مصادر خارجية ثابتة (خطوط وأيقونات ومكتبات) نخزنها لتعمل بدون إنترنت
const CDN_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com', 'cdnjs.cloudflare.com', 'cdn.jsdelivr.net'];

self.addEventListener('install', (event) => {
  // cache: 'reload' يتجاوز كاش المتصفح حتى لا تُخزَّن نسخة قديمة من الملفات مع الإصدار الجديد
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL.map((u) => new Request(u, { cache: 'reload' })))));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  const keep = [CACHE_NAME, RUNTIME_CACHE, ENGINE_CACHE];
  event.waitUntil(
    caches.keys().then((names) => Promise.all(names.filter((n) => !keep.includes(n)).map((n) => caches.delete(n))))
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // المكتبات والخطوط: من الكاش أولاً ثم التحديث في الخلفية
  if (CDN_HOSTS.includes(url.hostname)) {
    event.respondWith(
      caches.open(RUNTIME_CACHE).then(async (cache) => {
        const cached = await cache.match(req);
        const network = fetch(req).then((res) => {
          if (res && (res.ok || res.type === 'opaque')) cache.put(req, res.clone());
          return res;
        }).catch(() => cached);
        return cached || network;
      })
    );
    return;
  }

  if (url.origin !== self.location.origin) return;

  // صور الطلاب والمدرسين: من الكاش أولاً لتوفير البيانات
  if (url.pathname.includes('/images/')) {
    event.respondWith(
      caches.open(RUNTIME_CACHE).then(async (cache) => {
        const cached = await cache.match(req);
        if (cached) return cached;
        const res = await fetch(req);
        if (res.ok) cache.put(req, res.clone());
        return res;
      })
    );
    return;
  }

  // محرك قراءة النصوص وعارض PDF: كبيران ولا يتغيران، فيُخزَّنان عند أول استخدام
  if (/\/js\/vendor\/(ocr|pdfjs)\//.test(url.pathname)) {
    event.respondWith(caches.open(ENGINE_CACHE).then(async (cache) => { const hit = await cache.match(req, { ignoreSearch: true }); if (hit) return hit; const res = await fetch(req); if (res.status === 200) cache.put(req, res.clone()); return res; }));
    return;
  }

  // ملفات التطبيق: الشبكة أولاً (لضمان أحدث نسخة) ثم الكاش عند انقطاع الإنترنت
  // no-cache: يتحقق من الخادم في كل مرة (بدون الاعتماد على كاش المتصفح لمدة 10 دقائق)
  event.respondWith(
    fetch(req, { cache: 'no-cache' })
      .then((res) => {
        if (res && res.status === 200 && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true }).then((r) => r || caches.match('./index.html')))
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.action === 'SKIP_WAITING') self.skipWaiting();
});

// فتح التطبيق عند الضغط على الإشعار
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) { if ('focus' in c) return c.focus(); }
      return self.clients.openWindow('./index.html');
    })
  );
});

// جاهز لاستقبال إشعارات Push (Firebase Cloud Messaging) مستقبلاً
self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch (e) { data = { body: event.data && event.data.text() }; }
  event.waitUntil(
    self.registration.showNotification(data.title || 'مصر بكرة', {
      body: data.body || '', icon: './icon-192x192.png', badge: './icon-192x192.png', dir: 'rtl', lang: 'ar'
    })
  );
});
