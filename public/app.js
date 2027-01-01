'use strict';
const $ = s => document.querySelector(s), view = $('#view'), drawer = $('#drawer'), menu = $('#menu'), shade = $('#shade');
let user = null, following = [], nav = 0, stopChat = () => {};

/* ---- Small helpers ---- */
function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const k in props || {}) {
    const v = props[k];
    if (v == null || (v === false && !k.startsWith('aria-'))) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'bg') e.style.backgroundImage = `url("${v}")`;
    else if (k === 'width%') e.style.width = v + '%';
    else if (k === 'tall') e.style.height = v + 'px';
    else if (['value', 'checked', 'disabled', 'muted', 'innerHTML'].includes(k)) e[k] = v;
    else e.setAttribute(k, v === true && !k.startsWith('aria-') ? '' : v);
  }
  e.append(...kids.flat(9).filter(k => k != null && k !== false));
  return e;
}
const ICON = {
  heart: 'M12 20s-7.5-4.6-9-9.2C1.9 7.200 4.200 4.500 7.200 4.500c2 0 3.700 1.100 4.800 2.900 1.100-1.800 2.800-2.900 4.800-2.900 3 0 5.300 2.700 4.200 6.300C19.500 15.400 12 20 12 20z', talk: 'M4 5h16v11H10l-5 4v-4H4z', share: 'M12 15V4m0 0L8 8m4-4 4 4M5 13v7h14v-7',
  dots: 'M5 12h.01M12 12h.01M19 12h.01', plus: 'M12 5v14M5 12h14', check: 'M5 13l4.500 4.500L19 7', x: 'M6 6l12 12M18 6 6 18', search: 'M10.500 17a6.500 6.500 0 1 0 0-13 6.500 6.500 0 0 0 0 13zM15.500 15.500 20 20',
  play: 'M8 5l11 7-11 7z', stack: 'M8 8h12v12H8zM4 16V4h12', left: 'M15 5l-7 7 7 7', right: 'M9 5l7 7-7 7', send: 'M4 12 20 4l-5 16-3.500-6.500z', grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z', rows: 'M5 4h14v9H5zM5 17h14M5 20.500h9',
  moon: 'M20.400 15.400A9 9 0 0 1 8.600 3.600 9 9 0 1 0 20.400 15.400z', sun: 'M12 3v1m0 16v1m9-9h-1M4 12H3m15.400 6.400-.700-.700M6.300 6.300l-.700-.700m12.800 0-.700.700M6.300 17.700l-.700.700M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0z'
};
const icon = n => h('span', { innerHTML: `<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICON[n]}"/></svg>` }).firstChild;
async function api(path, method = 'GET', body) {
  let r;
  try { r = await fetch('/api' + path, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body && JSON.stringify(body) }); }
  catch { throw new Error("Can't reach Afterscene. Check your connection and try again."); }
  if (method === 'GET') pwa.heard(r);
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && user && path !== '/me') { user = null; await pwa.forget(); await refresh(); signIn(); }
  if (!r.ok) throw new Error(j.error || 'Something broke on our side. Try again.');
  return j;
}
const growthAttribution = (() => {
  const params=new URLSearchParams(location.search);
  const current={code:(params.get('ref')||'').toUpperCase(),source:params.get('utm_source')||'',medium:params.get('utm_medium')||'',campaign:params.get('utm_campaign')||''};
  // Counted once: the details leave the address, so a reload isn't another visit.
  const landed=!!(current.code||current.source||current.medium||current.campaign);
  if(landed){for(const k of ['ref','utm_source','utm_medium','utm_campaign'])params.delete(k);history.replaceState(history.state,'',location.pathname+(params.size?'?'+params:''));}
  try{
    if(current.code||current.source||current.medium||current.campaign)sessionStorage.setItem('afterscene-growth',JSON.stringify(current));
    return {...{code:'',source:'',medium:'',campaign:''},...JSON.parse(sessionStorage.getItem('afterscene-growth')||'{}'),landed};
  }catch{return {...current,landed};}
})();
let toastTimer;
const toast = m => { $('#toast').textContent = m; clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('#toast').textContent = ''; }, 3600); };
const tried = fn => async (...a) => { try { await fn(...a); } catch (e) { toast(e.message); } };
const asDate = d => new Date(d + 'T12:00:00');
const nice = d => asDate(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const ago = t => { const s = (Date.now() - new Date(t)) / 1000; return s < 60 ? 'just now' : s < 3600 ? Math.floor(s / 60) + ' min' : s < 86400 ? Math.floor(s / 3600) + ' h' : s < 604800 ? Math.floor(s / 86400) + ' d' : new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); };
const many = (n, one, more = one + 's') => `${n.toLocaleString('en')} ${n === 1 ? one : more}`;
const kindName = k => k === 'tv' ? 'TV show' : 'Movie';
const mp = m => '/media/' + m.id;

function art(t, eager) {
  const drawn = () => { const name = h('div', { class: 'name', 'aria-hidden': 'true' }, h('span', null, t.name)); name.style.color = poster.colour(t.name)[1]; return [h('img', { src: poster.tall(t.name), alt: '' }), name]; };
  const box = h('div', { class: 'art' });
  box.append(...(t.poster ? [h('img', { src: t.poster, alt: '', loading: eager ? null : 'lazy', referrerpolicy: 'no-referrer', onerror: () => box.replaceChildren(...drawn()) })] : drawn()));
  return box;
}
function face(name, pic) {
  const [g, a] = poster.colour(name), e = h('span', { class: 'face', 'aria-hidden': 'true' }, name[0].toUpperCase());
  e.style.background = g; e.style.color = a;
  if (pic) e.append(h('img', { src: '/avatar/' + pic, alt: '', loading: 'lazy', onerror: ev => ev.target.remove() }));
  return e;
}
const starRow = n => h('span', { class: 'stars', role: 'img', 'aria-label': `${n} out of 5 stars` }, '★'.repeat(n), h('i', null, '★'.repeat(5 - n)));
function veil(el, on, label = 'Spoiler. Tap to show') {
  if (!on) return el;
  el.classList.add('veiled');
  for (const k of el.children) k.inert = true;
  const b = h('button', { class: 'veil', type: 'button', onclick: () => { b.remove(); el.classList.remove('veiled'); for (const k of el.children) k.inert = false; } }, h('span', null, label));
  el.append(b);
  return el;
}
const none = (title, text, ...act) => h('div', { class: 'none' }, h('h2', null, title), h('p', null, text), act);
function dialog(title, ...body) {
  const d = h('dialog', { 'aria-label': title, onclose: () => d.remove(), onclick: e => { if (e.target === d) d.close(); } }, h('header', null, h('h2', null, title), h('button', { class: 'icon', 'aria-label': 'Close', onclick: () => d.close() }, icon('x'))), body);
  document.body.append(d); d.showModal();
  return d;
}
const confirmBox = (title, text, label, fn) => { const d = dialog(title, h('p', null, text), h('div', { class: 'act' }, h('button', { class: 'btn bad', onclick: tried(async () => { await fn(); d.close(); }) }, label), h('button', { class: 'btn quiet', onclick: () => d.close() }, 'Cancel'))); };

