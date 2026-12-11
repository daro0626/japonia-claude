// Service worker: powloka offline + cache audio na zadanie. Wersja zmienia sie przy kazdym wydaniu.
const VERSION = 'mmj-64c472ff08';
const SHELL = ["./assets/dawn-1-ixEGGtAr.webp", "./assets/dawn-2-KNb31eKa.webp", "./assets/dawn-3-fZ0dh7J9.webp", "./assets/dawn-4-iedKfVLL.webp", "./assets/dawn-5-C1HzrnSH.webp", "./assets/dawn-6-Cx5mOcaH.webp", "./assets/dusk-1-Btt2w7M8.webp", "./assets/dusk-2-WvTdPrFe.webp", "./assets/dusk-3-B1uJGMyv.webp", "./assets/dusk-4-yBbXejPr.webp", "./assets/dusk-5-Ca7jhAKX.webp", "./assets/dusk-6-GqEQN8Z8.webp", "./assets/index-BGmzqUBO.js", "./assets/index-DHHX0Q8K.css", "./assets/klee-one-sub-BAMtRd1v.woff2", "./assets/nunito-latin-BzFMHfZw.woff2", "./assets/nunito-latin-ext-CXYtwYOx.woff2", "./assets/scene-dawn-w70WnIwh.webp", "./assets/scene-dusk-BShi3D7N.webp", "./assets/town-panorama-BiP4CQSB.webp", './', './index.html', './manifest.webmanifest', './strokes.json', './audio-manifest.json', './icon.svg', './icon-180.png', './icon-512.png'];
const scope = self.registration.scope;
const indexUrl = new URL('./index.html', scope).href;
const precached = new Set(SHELL.map(path => new URL(path, scope).href));

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(VERSION);
    await cache.addAll([...precached].map(url => new Request(url, { cache: 'reload' })));
    const index = await (await cache.match(indexUrl)).text();
    const scripts = SHELL.filter(path => /^\.\/assets\/index-.*\.js$/.test(path));
    if (scripts.some(path => !index.includes(path))) throw new Error('Niespójna wersja plików aplikacji');
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const old = (await caches.keys()).filter(key => /^mmj-(?:[a-f0-9]{10}|v1)$/.test(key) && key !== VERSION);
    await Promise.all(old.map(key => caches.delete(key)));
    await pruneAudio();
    await self.clients.claim();
  })());
});
// usuwa z pamieci nagrania, ktorych nie ma juz w manifescie (np. po zmianie glosow) — postep nauki jest w IndexedDB, nie tu
async function pruneAudio() {
  try {
    const m = await (await fetch('./audio-manifest.json', { cache: 'no-store' })).json();
    const keep = new Set(); for (const v of Object.values(m)) { if (v.n) keep.add(v.n); if (v.s) keep.add(v.s); }
    const c = await caches.open('mmj-audio');
    for (const req of await c.keys()) { const f = req.url.split('/').pop().split('?')[0]; if (!keep.has(f)) await c.delete(req); }
  } catch { /* offline — sprobuje przy nastepnej aktualizacji */ }
}
self.addEventListener('message', e => {
  if (e.data?.type === 'version') {
    e.ports[0]?.postMessage(VERSION);
    return;
  }
  if (e.data?.type === 'cache-audio') {
    e.waitUntil(caches.open('mmj-audio').then(async c => { let n = 0; for (const u of e.data.urls) { if (!(await c.match(u))) { try { await c.add(u); } catch {} } n++; if (n % 50 === 0) e.source?.postMessage({ type: 'audio-progress', n }); } e.source?.postMessage({ type: 'audio-done', n }); }));
  }
});
self.addEventListener('fetch', e => {
  const req = e.request; if (req.method !== 'GET') return;
  const url = new URL(req.url); if (url.origin !== location.origin) return;
  // K-03: model rozpoznawania mowy — tylko z pamieci 'mmj-asr' (pobierany na zyczenie), bez kopii w powloce
  if (url.pathname.includes('/asr/') && !url.pathname.endsWith('files.json')) {
    e.respondWith(caches.open('mmj-asr').then(c => c.match(req.url.split('#')[0]).then(r => r || fetch(req))));
    return;
  }
  if (url.pathname.includes('/audio/')) {
    e.respondWith(audioResponse(req));
    return;
  }
  e.respondWith(shellResponse(req));

});

// Nawigacja i pliki powłoki należą do tego samego, już zainstalowanego wydania.
async function shellResponse(request) {
  const cache = await caches.open(VERSION);
  const key = request.mode === 'navigate' ? indexUrl : request.url;
  if (request.mode === 'navigate' || precached.has(key)) {
    const shell = await cache.match(key);
    if (shell) return shell;
  }
  try {
    const response = await fetch(request);
    if (response.ok) await cache.put(request, response.clone()).catch(() => {});
    return response;
  } catch {
    return await cache.match(request) ?? Response.error();
  }
}

// Audio: pelny plik zawsze pobierany i zapisywany BEZ naglowka Range; zapytania Range
// (Safari dla <audio>) obslugiwane z pamieci odpowiedzia 206.
async function audioResponse(req) {
  const c = await caches.open('mmj-audio');
  const key = req.url.split('#')[0];
  let full = await c.match(key);
  if (!full) {
    const res = await fetch(key, { credentials: 'same-origin' });
    if (!res.ok || res.status !== 200) return res;
    await c.put(key, res.clone());
    full = res;
  }
  const range = req.headers.get('range');
  if (!range) return full;
  const buf = await full.arrayBuffer();
  const m = /bytes=(\d*)-(\d*)/.exec(range) || [];
  const size = buf.byteLength;
  let start = m[1] ? parseInt(m[1], 10) : 0;
  let end = m[2] ? parseInt(m[2], 10) : size - 1;
  if (!m[1] && m[2]) { start = size - parseInt(m[2], 10); end = size - 1; }
  end = Math.min(end, size - 1);
  return new Response(buf.slice(start, end + 1), { status: 206, statusText: 'Partial Content', headers: { 'Content-Type': 'audio/mp4', 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': String(end - start + 1), 'Accept-Ranges': 'bytes' } });
}
