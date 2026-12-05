/* يخلي البرنامج يشتغل من غير نت */
const CACHE = 'kphysio-v5';
const FILES = ['./', 'index.html', 'style.css', 'core.js', 'pdf.js', 'app.js', 'manifest.json', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))); self.skipWaiting(); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('kphysio-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  const font = url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';
  if (url.origin !== location.origin && !font) return;
  /* no-cache: علشان ملفات النسخة القديمة والجديدة ماتتخلطش بعد التحديث */
  const network = () => fetch(e.request, font ? {} : { cache: 'no-cache' }).then(res => {
    if (res.ok || res.type === 'opaque') { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
    return res;
  });
  /* ملفات البرنامج: النت الأول علشان التحديثات توصل. الخط: المحفوظ الأول */
  e.respondWith(font
    ? caches.match(e.request).then(hit => hit || network())
    : network().catch(() => caches.match(e.request, { ignoreSearch: true })));
});
