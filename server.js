const express = require('express'), compression = require('compression'), path = require('path');
const { pool, rows, one } = require('./lib/db');
const pwa = require('./lib/pwa');
const people = require('./lib/people'), push = require('./lib/push');
const auth = require('./lib/auth'), media = require('./lib/media');
const { runImport, searchOutside, isDue } = require('./lib/catalogue');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(compression());
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const str = (v, max, what, needed = true) => {
  v = typeof v === 'string' ? v.trim() : '';
  if (needed && !v) fail(400, `Write ${what} first.`);
  if (v.length > max) fail(400, `Keep ${what} under ${max} characters.`);
  return v;
};
const id = v => { const n = Number(v); if (!Number.isInteger(n) || n < 1 || n > 2147483647) fail(404, "We couldn't find that."); return n; };
const need = (req, res, next) => { if (!req.user) fail(401, 'Sign in to do that.'); next(); };
const admin = (req, res, next) => { if (req.user?.role !== 'admin') fail(403, 'Only moderators can do that.'); next(); };

app.use((req, res, next) => {
  res.set({
    'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob: https://image.tmdb.org https://static.tvmaze.com https://*.mzstatic.com; media-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'self'" + (process.env.APP_ENV === 'preview' ? '' : "; frame-ancestors 'self'"),
    'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin', 'X-Frame-Options': 'SAMEORIGIN', 'Permissions-Policy': 'camera=(), geolocation=(), payment=()'
  });
  next();
});
const font = (p, f) => path.join(__dirname, 'node_modules/@fontsource-variable', p, 'files', f);
const FONTS = { 'plex.woff2': font('ibm-plex-sans', 'ibm-plex-sans-latin-wght-normal.woff2'), 'plex-ext.woff2': font('ibm-plex-sans', 'ibm-plex-sans-latin-ext-wght-normal.woff2') };
app.get('/fonts/:f', (req, res) => FONTS[req.params.f] ? res.sendFile(FONTS[req.params.f], { maxAge: '30d' }) : res.sendStatus(404));
app.use(pwa);
app.use(express.static(path.join(__dirname, 'public'), { index: false, maxAge: '5m', etag: true, lastModified: true }));
app.get('/health', async (req, res) => { await one('SELECT 1'); res.json({ ok: true }); });
const siteOrigin=req=>(process.env.APP_URL||req.protocol+'://'+req.get('host')).replace(/\/+$/,'');
app.get('/robots.txt',(req,res)=>res.type('text/plain').send('User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /account\nDisallow: /moderation\nSitemap: '+siteOrigin(req)+'/sitemap.xml\n'));
app.get('/sitemap.xml',async(req,res)=>{
 const origin=siteOrigin(req);
 const [titles,creators]=await Promise.all([
  rows('SELECT id,updated_at FROM titles ORDER BY popularity DESC LIMIT 500'),
  rows('SELECT username FROM users WHERE creator_mode AND NOT suspended ORDER BY created_at DESC LIMIT 200')
 ]);
 const esc=s=>String(s).replace(/[&<>\"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','\"':'&quot;',"'":'&apos;'}[c]));
 const urls=[origin+'/',...titles.map(t=>origin+'/t/'+t.id),...creators.map(c=>origin+'/u/'+encodeURIComponent(c.username))];
 res.type('application/xml').send('<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+urls.map(u=>'<url><loc>'+esc(u)+'</loc></url>').join('')+'</urlset>');
});

app.get('/media/:id', async (req, res) => {
  if (!/^[0-9a-f-]{36}$/.test(req.params.id)) return res.sendStatus(404);
  const m = await one('SELECT m.file,m.mime FROM media m JOIN posts p ON p.id=m.post_id WHERE m.id=$1', [req.params.id]);
  if (!m) return res.sendStatus(404);
  res.sendFile(m.file, { root: media.DIR, maxAge: '1h', headers: { 'Content-Type': m.mime } });
});

const api = express.Router();
app.use('/api', api);
api.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  if (req.method !== 'GET') {
    // Changes must come from our own pages.
    const site = req.get('sec-fetch-site'), origin = req.get('origin');
    if (site ? !['same-origin', 'none'].includes(site) : origin && (!URL.canParse(origin) || new URL(origin).host !== req.get('host'))) fail(403, 'That request came from another site.');
  }
  next();
}, auth.load, express.json({ limit: '32kb' }));
api.param('id', (req, res, next, v) => { req.n = id(v); next(); });

/* ---- Referrals and campaign attribution ---- */
api.post('/referrals/visit',async(req,res)=>{
 auth.limit('referral-visit:'+req.ip,40,3600);
 const code=str(req.body?.code||'',32,'a referral code',false).toUpperCase();
 const source=str(req.body?.source||'',60,'a campaign source',false);
 const medium=str(req.body?.medium||'',60,'a campaign medium',false);
 const campaign=str(req.body?.campaign||'',80,'a campaign name',false);
 const owner=code?await one('SELECT user_id FROM referral_codes WHERE code=$1',[code]):null;
 if(code&&!owner)fail(404,'That invitation link is not valid.');
 if((code||source||medium||campaign)&&!(owner&&owner.user_id===req.user?.id))await one('INSERT INTO referral_visits (referrer_id,code,source,medium,campaign) VALUES ($1,$2,$3,$4,$5)',[owner?.user_id||null,code,source,medium,campaign]);
 res.json({ok:true});
});
api.get('/referrals/me',need,async(req,res)=>{
 let row=await one('SELECT code FROM referral_codes WHERE user_id=$1',[req.user.id]);
 if(!row){const code='AF-'+req.user.id+'-'+require('crypto').randomBytes(3).toString('hex').toUpperCase();row=await one('INSERT INTO referral_codes (user_id,code) VALUES ($1,$2) ON CONFLICT(user_id) DO UPDATE SET user_id=EXCLUDED.user_id RETURNING code',[req.user.id,code]);}
 const stats=await one('SELECT (SELECT count(*)::int FROM referral_visits WHERE referrer_id=$1) visits,(SELECT count(*)::int FROM referral_attributions WHERE referrer_id=$1) signups',[req.user.id]);
 res.json({code:row.code,stats});
});

/* ---- Creator ecosystem ---- */
api.post('/creator/verification',need,async(req,res)=>{
 if(!req.user.creator_mode)fail(403,'Enable creator mode in your profile first.');
 const reason=str(req.body?.reason,500,'your verification details');
 const request=await one("INSERT INTO creator_verification_requests(user_id,reason) VALUES($1,$2) ON CONFLICT(user_id) WHERE status='pending' DO UPDATE SET reason=EXCLUDED.reason,created_at=now() RETURNING id,status,created_at",[req.user.id,reason]);
 res.json({request});
});
api.get('/creator/insights',need,async(req,res)=>{
 if(!req.user.creator_mode)fail(403,'Enable creator mode in your profile first.');
 const stats=await one(`SELECT
  (SELECT count(*)::int FROM posts WHERE user_id=$1 AND NOT hidden) posts,
  (SELECT count(*)::int FROM likes l JOIN posts p ON p.id=l.post_id WHERE p.user_id=$1 AND NOT p.hidden) likes,
  (SELECT count(*)::int FROM comments c JOIN posts p ON p.id=c.post_id WHERE p.user_id=$1 AND NOT p.hidden AND NOT c.hidden) comments,
  (SELECT count(*)::int FROM user_follows WHERE followed_id=$1) followers,
  (SELECT count(*)::int FROM communities WHERE creator_owner_id=$1) communities,
  (SELECT count(*)::int FROM posts WHERE user_id=$1 AND featured AND NOT hidden) featured_posts`,[req.user.id]);
 const recent=await rows(`SELECT p.id,p.body,p.created_at,
  (SELECT count(*)::int FROM likes l WHERE l.post_id=p.id) likes,
  (SELECT count(*)::int FROM comments c WHERE c.post_id=p.id AND NOT c.hidden) comments,p.featured
  FROM posts p WHERE p.user_id=$1 AND NOT p.hidden ORDER BY p.created_at DESC LIMIT 10`,[req.user.id]);
 const request=await one('SELECT status,created_at,reviewed_at FROM creator_verification_requests WHERE user_id=$1 ORDER BY id DESC LIMIT 1',[req.user.id]);
 res.json({stats,recent,verified:!!req.user.creator_verified,request});
});
api.post('/creator/communities',need,async(req,res)=>{
 if(!req.user.creator_mode)fail(403,'Enable creator mode in your profile first.');
 const name=str(req.body?.name,60,'a community name');
 const description=str(req.body?.description||'',300,'a community description',false);
 const slug=name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,48);
 if(slug.length<3)fail(400,'Choose a longer community name.');
 const c=await one('INSERT INTO communities(slug,name,description,creator_owner_id) VALUES($1,$2,$3,$4) ON CONFLICT(slug) DO NOTHING RETURNING id,slug,name,description',[slug,name,description,req.user.id]);
 if(!c)fail(409,'A community with a similar name already exists.');
 await one('INSERT INTO community_members(community_id,user_id) VALUES($1,$2)',[c.id,req.user.id]);
 res.status(201).json({community:c});
});
api.post('/posts/:id/feature',need,async(req,res)=>{
 if(!req.user.creator_mode)fail(403,'Enable creator mode in your profile first.');
 const p=await one('SELECT id,user_id FROM posts WHERE id=$1 AND NOT hidden',[req.n]);
 if(!p||p.user_id!==req.user.id)fail(404,'You can feature only your own public posts.');
 const count=await one('SELECT count(*)::int n FROM posts WHERE user_id=$1 AND featured AND NOT hidden',[req.user.id]);
 if(count.n>=3)fail(400,'You can feature up to three posts. Unfeature one before adding another.');
 await one('UPDATE posts SET featured=true WHERE id=$1',[req.n]);res.json({featured:true});
});
api.delete('/posts/:id/feature',need,async(req,res)=>{
 await one('UPDATE posts SET featured=false WHERE id=$1 AND user_id=$2',[req.n,req.user.id]);res.json({featured:false});
});
api.get('/admin/creator-verifications',need,admin,async(req,res)=>{
 const requests=await rows(`SELECT r.id,r.reason,r.created_at,u.username,u.country_code,u.bio
 FROM creator_verification_requests r JOIN users u ON u.id=r.user_id
 WHERE r.status='pending' AND NOT u.suspended ORDER BY r.created_at LIMIT 100`);
 res.json({requests});
});
api.post('/admin/creator-verifications/:id',need,admin,async(req,res)=>{
 const action=req.body?.action;if(!['approve','reject'].includes(action))fail(400,'Choose approve or reject.');
 const r=await one("UPDATE creator_verification_requests SET status=$2,reviewed_at=now(),reviewed_by=$3 WHERE id=$1 AND status='pending' RETURNING user_id",[req.n,action==='approve'?'approved':'rejected',req.user.id]);
 if(!r)fail(404,'That request has already been reviewed.');
 await one('UPDATE users SET creator_verified=$2 WHERE id=$1',[r.user_id,action==='approve']);
 res.json({ok:true});
});