/* ---- Signing in ---- */
function signIn(join = false, after) {
  document.querySelector('dialog')?.close();
  const err = h('p', { class: 'err', role: 'alert' });
  const form = h('form', { onsubmit: async e => {
    e.preventDefault();
    const f = new FormData(form), b = form.querySelector('.btn');
    b.disabled = true; err.textContent = '';
    try {
      user = (await api(join ? '/signup' : '/login', 'POST', { username: f.get('username'), password: f.get('password'), agree: f.get('agree') === 'on', referral_code: f.get('referral_code') || growthAttribution.code || '', source: growthAttribution.source || '', medium: growthAttribution.medium || '', campaign: growthAttribution.campaign || '' })).user;
      if(join)try{sessionStorage.removeItem('afterscene-growth');}catch{}
      await pwa.forget(); d.close(); mine.sync(); await refresh(); if (after) await after(); else route();
    } catch (x) { err.textContent = x.message; b.disabled = false; }
  } },
  h('label', { class: 'field' }, h('span', null, 'Username'), h('input', { name: 'username', required: true, autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false', maxlength: 20 }), join && h('small', null, 'Everyone sees this. Letters, numbers, dots and underscores.')),
  h('label', { class: 'field' }, h('span', null, 'Password'), h('input', { name: 'password', type: 'password', required: true, minlength: join ? 8 : null, autocomplete: join ? 'new-password' : 'current-password' }), join && h('small', null, "At least 8 characters. There's no email on file, so a lost password can't be reset.")),
  join && h('label', { class: 'field' }, h('span',null,'Invitation code (optional)'), h('input',{name:'referral_code',maxlength:32,autocomplete:'off',value:growthAttribution.code||''})),
  join && h('label', { class: 'tick' }, h('input', { type: 'checkbox', name: 'agree', required: true }), h('span', null, "I'm at least 13, or the minimum age where I live if that's higher, and I'll follow the ", h('a', { href: '/rules', target: '_blank' }, 'house rules'), '.')),
  err, h('button', { class: 'btn wide' }, join ? 'Create account' : 'Sign in'));
  const d = dialog(join ? 'Join Afterscene' : 'Sign in', form, h('p', null, join ? 'Already have an account? ' : 'New here? ', h('button', { class: 'text', onclick: () => signIn(!join, after) }, join ? 'Sign in' : 'Create an account')));
}
const signedIn = after => user ? true : (signIn(true, after), false);

/* ---- Left menu ---- */
const wide = matchMedia('(min-width:1024px)');
function setDrawer(on) {
  document.body.classList.toggle('open', on);
  menu.setAttribute('aria-expanded', on); shade.hidden = !on || wide.matches; drawer.inert = !on;
  if (on && !wide.matches) drawer.querySelector('a,button')?.focus({ preventScroll: true });
}
/* ---- Top bar: slides away with the page as you scroll down, and back as you scroll up ---- */
const bar = $('#bar');
let barY = 0, lastY = scrollY, barFrame = 0, moving = 0, keepY = 0;
const placeBar = () => { bar.style.transform = `translate3d(0,${barY}px,0)`; document.documentElement.style.setProperty('--bar-y', barY + 'px'); bar.classList.toggle('off', scrollY > 4); };
const showBar = () => { barY = 0; lastY = Math.max(0, scrollY); placeBar(); };
// Remembered with the page, so going back lands where you were.
const saveY = () => { clearTimeout(keepY); try { history.replaceState({ ...history.state, y: Math.round(scrollY) }, ''); } catch { /* too many at once */ } };
addEventListener('scroll', () => {
  barFrame ||= requestAnimationFrame(() => {
    barFrame = 0;
    const y = Math.max(0, scrollY);
    barY = y === 0 ? 0 : Math.min(0, Math.max(-bar.offsetHeight, barY - (y - lastY)));
    lastY = y; placeBar();
  });
  clearTimeout(keepY); keepY = setTimeout(() => { if (!moving) saveY(); }, 200);
}, { passive: true });
bar.addEventListener('focusin', showBar);
$('#seek').onclick = () => {
  if (location.pathname !== '/') go('/'); else scrollTo(0, 0);
  showBar(); $('.find input')?.focus({ preventScroll: true });
};
menu.onclick = () => { setDrawer(!document.body.classList.contains('open')); if (user) refresh(); };
shade.onclick = () => setDrawer(false);
addEventListener('keydown', e => { if (e.key === 'Escape' && !wide.matches && document.body.classList.contains('open') && !document.querySelector('dialog')) { setDrawer(false); menu.focus(); } });
wide.onchange = () => setDrawer(wide.matches);
function drawDrawer() {
  const here = p => location.pathname === p || location.pathname.startsWith(p + '/') ? 'page' : null;
  const items = [];
  if (!user) {
    items.push(h('p', { class: 'hint' }, 'The movies and shows you follow line up here. Tap one to open its community.'));
    items.push(h('div', { class: 'act' },
      h('button', { class: 'btn', onclick: () => signIn(true) }, 'Join'),
      h('button', { class: 'btn quiet', onclick: () => signIn() }, 'Sign in')
    ));
  } else {
    items.push(h('a', { class: 'row', href: '/library', 'aria-current': here('/library') }, h('b', null, 'My library')));
    if (!following.length) {
      items.push(h('p', { class: 'hint' }, 'Nothing yet. Tap + on any poster and it shows up here.'));
    } else {
      items.push(h('a', { class: 'row', href: '/following', 'aria-current': here('/following') }, h('b', null, 'Your feed')));
      const links = following.map(t => h('li', null,
        h('a', { class: 'row', href: '/t/' + t.id, 'aria-current': here('/t/' + t.id) },
          art(t),
          h('span', null, h('b', null, t.name), h('small', null, kindName(t.kind))),
          t.unseen > 0 && h('span', { class: 'n', 'aria-label': many(t.unseen, 'new post') }, t.unseen > 99 ? '99+' : t.unseen)
        )
      ));
      items.push(h('ul', null, links));
    }
  }
  const footer = h('div', { class: 'foot' },
    h('a', { class: 'row', href: '/communities', 'aria-current': here('/communities') }, 'Communities'),
    h('a', { class: 'row', href: '/parties', 'aria-current': here('/parties') }, 'Watch parties'),
    h('a', { class: 'row', href: '/creators', 'aria-current': here('/creators') }, 'Creators'),
    user && user.creator_mode && h('a',{class:'row',href:'/creator','aria-current':here('/creator')},'Creator studio'),
    user && h('a', { class: 'row', href: '/invite', 'aria-current': here('/invite') }, 'Invite friends'),
    h('a', { class: 'row', href: '/', 'aria-current': location.pathname === '/' ? 'page' : null }, 'Find movies and shows'),
    user?.admin && h('a', { class: 'row', href: '/moderation', 'aria-current': here('/moderation') }, 'Moderation'),
    user && h('a', { class: 'row', href: '/account', 'aria-current': here('/account') }, 'Your account'),
    h('a', { class: 'row', href: '/rules', 'aria-current': here('/rules') }, 'House rules and credits'),
    mine.row(), pwa.row()
  );
  const mode = h('button', { class: 'icon', 'aria-pressed': theme.dark(), 'aria-label': 'Dark mode', onclick: () => { theme.flip(); mode.setAttribute('aria-pressed', theme.dark()); mode.replaceChildren(icon(theme.dark() ? 'sun' : 'moon')); } }, icon(theme.dark() ? 'sun' : 'moon'));
  drawer.replaceChildren(h('div', { class: 'top' }, h('h2', null, "You're following"), mode), h('div', { class: 'list' }, items), footer);
  $('#who').replaceChildren(user
    ? h('a', { href: '/account', 'aria-label': 'Your account, ' + user.username }, face(user.username, user.avatar))
    : h('button', { onclick: () => signIn() }, 'Sign in')
  );
}
async function refresh() { if (user) following = (await api('/following').catch(() => ({ titles: following }))).titles; else following = []; pwa.badge(following); drawDrawer(); }
async function follow(t, on) {
  await api(`/titles/${t.id}/follow`, on ? 'PUT' : 'DELETE');
  t.following = on; t.followers += on ? 1 : -1;
  await refresh(); toast(on ? `Following ${t.name}` : `Unfollowed ${t.name}`);
}

/* ---- Discover ---- */
const pickState = { list: 'popular', kind: '' };
function card(t) {
  const b = h('button', { class: 'add', onclick: tried(async () => { if (!signedIn(async () => { await follow(t, true); route(); })) return; b.disabled = true; try { await follow(t, !t.following); paint(); } finally { b.disabled = false; } }) });
  const paint = () => { b.setAttribute('aria-pressed', !!t.following); b.setAttribute('aria-label', (t.following ? 'Unfollow ' : 'Follow ') + t.name); b.replaceChildren(h('span', null, icon(t.following ? 'check' : 'plus'))); };
  paint();
  return h('li', { class: 'card' }, h('a', { href: '/t/' + t.id }, art(t), h('b', null, t.name), h('small', null, kindName(t.kind) + (t.release_note ? ', ' + t.release_note.toLowerCase() : '')), (t.release_date || t.year) && h('small', null, t.release_date ? nice(t.release_date) : t.year)), b);
}
async function discover() {
  document.title = 'Afterscene';
  const want = new URLSearchParams(location.search).get('list');
  if (['popular', 'new', 'soon'].includes(want)) { pickState.list = want; history.replaceState(null, '', '/'); }
  const my = nav, out = h('div', { 'aria-live': 'polite' });
  const press = (key, opts, cls) => h('div', { class: cls, role: 'group', 'aria-label': key === 'list' ? 'List' : 'Kind' }, opts.map(([v, label]) => h('button', { 'aria-pressed': pickState[key] === v, onclick: e => { pickState[key] = v; for (const s of e.target.parentNode.children) s.setAttribute('aria-pressed', s === e.target); q.value = ''; load(); } }, label)));
  const q = h('input', { type: 'search', placeholder: 'Search any movie or show', 'aria-label': 'Search any movie or show', enterkeyhint: 'search', maxlength: 80, oninput: () => { clearTimeout(timer); timer = setTimeout(load, 450); } });
  let timer, turn = 0;
  const pickers = h('div', null, press('list', [['popular', 'Popular'], ['new', 'Just out'], ['soon', 'Coming soon']], 'tabs'), press('kind', [['', 'All'], ['movie', 'Movies'], ['tv', 'TV shows']], 'chips'));
  const fan = h('div', { class: 'fan' });
  // Posters from further down the list, so they don't repeat the first row. They change each day.
  const deal = titles => {
    if (fan.firstChild) return;
    const posters = titles.filter(t => t.poster), pool = posters.length > 13 ? posters.slice(8) : posters, n = Math.min(5, pool.length), from = Math.floor(Date.now() / 864e5) * 5;
    if (n >= 3) fan.replaceChildren(...Array.from({ length: n }, (_, i) => pool[(from + i) % pool.length]).map(t => h('a', { href: '/t/' + t.id, 'aria-label': t.name }, art(t, true))));
  };
  view.replaceChildren(h('div', { class: 'wrap' }, h('section', { class: 'intro' }, h('h1', null, 'Find your people for every movie and show'), fan, h('p', { class: 'lead' }, 'Follow what you watch. Each title has its own space for pictures, clips, reviews and live chat.'),
    !user && h('div', { class: 'act' }, h('button', { class: 'btn', onclick: () => signIn(true) }, 'Join Afterscene'))), pwa.card(),
    h('form', { class: 'find', role: 'search', onsubmit: e => { e.preventDefault(); clearTimeout(timer); load(); q.blur(); } }, icon('search'), q), pickers, out));
  async function load() {
    const mine = ++turn, term = q.value.trim();
    pickers.hidden = !!term; out.setAttribute('aria-busy', 'true');
    try {
      const r = await api(term ? '/search?q=' + encodeURIComponent(term) : `/discover?list=${pickState.list}&kind=${pickState.kind}`);
      if (mine !== turn || my !== nav) return;
      const titles = Array.isArray(r?.titles) ? r.titles.filter(t => t && Number.isInteger(Number(t.id)) && typeof t.name === 'string' && t.name.trim()) : [];
      if (!term) deal(titles);
      const cards = titles.map(t => { try { return card(t); } catch (error) { console.warn('Skipping a title card:', error); return null; } }).filter(Boolean);
      out.replaceChildren(cards.length ? h('ul', { class: 'grid' }, cards) : term ? none(`Nothing called “${term}”`, 'Check the spelling, or try the original title.') : none('The list is being refreshed', 'We could not display this set of titles yet. Try again in a moment.', h('button', { class: 'btn', onclick: load }, 'Refresh list')));
      if (r.source?.source && r.source?.finished_at) {
        const updated = ago(r.source.finished_at);
        out.append(h('p', { class: 'lead' }, `List from ${r.source.source}, updated ${updated}${/just|\d{4}/.test(updated) ? '' : ' ago'}.`));
      }
    } catch (e) { if (mine === turn && my === nav) out.replaceChildren(none("The list didn't load", e.message, h('button', { class: 'btn', onclick: load }, 'Try again'))); }
    out.removeAttribute('aria-busy');
  }
  await load();
}

/* ---- One title's community ---- */
async function community(id, tab) {
  const my = nav, { title: t } = await api('/titles/' + id);
  if (my !== nav) return;
  document.title = `${t.name} on Afterscene`;
  const fb = h('button', { class: 'btn', onclick: tried(async () => { if (!signedIn(async () => { await follow(t, true); route(); })) return; await follow(t, !t.following); paint(); }) }), facts = h('p', { class: 'facts' });
  const paint = () => { fb.textContent = t.following ? 'Following' : 'Follow'; fb.className = 'btn' + (t.following ? ' quiet' : ''); fb.setAttribute('aria-pressed', !!t.following); facts.textContent = many(t.followers, 'follower') + (t.stars ? `, rated ${t.stars} out of 5` : ''); };
  paint();
  const about = h('p', { class: 'clamp', onclick: () => about.classList.toggle('clamp') }, t.overview);
  const library = h('div', { class: 'act' });
  const labels = { want: 'Want to watch', watching: 'Currently watching', watched: 'Watched', dropped: 'Dropped' };
  const libraryPaint = () => {
    const openLibrary = () => {
      if (!signedIn(() => route())) return;
      const choices = Object.entries(labels).map(([value, name]) =>
        h('button', { class: 'btn quiet', onclick: tried(async () => {
          await api(`/titles/${t.id}/status`, 'PUT', { status: value });
          t.library_status = value;
          d.close();
          libraryPaint();
          toast(name);
        }) }, name)
      );
      if (t.library_status) choices.push(h('button', { class: 'btn bad', onclick: tried(async () => {
        await api(`/titles/${t.id}/status`, 'DELETE');
        t.library_status = null;
        d.close();
        libraryPaint();
        toast('Removed from your library');
      }) }, 'Remove from library'));
      const d = dialog('Your library', h('div', { class: 'options' }, choices));
    };
    library.replaceChildren(
      h('span', { class: 'facts' }, t.library_status ? 'In your library: ' + labels[t.library_status] : 'Your library'),
      h('button', { class: 'btn quiet', onclick: openLibrary }, t.library_status ? 'Change status' : 'Add to library')
    );
  };
  libraryPaint();
  const partyLink = h('a', { class: 'btn quiet', href: '/parties/new/' + t.id }, 'Host a watch party');
  const body = h('div');
  const link = (p, label) => h('a', { href: `/t/${t.id}${p}`, 'aria-current': tab === p ? 'page' : null, 'data-keep': 1 }, label);
  view.replaceChildren(h('div', { class: 'hero' + (t.backdrop ? ' photo' : ''), bg: t.backdrop || poster.wide(t.name) }),
    h('div', { class: 'about' }, art(t, true), h('div', null, h('h1', null, t.name), h('p', { class: 'facts' }, [kindName(t.kind), t.release_note, t.release_date && (t.release_date > new Date().toISOString().slice(0, 10) ? 'out ' : '') + nice(t.release_date), !t.release_date && t.year].filter(Boolean).join(', '))),
      h('div', { class: 'more' }, about, h('div', { class: 'act' }, fb, facts, partyLink), library)),
    h('div', { class: 'stick' }, h('nav', { class: 'tabs', 'aria-label': t.name }, link('', 'Posts'), link('/reviews', t.reviews ? `Reviews (${t.reviews})` : 'Reviews'), link('/chat', 'Live chat'))), body);
  if (t.following) refresh();
  await (tab === '/reviews' ? reviews : tab === '/chat' ? chat : wall)(t, body);
}

/* ---- Posts ---- */
let asGrid = false; try { asGrid = localStorage.getItem('as_grid') === '1'; } catch { /* private window */ }
async function wall(t, body) {
  const out = h('div'), share = () => { if (signedIn(() => { route(); })) compose(t); };
  const sw = h('button', { class: 'icon', onclick: () => { asGrid = !asGrid; try { localStorage.setItem('as_grid', asGrid ? '1' : '0'); } catch { /* private window */ } show(); } });
  body.append(h('div', { class: 'tools' }, h('button', { class: 'btn', onclick: share }, icon('plus'), 'Share a picture or video'), sw), out);
  const show = async () => {
    sw.replaceChildren(icon(asGrid ? 'rows' : 'grid')); sw.setAttribute('aria-label', asGrid ? 'Show as a feed' : 'Show as a grid');
    await pages(out, b => `/titles/${t.id}/posts${b}`, asGrid, () => none('Be the first to post', `Share a favourite scene, your cinema ticket, fan art or a reaction to ${t.name}.`));
  };
  await show();
}
async function pages(out, url, grid, empty, first) {
  const my = nav, list = h('div', { class: grid ? 'tiles' : 'feed' }), more = h('div', { class: 'none' });
  out.replaceChildren(list, more);
  const load = async before => {
    const { posts } = !before && first ? { posts: first } : await api(url(before ? '?before=' + before : ''));
    if (my !== nav) return;
    if (!posts.length && !before) { out.replaceChildren(empty()); return; }
    list.append(...posts.filter(p => p.media?.length).map(grid ? tile : post));
    more.replaceChildren(...(posts.length === 18 ? [h('button', { class: 'btn quiet', onclick: tried(() => load(posts.at(-1).id)) }, 'Show older posts')] : []));
  };
  await load();
}
const still = m => m.kind === 'video' ? h('video', { src: mp(m) + '#t=0.1', preload: 'metadata', muted: true, playsinline: true, tabindex: -1 }) : h('img', { src: mp(m), alt: '', loading: 'lazy' });
const tile = p => h('a', { href: '/p/' + p.id, class: p.spoiler ? 'sp' : null, 'aria-label': `Post by ${p.username}${p.spoiler ? ', has spoilers' : p.body ? ': ' + p.body.slice(0, 80) : ''}` }, still(p.media[0]), p.media.length > 1 ? icon('stack') : p.media[0].kind === 'video' && icon('play'));
function reel(p) {
  const n = p.media.length, count = h('span', { class: 'count' }, '1/' + n);
  const s = h('div', { class: 'slides', onscroll: () => { count.textContent = Math.round(s.scrollLeft / s.clientWidth) + 1 + '/' + n; } }, p.media.map((m, i) => m.kind === 'video' ? clips.clip(m, p.username) : clips.photo(m, n > 1 ? `Picture ${i + 1} of ${n} from ${p.username}` : `Picture from ${p.username}`)));
  if (n > 1) clips.glide(s);
  const go = d => () => s.scrollBy({ left: d * s.clientWidth, behavior: 'smooth' });
  return veil(h('div', { class: 'reel' }, s, n > 1 && [count, h('button', { class: 'icon step l', 'aria-label': 'Previous', onclick: go(-1) }, icon('left')), h('button', { class: 'icon step r', 'aria-label': 'Next', onclick: go(1) }, icon('right'))]), p.spoiler);
}
function post(p) {
  const likeN = h('span'), talkN = h('span', null, p.comments || ''), like = h('button', null, icon('heart'), likeN), talk = h('div', { class: 'talk', hidden: true });
  const paint = () => { like.className = p.liked ? 'liked' : ''; like.setAttribute('aria-pressed', p.liked); like.setAttribute('aria-label', `Like, ${many(p.likes, 'like')}`); likeN.textContent = p.likes || ''; };
  paint();
  like.onclick = tried(async () => { if (!signedIn()) return; const on = !p.liked; const flip = () => { p.liked = !p.liked; p.likes += p.liked ? 1 : -1; paint(); }; flip(); try { await api(`/posts/${p.id}/like`, on ? 'PUT' : 'DELETE'); } catch (e) { flip(); throw e; } });
  const el = h('article', { class: 'post' },
    h('div', { class: 'by' }, face(p.username, p.avatar), h('div', null, h('a', { href: '/u/' + encodeURIComponent(p.username) }, h('b', null, p.username)), h('br'), h('a', { href: '/t/' + p.title_id }, p.title), h('small', null, ', ' + ago(p.created_at))), dots('post', p, () => { el.remove(); if (location.pathname === '/p/' + p.id) go('/t/' + p.title_id); })),
    p.hidden && h('p', { class: 'cap err' }, 'Hidden while a moderator checks a report. Only you can see it.'),
    p.featured && h('span', { class: 'creator-tag' }, 'Featured by creator'),
    reel(p),
    h('div', { class: 'does' }, like, h('button', { 'aria-label': `Comments, ${p.comments}`, onclick: tried(async () => { talk.hidden = !talk.hidden; if (!talk.hidden) await comments(p, talk, talkN); }) }, icon('talk'), talkN),
      h('button', { 'aria-label': 'Share this post', onclick: async () => { const url = location.origin + '/p/' + p.id; try { if (navigator.share) await navigator.share({ url, title: p.title }); else { await navigator.clipboard.writeText(url); toast('Link copied'); } } catch { /* closed the share sheet */ } } }, icon('share'))),
    p.body && veil(h('div', null, h('p', { class: 'cap' }, h('b', null, p.username), ' ', p.body)), p.spoiler, 'Show caption'), talk);
  return el;
}
async function comments(p, box, count) {
  const list = h('ul');
  const line = c => { const li = h('li', null, face(c.username, c.avatar), h('p', null, h('a', { href: '/u/' + encodeURIComponent(c.username) }, h('b', null, c.username)), ' ', c.body), dots('comment', c, () => { li.remove(); count.textContent = --p.comments || ''; })); return li; };
  const { comments: all } = await api(`/posts/${p.id}/comments`);
  box.replaceChildren(list, sayBox('Add a comment', 600, async text => { const { comment } = await api(`/posts/${p.id}/comments`, 'POST', { body: text }); list.append(line(comment)); count.textContent = ++p.comments; }));
  list.append(...all.map(line));
}
function sayBox(label, max, send, extra) {
  const ta = h('textarea', { rows: 1, maxlength: max, placeholder: label, 'aria-label': label, oninput: () => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight + 3, 140) + 'px'; }, onkeydown: e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && matchMedia('(hover:hover)').matches) { e.preventDefault(); f.requestSubmit(); } } });
  const b = h('button', { class: 'btn', 'aria-label': 'Send' }, icon('send'));
  const f = h('form', { onsubmit: tried(async e => { e.preventDefault(); if (!ta.value.trim() || b.disabled || !signedIn(() => f.requestSubmit())) return; b.disabled = true; try { await send(ta.value.trim()); ta.value = ''; ta.style.height = ''; ta.focus(); } finally { b.disabled = false; } }) }, extra, h('div', { class: 'say' }, ta, b));
  return f;
}

