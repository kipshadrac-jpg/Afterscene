'use strict';
// Installing, updating and working offline. Uses the helpers in app.js once a page is showing.
const pwa = (() => {
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  let ask = null, hidden = false, saved = false;
  try { hidden = localStorage.getItem('as_noinstall') === '1'; } catch { /* private window */ }
  const can = () => !standalone && (!!ask || apple);
  const redraw = () => { drawDrawer(); const old = document.querySelector('.getapp'); if (old && !can()) old.remove(); else if (!old) { const spot = document.querySelector('.find'), c = spot && card(); if (c) spot.before(c); } };
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); ask = e; redraw(); });
  addEventListener('appinstalled', () => { ask = null; redraw(); toast('Afterscene is installed'); });

  async function install() {
    if (ask) { const e = ask; ask = null; e.prompt(); await e.userChoice; redraw(); return; }
    dialog('Add Afterscene to your Home Screen', h('ol', { class: 'steps' }, h('li', null, 'Tap the Share button in your browser. In some versions it is under the three dots.'), h('li', null, 'Choose Add to Home Screen.'), h('li', null, 'Tap Add, then open Afterscene from its icon and sign in.')));
  }
  function card() {
    if (!can() || hidden) return null;
    const c = h('div', { class: 'getapp' }, h('img', { src: '/icon-192.png', alt: '', width: 44, height: 44 }), h('p', null, h('b', null, 'Get the app'), h('br'), 'Opens full screen, even offline.'), h('button', { class: 'btn', onclick: install }, 'Install'),
      h('button', { class: 'icon', 'aria-label': 'Hide this', onclick: () => { hidden = true; try { localStorage.setItem('as_noinstall', '1'); } catch { /* private window */ } c.remove(); } }, icon('x')));
    return c;
  }
  const row = () => can() && h('button', { class: 'row', onclick: install }, 'Install the app');

  const strip = document.getElementById('net');
  let again;
  const busy = () => document.querySelector('dialog') || [...document.querySelectorAll('textarea,input')].some(e => e.value && !['checkbox', 'radio'].includes(e.type));
  const net = () => {
    const off = !navigator.onLine || saved;
    strip.hidden = !off; strip.textContent = "Can't reach Afterscene right now. Showing what was saved.";
    clearInterval(again);
    // Notices by itself when the connection is back, and leaves half-written text alone.
    if (off) again = setInterval(async () => { try { if ((await fetch('/health', { cache: 'no-store' })).ok) { saved = false; clearInterval(again); strip.hidden = true; if (!busy()) route(true); } } catch { /* still away */ } }, 5000);
  };
  addEventListener('online', net); addEventListener('offline', net);
  const heard = r => { const was = saved; saved = r.headers.get('x-saved') === '1'; if (was !== saved) net(); };
  net();

  function offer(w) {
    const bar = document.getElementById('fresh');
    bar.replaceChildren(h('span', null, 'A new version is ready.'), h('button', { class: 'btn', onclick: () => w.postMessage('update') }, 'Refresh'));
    bar.hidden = false;
  }
  if ('serviceWorker' in navigator) addEventListener('load', async () => {
    try {
      const had = !!navigator.serviceWorker.controller, reg = await navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' });
      const watch = w => w && w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) offer(w); });
      if (reg.waiting && had) offer(reg.waiting);
      watch(reg.installing); reg.addEventListener('updatefound', () => watch(reg.installing));
      let done = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => { if (had && !done) { done = true; location.reload(); } });
      document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
    } catch (e) { console.warn('Offline mode is off:', e.message); }
  });
  return {
    row, card, heard, install,
    // Saved pages belong to whoever was signed in, so they go when that changes.
    forget: async () => { try { await caches.delete('as-data'); } catch { /* no storage */ } },
    badge: list => { const n = list.reduce((a, t) => a + (t.unseen || 0), 0); try { (n ? navigator.setAppBadge?.(n) : navigator.clearAppBadge?.())?.catch(() => {}); } catch { /* not supported */ } }
  };
})();