/* ---- Accounts ---- */
const open = u => u && { username: u.username, admin: u.role === 'admin', avatar: u.avatar || null, country_code: u.country_code || 'US', language_code: u.language_code || 'en', bio: u.bio || '', creator_mode: !!u.creator_mode, creator_verified: !!u.creator_verified, creator_specialty: u.creator_specialty || '' };
const PIC = 'CASE WHEN u.avatar_hidden AND u.id<>$1 THEN NULL ELSE u.avatar END avatar';
api.get('/me', (req, res) => res.json({ user: open(req.user) || null }));
api.put('/me/preferences', need, async (req,res) => {
 const country=str(req.body?.country_code,2,'a country code').toUpperCase();
 const language=str(req.body?.language_code,5,'a language code').toLowerCase();
 const bio=str(req.body?.bio||'',240,'your bio',false);
 const specialty=str(req.body?.creator_specialty||'',80,'your creator specialty',false);
 const countries=['US','GB','CA','AU','IN','KE','NG','ZA','GH','JP','KR','FR','DE','BR','MX','AE','EG','TZ','UG','RW','IE','NZ','PH','ID','PK','BD','SG'];
 const languages=['en','sw','fr','ar','hi','yo','ig','ha','ko','ja','es','pt','de','zh','id','ur'];
 if(!countries.includes(country))fail(400,'Choose a supported country.');
 if(!languages.includes(language))fail(400,'Choose a supported language.');
 const creator=req.body?.creator_mode===true;
 const saved=await one('UPDATE users SET country_code=$2,language_code=$3,bio=$4,creator_mode=$5,creator_specialty=$6 WHERE id=$1 RETURNING username,role,avatar,country_code,language_code,bio,creator_mode,creator_verified,creator_specialty',[req.user.id,country,language,bio,creator,specialty]);
 res.json({user:open(saved)});
});
api.get('/creators',async(req,res)=>{
 const creators=await rows(`SELECT u.username,u.bio,u.country_code,u.language_code,u.creator_verified,u.creator_specialty,
 CASE WHEN u.avatar_hidden AND u.id<>$1 THEN NULL ELSE u.avatar END avatar,
 (SELECT count(*)::int FROM user_follows f WHERE f.followed_id=u.id) followers
 FROM users u WHERE u.creator_mode AND NOT u.suspended
 AND NOT EXISTS(SELECT 1 FROM blocks b WHERE b.user_id=$1 AND b.blocked_id=u.id)
 ORDER BY followers DESC,lower(u.username) LIMIT 100`,[me(req)]);
 res.json({creators});
});
api.get('/people/:username', async (req, res) => {
  const profile = await one(`SELECT u.id,u.username,
    CASE WHEN u.avatar_hidden AND u.id<>$1 THEN NULL ELSE u.avatar END avatar,
    u.country_code,u.language_code,u.bio,u.creator_mode,u.creator_verified,u.creator_specialty,
    (SELECT count(*)::int FROM user_follows f WHERE f.followed_id=u.id) followers,
    (SELECT count(*)::int FROM user_follows f WHERE f.follower_id=u.id) following,
    EXISTS (SELECT 1 FROM user_follows f WHERE f.follower_id=$1 AND f.followed_id=u.id) is_following
    FROM users u WHERE lower(u.username)=lower($2) AND NOT u.suspended
    AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.user_id=$1 AND b.blocked_id=u.id) OR (b.user_id=u.id AND b.blocked_id=$1))`,
    [me(req), str(req.params.username, 20, 'a username')]);
  if (!profile) fail(404, "We couldn't find that profile.");
  res.json({ profile, posts: await posts('p.user_id=$3', [me(req), before(req), profile.id]) });
});
api.put('/people/:username/follow', need, async (req, res) => {
  const target = await one('SELECT id FROM users WHERE lower(username)=lower($1) AND NOT suspended', [str(req.params.username, 20, 'a username')]);
  if (!target) fail(404, "We couldn't find that profile.");
  if (target.id === req.user.id) fail(400, "You can't follow yourself.");
  if (await one('SELECT 1 FROM blocks WHERE (user_id=$1 AND blocked_id=$2) OR (user_id=$2 AND blocked_id=$1)', [req.user.id, target.id])) fail(404, "We couldn't find that profile.");
  await one('INSERT INTO user_follows (follower_id,followed_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [req.user.id, target.id]);
  res.json({});
});
api.delete('/people/:username/follow', need, async (req, res) => {
  await one('DELETE FROM user_follows WHERE follower_id=$1 AND followed_id=(SELECT id FROM users WHERE lower(username)=lower($2))', [req.user.id, str(req.params.username, 20, 'a username')]);
  res.json({});
});

api.post('/signup', async (req, res) => {
  auth.limit('signup:' + req.ip, 8, 3600);
  const username = str(req.body?.username, 20, 'a username'), password = req.body?.password;
  if (!/^[A-Za-z0-9_.]{3,20}$/.test(username)) fail(400, 'Usernames are 3 to 20 letters, numbers, dots or underscores.');
  if (typeof password !== 'string' || password.length < 8 || password.length > 200) fail(400, 'Use a password of at least 8 characters.');
  if (req.body.agree !== true) fail(400, 'Confirm your age and the house rules to join.');
  const pass = await auth.hash(password);
  const code = str(req.body?.referral_code || '',32,'a referral code',false).toUpperCase();
  const source = str(req.body?.source || '',60,'a campaign source',false);
  const medium = str(req.body?.medium || '',60,'a campaign medium',false);
  const campaign = str(req.body?.campaign || '',80,'a campaign name',false);
  const referrer = code ? await one('SELECT user_id FROM referral_codes WHERE code=$1',[code]) : null;
  if(code && !referrer)fail(400,'That invitation link is not valid.');
  let u;
  try {
    u = await one("INSERT INTO users (username,pass,role) SELECT $1,$2, CASE WHEN EXISTS (SELECT 1 FROM users) THEN 'member' ELSE 'admin' END RETURNING id,username,role,avatar", [username, pass]);
  } catch (e) { if (e.code === '23505') fail(409, 'That username is taken. Try another.'); throw e; }
  if(referrer?.user_id!==u.id && (referrer || source || medium || campaign)) await one('INSERT INTO referral_attributions (referred_user_id,referrer_id,code,source,medium,campaign) VALUES ($1,$2,$3,$4,$5,$6)',[u.id,referrer?.user_id||null,code,source,medium,campaign]);
  await auth.start(res, u.id);
  res.json({ user: open(u) });
});
api.post('/login', async (req, res) => {
  const username = str(req.body?.username, 40, 'your username');
  auth.limit('login:' + req.ip, 30, 900); auth.limit('login:' + username.toLowerCase(), 10, 900);
  const u = await one('SELECT * FROM users WHERE lower(username)=lower($1)', [username]);
  if (!await auth.check(String(req.body.password || '').slice(0, 200), u?.pass)) fail(401, "That username and password don't match.");
  if (u.suspended) fail(403, 'This account is suspended for breaking the house rules.');
  await auth.start(res, u.id);
  res.json({ user: open(u) });
});
api.post('/logout', async (req, res) => { await auth.end(req, res); res.json({}); });
api.delete('/me', need, async (req, res) => {
  auth.limit('login:' + req.user.username.toLowerCase(), 10, 900);
  const u = await one('SELECT pass FROM users WHERE id=$1', [req.user.id]);
  if (!await auth.check(String(req.body?.password || '').slice(0, 200), u.pass)) fail(401, "That password isn't right.");
  await media.removeFiles(await rows('SELECT id,file FROM media WHERE user_id=$1', [req.user.id]));
  await one('DELETE FROM users WHERE id=$1', [req.user.id]);
  await people.unlink(req.user.avatar);
  await auth.end(req, res);
  res.json({});
});

/* ---- Titles ---- */
const TITLE = `t.id,t.kind,t.name,t.poster,t.release_date,t.release_note,extract(year FROM t.first_date)::int AS year,
  (SELECT count(*)::int FROM follows f WHERE f.title_id=t.id) followers,
  EXISTS (SELECT 1 FROM follows f WHERE f.title_id=t.id AND f.user_id=$1) following,\n  (SELECT s.status FROM user_title_status s WHERE s.user_id=$1 AND s.title_id=t.id) library_status`;
const me = req => req.user?.id || 0;
api.get('/discover', async (req, res) => {
  const list = ['popular', 'new', 'soon'].includes(req.query.list) ? req.query.list : 'popular', kind = ['movie', 'tv'].includes(req.query.kind) ? req.query.kind : null;
  const titles = await rows(`SELECT ${TITLE} FROM title_lists l JOIN titles t ON t.id=l.title_id WHERE l.list=$2 AND ($3::text IS NULL OR t.kind=$3)
    AND ($2<>'soon' OR t.release_date >= current_date)
    ORDER BY ${list === 'soon' ? 't.release_date, l.rank' : `row_number() OVER (PARTITION BY t.kind ORDER BY l.rank), t.kind`} LIMIT 130`, [me(req), list, kind]);
  const last = await one('SELECT source,finished_at FROM imports WHERE added>0 ORDER BY id DESC LIMIT 1');
  res.json({ titles, source: last || null });
});
api.get('/search', async (req, res) => {
  const q = str(req.query.q, 80, 'a title');
  auth.limit('search:' + req.ip, 40, 60);
  await searchOutside(q).catch(e => console.error('outside search:', e.message));
  res.json({ titles: await rows(`SELECT ${TITLE} FROM titles t WHERE strpos(lower(t.name),lower($2))>0 ORDER BY lower(t.name)=lower($2) DESC, strpos(lower(t.name),lower($2))=1 DESC, t.popularity DESC LIMIT 40`, [me(req), q]) });
});
api.get('/following', need, async (req, res) => res.json({
  titles: await rows(`SELECT t.id,t.kind,t.name,t.poster,
    (SELECT count(*)::int FROM posts p WHERE p.title_id=t.id AND NOT p.hidden AND p.created_at>f.seen_at AND p.user_id<>$1 AND p.user_id NOT IN (SELECT blocked_id FROM blocks WHERE user_id=$1)) unseen
    FROM follows f JOIN titles t ON t.id=f.title_id WHERE f.user_id=$1 ORDER BY unseen DESC, f.created_at DESC`, [req.user.id])
}));
api.get('/library', need, async (req, res) => {
  const status = ['want','watching','watched','dropped'].includes(req.query.status) ? req.query.status : null;
  const titles = await rows(`SELECT t.id,t.kind,t.name,t.poster,t.release_date,extract(year FROM t.first_date)::int AS year,s.status,s.updated_at
    FROM user_title_status s JOIN titles t ON t.id=s.title_id
    WHERE s.user_id=$1 AND ($2::text IS NULL OR s.status=$2)
    ORDER BY s.updated_at DESC,t.name LIMIT 200`, [req.user.id,status]);
  res.json({ titles });
});
api.put('/titles/:id/status', need, async (req, res) => {
  const status = req.body?.status;
  if (!['want','watching','watched','dropped'].includes(status)) fail(400, 'Choose a valid library status.');
  const saved = await one(`INSERT INTO user_title_status (user_id,title_id,status)
    SELECT $1,id,$3 FROM titles WHERE id=$2
    ON CONFLICT (user_id,title_id) DO UPDATE SET status=EXCLUDED.status,updated_at=now()
    RETURNING status,updated_at`, [req.user.id,req.n,status]);
  if (!saved) fail(404, "We couldn't find that title.");
  res.json(saved);
});
api.delete('/titles/:id/status', need, async (req, res) => {
  await one('DELETE FROM user_title_status WHERE user_id=$1 AND title_id=$2', [req.user.id,req.n]);
  res.json({});
});
const RELEASED = "(t.first_date IS NULL OR t.first_date <= current_date)";
api.get('/titles/:id', async (req, res) => {
  const t = await one(`SELECT ${TITLE},t.overview,t.genres,t.backdrop,t.source,t.source_url,${RELEASED} released,
    (SELECT round(avg(stars),1)::float FROM reviews r WHERE r.title_id=t.id AND NOT r.hidden) stars,
    (SELECT count(*)::int FROM reviews r WHERE r.title_id=t.id AND NOT r.hidden) reviews
    FROM titles t WHERE t.id=$2`, [me(req), req.n]);
  if (!t) fail(404, "We couldn't find that title.");
  if (t.following) await one('UPDATE follows SET seen_at=now() WHERE user_id=$1 AND title_id=$2', [req.user.id, req.n]);
  res.json({ title: t });
});
api.put('/titles/:id/follow', need, async (req, res) => { await one('INSERT INTO follows (user_id,title_id) SELECT $1,id FROM titles WHERE id=$2 ON CONFLICT DO NOTHING', [req.user.id, req.n]); res.json({}); });
api.delete('/titles/:id/follow', need, async (req, res) => { await one('DELETE FROM follows WHERE user_id=$1 AND title_id=$2', [req.user.id, req.n]); res.json({}); });

/* ---- Communities and discussions ---- */
const communityRow = (slug,userId) => one(`SELECT c.id,c.slug,c.name,c.description,c.created_at,(SELECT count(*)::int FROM community_members m WHERE m.community_id=c.id) members,EXISTS (SELECT 1 FROM community_members m WHERE m.community_id=c.id AND m.user_id=$2) joined FROM communities c WHERE c.slug=$1`,[slug,userId]);
api.get('/communities',async(req,res)=>res.json({communities:await rows(`SELECT c.id,c.slug,c.name,c.description,(SELECT count(*)::int FROM community_members m WHERE m.community_id=c.id) members,EXISTS (SELECT 1 FROM community_members m WHERE m.community_id=c.id AND m.user_id=$1) joined FROM communities c ORDER BY members DESC,c.name`,[me(req)])}));
api.get('/communities/:slug',async(req,res)=>{
 const community=await communityRow(str(req.params.slug,60,'a community name'),me(req));if(!community)fail(404,"We couldn't find that community.");
 const discussions=await rows(`SELECT d.id,d.title,d.body,d.spoiler,d.created_at,u.username,d.user_id=$2 mine,(SELECT count(*)::int FROM discussion_replies r WHERE r.discussion_id=d.id AND NOT r.hidden) replies FROM discussions d JOIN users u ON u.id=d.user_id WHERE d.community_id=$1 AND (NOT d.hidden OR d.user_id=$2) AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.user_id=$2 AND b.blocked_id=d.user_id) ORDER BY d.id DESC LIMIT 100`,[community.id,me(req)]);
 res.json({community,discussions});
});
api.put('/communities/:slug/join',need,async(req,res)=>{const c=await one('SELECT id FROM communities WHERE slug=$1',[str(req.params.slug,60,'a community name')]);if(!c)fail(404,"We couldn't find that community.");await one('INSERT INTO community_members (community_id,user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING',[c.id,req.user.id]);res.json({});});
api.delete('/communities/:slug/join',need,async(req,res)=>{await one('DELETE FROM community_members WHERE community_id=(SELECT id FROM communities WHERE slug=$1) AND user_id=$2',[str(req.params.slug,60,'a community name'),req.user.id]);res.json({});});
api.post('/communities/:slug/discussions',need,async(req,res)=>{
 auth.limit('discussion:'+req.user.id,10,600);const title=str(req.body?.title,120,'a discussion title'),body=str(req.body?.body,4000,'the discussion',false);
 const d=await one(`INSERT INTO discussions (community_id,user_id,title,body,spoiler) SELECT id,$2,$3,$4,$5 FROM communities WHERE slug=$1 RETURNING id`,[str(req.params.slug,60,'a community name'),req.user.id,title,body,req.body?.spoiler===true]);
 if(!d)fail(404,"We couldn't find that community.");await one('INSERT INTO community_members (community_id,user_id) SELECT community_id,$2 FROM discussions WHERE id=$1 ON CONFLICT DO NOTHING',[d.id,req.user.id]);res.json({id:d.id});
});
api.get('/communities/:slug/discussions/:discussionId',async(req,res)=>{
 const c=await communityRow(str(req.params.slug,60,'a community name'),me(req));if(!c)fail(404,"We couldn't find that community.");
 const discussion=await one(`SELECT d.id,d.title,d.body,d.spoiler,d.created_at,u.username,d.user_id=$2 mine FROM discussions d JOIN users u ON u.id=d.user_id WHERE d.id=$1 AND d.community_id=$3 AND (NOT d.hidden OR d.user_id=$2) AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.user_id=$2 AND b.blocked_id=d.user_id)`,[id(req.params.discussionId),me(req),c.id]);
 if(!discussion)fail(404,"We couldn't find that discussion.");
 const replies=await rows(`SELECT r.id,r.body,r.spoiler,r.created_at,u.username,r.user_id=$2 mine FROM discussion_replies r JOIN users u ON u.id=r.user_id WHERE r.discussion_id=$1 AND (NOT r.hidden OR r.user_id=$2) AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.user_id=$2 AND b.blocked_id=r.user_id) ORDER BY r.id LIMIT 300`,[discussion.id,me(req)]);
 res.json({community:c,discussion,replies});
});
api.post('/communities/:slug/discussions/:discussionId/replies',need,async(req,res)=>{
 auth.limit('discussion-reply:'+req.user.id,20,60);const c=await one('SELECT id FROM communities WHERE slug=$1',[str(req.params.slug,60,'a community name')]);if(!c)fail(404,"We couldn't find that community.");
 const reply=await one(`INSERT INTO discussion_replies (discussion_id,user_id,body,spoiler) SELECT d.id,$2,$3,$4 FROM discussions d WHERE d.id=$1 AND d.community_id=$5 AND NOT d.hidden RETURNING id,body,spoiler,created_at`,[id(req.params.discussionId),req.user.id,str(req.body?.body,1200,'your reply'),req.body?.spoiler===true,c.id]);
 if(!reply)fail(404,"We couldn't find that discussion.");res.json({reply:{...reply,username:req.user.username,mine:true}});
});

/* ---- Watch parties ---- */
api.get('/parties',async(req,res)=>{
 const parties=await rows(`SELECT p.id,p.starts_at,p.note,p.status,t.id title_id,t.name title,t.kind,t.poster,u.username host,
  (SELECT count(*)::int FROM party_members m WHERE m.party_id=p.id) participants,
  EXISTS(SELECT 1 FROM party_members m WHERE m.party_id=p.id AND m.user_id=$1) joined,
  p.host_id=$1 mine
  FROM watch_parties p JOIN titles t ON t.id=p.title_id JOIN users u ON u.id=p.host_id
  WHERE p.starts_at>now()-interval '24 hours' AND NOT u.suspended
  AND NOT EXISTS(SELECT 1 FROM blocks b WHERE (b.user_id=$1 AND b.blocked_id=p.host_id) OR (b.user_id=p.host_id AND b.blocked_id=$1))
  ORDER BY CASE p.status WHEN 'live' THEN 0 WHEN 'scheduled' THEN 1 ELSE 2 END,p.starts_at LIMIT 100`,[me(req)]);
 res.json({parties});
});
api.post('/parties',need,async(req,res)=>{
 auth.limit('party:'+req.user.id,5,3600);
 const titleId=id(req.body?.title_id),starts=Date.parse(req.body?.starts_at);
 if(!Number.isFinite(starts)||starts<Date.now()+120000||starts>Date.now()+30*86400000)fail(400,'Choose a start time between 2 minutes and 30 days from now.');
 const title=await one('SELECT id FROM titles WHERE id=$1',[titleId]);if(!title)fail(404,"We couldn't find that title.");
 const p=await one('INSERT INTO watch_parties (title_id,host_id,starts_at,note) VALUES ($1,$2,$3,$4) RETURNING id',[titleId,req.user.id,new Date(starts).toISOString(),str(req.body?.note||'',300,'the party note',false)]);
 await one('INSERT INTO party_members (party_id,user_id) VALUES ($1,$2)',[p.id,req.user.id]);
 res.json({id:p.id});
});
api.get('/parties/:id',async(req,res)=>{
 const p=await one(`SELECT p.id,p.title_id,p.host_id,p.starts_at,p.note,p.status,p.created_at,t.name title,t.kind,t.poster,t.backdrop,u.username host,
  (SELECT count(*)::int FROM party_members m WHERE m.party_id=p.id) participants,
  EXISTS(SELECT 1 FROM party_members m WHERE m.party_id=p.id AND m.user_id=$1) joined,p.host_id=$1 mine
  FROM watch_parties p JOIN titles t ON t.id=p.title_id JOIN users u ON u.id=p.host_id WHERE p.id=$2
  AND NOT EXISTS(SELECT 1 FROM blocks b WHERE (b.user_id=$1 AND b.blocked_id=p.host_id) OR (b.user_id=p.host_id AND b.blocked_id=$1))`,[me(req),req.n]);
 if(!p)fail(404,"We couldn't find that watch party.");
 const members=await rows(`SELECT u.username,CASE WHEN u.avatar_hidden AND u.id<>$1 THEN NULL ELSE u.avatar END avatar
  FROM party_members m JOIN users u ON u.id=m.user_id WHERE m.party_id=$2
  AND NOT EXISTS(SELECT 1 FROM blocks b WHERE b.user_id=$1 AND b.blocked_id=u.id) ORDER BY m.joined_at LIMIT 100`,[me(req),req.n]);
 const messages=await rows(`SELECT m.id,m.body,m.spoiler,m.created_at,u.username,CASE WHEN u.avatar_hidden AND u.id<>$1 THEN NULL ELSE u.avatar END avatar,m.user_id=$1 mine
  FROM party_messages m JOIN users u ON u.id=m.user_id WHERE m.party_id=$2 AND m.id>$3 AND (NOT m.hidden OR m.user_id=$1)
  AND NOT EXISTS(SELECT 1 FROM blocks b WHERE b.user_id=$1 AND b.blocked_id=m.user_id) ORDER BY m.id DESC LIMIT 80`,[me(req),req.n,after(req)]);
 res.json({party:p,members,messages:messages.reverse()});
});
api.put('/parties/:id/join',need,async(req,res)=>{
 const p=await one('SELECT id,status,host_id FROM watch_parties WHERE id=$1',[req.n]);if(!p||p.status==='ended')fail(404,"That watch party is no longer available.");
 if(await one('SELECT 1 FROM blocks WHERE (user_id=$1 AND blocked_id=$2) OR (user_id=$2 AND blocked_id=$1)',[req.user.id,p.host_id]))fail(404,"That watch party is unavailable.");
 await one('INSERT INTO party_members (party_id,user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING',[req.n,req.user.id]);res.json({});
});
api.delete('/parties/:id/join',need,async(req,res)=>{
 const p=await one('SELECT host_id FROM watch_parties WHERE id=$1',[req.n]);if(p?.host_id===req.user.id)fail(400,'The host cannot leave their own party. End the party instead.');
 await one('DELETE FROM party_members WHERE party_id=$1 AND user_id=$2',[req.n,req.user.id]);res.json({});
});
api.put('/parties/:id/status',need,async(req,res)=>{
 const status=req.body?.status;if(!['live','ended'].includes(status))fail(400,'Choose start or end.');
 const p=await one('UPDATE watch_parties SET status=$3 WHERE id=$1 AND host_id=$2 AND status<>\'ended\' RETURNING id',[req.n,req.user.id,status]);
 if(!p)fail(403,'Only the host can change this party, and ended parties stay ended.');
 res.json({});
});
api.post('/parties/:id/messages',need,async(req,res)=>{
 auth.limit('party-chat:'+req.user.id,20,30);
 const m=await one(`INSERT INTO party_messages (party_id,user_id,body,spoiler)
 SELECT p.id,$2,$3,$4 FROM watch_parties p JOIN party_members pm ON pm.party_id=p.id AND pm.user_id=$2
 WHERE p.id=$1 AND p.status='live' RETURNING id,body,spoiler,created_at`,
 [req.n,req.user.id,str(req.body?.body,800,'a message'),req.body?.spoiler===true]);
 if(!m)fail(403,'Join a live party before chatting.');
 res.json({message:{...m,username:req.user.username,avatar:req.user.avatar,mine:true}});
});

/* ---- Posts ---- */
const SEEN = a => `(NOT ${a}.hidden OR ${a}.user_id=$1) AND ${a}.user_id NOT IN (SELECT blocked_id FROM blocks WHERE user_id=$1)`;
const posts = (where, args) => rows(`SELECT p.id,p.body,p.spoiler,p.hidden,p.featured,p.created_at,u.username,${PIC},t.id title_id,t.name title,p.user_id=$1 mine,
    (SELECT json_agg(json_build_object('id',m.id,'kind',m.kind,'w',m.w,'h',m.h) ORDER BY m.pos) FROM media m WHERE m.post_id=p.id) media,
    (SELECT count(*)::int FROM likes l WHERE l.post_id=p.id) likes, EXISTS (SELECT 1 FROM likes l WHERE l.post_id=p.id AND l.user_id=$1) liked,
    (SELECT count(*)::int FROM comments c WHERE c.post_id=p.id AND NOT c.hidden) comments
  FROM posts p JOIN users u ON u.id=p.user_id JOIN titles t ON t.id=p.title_id WHERE ${SEEN('p')} AND p.id < $2 AND ${where} ORDER BY p.id DESC LIMIT 18`, args);
const after = req => { const n = Number(req.query.after); return Number.isInteger(n) && n > 0 && n <= 2147483647 ? n : 0; };
const before = req => req.query.before ? id(req.query.before) : 2147483647;
api.get('/feed', need, async (req, res) => { await one('UPDATE follows SET notified_at=NULL WHERE user_id=$1 AND notified_at IS NOT NULL', [req.user.id]); res.json({ posts: await posts('(p.title_id IN (SELECT title_id FROM follows WHERE user_id=$1) OR p.user_id IN (SELECT followed_id FROM user_follows WHERE follower_id=$1) OR p.user_id=$1)', [req.user.id, before(req)]) }); });
api.get('/titles/:id/posts', async (req, res) => res.json({ posts: await posts('p.title_id=$3', [me(req), before(req), req.n]) }));
api.get('/posts/:id', async (req, res) => { const [p] = await posts('p.id=$3', [me(req), 2147483647, req.n]); if (!p) fail(404, 'That post is gone.'); if (req.user) await one('UPDATE follows SET notified_at=NULL WHERE user_id=$1 AND title_id=$2', [req.user.id, p.title_id]); res.json({ post: p }); });
api.post('/uploads', need, async (req, res) => {
  auth.limit('upload:' + req.user.id, 20, 300);
  try { res.json(await media.receive(req, req.user.id)); }
  catch (e) { res.set('Connection', 'close'); throw e; }
});
api.post('/titles/:id/posts', need, async (req, res) => {
  auth.limit('post:' + req.user.id, 10, 600);
  const body = str(req.body?.body, 1500, 'the caption', false), files = req.body?.media;
  if (!Array.isArray(files) || !files.length || files.length > 6 || files.some(f => !/^[0-9a-f-]{36}$/.test(f))) fail(400, 'Add between 1 and 6 pictures or videos.');
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const { rows: [p] } = await c.query('INSERT INTO posts (title_id,user_id,body,spoiler) SELECT id,$2,$3,$4 FROM titles WHERE id=$1 RETURNING id', [req.n, req.user.id, body, req.body.spoiler === true]);
    if (!p) fail(404, "We couldn't find that title.");
    const r = await c.query('UPDATE media m SET post_id=$1,pos=x.n FROM unnest($2::uuid[]) WITH ORDINALITY x(id,n) WHERE m.id=x.id AND m.user_id=$3 AND m.post_id IS NULL', [p.id, files, req.user.id]);
    if (r.rowCount !== files.length) fail(400, 'One of the uploads expired. Add it again.');
    for (const [i, s] of (Array.isArray(req.body.sizes) ? req.body.sizes : []).slice(0, files.length).entries())
      if (Array.isArray(s) && s.length === 2 && s.every(v => Number.isInteger(v) && v > 0 && v < 20000)) await c.query('UPDATE media SET w=$2,h=$3 WHERE id=$1 AND post_id=$4', [files[i], s[0], s[1], p.id]);
    await c.query('COMMIT');
    push.newPost(p.id);
    res.json({ id: p.id });
  } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
});
async function dropPost(n) { await media.removeFiles(await rows('SELECT id,file FROM media WHERE post_id=$1', [n])); await one('DELETE FROM posts WHERE id=$1', [n]); }
api.put('/posts/:id/like', need, async (req, res) => { await one('INSERT INTO likes SELECT id,$2 FROM posts WHERE id=$1 ON CONFLICT DO NOTHING', [req.n, req.user.id]); res.json({}); });
api.delete('/posts/:id/like', need, async (req, res) => { await one('DELETE FROM likes WHERE post_id=$1 AND user_id=$2', [req.n, req.user.id]); res.json({}); });
api.get('/posts/:id/comments', async (req, res) => res.json({ comments: await rows(`SELECT c.id,c.body,c.created_at,u.username,${PIC},c.user_id=$1 mine FROM comments c JOIN users u ON u.id=c.user_id WHERE c.post_id=$2 AND ${SEEN('c')} ORDER BY c.id LIMIT 300`, [me(req), req.n]) }));
api.post('/posts/:id/comments', need, async (req, res) => {
  auth.limit('comment:' + req.user.id, 20, 60);
  const c = await one('INSERT INTO comments (post_id,user_id,body) SELECT id,$2,$3 FROM posts WHERE id=$1 RETURNING id,body,created_at', [req.n, req.user.id, str(req.body?.body, 600, 'your comment')]);
  if (!c) fail(404, 'That post is gone.');
  push.reply(c.id);
  res.json({ comment: { ...c, username: req.user.username, avatar: req.user.avatar, mine: true } });
});

