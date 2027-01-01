const fs = require('fs'), path = require('path'), { randomUUID } = require('crypto');
const { rows, one } = require('./db');
const DIR = path.join(process.env.DATA_DIR || path.join(__dirname, '..', 'data'), 'media');
fs.mkdirSync(DIR, { recursive: true });
const MB = 1048576, LIMIT = { image: 10 * MB, video: 60 * MB };
const fail = (status, message) => Object.assign(new Error(message), { status });

// Trust the bytes, not the name or the declared type.
function sniff(b) {
  const a = (i, j) => b.toString('latin1', i, j);
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return ['image', 'image/jpeg', 'jpg'];
  if (a(0, 8) === '\x89PNG\r\n\x1a\n') return ['image', 'image/png', 'png'];
  if (a(0, 4) === 'GIF8') return ['image', 'image/gif', 'gif'];
  if (a(0, 4) === 'RIFF' && a(8, 12) === 'WEBP') return ['image', 'image/webp', 'webp'];
  if (b.readUInt32BE(0) === 0x1a45dfa3) return ['video', 'video/webm', 'webm'];
  if (a(4, 8) === 'ftyp' && !/^(hei|hev|mif|msf|avi)/.test(a(8, 12))) return a(8, 12) === 'qt  ' ? ['video', 'video/quicktime', 'mov'] : ['video', 'video/mp4', 'mp4'];
  return null;
}

async function receive(req, userId) {
  const today = await one("SELECT count(*)::int n, coalesce(sum(size),0)::bigint size FROM media WHERE user_id=$1 AND created_at > now() - interval '1 day'", [userId]);
  if (today.n >= 40 || +today.size > 400 * MB) throw fail(429, "You've reached today's upload limit. Try again tomorrow.");
  const id = randomUUID(), tmp = path.join(DIR, id + '.part');
  const out = fs.createWriteStream(tmp);
  let head = Buffer.alloc(0), type = null, size = 0;
  try {
    const opened = new Promise((ok, no) => { out.once('open', ok); out.once('error', no); });
    await opened;
    let broken; out.on('error', e => { broken = e; });
    for await (const chunk of req) {
      if (broken) throw broken;
      size += chunk.length;
      if (!type) {
        head = Buffer.concat([head, chunk]);
        if (head.length < 12) { out.write(chunk); continue; }
        type = sniff(head);
        if (!type) throw fail(415, 'Use a JPG, PNG, GIF or WebP picture, or an MP4, MOV or WebM video.');
      }
      if (size > LIMIT[type[0]]) throw fail(413, type[0] === 'video' ? 'That video is over 60 MB. Trim it and try again.' : 'That picture is over 10 MB.');
      if (!out.write(chunk)) await new Promise(r => { const go = () => { out.off('drain', go); out.off('error', go); r(); }; out.once('drain', go); out.once('error', go); });
    }
    if (!type) throw fail(400, 'That file is empty.');
    await new Promise((ok, no) => { out.once('error', no); out.end(ok); });
    const file = id + '.' + type[2];
    await fs.promises.rename(tmp, path.join(DIR, file));
    await one('INSERT INTO media (id,user_id,kind,mime,file,size) VALUES ($1,$2,$3,$4,$5,$6)', [id, userId, type[0], type[1], file, size]);
    return { id, kind: type[0] };
  } catch (e) {
    out.destroy();
    fs.promises.unlink(tmp).catch(() => {});
    throw e;
  }
}
async function removeFiles(list) {
  for (const m of list) {
    await fs.promises.unlink(path.join(DIR, m.file)).catch(e => { if (e.code !== 'ENOENT') throw e; });
    await one('DELETE FROM media WHERE id=$1', [m.id]);
  }
  return list.length;
}
const cleanUnused = async () => removeFiles(await rows("SELECT id,file FROM media WHERE post_id IS NULL AND created_at < now() - interval '6 hours'"));
module.exports = { DIR, receive, removeFiles, cleanUnused };