/* Pictures are resized here, which also drops the location a phone stores inside them. */
async function shrink(file) {
  if (!file.type.startsWith('image/') || file.type === 'image/gif') return file;
  try {
    const bmp = await createImageBitmap(file), k = Math.min(1, 1800 / Math.max(bmp.width, bmp.height)), c = h('canvas', { width: Math.round(bmp.width * k), height: Math.round(bmp.height * k) }), x = c.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(bmp, 0, 0, c.width, c.height);
    return await new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(), 'image/jpeg', .86));
  } catch { throw new Error(`This phone can't open ${file.name}. Save it as a JPG and try again.`); }
}
const upload = (blob, onpart) => new Promise((ok, no) => {
  const x = new XMLHttpRequest(); x.open('POST', '/api/uploads'); x.setRequestHeader('content-type', 'application/octet-stream');
  x.upload.onprogress = e => onpart(e.loaded / e.total);
  x.onload = () => { let j = {}; try { j = JSON.parse(x.response); } catch { /* not ours */ } x.status === 200 ? ok(j.id) : no(new Error(j.error || (x.status === 413 ? 'That file is too large.' : "The upload didn't finish. Try again."))); };
  x.onerror = () => no(new Error("The upload didn't finish. Check your connection and try again.")); x.send(blob);
});
function compose(t) {
  let files = [];
  const err = h('p', { class: 'err', role: 'alert' }), picks = h('ul', { class: 'picks' }), bar = h('progress', { max: 1, hidden: true, 'aria-label': 'Uploading' }), btn = h('button', { class: 'btn wide' }, 'Share');
  const paint = () => picks.replaceChildren(...files.map(f => h('li', null, f.file.type.startsWith('video/') ? h('video', { src: f.url, muted: true, playsinline: true }) : h('img', { src: f.url, alt: f.file.name }), h('button', { type: 'button', 'aria-label': 'Remove ' + f.file.name, onclick: () => { URL.revokeObjectURL(f.url); files = files.filter(x => x !== f); paint(); } }, '✕'))));
  const input = h('input', { type: 'file', accept: 'image/*,video/mp4,video/quicktime,video/webm', multiple: true, onchange: () => {
    err.textContent = '';
    for (const file of input.files) {
      if (files.length >= 6) { err.textContent = 'Up to 6 pictures or videos in one post.'; break; }
      if (file.type.startsWith('video/') && file.size > 60 * 1048576) { err.textContent = `${file.name} is over 60 MB. Trim it and try again.`; continue; }
      files.push({ file, url: URL.createObjectURL(file) });
    }
    input.value = ''; paint();
  } });
  const form = h('form', { onsubmit: async e => {
    e.preventDefault(); err.textContent = '';
    if (!files.length) { err.textContent = 'Add a picture or video first.'; return; }
    const f = new FormData(form); btn.disabled = true; btn.textContent = 'Sharing…'; bar.hidden = false; bar.value = 0;
    try {
      for (const x of files) x.size ??= await clips.measure(x.file);
      for (const [i, x] of files.entries()) x.id ??= await upload(await shrink(x.file), p => { bar.value = (i + p) / files.length; });
      await api(`/titles/${t.id}/posts`, 'POST', { media: files.map(x => x.id), sizes: files.map(x => x.size), body: f.get('body'), spoiler: f.get('spoiler') === 'on' });
      d.close(); toast('Shared'); route();
    } catch (x) { err.textContent = x.message; btn.disabled = false; btn.textContent = 'Share'; bar.hidden = true; }
  } },
  h('label', { class: 'drop' }, input, icon('plus'), h('b', null, 'Choose pictures or videos'), h('span', null, 'Up to 6. Videos up to 60 MB each.')), picks,
  h('label', { class: 'field' }, h('span', null, 'Caption'), h('textarea', { name: 'body', rows: 3, maxlength: 1500 })),
  h('label', { class: 'tick' }, h('input', { type: 'checkbox', name: 'spoiler' }), h('span', null, 'This has spoilers. Blur it until people tap.')), err, bar, btn);
  const d = dialog('Share with ' + t.name, form);
  d.addEventListener('close', () => files.forEach(f => URL.revokeObjectURL(f.url)));
}