/* ---- Reviews ---- */
api.get('/titles/:id/reviews', async (req, res) => res.json({
  reviews: await rows(`SELECT r.id,r.stars,r.body,r.spoiler,r.created_at,u.username,${PIC},r.user_id=$1 mine FROM reviews r JOIN users u ON u.id=r.user_id WHERE r.title_id=$2 AND ${SEEN('r')} ORDER BY r.user_id=$1 DESC, r.id DESC LIMIT 200`, [me(req), req.n]),
  spread: await rows('SELECT stars,count(*)::int n FROM reviews WHERE title_id=$1 AND NOT hidden GROUP BY stars', [req.n])
}));
api.post('/titles/:id/reviews', need, async (req, res) => {
  auth.limit('review:' + req.user.id, 15, 600);
  const stars = req.body?.stars;
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) fail(400, 'Pick from 1 to 5 stars first.');
  const t = await one(`SELECT ${RELEASED} released FROM titles t WHERE id=$1`, [req.n]);
  if (!t) fail(404, "We couldn't find that title.");
  if (!t.released) fail(400, 'Reviews open on release day.');
  await one(`INSERT INTO reviews (title_id,user_id,stars,body,spoiler) VALUES ($1,$2,$3,$4,$5)
    ON CONFLICT (title_id,user_id) DO UPDATE SET stars=EXCLUDED.stars,body=EXCLUDED.body,spoiler=EXCLUDED.spoiler,created_at=now()`, [req.n, req.user.id, stars, str(req.body.body, 3000, 'your review', false), req.body.spoiler === true]);
  res.json({});
});

