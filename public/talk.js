'use strict';
// Conversations under posts and in discussions. Uses the helpers in app.js.
// Answers sit together under the comment that started them, one level deep, so a long argument about an ending stays readable on a phone.
const convo = (() => {
  const FEEL = { love: ['❤️', 'Loved this'], laugh: ['😂', 'Made me laugh'], shock: ['😱', 'Gasp'], tears: ['😭', 'In tears'], mind: ['🤯', 'Mind blown'], popcorn: ['🍿', 'Here for the drama'] };
  const KIND = {
    comment: { list: id => `/posts/${id}/comments`, item: '/comments/', max: 1000, title: 'Comments', say: 'Add a comment', starter: 'Posted this', begin: 'Nobody has commented yet', lines: ['My favourite part is ', 'This reminds me of ', 'Unpopular opinion: '] },
    reply: { list: id => `/discussions/${id}/comments`, item: '/replies/', max: 1200, title: 'Replies', say: 'Add your reply', starter: 'Started this', begin: 'No replies yet', lines: ['I agree, because ', 'I saw it differently: ', 'You should watch '] }
  };
  const MISSING = { deleted: 'This was deleted', hidden: 'Hidden while a moderator checks it', blocked: 'From someone you blocked' };
  const drafts = new Map(); // what was being typed, kept if the comments are closed by accident
  let order = 'top', sheet = null, skipPop = false;

  // @names become links to that person.
  const words = text => text.split(/(@[A-Za-z0-9_](?:[A-Za-z0-9_.]*[A-Za-z0-9_])?)/g).map((w, i) => i % 2 ? h('a', { href: '/u/' + encodeURIComponent(w.slice(1)) }, w) : w);

  // kind is 'comment' or 'reply'; on is the post or discussion. Returns the parts, so a page and a sheet can each place them.
  function thread(kind, on, { at, count }) {
    const k = KIND[kind], my = nav, key = kind + on.id, list = h('ul', { class: 'convo' }), more = h('div', { class: 'more' }), heading = h('h2', { class: 'howmany' }, k.title);
    let roots = [], page = 1, total = 0, to = null, turn = 0;
    const counted = n => { total = n; heading.replaceChildren(k.title, n ? h('small', null, n.toLocaleString('en')) : ''); count?.(n); };
    const find = id => { for (const r of roots) { if (r.id === id) return r; const a = r.replies.find(x => x.id === id); if (a) return a; } };
    const rootOf = c => roots.find(r => r === c || r.replies.includes(c));
    const redraw = root => { const old = list.querySelector(`[data-root="${root.id}"]`), now = group(root); if (old) old.replaceWith(now); else list.prepend(now); };
    const show = (id, gently) => {
      const el = list.querySelector(`[data-id="${id}"]`);
      if (!el) return;
      el.scrollIntoView({ block: 'center', behavior: gently && !matchMedia('(prefers-reduced-motion:reduce)').matches ? 'smooth' : 'auto' });
      el.classList.remove('lit'); void el.offsetWidth; el.classList.add('lit');
    };

    /* ---- One comment ---- */
    function feelings(c) {
      const box = h('div', { class: 'feel' });
      const choose = tried(async pick => {
        if (!signedIn(async () => { await load(); toast('Signed in. Now pick your reaction.'); })) return;
        const was = { reaction: c.reaction, reactions: c.reactions }, next = c.reaction === pick ? null : pick, n = { ...c.reactions };
        if (c.reaction && !--n[c.reaction]) delete n[c.reaction];
        if (next) n[next] = (n[next] || 0) + 1;
        Object.assign(c, { reaction: next, reactions: n }); paint(); box.querySelector('button')?.focus({ preventScroll: true });
        try { Object.assign(c, await api(k.item + c.id + '/reaction', 'PUT', { kind: next })); paint(); } catch (e) { Object.assign(c, was); paint(); throw e; }
      });
      const paint = open => {
        const all = Object.entries(c.reactions).sort((a, b) => b[1] - a[1]), sum = all.reduce((s, x) => s + x[1], 0);
        const b = h('button', { type: 'button', 'aria-expanded': !!open, class: c.reaction ? 'on' : null, 'aria-label': (c.reaction ? 'Your reaction: ' + FEEL[c.reaction][1] : 'React') + (sum ? `. ${many(sum, 'reaction')}` : ''), onclick: () => paint(!open) },
          all.length ? [h('span', { class: 'faces' }, all.slice(0, 3).map(x => FEEL[x[0]][0]).join('')), sum] : 'React');
        box.replaceChildren(b, ...(open ? [h('div', { class: 'pick', role: 'group', 'aria-label': 'Reactions' }, Object.entries(FEEL).map(([id, [face, name]]) => h('button', { type: 'button', title: name, 'aria-label': name, 'aria-pressed': c.reaction === id, onclick: () => choose(id) }, face)))] : []));
        if (open) box.querySelector('.pick button').focus({ preventScroll: true });
      };
      box.addEventListener('keydown', e => { if (e.key === 'Escape' && box.querySelector('.pick')) { e.preventDefault(); e.stopPropagation(); paint(); box.querySelector('button').focus(); } });
      box.addEventListener('focusout', e => { if (box.querySelector('.pick') && e.relatedTarget && !box.contains(e.relatedTarget)) paint(); });
      paint();
      return box;
    }
    function line(c) {
      if (c.missing) return h('div', { class: 'said missing', 'data-id': c.id }, h('span', { class: 'face' }), h('p', null, MISSING[c.missing]));
      const who = '/u/' + encodeURIComponent(c.username), body = h('div', { class: 'body' });
      const paint = () => {
        const text = h('div', null, h('p', null, words(c.body)));
        if (c.spoiler && !c.mine && !c.open) { veil(text, true, 'Spoiler. Tap to read'); text.lastChild.addEventListener('click', () => { c.open = true; }); }
        body.replaceChildren(text);
      };
      const edit = () => {
        const ta = h('textarea', { rows: 3, maxlength: k.max, 'aria-label': 'Edit your words', value: c.body }), sp = h('input', { type: 'checkbox', checked: c.spoiler });
        const form = h('form', { class: 'edit', onsubmit: tried(async e => {
          e.preventDefault(); const b = form.querySelector('.btn'); if (b.disabled) return; b.disabled = true;
          try { Object.assign(c, (await api(k.item + c.id, 'PUT', { body: ta.value, spoiler: sp.checked })).comment); redraw(rootOf(c)); toast('Saved'); } finally { b.disabled = false; }
        }) }, ta, h('label', { class: 'tick' }, sp, h('span', null, 'Contains spoilers')), h('div', { class: 'act' }, h('button', { class: 'btn' }, 'Save'), h('button', { class: 'btn quiet', type: 'button', onclick: paint }, 'Cancel')));
        body.replaceChildren(form); ta.focus();
      };
      const gone = () => {
        const root = rootOf(c); if (!root) return;
        if (to === c) answer(null);
        if (c !== root) { root.replies = root.replies.filter(x => x !== c); root.answers--; if (root.missing && !root.answers) roots = roots.filter(x => x !== root); }
        else if (root.answers) { for (const x of ['username', 'avatar', 'body']) delete c[x]; c.missing = 'deleted'; }
        else roots = roots.filter(x => x !== root);
        counted(total - 1);
        if (roots.includes(root)) redraw(root); else { list.querySelector(`[data-root="${root.id}"]`)?.remove(); if (!roots.length) blank(); }
      };
      paint();
      return h('div', { class: 'said', 'data-id': c.id },
        h('a', { href: who, tabindex: -1, 'aria-hidden': 'true' }, face(c.username, c.avatar)),
        h('div', { class: 'what' },
          h('div', { class: 'whose' }, h('a', { href: who }, h('b', null, c.username)),
            c.starter && h('span', { class: 'tag' }, k.starter),
            c.stars && h('span', { class: 'rated', role: 'img', 'aria-label': `Rated it ${c.stars} out of 5` }, '★ ' + c.stars),
            c.spoiler && (c.mine || c.open) && h('small', null, 'Spoiler ·'),
            h('small', null, ago(c.created_at) + (c.edited ? ' · edited' : ''))),
          c.hidden && h('p', { class: 'err' }, 'Hidden while a moderator checks a report. Only you can see it.'),
          c.answering && h('button', { class: 'answering', type: 'button', onclick: () => show(c.parent_id, true) }, 'Replying to ' + c.answering),
          body,
          h('div', { class: 'acts' }, feelings(c), !c.hidden && h('button', { type: 'button', 'aria-label': 'Reply to ' + c.username, onclick: () => answer(c) }, 'Reply'), dots(kind, c, gone, c.mine && !c.hidden && edit))));
    }
    function group(root) {
      const shown = root.folded ? [] : root.replies, left = root.answers - shown.length;
      const open = tried(async e => {
        e.target.disabled = true;
        try {
          if (root.answers > root.replies.length) { const was = new Map(root.replies.map(x => [x.id, x])); root.replies = (await api(k.item + root.id + '/answers')).comments.map(x => was.get(x.id) || x); root.answers = root.replies.length; }
          root.folded = false; redraw(root);
        } finally { e.target.disabled = false; }
      });
      return h('li', { 'data-root': root.id }, line(root), root.answers > 0 && h('div', { class: 'answers' + (shown.length ? '' : ' shut') }, shown.map(line),
        left > 0 ? h('button', { class: 'text', type: 'button', onclick: open }, `Show ${shown.length ? left + ' more ' + (left === 1 ? 'reply' : 'replies') : many(left, 'reply', 'replies')}`)
          : shown.length > 2 && h('button', { class: 'text', type: 'button', onclick: () => { root.folded = true; redraw(root); list.querySelector(`[data-root="${root.id}"]`).scrollIntoView({ block: 'nearest' }); } }, 'Hide replies')));
    }

    /* ---- Writing ---- */
    const spoil = h('button', { class: 'hide', type: 'button', 'aria-pressed': false, onclick: () => setSpoil(spoil.getAttribute('aria-pressed') !== 'true') }, 'Spoiler');
    const setSpoil = v => spoil.setAttribute('aria-pressed', v);
    const banner = h('div', { class: 'to', hidden: true });
    const form = sayBox(k.say, k.max, async text => {
      const parent = to, root = parent && rootOf(parent), { comment } = await api(k.list(on.id), 'POST', { body: text, spoiler: spoil.getAttribute('aria-pressed') === 'true', to: parent?.id });
      drafts.delete(key); setSpoil(false); answer(null);
      if (root) { root.replies.push(comment); root.answers++; root.folded = false; redraw(root); }
      else { if (!roots.length) list.replaceChildren(); roots.unshift(comment); list.prepend(group(comment)); }
      counted(total + 1); show(comment.id, true);
    }, banner);
    const ta = form.querySelector('textarea');
    form.querySelector('.say').insertBefore(spoil, form.querySelector('.say .btn'));
    ta.addEventListener('input', () => drafts.set(key, ta.value));
    ta.value = drafts.get(key) || '';
    function answer(c) {
      to = c; banner.hidden = !c; ta.placeholder = c ? 'Reply to ' + c.username : k.say; ta.setAttribute('aria-label', ta.placeholder);
      if (!c) return;
      banner.replaceChildren(h('span', null, 'Replying to ', h('b', null, c.username)), h('button', { class: 'icon', type: 'button', 'aria-label': 'Stop replying to ' + c.username, onclick: () => { answer(null); ta.focus(); } }, icon('x')));
      if (c.spoiler) setSpoil(true); // an answer to a spoiler usually gives it away too
      ta.focus();
    }

    /* ---- The list ---- */
    const blank = () => list.replaceChildren(h('li', { class: 'none' }, h('h2', null, k.begin), h('p', null, 'Start with one of these, or say it your way.'),
      h('div', { class: 'lines' }, k.lines.map(l => h('button', { class: 'btn quiet', type: 'button', onclick: () => { ta.value = l; drafts.set(key, l); ta.focus(); ta.setSelectionRange(l.length, l.length); } }, l.trim().replace(/:$/, '') + '…')))));
    async function load(next) {
      const t = ++turn;
      if (!next) { page = 1; to && answer(null); }
      let r;
      try { r = await api(`${k.list(on.id)}?sort=${order}&page=${next ? page + 1 : 1}${at ? '&at=' + at : ''}`); }
      catch (e) { if (t !== turn) return; if (next) throw e; list.replaceChildren(h('li', { class: 'none' }, h('h2', null, "The conversation didn't load"), h('p', null, e.message), h('button', { class: 'btn', type: 'button', onclick: () => load() }, 'Try again'))); more.replaceChildren(); return; }
      if (t !== turn || my !== nav) return;
      if (next) page++; else roots = [];
      const fresh = r.comments.filter(c => !roots.some(x => x.id === c.id));
      roots.push(...fresh); counted(r.total);
      if (!next) list.replaceChildren();
      list.append(...fresh.map(group));
      if (!roots.length) blank();
      more.replaceChildren(...(r.more ? [h('button', { class: 'btn quiet', type: 'button', onclick: tried(() => load(true)) }, 'Show more')] : []));
      if (at && !next) { const id = at; at = 0; if (find(id)) requestAnimationFrame(() => show(id)); }
    }
    const sorter = h('div', { class: 'sorts', role: 'group', 'aria-label': 'Order' }, [['top', 'Top'], ['new', 'Newest']].map(([id, name]) => h('button', { type: 'button', 'aria-pressed': order === id, onclick: e => { order = id; for (const b of sorter.children) b.setAttribute('aria-pressed', b === e.target); load(); } }, name)));
    return { heading, sorter, list: h('div', null, list, more), form, load, write: () => ta.focus() };
  }

  // On a page of its own: the conversation under the post or discussion, with the box you type in held at the bottom.
  function inline(kind, on, opts = {}) {
    const t = thread(kind, on, opts);
    return { el: h('section', { class: 'talk' }, h('div', { class: 'talkhead' }, t.heading, t.sorter), t.list, h('div', { class: 'dock' }, t.form)), load: t.load, write: t.write };
  }

  // From a feed: a sheet over the page, so you keep your place among the posts.
  function open(p, count) {
    if (sheet) return;
    const t = thread('comment', p, { count });
    const fit = () => { const v = visualViewport; if (!v) return; d.style.setProperty('--vh', v.height + 'px'); d.style.setProperty('--up', Math.max(0, innerHeight - v.height - v.offsetTop) + 'px'); }; // stay above the keyboard
    const d = h('dialog', { class: 'sheet', 'aria-label': 'Comments', onclick: e => { if (e.target === d) d.close(); }, onclose: () => {
      visualViewport?.removeEventListener('resize', fit); visualViewport?.removeEventListener('scroll', fit); d.remove();
      if (sheet === d) { sheet = null; skipPop = true; history.back(); }
    } },
    h('div', { class: 'talkhead' }, t.heading, t.sorter, h('button', { class: 'icon', 'aria-label': 'Close', onclick: () => d.close() }, icon('x'))),
    h('div', { class: 'talk', tabindex: -1 },
      h('a', { class: 'about-post', href: '/p/' + p.id }, h('span', { class: p.spoiler ? 'sp' : null }, still(p.media[0])), h('span', null, h('b', null, p.username), h('small', null, p.title), h('span', null, p.spoiler ? 'This post has spoilers' : p.body))), t.list),
    h('div', { class: 'dock' }, t.form));
    saveY(); history.pushState({ ...history.state }, '');
    sheet = d; document.body.append(d); fit(); d.showModal(); d.querySelector('.talk').focus({ preventScroll: true });
    visualViewport?.addEventListener('resize', fit); visualViewport?.addEventListener('scroll', fit);
    t.load();
  }
  return {
    inline, open,
    // Going somewhere from inside the sheet: the next page takes the sheet's place in the history.
    leave() { if (!sheet) return false; const d = sheet; sheet = null; d.close(); return true; },
    // Back closes the sheet and nothing else.
    back() { if (skipPop) { skipPop = false; return true; } return this.leave(); }
  };
})();