/* ---- Reviews ---- */
async function reviews(t, body) {
  const my = nav, r = await api(`/titles/${t.id}/reviews`);
  if (my !== nav) return;
  const mine = r.reviews.find(x => x.mine), total = r.spread.reduce((a, s) => a + s.n, 0);
  const out = h('div', { class: 'narrow' });
  body.append(out);
  if (total) out.append(h('div', { class: 'score' }, h('div', null, h('strong', null, t.stars), starRow(Math.round(t.stars)), h('div', { class: 'facts' }, many(total, 'review'))), h('ul', { class: 'bars' }, [5, 4, 3, 2, 1].map(s => { const n = r.spread.find(x => x.stars === s)?.n || 0; return h('li', { 'aria-label': `${s} stars: ${n}` }, s, h('span', null, h('em', { 'width%': n / total * 100 })), n); }))));
  const write = h('button', { class: 'btn', onclick: () => { if (signedIn(() => { route(); })) rate(t, mine); } }, mine ? 'Edit your review' : 'Write a review');
  if (!t.released) { out.append(none('Reviews open on release day', `${t.name} comes out ${t.release_date ? nice(t.release_date) : 'in ' + t.year}. Until then, talk about it in the live chat.`, h('a', { class: 'btn', href: `/t/${t.id}/chat` }, 'Open live chat'))); return; }
  if (!r.reviews.length) { out.append(none('No reviews yet', `Seen ${t.name}? Give it a score and say why.`, write)); return; }
  out.append(h('div', { class: 'act' }, write), h('br'), h('ul', null, r.reviews.map(x => { const li = h('li', { class: 'review' }, h('div', { class: 'by' }, face(x.username, x.avatar), h('div', null, h('a', { href: '/u/' + encodeURIComponent(x.username) }, h('b', null, x.username)), h('small', null, ', ' + ago(x.created_at)), h('br'), starRow(x.stars)), dots('review', x, () => route())), x.body && veil(h('div', null, h('p', null, x.body)), x.spoiler)); return li; })));
}
function rate(t, old) {
  const err = h('p', { class: 'err', role: 'alert' });
  const form = h('form', { onsubmit: async e => { e.preventDefault(); const f = new FormData(form), b = form.querySelector('.btn'); b.disabled = true; try { await api(`/titles/${t.id}/reviews`, 'POST', { stars: +f.get('stars'), body: f.get('body'), spoiler: f.get('spoiler') === 'on' }); d.close(); toast('Review posted'); route(); } catch (x) { err.textContent = x.message; b.disabled = false; } } },
    h('fieldset', { class: 'rate', 'aria-label': 'Your score' }, [5, 4, 3, 2, 1].map(n => [h('input', { type: 'radio', name: 'stars', id: 's' + n, value: n, checked: old?.stars === n }), h('label', { for: 's' + n, 'aria-label': many(n, 'star') }, '★')])),
    h('label', { class: 'field' }, h('span', null, 'What did you think?'), h('textarea', { name: 'body', rows: 5, maxlength: 3000, value: old?.body || '' })),
    h('label', { class: 'tick' }, h('input', { type: 'checkbox', name: 'spoiler', checked: !!old?.spoiler }), h('span', null, 'This has spoilers. Blur it until people tap.')), err, h('button', { class: 'btn wide' }, 'Post review'));
  const d = dialog('Review ' + t.name, form);
}