/* ---- Chat ---- */
api.get('/titles/:id/chat', async (req, res) => {
  const list = await rows(`SELECT m.id,m.body,m.spoiler,m.created_at,u.username,${PIC},m.user_id=$1 mine FROM messages m JOIN users u ON u.id=m.user_id
    WHERE m.title_id=$2 AND m.id>$3 AND ${SEEN('m')} ORDER BY m.id DESC LIMIT 80`, [me(req), req.n, after(req)]);
  res.json({ messages: list.reverse() });
});
api.post('/titles/:id/chat', need, async (req, res) => {
  auth.limit('chat:' + req.user.id, 20, 30);
  const m = await one('INSERT INTO messages (title_id,user_id,body,spoiler) SELECT id,$2,$3,$4 FROM titles WHERE id=$1 RETURNING id', [req.n, req.user.id, str(req.body?.body, 800, 'a message'), req.body.spoiler === true]);
  if (!m) fail(404, "We couldn't find that title.");
  res.json(m);
});

/* ---- Removing, reporting, blocking ---- */
const TABLE = { post: 'posts', comment: 'comments', review: 'reviews', message: 'messages', picture: 'pictures', discussion: 'discussions', reply: 'discussion_replies', party_message: 'party_messages' };
const table = v => Object.hasOwn(TABLE, v) ? TABLE[v] : fail(404, "We couldn't find that.");
const drop = (type, n) => type === 'post' ? dropPost(n) : type === 'picture' ? people.removePicture(n) : one(`DELETE FROM ${table(type)} WHERE id=$1`, [n]);
api.delete('/items/:type/:id', need, async (req, res) => {
  const it = await one(`SELECT user_id FROM ${table(req.params.type)} WHERE id=$1`, [req.n]);
  if (it && it.user_id !== req.user.id && req.user.role !== 'admin') fail(403, 'You can only delete your own things.');
  if (it) await drop(req.params.type, req.n);
  res.json({});
});
api.post('/reports', need, async (req, res) => {
  auth.limit('report:' + req.user.id, 20, 3600);
  const { type } = req.body || {}, t = table(type);
  const n = id(type === 'picture' ? (await one('SELECT id FROM users WHERE lower(username)=lower($1)', [String(req.body.name || '')]))?.id : req.body.id);
  if (!await one(`SELECT 1 FROM ${t} WHERE id=$1`, [n])) fail(404, 'That is already gone.');
  await one('INSERT INTO reports (reporter_id,type,target_id,reason) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING', [req.user.id, type, n, str(req.body.reason, 300, 'the reason', false)]);
  // Three people reporting the same thing hides it until a moderator looks.
  const { n: count } = await one('SELECT count(*)::int n FROM reports WHERE type=$1 AND target_id=$2 AND NOT resolved', [type, n]);
  if (count >= 3) await one(`UPDATE ${t} SET hidden=true WHERE id=$1`, [n]);
  res.json({});
});
api.get('/blocks', need, async (req, res) => res.json({ blocked: (await rows('SELECT u.username FROM blocks b JOIN users u ON u.id=b.blocked_id WHERE b.user_id=$1 ORDER BY 1', [req.user.id])).map(r => r.username) }));
api.put('/blocks/:name', need, async (req, res) => { await one('INSERT INTO blocks SELECT $1,id FROM users WHERE lower(username)=lower($2) AND id<>$1 ON CONFLICT DO NOTHING', [req.user.id, req.params.name]); res.json({}); });
api.delete('/blocks/:name', need, async (req, res) => { await one('DELETE FROM blocks WHERE user_id=$1 AND blocked_id=(SELECT id FROM users WHERE lower(username)=lower($2))', [req.user.id, req.params.name]); res.json({}); });

