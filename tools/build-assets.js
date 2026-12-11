// Run once from the project folder: node tools/build-assets.js
// Joins extra.css onto style.css (once), writes manifest + service worker, and draws the blocky "4" icons.
const fs = require('fs'), z = require('zlib');
let css = fs.readFileSync('style.css', 'utf8');
if (!css.includes('4TTUDE additions')) { css += fs.readFileSync('extra.css', 'utf8'); fs.writeFileSync('style.css', css); }

function png(n, path) {
  const bg = [12, 14, 18], fg = [110, 231, 183], px = Buffer.alloc(n * (n * 4 + 1));
  const r = (x, y, a, b, c, d) => x >= a * n && x < c * n && y >= b * n && y < d * n;
  for (let y = 0; y < n; y++) {
    px[y * (n * 4 + 1)] = 0;
    for (let x = 0; x < n; x++) {
      // blocky "4" inside the 80% maskable safe zone: left stem, crossbar, right stem
      const on = r(x, y, .30, .26, .39, .58) || r(x, y, .30, .49, .70, .58) || r(x, y, .55, .26, .64, .74);
      const c = on ? fg : bg, o = y * (n * 4 + 1) + 1 + x * 4;
      px[o] = c[0]; px[o + 1] = c[1]; px[o + 2] = c[2]; px[o + 3] = 255;
    }
  }
  const crc = b => { let c, t = ~0; for (const v of b) { c = (t ^ v) & 255; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t = (t >>> 8) ^ c; } return (~t) >>> 0; };
  const ch = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const ih = Buffer.alloc(13); ih.writeUInt32BE(n, 0); ih.writeUInt32BE(n, 4); ih[8] = 8; ih[9] = 6;
  fs.writeFileSync(path, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ch('IHDR', ih), ch('IDAT', z.deflateSync(px)), ch('IEND', Buffer.alloc(0))]));
}
png(192, 'icon-192.png'); png(512, 'icon-512.png');

fs.writeFileSync('manifest.json', JSON.stringify({
  name: '4TTUDE', short_name: '4TTUDE', start_url: './', scope: './', display: 'standalone', background_color: '#0c0e12', theme_color: '#0c0e12',
  icons: [{ src: 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any maskable' }, { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' }],
}, null, 2));

fs.writeFileSync('sw.js', `// Stale-while-revalidate: opens instantly offline, picks up new versions on the next open. Bump V to force a refresh.
const V = '4ttude-v1';
const FILES = ['./', 'index.html', 'style.css', 'logic.js', 'db.js', 'app.js', 'manifest.json', 'icon-192.png'];
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(V).then(c => c.addAll(FILES))); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => clients.claim())); });
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith('http')) return;
  e.respondWith(caches.open(V).then(async c => {
    const hit = await c.match(e.request);
    const net = fetch(e.request).then(r => { if (r.ok || r.type === 'opaque') c.put(e.request, r.clone()); return r; }).catch(() => hit);
    return hit || net;
  }));
});
`);
console.log('assets written');
