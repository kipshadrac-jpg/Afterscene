// Opens the app without a connection and shows what was last loaded.
const SHELL = 'as-shell-__VERSION__', DATA = 'as-data';
const FILES = ['/', '/style.css', '/theme.js', '/poster.js', '/pwa.js', '/me.js', '/clip.js', '/talk.js', '/app.js', '/icon.svg', '/icon-192.png', '/manifest.webmanifest', '/fonts/plex.woff2', '/fonts/plex-ext.woff2'];
// Answers worth keeping for offline. Moderation, search and chat always need a connection.
const KEEP = /^\/api\/(me|following|feed|discover|titles\/\d+(\/(posts|reviews))?|posts\/\d+(\/comments)?)$/;

self.addEventListener('install', e => e.waitUntil(caches.open(SHELL).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))));
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== SHELL && k !== DATA) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('message', e => { if (e.data === 'update') self.skipWaiting(); });

async function data(req) {
  const c = await caches.open(DATA), saved = async () => {
    const r = await c.match(req);
    if (!r) return null;
    const headers = new Headers(r.headers); headers.set('x-saved', '1');
    return new Response(await r.blob(), { status: r.status, headers });
  };
  const live = fetch(req).then(async r => {
    if (r.ok) { await c.put(req, r.clone()); const k = await c.keys(); for (const old of k.slice(0, Math.max(0, k.length - 120))) await c.delete(old); }
    return r;
  });
  live.catch(() => {});
  try {
    const first = await Promise.race([live, new Promise(ok => setTimeout(ok, 7000))]);
    return first || await saved() || await live;
  } catch (e) { const r = await saved(); if (r) return r; throw e; }
}
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  // Posters from other sites, uploads and everything that changes data go straight to the network.
  if (e.request.method !== 'GET' || u.origin !== location.origin || /^\/(media\/|robots\.txt$|sitemap\.xml$|health$)/.test(u.pathname)) return;
  if (u.pathname.startsWith('/api/')) { if (KEEP.test(u.pathname)) e.respondWith(data(e.request)); return; }
  if (e.request.mode === 'navigate') { e.respondWith(caches.open(SHELL).then(c => c.match('/')).then(r => r || fetch(e.request))); return; }
  if (FILES.includes(u.pathname)) e.respondWith(caches.open(SHELL).then(c => c.match(u.pathname)).then(r => r || fetch(e.request)));
});

/* ---- Notifications ---- */
self.addEventListener('push', e => {
  let n = {};
  try { n = e.data.json(); } catch { /* shown with the plain text below */ }
  e.waitUntil(self.registration.showNotification(n.title || 'Afterscene', { body: n.body || 'Something new is waiting.', tag: n.tag, icon: '/icon-192.png', badge: '/badge-96.png', data: { url: n.url || '/' } }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || '/', location.origin);
  e.waitUntil((async () => {
    const [open] = await self.clients.matchAll({ type: 'window' });
    if (!open) return self.clients.openWindow(url.href);
    open.postMessage({ open: url.pathname });
    return open.focus();
  })());
});
self.addEventListener('pushsubscriptionchange', e => e.waitUntil((async () => {
  const s = e.newSubscription || (e.oldSubscription && await self.registration.pushManager.subscribe(e.oldSubscription.options));
  if (s) await fetch('/api/notify/device', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(s) });
})()));
