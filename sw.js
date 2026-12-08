// Service worker: app-shell offline beschikbaar. Verhoog VERSION bij elke release.
// Hetzelfde bestand draait live en in de bèta (/beta/); elk krijgt een eigen cachenaam.
const VERSION = 17;
const CACHE = (/\/beta\/$/.test(self.registration.scope) ? 'rooster-de-haen-beta-' : 'rooster-de-haen-v') + VERSION;
// Live app en bèta delen dezelfde website: elke versie ruimt alleen zijn eigen oude caches op.
const PREFIX = CACHE.replace(/\d+$/, '');
const BETA_PATH = new URL('./beta/', self.registration.scope).pathname;
const SHELL = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css',
  'js/app.js', 'js/beta.js', 'js/store.js', 'js/remote.js', 'js/config.js', 'js/install.js', 'js/pushui.js', 'vendor/supabase.js', 'js/seed.js', 'js/util.js', 'js/ui.js', 'js/constants.js',
  'js/views/mine.js', 'js/views/roster.js', 'js/views/shiftform.js', 'js/views/shiftdetail.js', 'js/views/availability.js',
  'js/views/swaps.js', 'js/views/hours.js', 'js/views/approvals.js', 'js/views/employees.js', 'js/views/notifications.js', 'js/views/vast.js', 'js/views/settings.js', 'js/theme.js',
  'assets/logo.png', 'assets/icon-192.png', 'assets/icon-512.png', 'assets/icon-maskable-512.png', 'assets/apple-touch-icon.png', 'assets/favicon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// Netwerk eerst (altijd de nieuwste versie), terugvallen op de cache als je offline bent.
self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.startsWith(BETA_PATH)) return; // de bèta heeft een eigen service worker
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
