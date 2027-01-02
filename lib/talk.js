// Conversations: comments under a post, and replies in a community discussion. Both work the same way.
const { rows, one } = require('./db');
const auth = require('./auth'), push = require('./push');

const KINDS = {
  comment: {
    table: 'comments', reacts: 'comment_reactions', on: 'posts', fk: 'post_id', max: 1000, what: 'your comment', gone: 'That post is gone.',
    // What the writer scored this movie or show, shown beside their name.
    stars: '(SELECT r.stars FROM reviews r JOIN posts p ON p.title_id=r.title_id WHERE p.id=c.post_id AND r.user_id=c.user_id AND NOT r.hidden)'
  },
  reply: { table: 'discussion_replies', reacts: 'reply_reactions', on: 'discussions', fk: 'discussion_id', max: 1200, what: 'your reply', gone: "We couldn't find that discussion.", stars: 'NULL::int' }
};
const REACTIONS = ['love', 'laugh', 'shock', 'tears', 'mind', 'popcorn'];
const PAGE = 20, PREVIEW = 2;

// $1 is always the reader.
const SEEN = a => `(${a}.user_id IS NOT NULL AND (NOT ${a}.hidden OR ${a}.user_id=$1) AND ${a}.user_id NOT IN (SELECT blocked_id FROM blocks WHERE user_id=$1))`;
const select = k => `SELECT c.id,c.root_id,c.parent_id,c.body,c.spoiler,c.hidden,c.created_at,c.edited_at IS NOT NULL edited,c.user_id,${SEEN('c')} seen,
    u.username,CASE WHEN u.avatar_hidden AND u.id<>$1 THEN NULL ELSE u.avatar END avatar,c.user_id=$1 mine,c.user_id=o.user_id starter,${k.stars} stars,
    (SELECT pu.username FROM ${k.table} x JOIN users pu ON pu.id=x.user_id WHERE x.id=c.parent_id AND c.parent_id<>c.root_id AND ${SEEN('x')}) answering,
    (SELECT count(*)::int FROM ${k.table} x WHERE x.root_id=c.id AND ${SEEN('x')}) answers,
    (SELECT count(*)::int FROM ${k.reacts} r WHERE r.item_id=c.id) reacted,
    (SELECT json_object_agg(q.kind,q.n) FROM (SELECT kind,count(*)::int n FROM ${k.reacts} WHERE item_id=c.id GROUP BY kind) q) reactions,
    (SELECT kind FROM ${k.reacts} WHERE item_id=c.id AND user_id=$1) reaction
  FROM ${k.table} c JOIN ${k.on} o ON o.id=c.${k.fk} LEFT JOIN users u ON u.id=c.user_id`;
// A comment the reader can't see only appears to hold up the answers under it, so nothing about it is sent.
const clean = ({ user_id, seen, reacted, ...c }) => seen ? { ...c, reactions: c.reactions || {} }
  : { id: c.id, created_at: c.created_at, answers: c.answers, reactions: {}, missing: user_id === null ? 'deleted' : c.hidden ? 'hidden' : 'blocked' };

async function answersTo(k, me, roots, limit) {
  if (!roots.length) return [];
  return (await rows(`SELECT * FROM (SELECT s.*,row_number() OVER (PARTITION BY s.root_id ORDER BY s.id) n FROM (${select(k)} WHERE c.root_id=ANY($2::int[]) AND ${SEEN('c')}) s) z WHERE n<=$3 ORDER BY id`, [me, roots, limit])).map(({ n, ...c }) => clean(c));
}
async function page(k, me, on, { sort, page = 1, at }) {
  const shown = `c.${k.fk}=$2 AND c.root_id IS NULL AND (${SEEN('c')} OR EXISTS (SELECT 1 FROM ${k.table} x WHERE x.root_id=c.id AND ${SEEN('x')}))`;
  const list = await rows(`SELECT * FROM (${select(k)} WHERE ${shown}) s ORDER BY ${sort === 'new' ? '' : 's.reacted+s.answers DESC,'} s.id DESC LIMIT $3 OFFSET $4`, [me, on, PAGE + 1, (page - 1) * PAGE]);
  const more = list.length > PAGE; if (more) list.pop();
  // Opened from a notification: that comment's conversation comes first, in full.
  const first = at && page === 1 ? await one(`SELECT COALESCE(root_id,id) id FROM ${k.table} c WHERE id=$2 AND ${k.fk}=$3 AND ${SEEN('c')}`, [me, at, on]) : null;
  if (first) {
    const i = list.findIndex(c => c.id === first.id), [root] = i >= 0 ? list.splice(i, 1) : await rows(`${select(k)} WHERE c.id=$2`, [me, first.id]);
    list.unshift(root);
  }
  const under = [...await answersTo(k, me, list.filter(c => c.id !== first?.id).map(c => c.id), PREVIEW), ...await answersTo(k, me, first ? [first.id] : [], 300)];
  const { n: total } = await one(`SELECT count(*)::int n FROM ${k.table} c WHERE c.${k.fk}=$2 AND ${SEEN('c')}`, [me, on]);
  return { comments: list.map(c => ({ ...clean(c), replies: under.filter(a => a.root_id === c.id) })), more, total };
}

