// Offline support: keeps the whole app on the phone, and receives stories shared from other apps.
const VERSION = 'dad-records-v1';
const SHELL = ['./', 'index.html', 'styles.css', 'app.js', 'db.js', 'audio.js', 'stories.js', 'recorder-worklet.js',
  'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-512-maskable.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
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
  // App files: answer from the phone first, so it opens instantly with no signal; refresh quietly when online.
  e.respondWith(caches.open(VERSION).then(async cache => {
    const hit = await cache.match(e.request, { ignoreSearch: true });
    const net = fetch(e.request).then(res => { if (res.ok && SHELL.some(s => url.pathname.endsWith(s.replace('./', '')) )) cache.put(e.request, res.clone()); return res; }).catch(() => null);
    return hit || (await net) || new Response('Offline', { status: 503 });
  }));
});
