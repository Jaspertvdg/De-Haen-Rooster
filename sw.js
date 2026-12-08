// Service worker: app-shell offline beschikbaar. Verhoog CACHE bij elke release.
const CACHE = 'rooster-de-haen-beta-2';
const SHELL = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css',
  'js/app.js', 'js/store.js', 'js/remote.js', 'js/config.js', 'js/install.js', 'js/pushui.js', 'vendor/supabase.js', 'js/seed.js', 'js/util.js', 'js/ui.js', 'js/constants.js',
  'js/views/mine.js', 'js/views/roster.js', 'js/views/shiftform.js', 'js/views/shiftdetail.js', 'js/views/availability.js',
  'js/views/swaps.js', 'js/views/hours.js', 'js/views/approvals.js', 'js/views/employees.js', 'js/views/notifications.js', 'js/views/vast.js',
  'assets/logo.png', 'assets/icon-192.png', 'assets/icon-512.png', 'assets/icon-maskable-512.png', 'assets/apple-touch-icon.png', 'assets/favicon.png',
  'assets/fonts/albert-sans-latin-400-normal.woff2', 'assets/fonts/albert-sans-latin-500-normal.woff2', 'assets/fonts/albert-sans-latin-700-normal.woff2',
  'assets/fonts/albert-sans-latin-800-normal.woff2', 'assets/fonts/khand-latin-600-normal.woff2', 'assets/fonts/khand-latin-700-normal.woff2',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// Netwerk eerst (altijd de nieuwste versie), terugvallen op de cache als je offline bent.
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(
    fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req).then((hit) => hit || caches.match('index.html'))),
  );
});

// ---------- Pushmeldingen ----------
// De Edge Function "send-push" stuurt JSON: { title, body, url, tag }.
self.addEventListener('push', (e) => {
  let data = {};
  try { data = e.data ? e.data.json() : {}; } catch { data = { body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(data.title || 'Rooster De Haen', {
    body: data.body || '',
    icon: 'assets/icon-192.png',
    badge: 'assets/favicon.png',
    tag: data.tag,
    data: { url: data.url || './' },
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || './', self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    for (const c of list) {
      if (c.url.startsWith(self.registration.scope) && 'focus' in c) { if ('navigate' in c) c.navigate(url).catch(() => {}); return c.focus(); }
    }
    return self.clients.openWindow(url);
  }));
});
