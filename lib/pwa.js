// App icons, the web manifest and the service worker.
const { deflateSync } = require('zlib'), { createHash } = require('crypto'), fs = require('fs'), path = require('path');
const PUBLIC = path.join(__dirname, '../public');

/* Icons are drawn here so there are no picture files to keep in step with icon.svg. */
const CRC = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(body.length + 8);
  let c = 0xffffffff;
  for (const b of body) c = CRC[(c ^ b) & 255] ^ (c >>> 8);
  out.writeUInt32BE(data.length); body.copy(out, 4); out.writeUInt32BE((c ^ 0xffffffff) >>> 0, body.length + 4);
  return out;
}
const RED = [163, 18, 47], GOLD = [255, 200, 61], WHITE = [255, 255, 255];
const BEAM = [[10, 16], [54, 28], [54, 54], [30, 54]];
const inBeam = (x, y) => BEAM.every(([ax, ay], i) => { const [bx, by] = BEAM[(i + 1) % 4]; return (bx - ax) * (y - ay) - (by - ay) * (x - ax) >= 0; });
function colour(x, y, round, scale) { // on a 64 by 64 grid
  if (round) { const dx = Math.max(14 - x, x - 50, 0), dy = Math.max(14 - y, y - 50, 0); if (dx * dx + dy * dy > 196) return null; }
  x = 32 + (x - 33) / scale + 1; y = 32 + (y - 33) / scale + 1;
  return (x - 42) ** 2 + (y - 42) ** 2 <= 64 ? WHITE : inBeam(x, y) ? GOLD : RED;
}
function png(size, round, scale, badge) {
  const raw = Buffer.alloc((size * 4 + 1) * size), N = 3;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let r = 0, g = 0, b = 0, n = 0;
    for (let i = 0; i < N * N; i++) {
      let c = colour((x + (i % N + .5) / N) * 64 / size, (y + ((i / N | 0) + .5) / N) * 64 / size, round, scale);
      if (badge) c = c === RED || c === WHITE ? null : c && WHITE; // Android shows only the outline
      if (c) { r += c[0]; g += c[1]; b += c[2]; n++; }
    }
    if (n) raw.set([r / n, g / n, b / n, n * 255 / (N * N)], y * (size * 4 + 1) + 1 + x * 4);
  }
  const head = Buffer.alloc(13); head.writeUInt32BE(size); head.writeUInt32BE(size, 4); head.set([8, 6], 8);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', head), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
const ICONS = { 'icon-192.png': [192, true, 1], 'icon-512.png': [512, true, 1], 'maskable-512.png': [512, false, .82], 'apple-touch-icon.png': [180, false, 1], 'badge-96.png': [96, false, 1.25, true] }, drawn = {};

const MANIFEST = {
  id: '/', name: 'Afterscene', short_name: 'Afterscene', description: 'Follow the movies and shows you love. Posts, reviews and live chat with everyone else watching.',
  lang: 'en', start_url: '/', scope: '/', display: 'standalone', background_color: '#A3122F', theme_color: '#A3122F', categories: ['entertainment', 'social'],
  icons: [
    { src: '/icon-192.png', sizes: '192x192', type: 'image/png' }, { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
    { src: '/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }, { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml' }],
  shortcuts: [
    { name: 'Following', url: '/following', icons: [{ src: '/icon-192.png', sizes: '192x192' }] },
    { name: 'Just out', url: '/?list=new', icons: [{ src: '/icon-192.png', sizes: '192x192' }] },
    { name: 'Coming soon', url: '/?list=soon', icons: [{ src: '/icon-192.png', sizes: '192x192' }] }]
};
// The version changes whenever a page file does, which is what tells phones to update.
const version = createHash('sha256').update(fs.readdirSync(PUBLIC).sort().map(f => f + fs.readFileSync(path.join(PUBLIC, f), 'latin1')).join('')).digest('hex').slice(0, 12);
const worker = fs.readFileSync(path.join(PUBLIC, 'sw.js'), 'utf8').replace('__VERSION__', version);

module.exports = (req, res, next) => {
  const f = req.path.slice(1);
  if (f === 'sw.js') return res.set({ 'Cache-Control': 'no-cache', 'Content-Type': 'text/javascript; charset=utf-8' }).send(worker);
  if (f === 'manifest.webmanifest') return res.set({ 'Cache-Control': 'no-cache', 'Content-Type': 'application/manifest+json' }).send(JSON.stringify(MANIFEST));
  if (Object.hasOwn(ICONS, f)) return res.set({ 'Cache-Control': 'public, max-age=604800', 'Content-Type': 'image/png' }).send(drawn[f] ??= png(...ICONS[f]));
  next();
};
