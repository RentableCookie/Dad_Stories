// Offline support: keeps the whole app on the phone, and receives stories shared from other apps.
const VERSION = 'dad-records-v2';
const SHELL = ['./', 'index.html', 'styles.css', 'app.js', 'db.js', 'audio.js', 'stories.js', 'recorder-worklet.js', 'cleanup-worker.js',
  'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-512-maskable.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('dad-records-') && k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method === 'POST' && url.pathname.endsWith('/share-target')) {
    e.respondWith((async () => {
      const form = await e.request.formData();
      const inbox = await caches.open('share-inbox');
      let i = 0;
      for (const f of form.getAll('file')) if (f && f.size) await inbox.put(`inbox/${Date.now()}-${i++}`, new Response(await f.text()));
      const text = form.get('text');
      if (text && String(text).trim()) await inbox.put(`inbox/${Date.now()}-${i++}`, new Response(String(text)));
      return Response.redirect(new URL('./#shared', self.registration.scope).href, 303);
    })());
    return;
  }
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  // App files come from the phone, so it opens instantly with no signal. A new version of this
  // file (new VERSION) downloads the whole app fresh in one go, so files never mix versions.
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(hit => hit || fetch(e.request)).catch(() => new Response('Offline', { status: 503 })));
});
