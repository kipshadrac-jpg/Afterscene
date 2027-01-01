// Profile pictures and notification settings.
const fs = require('fs'), path = require('path'), { randomUUID } = require('crypto');
const { rows, one } = require('./db'), auth = require('./auth'), push = require('./push');
const DIR = path.join(process.env.DATA_DIR || path.join(__dirname, '..', 'data'), 'avatars');
fs.mkdirSync(DIR, { recursive: true });
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const unlink = f => f && fs.promises.unlink(path.join(DIR, f)).catch(e => { if (e.code !== 'ENOENT') console.error('Old picture not removed:', e.message); });

async function removePicture(userId) {
  const u = await one('SELECT avatar FROM users WHERE id=$1', [userId]);
  await rows('UPDATE users SET avatar=NULL, avatar_hidden=false WHERE id=$1', [userId]);
  if (u) await unlink(u.avatar);
}
function routes(app, api, need) {
  app.get('/avatar/:f', (req, res) => {
    if (!/^[0-9a-f-]{36}\.jpg$/.test(req.params.f)) return res.sendStatus(404);
    res.sendFile(req.params.f, { root: DIR, maxAge: '1y', immutable: true, headers: { 'Content-Type': 'image/jpeg' } }, e => { if (e && !res.headersSent) res.sendStatus(404); });
  });
  api.post('/me/picture', need, async (req, res) => {
    auth.limit('picture:' + req.user.id, 12, 3600);
    const parts = []; let size = 0;
    for await (const c of req) { size += c.length; if (size > 1048576) { res.set('Connection', 'close'); fail(413, 'That picture is too large.'); } parts.push(c); }
    const b = Buffer.concat(parts);
    if (b.length < 100 || b[0] !== 0xff || b[1] !== 0xd8 || b[2] !== 0xff) fail(415, "That picture couldn't be read. Try another one.");
    const f = randomUUID() + '.jpg', old = await one('SELECT avatar FROM users WHERE id=$1', [req.user.id]);
    await fs.promises.writeFile(path.join(DIR, f), b);
    await rows('UPDATE users SET avatar=$2 WHERE id=$1', [req.user.id, f]);
    await rows("DELETE FROM reports WHERE type='picture' AND target_id=$1 AND resolved", [req.user.id]); // a new picture can be reported afresh
    await unlink(old.avatar);
    res.json({ avatar: f });
  });
  api.delete('/me/picture', need, async (req, res) => {
    if (await one("SELECT 1 FROM users WHERE id=$1 AND avatar_hidden", [req.user.id])) fail(400, 'A moderator is checking a report about this picture. You can change it once they finish.');
    await removePicture(req.user.id); res.json({});
  });
  api.get('/notify', need, async (req, res) => res.json({ key: await push.keys(), ...await one('SELECT notify_posts posts, notify_replies replies FROM users WHERE id=$1', [req.user.id]) }));
  api.put('/notify', need, async (req, res) => { await rows('UPDATE users SET notify_posts=$2, notify_replies=$3 WHERE id=$1', [req.user.id, req.body?.posts === true, req.body?.replies === true]); res.json({}); });
  api.post('/notify/device', need, async (req, res) => { auth.limit('device:' + req.user.id, 30, 3600); await push.addDevice(req.user.id, req.body); res.json({}); });
  api.delete('/notify/device', need, async (req, res) => { await rows('DELETE FROM devices WHERE user_id=$1 AND endpoint=$2', [req.user.id, String(req.body?.endpoint || '')]); res.json({}); });
  api.post('/notify/test', need, async (req, res) => {
    auth.limit('testpush:' + req.user.id, 5, 600);
    if (!await push.send([req.user.id], { title: 'Notifications are on', body: "You'll hear about new posts and replies here.", url: '/account', tag: 'test' })) fail(502, "The test didn't go through. Turn notifications off and on, then try again.");
    res.json({});
  });
}
module.exports = { routes, removePicture, unlink };
