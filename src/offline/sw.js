// The service worker: the site without a connection. Written to dist/sw.js by src/offline/integration.mjs,
// which puts BASE (the site's path), BUILD (this build's name, as in its pages), VERSION (changes with every build that changes a file) and FILES
// (every built file but link-preview images) in front of this.
/* global BASE, BUILD, VERSION, FILES */
const STATIC = `toffee-static-${VERSION}`; // this build's files, saved at install
const RUNTIME = 'toffee-runtime'; // user recipes as last seen, their photos, and site files missed at install
const WAIT = 4000; // on a weak connection, a saved page after this long rather than waiting on

// "recipes/ciabatta/index.html" is served as ".../recipes/ciabatta/"
const urlOf = (file) => BASE + file.replace(/(^|\/)index\.html$/, '$1');

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(STATIC).then((c) => c.addAll(FILES.map(urlOf))).then(() => self.skipWaiting()));
});

// An open page asks which build this worker serves, to offer a reload when it is newer than the page
self.addEventListener('message', (event) => {
  if (event.data === 'build') event.source?.postMessage({ build: BUILD });
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key.startsWith('toffee-static-') && key !== STATIC) await caches.delete(key);
    // Site files kept along the way belong to older builds
    const runtime = await caches.open(RUNTIME);
    for (const req of await runtime.keys()) if (new URL(req.url).origin === location.origin) await runtime.delete(req);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  const backend = url.hostname.endsWith('.convex.cloud');

  // A public backend question (a user recipe, favourite counts): the latest answer, or the last one
  // when offline. Signed-in questions carry a login and aren't kept.
  if (req.method === 'POST' && backend && url.pathname === '/api/query' && !req.headers.has('Authorization')) {
    event.respondWith(backendQuery(req));
    return;
  }
  if (req.method !== 'GET' || url.pathname === `${BASE}sw.js`) return; // the worker itself always comes fresh

  // Pages: the latest when there's a connection, the saved one when not (or when it's very slow)
  if (req.mode === 'navigate' && url.origin === location.origin) {
    event.respondWith(page(req));
    return;
  }
  // User recipe photos never change under their address: saved once seen
  if (backend && url.pathname.startsWith('/api/storage/')) {
    event.respondWith(savedFirst(req));
    return;
  }
  // The site's own files (scripts, styles, photos, fonts): their names change when they do
  if (url.origin === location.origin) event.respondWith(savedFirst(req));
});

// Module scripts carry an Origin header the saved copies didn't: ignore Vary when matching
const opts = { ignoreVary: true };

async function savedFirst(req) {
  const saved = await caches.match(req, opts);
  if (saved) return saved;
  const res = await fetch(req);
  if (res.ok || res.type === 'opaque') (await caches.open(RUNTIME)).put(req, res.clone());
  return res;
}

// The saved page is this build's (it matches the saved scripts); /r/?id=… and /?tag=… are one page each,
// whatever the address says after "?"
async function page(req) {
  const network = fetch(req);
  const fallback =
    (await caches.match(req, { ...opts, cacheName: STATIC, ignoreSearch: true })) ??
    (await caches.match(BASE, { ...opts, cacheName: STATIC }));
  if (!fallback) return network;
  const slow = new Promise((resolve) => setTimeout(() => resolve(fallback), WAIT));
  return Promise.race([network.catch(() => fallback), slow]);
}

async function backendQuery(req) {
  const body = await req.clone().text();
  const key = new Request(`${req.url}?q=${encodeURIComponent(body)}`);
  try {
    const res = await fetch(req);
    if (res.ok) (await caches.open(RUNTIME)).put(key, res.clone());
    return res;
  } catch (err) {
    const saved = await caches.match(key, { ...opts, cacheName: RUNTIME });
    if (saved) return saved;
    throw err;
  }
}

// Push notifications (convex/push.ts): { title, body, path }, path under the site's base
self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data?.json() ?? {}; } catch { data = { body: event.data?.text() }; }
  event.waitUntil(self.registration.showNotification(data.title || 'המתכונים של טופי', {
    body: data.body || '',
    icon: `${BASE}icon-192.png`,
    lang: 'he',
    dir: 'rtl',
    data: { url: new URL(data.path || '', location.origin + BASE).href },
  }));
});

// Tapping one opens its page: in a window of the site that is already open, or a new one
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = event.notification.data?.url || location.origin + BASE;
  event.waitUntil((async () => {
    const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const win = open.find((c) => new URL(c.url).origin === location.origin);
    if (win) {
      await win.focus();
      return win.navigate(url).catch(() => self.clients.openWindow(url));
    }
    return self.clients.openWindow(url);
  })());
});
