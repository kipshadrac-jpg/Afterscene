// Phone and desktop notifications for new posts and replies.
const { rows, one } = require('./db');
// Only real push services: the address comes from the visitor's browser, so it can't be trusted.
const SERVICE = /^https:\/\/(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)\//;

let ready, push; // web-push is an ES module, so it is loaded on first use
// The signing keys are made once and kept in the database, so every release uses the same ones.
const keys = () => ready ??= (async () => {
  push = await import('web-push');
  await rows("INSERT INTO settings (key,value) VALUES ('push_keys',$1) ON CONFLICT DO NOTHING", [JSON.stringify(push.generateVAPIDKeys())]);
  const { value } = await one("SELECT value FROM settings WHERE key='push_keys'");
  push.setVapidDetails(/^https:\/\//.test(process.env.APP_URL || '') ? process.env.APP_URL : 'https://example.com', value.publicKey, value.privateKey);
  return value.publicKey;
})().catch(e => { ready = null; throw e; });

async function addDevice(userId, d) {
  const ok = d && typeof d.endpoint === 'string' && d.endpoint.length < 1000 && SERVICE.test(d.endpoint) && typeof d.keys?.p256dh === 'string' && typeof d.keys?.auth === 'string' && d.keys.p256dh.length < 200 && d.keys.auth.length < 100;
  if (!ok) throw Object.assign(new Error("This browser's notifications aren't supported."), { status: 400 });
  await rows('INSERT INTO devices (endpoint,user_id,keys) VALUES ($1,$2,$3) ON CONFLICT (endpoint) DO UPDATE SET user_id=EXCLUDED.user_id, keys=EXCLUDED.keys', [d.endpoint, userId, JSON.stringify({ p256dh: d.keys.p256dh, auth: d.keys.auth })]);
  await rows('DELETE FROM devices WHERE user_id=$1 AND endpoint NOT IN (SELECT endpoint FROM devices WHERE user_id=$1 ORDER BY created_at DESC LIMIT 10)', [userId]);
}

async function send(userIds, note) {
  if (!userIds.length) return 0;
  await keys();
  const list = await rows('SELECT endpoint,keys FROM devices WHERE user_id = ANY($1::int[])', [userIds]), body = JSON.stringify(note);
  let sent = 0, failed = 0;
  for (let i = 0; i < list.length; i += 25) {
    await Promise.all(list.slice(i, i + 25).map(d => push.sendNotification(d, body, { TTL: 86400, urgency: 'normal', topic: note.tag, timeout: 10000 }).then(() => { sent++; }, async e => {
      if (e.statusCode === 404 || e.statusCode === 410) await rows('DELETE FROM devices WHERE endpoint=$1', [d.endpoint]); // uninstalled or turned off
      else { failed++; if (failed === 1) console.error('Notification not delivered:', e.statusCode || e.message); }
    })));
  }
  return sent;
}
const short = s => s.length > 140 ? s.slice(0, 139).trimEnd() + '…' : s;
const quietly = fn => (...a) => { fn(...a).catch(e => console.error('Notifications failed:', e.message)); };
const REACHABLE = 'NOT u.suspended AND EXISTS (SELECT 1 FROM devices d WHERE d.user_id=u.id) AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.user_id=u.id AND b.blocked_id=$2)';

// One notification per title until the person opens it, or twelve hours pass.
const newPost = quietly(async postId => {
  const p = await one('SELECT p.id,p.title_id,p.user_id,p.body,p.spoiler,u.username,t.name FROM posts p JOIN users u ON u.id=p.user_id JOIN titles t ON t.id=p.title_id WHERE p.id=$1', [postId]);
  if (!p) return;
  const who = await rows(`UPDATE follows f SET notified_at=now() FROM users u WHERE f.title_id=$1 AND u.id=f.user_id AND u.id<>$2 AND u.notify_posts AND ${REACHABLE}
    AND (f.notified_at IS NULL OR f.notified_at < f.seen_at OR f.notified_at < now() - interval '12 hours') RETURNING u.id`, [p.title_id, p.user_id]);
  await send(who.map(w => w.id), { title: p.name, body: p.spoiler ? `${p.username} shared something with spoilers` : p.body ? short(`${p.username}: ${p.body}`) : `${p.username} shared something new`, url: '/p/' + p.id, tag: 't' + p.title_id });
});
// Tells the person being answered, whoever started the post or discussion, and others in the same conversation.
const TALKS = {
  comment: { table: 'comments', fk: 'post_id', from: 'JOIN posts p ON p.id=c.post_id JOIN titles t ON t.id=p.title_id', name: 't.name', url: c => `/p/${c.place}/c/${c.id}`, thing: 'post', verb: 'commented on' },
  reply: { table: 'discussion_replies', fk: 'discussion_id', from: 'JOIN discussions p ON p.id=c.discussion_id JOIN communities t ON t.id=p.community_id', name: 'p.title', slug: 't.slug', url: c => `/c/${c.slug}/d/${c.place}/r/${c.id}`, thing: 'discussion', verb: 'replied to' }
};
const reply = quietly(async (type, id) => {
  const k = TALKS[type];
  const c = await one(`SELECT c.id,c.user_id,c.${k.fk} place,c.root_id,c.body,(SELECT x.user_id FROM ${k.table} x WHERE x.id=c.parent_id) answered,p.user_id owner,(p.spoiler OR c.spoiler) spoiler,p.hidden,u.username,${k.name} AS name,${k.slug || 'NULL'} AS slug FROM ${k.table} c ${k.from} JOIN users u ON u.id=c.user_id WHERE c.id=$1`, [id]);
  if (!c || c.hidden) return;
  const who = (await rows(`SELECT u.id FROM users u WHERE u.id<>$2 AND u.notify_replies AND ${REACHABLE} AND (u.id=$3 OR u.id=$4 OR EXISTS (SELECT 1 FROM ${k.table} x WHERE x.${k.fk}=$1 AND x.user_id=u.id AND NOT x.hidden AND ($5::int IS NULL OR x.root_id=$5 OR x.id=$5)))`, [c.place, c.user_id, c.owner, c.answered, c.root_id])).map(w => w.id);
  const note = { body: c.spoiler ? 'It has spoilers, so open it to read it.' : short(c.body), url: k.url(c), tag: type[0] + c.place };
  const answered = who.filter(w => w === c.answered), owner = who.filter(w => w === c.owner && w !== c.answered), rest = who.filter(w => w !== c.owner && w !== c.answered);
  await send(answered, { ...note, title: `${c.username} replied to you` });
  await send(owner, { ...note, title: `${c.username} ${k.verb} your ${k.thing}` });
  await send(rest, { ...note, title: `${c.username} also ${k.verb} ${short(c.name)}` });
});
module.exports = { keys, addDevice, send, newPost, reply };