/* ---- Moderation ---- */
let importing = false;
const importNow = () => {
  if (importing) return;
  importing = true;
  runImport().then(r => r.busy || console.log(`Imported ${r.added} titles from ${r.source}`), e => console.error('Import failed:', e.message)).finally(() => { importing = false; });
};
api.get('/admin', need, admin, async (req, res) => {
  const list = await rows('SELECT type,target_id,count(*)::int n,max(created_at) at,array_remove(array_agg(DISTINCT reason),\'\') reasons FROM reports WHERE NOT resolved GROUP BY 1,2 ORDER BY n DESC, at LIMIT 100');
  for (const r of list) {
    const it = await one(`SELECT x.body,x.hidden,u.username,u.avatar${r.type === 'post' ? ",(SELECT json_agg(json_build_object('id',m.id,'kind',m.kind) ORDER BY m.pos) FROM media m WHERE m.post_id=x.id) media" : ''} FROM ${table(r.type)} x JOIN users u ON u.id=x.user_id WHERE x.id=$1`, [r.target_id]);
    Object.assign(r, it || { gone: true });
  }
  const stats=await one(`SELECT
   (SELECT count(*)::int FROM users WHERE NOT suspended) users,
   (SELECT count(*)::int FROM users WHERE NOT suspended AND created_at>=now()-interval '7 days') new_users_7d,
   (SELECT count(*)::int FROM users WHERE creator_mode AND NOT suspended) creators,
   (SELECT count(*)::int FROM titles) titles,
   (SELECT count(*)::int FROM posts WHERE NOT hidden) posts,
   (SELECT count(*)::int FROM comments WHERE NOT hidden) comments,
   (SELECT count(*)::int FROM reviews WHERE NOT hidden) reviews,
   (SELECT count(*)::int FROM discussions WHERE NOT hidden) discussions,
   (SELECT count(*)::int FROM user_follows) social_follows,
   (SELECT count(*)::int FROM user_title_status) library_entries,
   (SELECT count(*)::int FROM watch_parties WHERE status='live') live_parties,
   (SELECT count(*)::int FROM watch_parties WHERE status='scheduled' AND starts_at>now()) upcoming_parties,
   (SELECT count(*)::int FROM reports WHERE NOT resolved) open_reports,
   (SELECT count(*)::int FROM posts WHERE NOT hidden AND created_at>=now()-interval '7 days') posts_7d,
   (SELECT count(*)::int FROM comments WHERE NOT hidden AND created_at>=now()-interval '7 days') comments_7d,
   (SELECT count(*)::int FROM reviews WHERE NOT hidden AND created_at>=now()-interval '7 days') reviews_7d`);
  const signupTrend=await rows(`SELECT to_char(d.signup_date,'YYYY-MM-DD') AS signup_date,count(u.id)::int AS users
   FROM generate_series(current_date-6,current_date,interval '1 day') AS d(signup_date)
   LEFT JOIN users u ON u.created_at>=d.signup_date AND u.created_at<d.signup_date+interval '1 day'
   GROUP BY d.signup_date ORDER BY d.signup_date`);
  const creatorQueue=await rows(`SELECT r.id,r.reason,r.created_at,u.username,u.country_code FROM creator_verification_requests r JOIN users u ON u.id=r.user_id WHERE r.status='pending' AND NOT u.suspended ORDER BY r.created_at LIMIT 100`);
  const growth=await one(`SELECT
   (SELECT count(*)::int FROM referral_visits) referral_visits,
   (SELECT count(*)::int FROM referral_attributions WHERE referrer_id IS NOT NULL) referred_signups,
   (SELECT count(*)::int FROM referral_attributions WHERE campaign<>'') campaign_signups,
   (SELECT count(*)::int FROM referral_visits WHERE campaign<>'') campaign_visits`);
  const referralLeaders=await rows(`SELECT u.username,count(a.referred_user_id)::int signups
   FROM referral_attributions a JOIN users u ON u.id=a.referrer_id
   GROUP BY u.id,u.username ORDER BY signups DESC,u.username LIMIT 10`);
  const campaignPerformance=await rows(`SELECT campaign,source,sum(visits)::int visits,sum(signups)::int signups FROM (
   SELECT campaign,source,count(*) visits,0::bigint signups FROM referral_visits WHERE campaign<>'' GROUP BY campaign,source
   UNION ALL
   SELECT campaign,source,0::bigint visits,count(*) signups FROM referral_attributions WHERE campaign<>'' GROUP BY campaign,source
  ) c GROUP BY campaign,source ORDER BY signups DESC,visits DESC LIMIT 20`);
  res.json({ reports: list.filter(r => !r.gone), importing, imports: await rows('SELECT source,added,problems,finished_at FROM imports ORDER BY id DESC LIMIT 5'), tmdb: (await one('SELECT source FROM imports ORDER BY id DESC LIMIT 1'))?.source.startsWith('TMDB') || false, stats, signupTrend, growth, referralLeaders, campaignPerformance, creatorQueue });
});
api.post('/admin/import', need, admin, (req, res) => { importNow(); res.json({}); });
api.post('/admin/reports/:type/:id', need, admin, async (req, res) => {
  const { type } = req.params, t = table(type), action = req.body?.action;
  if (!['keep', 'remove', 'suspend'].includes(action)) fail(400, 'Choose keep, remove or suspend.');
  if (action === 'keep') await one(`UPDATE ${t} SET hidden=false WHERE id=$1`, [req.n]);
  if (action === 'suspend') {
    const u = await one(`UPDATE users SET suspended=true WHERE role<>'admin' AND id=(SELECT user_id FROM ${t} WHERE id=$1) RETURNING id`, [req.n]);
    if (!u) fail(400, "Moderators can't be suspended.");
    await one('DELETE FROM sessions WHERE user_id=$1', [u.id]);
  }
  if (action !== 'keep') await drop(type, req.n);
  await one('UPDATE reports SET resolved=true WHERE type=$1 AND target_id=$2', [type, req.n]);
  res.json({});
});
people.routes(app, api, need);
api.use((req, res) => res.status(404).json({ error: "We couldn't find that." }));

app.get('/{*any}', (req, res) => res.sendFile(path.join(__dirname, 'public/index.html'), { maxAge: 0 }));
app.use((e, req, res, next) => {
  const status = e.status || e.statusCode || 500;
  if (status >= 500) console.error(req.method, req.path, e.stack);
  if (res.headersSent) return next(e);
  res.status(status).json({ error: status >= 500 ? 'Something broke on our side. Try again.' : e.type ? "We couldn't read that request." : e.message });
});

const server = app.listen(process.env.PORT || 8080, '0.0.0.0', async () => {
  console.log('Afterscene is up');
  try { if (await isDue()) importNow(); } catch (e) { console.error('Title check failed:', e.message); }
});
process.on('SIGTERM', () => server.close(() => pool.end().then(() => process.exit(0))));