/* ---- Live chat ---- */
async function chat(t, body) {
  const my = nav, log = h('div', { class: 'log', role: 'log', 'aria-label': 'Messages' }), spoil = h('input', { type: 'checkbox' });
  let last = 0, prev = null, busy = false, timer = 0;
  const add = list => {
    const atEnd = innerHeight + scrollY > document.documentElement.scrollHeight - 160;
    if (list.length && !last) log.replaceChildren();
    for (const m of list) {
      if (m.id <= last) continue;
      last = m.id;
      const at = new Date(m.created_at), gap = !prev || at - prev.at > 18e5, first = gap || prev.who !== m.username;
      if (gap) log.append(h('div', { class: 'when' }, at.toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' })));
      const bub = h('div', { class: 'bub' }, h('div', null, first && !m.mine && h('small', null, h('a', { href: '/u/' + encodeURIComponent(m.username) }, m.username)), m.body)), el = h('div', { class: 'msg' + (m.mine ? ' mine' : '') + (first ? ' first' : '') }, !m.mine && (first ? face(m.username, m.avatar) : h('span', { class: 'gap' })), veil(bub, m.spoiler, 'Spoiler'), dots('message', m, () => el.remove()));
      log.append(el); prev = { who: m.username, at };
    }
    if (list.length && atEnd) scrollTo(0, document.documentElement.scrollHeight);
  };
  const poll = async () => { if (busy) return; busy = true; try { const r = await api(`/titles/${t.id}/chat?after=${last}`); if (my === nav) add(r.messages); } finally { busy = false; } };
  log.append(none('Start the conversation', `Nobody has said anything about ${t.name} yet.`));
  view.classList.add('chatting');
  stopChat = () => { clearInterval(timer); view.classList.remove('chatting'); stopChat = () => {}; };
  body.append(h('div', { class: 'chat' }, log, h('div', { class: 'dock' }, sayBox('Message everyone here', 800, async text => { await api(`/titles/${t.id}/chat`, 'POST', { body: text, spoiler: spoil.checked }); spoil.checked = false; await poll(); scrollTo(0, document.documentElement.scrollHeight); }, h('label', { class: 'tick' }, spoil, h('span', null, 'Hide as a spoiler'))))));
  await poll();
  if (my !== nav) return;
  if (last) scrollTo(0, document.documentElement.scrollHeight);
  timer = setInterval(() => { if (!document.hidden) poll().catch(() => {}); }, 3000);
}

/* ---- Item menu: delete, report, block ---- */
const named = type => ({ picture: 'profile picture', party_message: 'message' })[type] || type;
function dots(type, it, gone) {
  return h('button', { class: 'icon', 'aria-label': 'Options for ' + it.username + "'s " + named(type), onclick: () => {
    const remove = () => confirmBox(`Delete this ${named(type)}?`, "It can't be brought back.", 'Delete', async () => { await api(`/items/${type}/${it.id}`, 'DELETE'); gone(); toast('Deleted'); });
    if (it.mine) return remove();
    if (!signedIn()) return;
    const d = dialog(`${it.username}'s ${named(type)}`, h('div', { class: 'options' },
      h('button', { class: 'btn quiet', onclick: () => { d.close(); report(type, it); } }, 'Report to moderators'),
      it.avatar && h('button', { class: 'btn quiet', onclick: () => { d.close(); report('picture', it); } }, 'Report profile picture'),
      h('button', { class: 'btn quiet', onclick: () => { d.close(); confirmBox(`Block ${it.username}?`, "You won't see anything they post. They aren't told.", 'Block', async () => { await api('/blocks/' + it.username, 'PUT'); toast(`Blocked ${it.username}`); route(); }); } }, 'Block ' + it.username),
      user.admin && h('button', { class: 'btn bad', onclick: () => { d.close(); remove(); } }, 'Delete as moderator')));
  } }, icon('dots'));
}
function report(type, it) {
  const send = reason => tried(async () => { await api('/reports', 'POST', { type, id: it.id, name: it.username, reason }); d.close(); toast('Reported. A moderator will look at it.'); });
  const d = dialog(`What's wrong with this ${named(type)}?`, h('div', { class: 'options' }, ['Abuse or hate', 'Nudity or sexual content', 'Violence or harm', 'Spoiler with no warning', 'Copied without permission', 'Spam or a scam'].map(r => h('button', { class: 'btn quiet', onclick: send(r) }, r))));
}

/* ---- Communities and discussions ---- */
async function communitiesPage(){
 document.title='Communities on Afterscene';const my=nav;view.replaceChildren(h('div',{class:'wrap'},h('h1',null,'Communities'),h('p',{class:'lead'},'Find your people. Join conversations around the films, shows and stories you love.'),h('div',{id:'community-list'})));
 const out=view.querySelector('#community-list');
 try{const {communities}=await api('/communities');if(my!==nav)return;out.replaceChildren(h('ul',{class:'community-grid'},communities.map(c=>h('li',{class:'community-card'},h('a',{href:'/c/'+c.slug},h('h2',null,c.name),h('p',null,c.description),h('small',null,many(c.members,'member'))),h('button',{class:'btn '+(c.joined?'quiet':''),onclick:tried(async()=>{if(!signedIn(()=>route()))return;await api('/communities/'+c.slug+'/join',c.joined?'DELETE':'PUT');c.joined=!c.joined;c.members+=c.joined?1:-1;route();})},c.joined?'Joined':'Join')))));}
 catch(e){if(my===nav)out.replaceChildren(none('Communities did not load',e.message));}
}
async function communityPage(slug){
 const my=nav,{community:c,discussions}=await api('/communities/'+slug);if(my!==nav)return;document.title=c.name+' on Afterscene';
 const facts=h('p',{class:'facts'},many(c.members,'member'));
 const join=h('button',{class:'btn '+(c.joined?'quiet':''),onclick:tried(async()=>{if(!signedIn(()=>route()))return;await api('/communities/'+slug+'/join',c.joined?'DELETE':'PUT');c.joined=!c.joined;c.members+=c.joined?1:-1;join.textContent=c.joined?'Joined':'Join community';join.classList.toggle('quiet',c.joined);facts.textContent=many(c.members,'member');})},c.joined?'Joined':'Join community');
 const title=h('input',{name:'title',maxlength:120,placeholder:'Give your discussion a title',required:true}),body=h('textarea',{name:'body',rows:4,maxlength:4000,placeholder:'What would you like to talk about?'}),spoiler=h('input',{type:'checkbox'});
 const form=h('form',{class:'discussion-form',onsubmit:async e=>{e.preventDefault();if(!signedIn(()=>form.requestSubmit()))return;const button=form.querySelector('button[type=submit]');button.disabled=true;try{const result=await api('/communities/'+slug+'/discussions','POST',{title:title.value,body:body.value,spoiler:spoiler.checked});await go('/c/'+slug+'/d/'+result.id);}catch(error){toast(error.message);button.disabled=false;}}},h('h2',null,'Start a discussion'),title,body,h('label',{class:'tick'},spoiler,h('span',null,'Contains spoilers')),h('button',{class:'btn',type:'submit'},'Post discussion'));
 const list=h('div',{class:'discussion-list'});list.replaceChildren(...(discussions.length?discussions.map(d=>discussionCard(d,slug)):[none('No discussions yet','Start the first conversation in this community.')]));
 view.replaceChildren(h('div',{class:'wrap'},h('a',{class:'text',href:'/communities'},'← All communities'),h('h1',null,c.name),h('p',{class:'lead'},c.description),h('div',{class:'act'},join,facts),form,h('h2',null,'Latest discussions'),list));
}
function discussionCard(d,slug){return h('article',{class:'discussion-card'},h('a',{href:'/c/'+slug+'/d/'+d.id},h('h2',null,d.title),d.body&&h('p',null,d.spoiler?'Spoiler-protected discussion':d.body),h('small',null,'Started by '+d.username+' · '+ago(d.created_at)+' · '+many(d.replies,'reply','replies'))),dots('discussion',d,()=>route()));}
async function discussionPage(slug,did){
 const my=nav,{community:c,discussion:d,replies}=await api('/communities/'+slug+'/discussions/'+did);if(my!==nav)return;document.title=d.title+' · '+c.name;
 const replyList=h('div',{class:'reply-list'});
 const render=()=>replyList.replaceChildren(...(replies.length?replies.map(r=>h('article',{class:'reply-card'},h('div',{class:'byline'},h('a',{href:'/u/'+encodeURIComponent(r.username)},r.username),h('small',null,' · '+ago(r.created_at))),veil(h('p',null,r.body),r.spoiler),dots('reply',r,()=>route()))):[none('No replies yet','Be the first to add something useful to this discussion.')]));
 render();
 const textBox=h('textarea',{rows:3,maxlength:1200,placeholder:'Write a thoughtful reply…'}),spoiler=h('input',{type:'checkbox'});
 const form=h('form',{class:'discussion-form',onsubmit:async e=>{e.preventDefault();if(!signedIn(()=>form.requestSubmit()))return;const button=form.querySelector('button[type=submit]');button.disabled=true;try{const {reply}=await api('/communities/'+slug+'/discussions/'+did+'/replies','POST',{body:textBox.value,spoiler:spoiler.checked});replies.push(reply);textBox.value='';spoiler.checked=false;render();}catch(error){toast(error.message);}button.disabled=false;}},h('h2',null,'Add your reply'),textBox,h('label',{class:'tick'},spoiler,h('span',null,'Contains spoilers')),h('button',{class:'btn',type:'submit'},'Reply'));
 view.replaceChildren(h('div',{class:'wrap'},h('a',{class:'text',href:'/c/'+slug},'← '+c.name),h('h1',null,d.title),h('p',{class:'facts'},'Started by '+d.username+' · '+ago(d.created_at)),d.body&&veil(h('div',{class:'discussion-body'},h('p',null,d.body)),d.spoiler),form,h('h2',null,'Replies'),replyList));
}

/* ---- Watch parties ---- */
async function partiesPage() {
  document.title = 'Watch parties on Afterscene';
  const my = nav;
  view.replaceChildren(h('div', { class: 'wrap' },
    h('h1', null, 'Watch parties'),
    h('p', { class: 'lead' }, 'Make a plan to watch together. Afterscene hosts the room and conversation; everyone watches through their own licensed streaming or broadcast service.'),
    h('div', { id: 'party-list' })
  ));
  const out = view.querySelector('#party-list');
  try {
    const { parties } = await api('/parties');
    if (my !== nav) return;
    const cards = parties.map(p => h('article', { class: 'party-card' },
      h('a', { href: '/party/' + p.id },
        h('h2', null, p.title),
        h('p', null, p.status === 'live' ? 'Live now' : new Date(p.starts_at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })),
        h('small', null, 'Hosted by ' + p.host + ' · ' + many(p.participants, 'participant'))
      ),
      h('span', { class: 'party-state ' + p.status }, p.status === 'live' ? 'LIVE' : p.status === 'ended' ? 'Ended' : 'Scheduled')
    ));
    out.replaceChildren(cards.length ? h('div', { class: 'party-list' }, cards) : none('No watch parties yet', 'Open a movie or show and host the first watch party.'));
  } catch (e) {
    if (my === nav) out.replaceChildren(none('Watch parties did not load', e.message));
  }
}
async function partyCreatePage(titleId){
 const my=nav,{title:t}=await api('/titles/'+titleId);if(my!==nav)return;
 document.title='Host a watch party · '+t.name;
 const start=h('input',{type:'datetime-local',required:true}),note=h('textarea',{rows:3,maxlength:300,placeholder:'Add a note for guests (optional)'});
 const form=h('form',{class:'party-form',onsubmit:async e=>{e.preventDefault();if(!signedIn(()=>form.requestSubmit()))return;const b=form.querySelector('button[type=submit]');b.disabled=true;try{const {id}=await api('/parties','POST',{title_id:t.id,starts_at:new Date(start.value).toISOString(),note:note.value});await go('/party/'+id);}catch(error){toast(error.message);b.disabled=false;}}},h('h2',null,t.name),h('label',{class:'field'},h('span',null,'Start time (your local time)'),start),h('label',{class:'field'},h('span',null,'Message to guests'),note),h('p',{class:'facts'},'Guests will watch using their own streaming or broadcast service. Afterscene does not host or rebroadcast the title.'),h('button',{class:'btn',type:'submit'},'Create watch party'));
 view.replaceChildren(h('div',{class:'narrow'},h('a',{class:'text',href:'/t/'+t.id},'← Back to '+t.name),h('h1',null,'Host a watch party'),form));
}
async function partyPage(id) {
  const my = nav;
  const data = await api('/parties/' + id);
  if (my !== nav) return;
  let p = data.party, timer = null;
  const shown = new Set();
  document.title = 'Watch party · ' + p.title;
  const log = h('div', { class: 'party-log', role: 'log', 'aria-label': 'Watch party chat' });
  const members = h('div', { class: 'party-members' });
  const host = h('div', { class: 'act' });
  const composer = h('div');
  const paint = () => {
    members.replaceChildren(...data.members.map(m => h('span', { class: 'party-member' }, m.username)));
    host.replaceChildren(...[
      p.mine && p.status !== 'ended' ? h('button', { class: 'btn', onclick: tried(async () => {
        await api('/parties/' + id + '/status', 'PUT', { status: p.status === 'live' ? 'ended' : 'live' });
        await route();
      }) }, p.status === 'live' ? 'End party' : 'Start party') : null,
      p.status === 'ended' ? null : p.joined && !p.mine ? h('button', { class: 'btn quiet', onclick: tried(async () => {
        await api('/parties/' + id + '/join', 'DELETE');
        await route();
      }) }, 'Leave party') : !p.joined ? h('button', { class: 'btn', onclick: tried(async () => {
        await api('/parties/' + id + '/join', 'PUT');
        await route();
      }) }, 'Join party') : null
    ].filter(Boolean));
    if (p.joined && p.status === 'live' && !composer.firstChild) {
      composer.append(sayBox('Chat with the party', 800, async text => {
        await api('/parties/' + id + '/messages', 'POST', { body: text, spoiler: false });
        await poll();
      }));
    } else if (!p.joined || p.status !== 'live') composer.replaceChildren();
  };
  const render = () => {
    // Only new messages are added, so an uncovered spoiler or a focused button stays as it was.
    const fresh = data.messages.filter(m => !shown.has(m.id));
    if (fresh.length && !shown.size) log.replaceChildren();
    for (const m of fresh) {
      shown.add(m.id);
      const el = h('article', { class: 'party-message' }, dots('party_message', m, () => el.remove()),
        h('b', null, m.username), h('small', null, ' · ' + ago(m.created_at)), veil(h('div', null, h('p', null, m.body)), m.spoiler));
      log.append(el);
    }
    if (!data.messages.length) log.replaceChildren(none('The room is quiet', 'Messages appear here when the party is live.'));
  };
  const guide = h('p', { class: 'party-guide' }, 'At the agreed time, open the title on your own licensed streaming or broadcast service. Use the room here to count down, react and chat together. Afterscene does not stream or synchronize playback.');
  const status = h('div', { class: 'party-state ' + p.status }, p.status === 'live' ? 'Live now' : p.status === 'ended' ? 'Party ended' : 'Scheduled');
  const facts = h('p', { class: 'facts' });
  const refreshHeading = () => {
    status.className = 'party-state ' + p.status;
    status.textContent = p.status === 'live' ? 'Live now' : p.status === 'ended' ? 'Party ended' : 'Scheduled';
    facts.textContent = 'Hosted by ' + p.host + ' · ' + new Date(p.starts_at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) + ' · ' + many(p.participants, 'participant');
  };
  refreshHeading(); paint(); render();
  view.replaceChildren(h('div', { class: 'wrap' },
    h('a', { class: 'text', href: '/parties' }, '← All watch parties'),
    h('h1', null, p.title), facts, status, p.note && h('p', { class: 'lead' }, p.note),
    guide, host, h('h2', null, 'In the room'), members, h('h2', null, 'Party chat'), log, composer
  ));
  async function poll() {
    const fresh = await api('/parties/' + id + '?after=' + (data.messages.at(-1)?.id || 0));
    if (my !== nav) return;
    data.messages.push(...fresh.messages.filter(m => !data.messages.some(x => x.id === m.id)));
    data.members = fresh.members;
    p = fresh.party;
    refreshHeading(); render(); paint();
    if (p.status === 'ended' && timer) { clearInterval(timer); timer = null; }
  }
  if (p.joined && p.status !== 'ended') {
    timer = setInterval(() => { if (!document.hidden) poll().catch(() => {}); }, 3000);
    stopChat = () => { if (timer) clearInterval(timer); timer = null; stopChat = () => {}; };
  }
}
/* ---- Creator directory ---- */
async function creatorStudioPage() {
  if (!user) { view.replaceChildren(none('Creator studio', 'Sign in to manage your creator profile.')); return; }
  document.title = 'Creator studio · Afterscene';
  const my = nav;
  view.replaceChildren(h('div', { class: 'wrap' },
    h('h1', null, 'Creator studio'),
    h('p', { class: 'lead' }, 'Build your presence, feature your work and understand your audience.'),
    h('div', { id: 'creator-studio' })
  ));
  const out = view.querySelector('#creator-studio');
  try {
    const a = await api('/creator/insights');
    if (my !== nav) return;
    const s = a.stats;
    const metrics = h('div', { class: 'metric-grid' }, ...Object.entries({
      Followers: s.followers, Posts: s.posts, Likes: s.likes, Comments: s.comments,
      Communities: s.communities, 'Featured posts': s.featured_posts
    }).map(([label, value]) => h('div', { class: 'metric-card' },
      h('small', null, label), h('strong', null, Number(value || 0).toLocaleString())
    )));
    const reason = h('textarea', { rows: 3, maxlength: 500, placeholder: 'Tell us about your public creator work and examples.' });
    const verify = h('form', { class: 'discussion-form', onsubmit: async e => {
      e.preventDefault();
      try { await api('/creator/verification', 'POST', { reason: reason.value }); toast('Verification request submitted.'); await creatorStudioPage(); }
      catch (error) { toast(error.message); }
    } },
      h('h2', null, 'Creator verification'),
      h('p', { class: 'facts' }, a.verified ? 'Your creator profile is verified.' :
        a.request?.status === 'pending' ? 'Your request is awaiting moderator review.' :
        a.request?.status === 'rejected' ? 'Your previous request was not approved. You can submit an updated request.' :
        'Request a verification review. Verification is manually reviewed and is not guaranteed.'),
      !a.verified && reason,
      h('button', { class: 'btn', type: 'submit', disabled: a.verified || a.request?.status === 'pending' },
        a.verified ? 'Verified' : a.request?.status === 'pending' ? 'Request pending' : 'Request verification')
    );
    const name = h('input', { maxlength: 60, placeholder: 'Community name', required: true });
    const desc = h('textarea', { rows: 2, maxlength: 300, placeholder: 'What is this community about?' });
    const create = h('form', { class: 'discussion-form', onsubmit: async e => {
      e.preventDefault();
      try { const result = await api('/creator/communities', 'POST', { name: name.value, description: desc.value }); go('/c/' + result.community.slug); }
      catch (error) { toast(error.message); }
    } }, h('h2', null, 'Start a creator community'), name, desc,
      h('button', { class: 'btn', type: 'submit' }, 'Create community'));
    const work = h('div', { class: 'creator-work' }, ...a.recent.map(p => {
      const feature = h('button', { class: 'btn quiet', onclick: tried(async () => {
        await api('/posts/' + p.id + '/feature', p.featured ? 'DELETE' : 'POST', {});
        await creatorStudioPage();
      }) }, p.featured ? 'Unfeature' : 'Feature on profile');
      return h('article', { class: 'creator-work-card' },
        h('p', null, p.body || 'Shared media post'),
        h('small', { class: 'facts' }, ago(p.created_at) + ' · ' + many(p.likes, 'like') + ' · ' + many(p.comments, 'comment')),
        feature
      );
    }));
    out.replaceChildren(metrics, verify, create, h('h2', null, 'Your recent work'), work);
  } catch (error) {
    if (my === nav) out.replaceChildren(none('Creator studio did not load', error.message));
  }
}
async function creatorsPage() {
  document.title = 'Creators on Afterscene';
  const my = nav;
  view.replaceChildren(h('div', { class: 'wrap' },
    h('h1', null, 'Creators'),
    h('p', { class: 'lead' }, 'Meet the people making, discussing and sharing entertainment around the world.'),
    h('div', { id: 'creator-list' })
  ));
  const out = view.querySelector('#creator-list');
  try {
    const { creators } = await api('/creators');
    if (my !== nav) return;
    const cards = creators.map(c => h('li', { class: 'creator-card' },
      h('a', { href: '/u/' + encodeURIComponent(c.username) },
        face(c.username, c.avatar),
        h('div', null,
          h('h2', null, c.username),
          h('p', null, c.bio || 'Afterscene creator'),
          c.creator_verified && h('span', { class: 'creator-tag' }, 'Verified creator'),
          c.creator_specialty && h('small', null, c.creator_specialty),
          h('small', null, c.country_code + ' · ' + c.language_code + ' · ' + many(c.followers, 'follower'))
        )
      )
    ));
    out.replaceChildren(cards.length ? h('ul', { class: 'creator-grid' }, cards) :
      none('The creator community is growing', 'Creators who enable their public creator profile will appear here.'));
  } catch (error) {
    if (my === nav) out.replaceChildren(none('Creators did not load', error.message));
  }
}

/* ---- Invite friends and track referrals ---- */
async function invitePage(){
 if(!user){view.replaceChildren(none('Join Afterscene first','Sign in to get your personal invitation link.',h('button',{class:'btn',onclick:()=>signIn(true)},'Create account')));return;}
 document.title='Invite friends · Afterscene';const my=nav;
 view.replaceChildren(h('div',{class:'narrow'},h('h1',null,'Invite friends'),h('p',{class:'lead'},'Bring your people into the conversation. Every member gets a personal invitation link.'),h('div',{id:'invite-panel'})));
 const out=view.querySelector('#invite-panel');
 try{
  const {code,stats}=await api('/referrals/me');if(my!==nav)return;
  const link=location.origin+'/?ref='+encodeURIComponent(code);
  const field=h('input',{class:'invite-link',value:link,readonly:true,'aria-label':'Your invitation link'});
  const copy=h('button',{class:'btn',onclick:async()=>{try{await navigator.clipboard.writeText(link);toast('Invitation link copied.');}catch{field.select();document.execCommand('copy');toast('Invitation link copied.');}}},'Copy invitation link');
  const share=h('button',{class:'btn quiet',onclick:async()=>{if(navigator.share){try{await navigator.share({title:'Join me on Afterscene',text:'Let’s talk about the movies and shows we love.',url:link});}catch(e){if(e.name!=='AbortError')toast('Sharing is not available here.');}}else{try{await navigator.clipboard.writeText(link);toast('Invitation link copied.');}catch{toast('Copy the link to share it.');}}}},'Share');
  out.replaceChildren(h('section',{class:'invite-card'},h('h2',null,'Your invitation link'),field,h('div',{class:'act'},copy,share),h('p',{class:'facts'},'When someone joins through your link, the signup is credited to your invitation.')),
   h('div',{class:'metric-grid'},h('div',{class:'metric-card'},h('small',null,'Link visits'),h('strong',null,Number(stats.visits).toLocaleString())),h('div',{class:'metric-card'},h('small',null,'Successful signups'),h('strong',null,Number(stats.signups).toLocaleString()))),
   h('p',{class:'facts'},'Invitations are optional. We count link visits and completed signups, not private browsing histories.'));
 }catch(e){if(my===nav)out.replaceChildren(none('Invitations did not load',e.message));}
}

/* ---- Other pages ---- */
async function feed() {
  document.title = 'Following on Afterscene';
  if (!user) { view.replaceChildren(none('See posts from what you follow', 'Sign in and every movie and show you follow shares one feed here.', h('button', { class: 'btn', onclick: () => signIn() }, 'Sign in'))); return; }
  const out = h('div'); view.replaceChildren(h('div', { class: 'feed' }, h('div', { class: 'tools' }, h('h1', null, 'Your feed'))), out);
  await pages(out, b => '/feed' + b, false, () => none('Your feed is quiet', following.length ? 'Follow people as well as movies and shows to bring more conversations here.' : 'Follow people, movies and shows and their posts will land here.', h('a', { class: 'btn', href: following.length ? '/t/' + following[0].id : '/' }, following.length ? 'Open ' + following[0].name : 'Find movies and shows')));
}
async function libraryPage() {
  document.title = 'My library on Afterscene';
  if (!user) {
    view.replaceChildren(none('Your library lives here', 'Sign in to keep track of movies and shows.', h('button', { class: 'btn', onclick: () => signIn(true, () => route()) }, 'Join Afterscene')));
    return;
  }
  const my = nav;
  const filters = [['', 'Everything'], ['want', 'Want to watch'], ['watching', 'Currently watching'], ['watched', 'Watched'], ['dropped', 'Dropped']];
  const out = h('div');
  const tabs = h('div', { class: 'chips', role: 'group', 'aria-label': 'Library status' },
    filters.map(([value, label]) => h('button', { 'aria-pressed': value === '', onclick: () => load(value) }, label))
  );
  view.replaceChildren(h('div', { class: 'wrap' },
    h('h1', null, 'My library'),
    h('p', { class: 'lead' }, 'A personal record of what you plan to watch, are watching, have finished or set aside.'),
    tabs, out
  ));
  async function load(status = '') {
    tabs.querySelectorAll('button').forEach((button, index) => {
      button.setAttribute('aria-pressed', filters[index][0] === status);
    });
    out.setAttribute('aria-busy', 'true');
    try {
      const result = await api('/library' + (status ? '?status=' + status : ''));
      if (my !== nav) return;
      const cards = result.titles.map(title => {
        const statusLabel = filters.find(item => item[0] === title.status)?.[1] || '';
        return h('li', { class: 'card' },
          h('a', { href: '/t/' + title.id },
            art(title),
            h('b', null, title.name),
            h('small', null, kindName(title.kind)),
            h('small', null, statusLabel)
          )
        );
      });
      out.replaceChildren(cards.length ? h('ul', { class: 'grid' }, cards) : none(
        status ? 'Nothing in this list yet' : 'Your library is empty',
        'Open any movie or show and add it to your library.'
      ));
    } catch (error) {
      if (my === nav) out.replaceChildren(none('Your library did not load', error.message,
        h('button', { class: 'btn', onclick: () => load(status) }, 'Try again')
      ));
    }
    out.removeAttribute('aria-busy');
  }
  await load();
}
async function profile(username) {
  const my = nav, data = await api('/people/' + encodeURIComponent(username));
  if (my !== nav) return;
  const p = data.profile;
  document.title = p.username + ' on Afterscene';
  const heading = h('div', { class: 'by' }, face(p.username, p.avatar), h('div', null,
    h('h1', null, p.username),
    h('p', { class: 'facts' }, many(p.followers, 'follower') + ' · ' + many(p.following, 'following')),
    p.creator_mode && h('span',{class:'creator-tag'},p.creator_verified?'Verified creator':'Creator'),
    p.creator_specialty && h('small',{class:'facts'},p.creator_specialty),
    p.bio && h('p',{class:'creator-bio'},p.bio),
    h('small',{class:'facts'},p.country_code+' · '+p.language_code)));
  const follow = h('button', { class: 'btn' + (p.is_following ? ' quiet' : ''), onclick: tried(async () => {
    if (!signedIn(() => route())) return;
    follow.disabled = true;
    try {
      await api('/people/' + encodeURIComponent(p.username) + '/follow', p.is_following ? 'DELETE' : 'PUT');
      p.is_following = !p.is_following;
      p.followers += p.is_following ? 1 : -1;
      follow.textContent = p.is_following ? 'Following' : 'Follow';
      follow.classList.toggle('quiet', p.is_following);
      heading.querySelector('.facts').textContent = many(p.followers, 'follower') + ' · ' + many(p.following, 'following');
    } finally { follow.disabled = false; }
  }) }, p.is_following ? 'Following' : 'Follow');
  const out = h('div');
  view.replaceChildren(h('div', { class: 'narrow' }, heading,
    p.username.toLowerCase() === user?.username?.toLowerCase() ? h('a', { class: 'text', href: '/account' }, 'Edit your account') : follow,
    h('h2', null, 'Posts'), out));
  await pages(out, b => '/people/' + encodeURIComponent(p.username) + b, false, () => none('No posts yet', p.username + " hasn't shared anything yet."), data.posts);
}
async function single(id) {
  const my = nav, { post: p } = await api('/posts/' + id);
  if (my !== nav) return;
  document.title = `${p.username} on ${p.title}`;
  const el = post(p);
  view.replaceChildren(h('div', { class: 'feed' }, h('div', { class: 'tools' }, h('a', { class: 'btn quiet', href: '/t/' + p.title_id }, icon('left'), p.title)), el));
  el.querySelector('.does button:nth-child(2)').click();
}
async function account() {
  document.title = 'Your account';
  if (!user) { view.replaceChildren(none("You're signed out", 'Sign in to manage your account.', h('button', { class: 'btn', onclick: () => signIn() }, 'Sign in'))); return; }
  const my = nav, [{ blocked }, notes] = await Promise.all([api('/blocks'), mine.settings()]); if (my !== nav) return;
  const country = h('select', { class: 'pref-select', name: 'country_code' }, [
    ['US','United States'],['GB','United Kingdom'],['KE','Kenya'],['NG','Nigeria'],['ZA','South Africa'],['GH','Ghana'],['IN','India'],['JP','Japan'],['KR','South Korea'],['CA','Canada'],['AU','Australia'],['FR','France'],['DE','Germany'],['BR','Brazil'],['MX','Mexico'],['AE','United Arab Emirates'],['EG','Egypt'],['TZ','Tanzania'],['UG','Uganda'],['RW','Rwanda'],['IE','Ireland'],['NZ','New Zealand'],['PH','Philippines'],['ID','Indonesia'],['PK','Pakistan'],['BD','Bangladesh'],['SG','Singapore']
  ].map(([v,label])=>h('option',{value:v,selected:user.country_code===v},label)));
  const language = h('select', { class: 'pref-select', name: 'language_code' }, [
    ['en','English'],['sw','Kiswahili'],['fr','Français'],['ar','العربية'],['hi','हिन्दी'],['yo','Yorùbá'],['ig','Igbo'],['ha','Hausa'],['ko','한국어'],['ja','日本語'],['es','Español'],['pt','Português'],['de','Deutsch'],['zh','中文'],['id','Bahasa Indonesia'],['ur','اردو']
  ].map(([v,label])=>h('option',{value:v,selected:user.language_code===v},label)));
  const bio=h('textarea',{name:'bio',rows:3,maxlength:240,placeholder:'Tell people what you love watching…',value:user.bio||''});
  const specialty=h('input',{name:'creator_specialty',maxlength:80,placeholder:'e.g. Film reviewer, actor, animator',value:user.creator_specialty||''});
  const creator=h('input',{type:'checkbox',name:'creator_mode',checked:!!user.creator_mode});
  const prefStatus=h('p',{class:'facts','aria-live':'polite'});
  const prefForm=h('form',{class:'preferences-form',onsubmit:async e=>{
    e.preventDefault();const b=prefForm.querySelector('button[type=submit]');b.disabled=true;prefStatus.textContent='';
    try{const result=await api('/me/preferences','PUT',{country_code:country.value,language_code:language.value,bio:bio.value,creator_mode:creator.checked,creator_specialty:specialty.value});user=result.user;drawDrawer();prefStatus.textContent='Your preferences are saved.';toast('Profile preferences saved');}
    catch(error){prefStatus.textContent=error.message;}finally{b.disabled=false;}
  }},h('label',{class:'field'},h('span',null,'Country or region'),country),h('label',{class:'field'},h('span',null,'Preferred language'),language),h('label',{class:'field'},h('span',null,'About you'),bio),h('label',{class:'field'},h('span',null,'Creator specialty'),specialty),h('label',{class:'tick'},creator,h('span',null,'Show me in the creator directory')),h('p',{class:'facts'},'Country and language help us build better regional discovery. The app interface is currently English; selecting a language does not translate it yet.'),prefStatus,h('button',{class:'btn',type:'submit'},'Save global profile'));
  view.replaceChildren(h('div', { class: 'narrow prose' }, mine.pictureBox(), notes, h('h2',null,'Global profile'),prefForm,h('h2',null,'This device'), h('div', null, h('button', { class: 'btn quiet', onclick: tried(async () => { await mine.turnOff(); await api('/logout', 'POST'); user = null; await pwa.forget(); await refresh(); go('/'); }) }, 'Sign out')),
    h('h2', null, 'Blocked people'), blocked.length ? h('ul', null, blocked.map(b => h('li', null, b, ' ', h('button', { class: 'text', onclick: tried(async () => { await api('/blocks/' + b, 'DELETE'); route(); }) }, 'Unblock')))) : h('p', null, "You haven't blocked anyone."),
    h('h2', null, 'Delete your account'), h('p', null, 'This removes your account and everything you posted, for good.'), h('button', { class: 'btn bad', onclick: () => {
      const pw = h('input', { type: 'password', autocomplete: 'current-password', required: true }), err = h('p', { class: 'err', role: 'alert' });
      const d = dialog('Delete your account?', h('form', { onsubmit: async e => { e.preventDefault(); try { await api('/me', 'DELETE', { password: pw.value }); user = null; await pwa.forget(); d.close(); await refresh(); go('/'); toast('Account deleted'); } catch (x) { err.textContent = x.message; } } }, h('p', null, "Your posts, reviews, comments and messages go too. This can't be undone."), h('label', { class: 'field' }, h('span', null, 'Your password'), pw), err, h('button', { class: 'btn bad wide' }, 'Delete everything')));
    } }, 'Delete account')));
}
async function moderation() {
  document.title = 'Moderation';
  const my = nav, a = await api('/admin'); if (my !== nav) return;
  const act = (r, action, label, cls) => h('button', { class: 'btn ' + cls, onclick: tried(async () => { const run = async () => { await api(`/admin/reports/${r.type}/${r.target_id}`, 'POST', { action }); route(); }; if (action === 'keep') await run(); else confirmBox(label + '?', action === 'suspend' ? `${r.username} is signed out and can't come back. This ${named(r.type)} is deleted.` : `This deletes ${r.username}'s ${named(r.type)} for good.`, label, run); }) }, label);
  const s=a.stats, metric=(label,value)=>h('div',{class:'metric-card'},h('small',null,label),h('strong',null,Number(value||0).toLocaleString()),);
  const metrics=h('div',{class:'metric-grid'},...[
    ['Members',s.users],['New members · 7 days',s.new_users_7d],['Creators',s.creators],['Titles',s.titles],
    ['Posts',s.posts],['Comments',s.comments],['Reviews',s.reviews],['Discussions',s.discussions],
    ['Social follows',s.social_follows],['Library entries',s.library_entries],['Live parties',s.live_parties],['Upcoming parties',s.upcoming_parties]
  ].map(([label,value])=>metric(label,value)));
  const pulse=h('div',{class:'pulse-list'},...[
    ['Posts · 7 days',s.posts_7d],['Comments · 7 days',s.comments_7d],['Reviews · 7 days',s.reviews_7d],['Open reports',s.open_reports]
  ].map(([label,value])=>h('p',null,h('span',null,label),h('b',null,Number(value||0).toLocaleString()))));
  const trend=h('div',{class:'trend'},a.signupTrend.map(d=>h('div',{class:'trend-day'},h('b',null,String(d.users)),h('span',null,new Date(d.signup_date+'T12:00:00').toLocaleDateString(undefined,{weekday:'short'})),h('i',{tall:Math.max(4,Math.min(80,d.users*8))}))));
  view.replaceChildren(h('div', { class: 'narrow' }, h('h1', null, 'Moderation'),
    h('h2',null,'Community overview'),h('p',{class:'facts'},'Aggregate platform totals. No individual viewing histories or private messages are shown here.'),metrics,
    h('h2',null,'Growth & acquisition'),h('div',{class:'metric-grid'},...[
      ['Referral visits',a.growth.referral_visits],['Invited signups',a.growth.referred_signups],['Campaign visits',a.growth.campaign_visits],['Campaign signups',a.growth.campaign_signups]
    ].map(([label,value])=>metric(label,value))),
    h('h3',null,'Top member inviters'),a.referralLeaders.length?h('ol',{class:'growth-list'},a.referralLeaders.map(x=>h('li',null,x.username+' — '+many(x.signups,'signup')))):h('p',{class:'facts'},'No invitation signups yet.'),
    h('h3',null,'Campaign performance'),a.campaignPerformance.length?h('ul',{class:'growth-list'},a.campaignPerformance.map(x=>h('li',null,x.campaign+' · '+(x.source||'Direct')+' — '+many(x.visits,'visit')+' · '+many(x.signups,'signup')))):h('p',{class:'facts'},'Campaign results will appear here.'),
    h('h2',null,'Recent activity · 7 days'),pulse,h('h3',null,'New member signups'),trend,
    h('h2',null,'Creator verification requests'),
    a.creatorQueue.length?a.creatorQueue.map(r=>h('article',{class:'case'},h('b',null,r.username+' · '+r.country_code),h('p',null,r.reason),h('small',{class:'facts'},ago(r.created_at)),h('div',{class:'act'},
      h('button',{class:'btn',onclick:tried(async()=>{await api('/admin/creator-verifications/'+r.id,'POST',{action:'approve'});route();})},'Approve verification'),
      h('button',{class:'btn bad',onclick:tried(async()=>{await api('/admin/creator-verifications/'+r.id,'POST',{action:'reject'});route();})},'Reject')))):h('p',{class:'facts'},'No creator verification requests are waiting.'),
    h('h2', { class: 'act' }, 'Reports'),
    a.reports.length ? a.reports.map(r => h('div', { class: 'case' }, h('b', null, `${r.username}'s ${named(r.type)}`), h('p', { class: 'facts' }, `${many(r.n, 'report')}: ${r.reasons.join(', ') || 'no reason given'}${r.hidden ? '. Hidden for now.' : ''}`), h('p', null, r.body), r.type === 'picture' && h('img', { class: 'bigpic', src: '/avatar/' + r.avatar, alt: `${r.username}'s profile picture` }), r.media && h('ul', { class: 'picks' }, r.media.map(m => h('li', null, h('a', { href: mp(m), target: '_blank' }, still(m))))), h('div', { class: 'act' }, act(r, 'keep', 'Keep it', 'quiet'), act(r, 'remove', 'Delete it', 'bad'), act(r, 'suspend', 'Delete and suspend', 'bad')))) : h('p', { class: 'lead' }, 'Nothing to look at. Reports from members show up here.'),
    h('h2', { class: 'act' }, 'Movie and show lists'), h('p', { class: 'lead' }, a.tmdb ? 'Movies and artwork come from TMDB, and returning seasons from TVmaze. They update twice a day.' : 'Lists come from TVmaze, Apple and Wikidata, and update twice a day. A working TMDB_API_KEY in the Napiur panel adds posters for nearly every movie.'),
    h('div', { class: 'act' }, h('button', { class: 'btn', disabled: a.importing, onclick: tried(async () => { await api('/admin/import', 'POST'); toast('Import started. It takes a couple of minutes.'); route(); }) }, a.importing ? 'Importing…' : 'Import now')),
    h('ul', null, a.imports.map(i => h('li', { class: 'lead' }, `${new Date(i.finished_at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}: ${i.added} titles from ${i.source}${i.problems ? '. ' + i.problems : ''}`)))));
}
function rules() {
  document.title = 'House rules and credits';
  const ext = (u, s) => h('a', { href: u, rel: 'noopener', target: '_blank' }, s);
  view.replaceChildren(h('div', { class: 'narrow prose' }, h('h1', null, 'House rules'), h('ul', null, ["Mark spoilers. Someone hasn't seen it yet.", 'Argue about the movie, not the person.', 'No hate, threats, nudity, or pictures of people who would not want them here.', 'Share what you made or have the right to share. No full episodes or movies.', 'No spam, scams or selling.', 'You need to be at least 13, or older where your country says so.'].map(r => h('li', null, r))), h('p', null, 'Use the three dots on anything to report it. Three reports hide it until a moderator looks. Moderators can delete posts and suspend accounts.'),
    h('h2', null, 'What we keep'), h('p', null, 'Your username, profile picture, a scrambled copy of your password, and what you post, follow and like. One cookie keeps you signed in, and pages you opened are saved on your device for offline use until you sign out. If you turn on notifications, we keep the address your browser gives us to send them, until you turn them off or sign out. No ads and no tracking. Posts, reviews and chat are public. Deleting your account deletes all of it.'), h('p', null, "Pictures are resized before upload, which removes the location a phone saves in them. Videos are uploaded as they are, so check yours if that matters to you."), h('p', null, 'Posters load from the services below, so they can see your IP address.'),
    h('h2', null, 'Where titles come from'), h('ul', null, h('li', null, ext('https://www.themoviedb.org', 'TMDB'), '. This product uses the TMDB API but is not endorsed or certified by TMDB.'), h('li', null, ext('https://www.tvmaze.com', 'TVmaze'), ', under ', ext('https://creativecommons.org/licenses/by-sa/4.0/', 'CC BY-SA 4.0'), '.'), h('li', null, ext('https://www.wikidata.org', 'Wikidata'), ', public domain.'), h('li', null, 'iTunes top movies. Afterscene is not affiliated with Apple.'))));
}

/* ---- Moving around ---- */
async function route(keep) {
  const my = ++nav, p = location.pathname; let m;
  stopChat(); drawDrawer();
  if (!keep) view.setAttribute('aria-busy', 'true');
  try {
    if (p === '/') await discover();
    else if ((m = p.match(/^\/t\/(\d+)(\/reviews|\/chat)?$/))) await community(m[1], m[2] || '');
    else if ((m = p.match(/^\/p\/(\d+)$/))) await single(m[1]);
    else if (p.startsWith('/u/')) await profile(decodeURIComponent(p.slice(3)));
    else if (p === '/following') await feed();
    else if (p === '/library') await libraryPage();
    else if (p === '/communities') await communitiesPage();
    else if (p === '/parties') await partiesPage();
    else if (p === '/creators') await creatorsPage();
    else if (p === '/creator') await creatorStudioPage();
    else if (p === '/invite') await invitePage();
    else if ((m = p.match(/^\/parties\/new\/(\d+)$/))) await partyCreatePage(m[1]);
    else if ((m = p.match(/^\/party\/(\d+)$/))) await partyPage(m[1]);
    else if ((m = p.match(/^\/c\/([a-z0-9-]+)\/d\/(\d+)$/))) await discussionPage(m[1],m[2]);
    else if ((m = p.match(/^\/c\/([a-z0-9-]+)$/))) await communityPage(m[1]);
    else if (p === '/account') await account();
    else if (p === '/moderation') await moderation();
    else if (p === '/rules') rules();
    else view.replaceChildren(none('Nothing at this address', 'The link may be old or mistyped.', h('a', { class: 'btn', href: '/' }, 'Find movies and shows')));
  } catch (e) { if (my === nav) view.replaceChildren(none("That didn't load", e.message, h('button', { class: 'btn', onclick: () => route() }, 'Try again'))); }
  if (my === nav) view.removeAttribute('aria-busy');
}
async function go(path) {
  saveY(); history.pushState(null, '', path); if (!wide.matches) setDrawer(false);
  await travel(() => scrollTo(0, 0));
  if (!view.contains(document.activeElement)) view.focus({ preventScroll: true });
}
// Draws the page, then puts it at the right height. Live chat picks its own.
async function travel(place) {
  clearTimeout(keepY); moving++; showBar();
  try { const done = route(), my = nav; await done; if (my === nav && !location.pathname.endsWith('/chat')) { place(); showBar(); } } finally { moving--; }
}
history.scrollRestoration = 'manual';
addEventListener('popstate', e => {
  document.querySelectorAll('dialog').forEach(d => d.close());
  if (!wide.matches) setDrawer(false);
  const y = e.state?.y || 0;
  travel(() => scrollTo(0, y));
});
document.addEventListener('click', e => {
  if (e.target.closest('.skip')) { e.preventDefault(); view.focus(); return; }
  const a = e.target.closest('a[href^="/"]');
  if (!a || a.target || e.metaKey || e.ctrlKey || e.shiftKey || a.pathname.startsWith('/media/')) return;
  e.preventDefault(); go(a.pathname);
});
(async () => {
  try { user = (await api('/me')).user; } catch { /* the page below says so */ }
  if(growthAttribution.landed){
    api('/referrals/visit','POST',growthAttribution).catch(()=>{});
  }
  const y = history.state?.y || 0;
  await refresh(); setDrawer(wide.matches); await travel(() => scrollTo(0, y)); mine.sync();
})();
