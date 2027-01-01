const { randomBytes, scrypt, timingSafeEqual, createHash } = require('crypto');
const { promisify } = require('util');
const { one, rows } = require('./db');
const derive = promisify(scrypt), sha = s => createHash('sha256').update(s).digest('hex');
const SECURE = (process.env.APP_URL || '').startsWith('https'), NAME = 'as_session', DAYS = 60;

async function hash(password) {
  const salt = randomBytes(16);
  return salt.toString('hex') + ':' + (await derive(password, salt, 64)).toString('hex');
}
const DUMMY = hash('nobody has this password');
async function check(password, stored) {
  const [salt, key] = (stored || await DUMMY).split(':');
  const ok = timingSafeEqual(await derive(password, Buffer.from(salt, 'hex'), 64), Buffer.from(key, 'hex'));
  return ok && !!stored;
}
const cookie = (res, value, age) => res.append('Set-Cookie', `${NAME}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${SECURE ? '; Secure' : ''}`);
const token = req => (req.headers.cookie || '').split(/;\s*/).find(c => c.startsWith(NAME + '='))?.slice(NAME.length + 1);

async function start(res, userId) {
  const t = randomBytes(32).toString('base64url');
  await one(`INSERT INTO sessions VALUES ($1,$2,now()+interval '${DAYS} days')`, [sha(t), userId]);
  await rows('DELETE FROM sessions WHERE expires_at < now()');
  cookie(res, t, DAYS * 86400);
}
async function end(req, res) {
  const t = token(req);
  if (t) await one('DELETE FROM sessions WHERE token_hash=$1', [sha(t)]);
  cookie(res, '', 0);
}
async function load(req, res, next) {
  const t = token(req);
  req.user = t ? await one('SELECT u.id,u.username,u.role,u.avatar,u.country_code,u.language_code,u.bio,u.creator_mode,u.creator_verified,u.creator_specialty FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.expires_at>now() AND NOT u.suspended', [sha(t)]) : null;
  next();
}

// Small in-memory limiter: enough for one server process.
const hits = new Map();
setInterval(() => { const now = Date.now(); for (const [k, v] of hits) if (v.until < now) hits.delete(k); }, 6e4).unref();
function limit(key, max, seconds) {
  const now = Date.now(), h = hits.get(key);
  if (!h || h.until < now) { hits.set(key, { n: 1, until: now + seconds * 1000 }); return; }
  if (++h.n > max) throw Object.assign(new Error("That's a lot at once. Wait a moment and try again."), { status: 429 });
}
module.exports = { hash, check, start, end, load, limit };