// Deletes one comment. If people answered it, its words and author go but its place stays.
async function remove(type, n) {
  const k = KINDS[type];
  const kept = await one(`UPDATE ${k.table} c SET user_id=NULL,body='',spoiler=false,hidden=true WHERE id=$1 AND EXISTS (SELECT 1 FROM ${k.table} x WHERE x.root_id=c.id) RETURNING id`, [n]);
  if (kept) { await one(`DELETE FROM ${k.reacts} WHERE item_id=$1`, [n]); return; }
  const c = await one(`DELETE FROM ${k.table} WHERE id=$1 RETURNING root_id`, [n]);
  if (c?.root_id) await one(`DELETE FROM ${k.table} c WHERE id=$1 AND user_id IS NULL AND NOT EXISTS (SELECT 1 FROM ${k.table} x WHERE x.root_id=c.id)`, [c.root_id]);
}
// Before an account goes: other people's answers to it stay.
async function forget(userId) {
  for (const type in KINDS) for (const c of await rows(`SELECT id FROM ${KINDS[type].table} WHERE user_id=$1`, [userId])) await remove(type, c.id);
}

function routes(api, { need, str, id, fail }) {
  const me = req => req.user?.id || 0;
  const whole = async (type, req, n) => clean(await one(`${select(KINDS[type])} WHERE c.id=$2`, [me(req), n]));
  for (const [path, one_, type] of [['/posts/:id/comments', '/comments/:id', 'comment'], ['/discussions/:id/comments', '/replies/:id', 'reply']]) {
    const k = KINDS[type];
    const visible = `(NOT o.hidden OR o.user_id=$1) AND o.user_id NOT IN (SELECT blocked_id FROM blocks WHERE user_id=$1)`;
    api.get(path, async (req, res) => {
      if (!await one(`SELECT 1 FROM ${k.on} o WHERE o.id=$2 AND ${visible}`, [me(req), req.n])) fail(404, k.gone);
      const p = Number(req.query.page), at = Number(req.query.at);
      res.json(await page(k, me(req), req.n, { sort: req.query.sort, page: Number.isInteger(p) && p > 0 && p < 10000 ? p : 1, at: Number.isInteger(at) && at > 0 && at <= 2147483647 ? at : 0 }));
    });
    api.post(path, need, async (req, res) => {
      auth.limit('comment:' + req.user.id, 20, 60);
      const body = str(req.body?.body, k.max, k.what), to = req.body?.to ? id(req.body.to) : null;
      const c = await one(`INSERT INTO ${k.table} (${k.fk},user_id,body,spoiler,parent_id,root_id)
        SELECT o.id,$1,$3,$4,x.id,COALESCE(x.root_id,x.id) FROM ${k.on} o LEFT JOIN ${k.table} x ON x.id=$5 AND x.${k.fk}=o.id AND ${SEEN('x')}
        WHERE o.id=$2 AND ${visible} AND ($5::int IS NULL OR x.id IS NOT NULL) RETURNING id`, [req.user.id, req.n, body, req.body?.spoiler === true, to]);
      if (!c) fail(404, to ? 'What you were replying to is gone. Your words are still here, so you can post them on their own.' : k.gone);
      push.reply(type, c.id);
      res.json({ comment: { ...await whole(type, req, c.id), replies: [] } });
    });
    api.get(one_ + '/answers', async (req, res) => res.json({ comments: await answersTo(k, me(req), [req.n], 300) }));
    api.put(one_, need, async (req, res) => {
      auth.limit('comment:' + req.user.id, 20, 60);
      const c = await one(`UPDATE ${k.table} SET body=$3,spoiler=$4,edited_at=now() WHERE id=$1 AND user_id=$2 AND NOT hidden RETURNING id`, [req.n, req.user.id, str(req.body?.body, k.max, k.what), req.body?.spoiler === true]);
      if (!c) fail(403, "This can't be changed now.");
      res.json({ comment: await whole(type, req, c.id) });
    });
    api.put(one_ + '/reaction', need, async (req, res) => {
      auth.limit('react:' + req.user.id, 90, 60);
      const kind = req.body?.kind ?? null;
      if (kind !== null && !REACTIONS.includes(kind)) fail(400, 'Pick one of the reactions.');
      if (!await one(`SELECT 1 FROM ${k.table} c WHERE id=$2 AND ${SEEN('c')}`, [req.user.id, req.n])) fail(404, 'That is already gone.');
      if (kind) await one(`INSERT INTO ${k.reacts} (item_id,user_id,kind) VALUES ($1,$2,$3) ON CONFLICT (item_id,user_id) DO UPDATE SET kind=EXCLUDED.kind`, [req.n, req.user.id, kind]);
      else await one(`DELETE FROM ${k.reacts} WHERE item_id=$1 AND user_id=$2`, [req.n, req.user.id]);
      const c = await whole(type, req, req.n);
      res.json({ reactions: c.reactions, reaction: c.reaction });
    });
  }
}
module.exports = { routes, remove, forget };
