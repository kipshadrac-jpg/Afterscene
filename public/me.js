'use strict';
// Profile pictures and notifications. Uses the helpers in app.js.
const mine = (() => {
  /* ---- Profile picture ---- */
  function picture() {
    const input = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: tried(async () => {
      const file = input.files[0]; input.remove();
      if (!file) return;
      let bmp;
      try { bmp = await createImageBitmap(file); } catch { throw new Error(`${file.name} can't be opened here. Save it as a JPG and try again.`); }
      crop(bmp);
    }) });
    document.body.append(input); input.click();
  }
  function crop(bmp) {
    const S = 480, c = h('canvas', { width: S, height: S, class: 'crop', tabindex: 0, role: 'img', 'aria-label': 'Your picture. Drag, or use the arrow keys, to move it.' }), x = c.getContext('2d'), base = S / Math.min(bmp.width, bmp.height);
    let zoom = 1, cx = bmp.width / 2, cy = bmp.height / 2, held = null;
    const paint = () => {
      const k = base * zoom, half = S / 2 / k;
      cx = Math.max(half, Math.min(bmp.width - half, cx)); cy = Math.max(half, Math.min(bmp.height - half, cy));
      x.fillStyle = '#fff'; x.fillRect(0, 0, S, S); x.drawImage(bmp, S / 2 - cx * k, S / 2 - cy * k, bmp.width * k, bmp.height * k);
    };
    const move = (dx, dy) => { cx -= dx / (base * zoom); cy -= dy / (base * zoom); paint(); };
    c.onpointerdown = e => { c.setPointerCapture(e.pointerId); held = [e.clientX, e.clientY]; };
    c.onpointermove = e => { if (!held) return; const r = S / c.clientWidth; move((e.clientX - held[0]) * r, (e.clientY - held[1]) * r); held = [e.clientX, e.clientY]; };
    c.onpointerup = c.onpointercancel = () => { held = null; };
    c.onkeydown = e => { const d = { ArrowLeft: [-16, 0], ArrowRight: [16, 0], ArrowUp: [0, -16], ArrowDown: [0, 16] }[e.key]; if (d) { e.preventDefault(); move(...d); } };
    const err = h('p', { class: 'err', role: 'alert' }), save = h('button', { class: 'btn wide', onclick: async () => {
      save.disabled = true; err.textContent = '';
      try {
        const out = h('canvas', { width: 320, height: 320 }); out.getContext('2d').drawImage(c, 0, 0, 320, 320);
        const blob = await new Promise(ok => out.toBlob(ok, 'image/jpeg', .88));
        const r = await fetch('/api/me/picture', { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: blob }), j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || "The picture didn't save. Try again.");
        user.avatar = j.avatar; d.close(); toast('Picture saved'); drawDrawer(); route();
      } catch (e) { err.textContent = e instanceof TypeError ? "Can't reach Afterscene. Check your connection and try again." : e.message; save.disabled = false; }
    } }, 'Save picture');
    const d = dialog('Your profile picture', c, h('label', { class: 'field' }, h('span', null, 'Zoom'), h('input', { type: 'range', class: 'zoom', min: 1, max: 4, step: .02, value: 1, oninput: e => { zoom = +e.target.value; paint(); } })), err, save);
    paint();
  }
  const pictureBox = () => h('div', { class: 'mypic' }, face(user.username, user.avatar), h('div', null, h('h1', null, user.username), h('div', { class: 'act' }, h('button', { class: 'btn quiet', onclick: picture }, user.avatar ? 'Change picture' : 'Add a picture'),
    user.avatar && h('button', { class: 'text', onclick: () => confirmBox('Remove your picture?', 'People will see the first letter of your name instead.', 'Remove', async () => { await api('/me/picture', 'DELETE'); user.avatar = null; drawDrawer(); route(); }) }, 'Remove'))));

  /* ---- Notifications ---- */
  const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const able = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  let on = false;
  const bytes = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  const worker = async () => await navigator.serviceWorker.getRegistration() && navigator.serviceWorker.ready;
  const current = async () => { const w = able && await worker(); return w ? w.pushManager.getSubscription() : null; };
  async function turnOn() {
    if (!able) {
      if (apple) dialog('Install Afterscene first', h('p', null, 'On iPhone and iPad, notifications only work in the installed app. Add Afterscene to your Home Screen, open it from there, then turn them on.'), h('div', { class: 'act' }, h('button', { class: 'btn', onclick: () => pwa.install() }, 'Show me how')));
      else toast("This browser can't show notifications.");
      return;
    }
    const said = await Notification.requestPermission();
    if (said !== 'granted') { if (said === 'denied') dialog('Notifications are blocked', h('p', null, "This browser is blocking notifications from Afterscene. Allow them in the browser's or phone's settings for this site, then try again.")); return; }
    const w = await worker();
    if (!w) throw new Error('Reload the page and try again.');
    const { key } = await api('/notify');
    let s = await w.pushManager.getSubscription();
    try { s ??= await w.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) }); }
    catch { throw new Error("Notifications couldn't start on this device. Try again later."); }
    await api('/notify/device', 'POST', s.toJSON());
    on = true; drawDrawer(); toast('Notifications are on'); if (location.pathname === '/account') route();
  }
  async function turnOff() {
    const s = await current().catch(() => null);
    if (s) { await api('/notify/device', 'DELETE', { endpoint: s.endpoint }).catch(() => {}); await s.unsubscribe().catch(() => {}); }
    on = false; drawDrawer();
  }
  const check = async () => { try { return !!await current() && Notification.permission === 'granted'; } catch { return false; } };
  // Runs when the app opens, so this device stays linked to whoever is signed in.
  async function sync() {
    try { on = !!user && await check(); if (on) { const s = await current(); await api('/notify/device', 'POST', s.toJSON()); } } catch { /* tries again next time */ }
    drawDrawer();
  }
  const row = () => user && !on && (able ? Notification.permission !== 'denied' : apple) && h('button', { class: 'row', onclick: tried(turnOn) }, 'Turn on notifications');
  async function settings() {
    on = await check();
    const n = await api('/notify'), tick = (k, label) => h('label', { class: 'tick' }, h('input', { type: 'checkbox', checked: n[k], onchange: tried(async e => { n[k] = e.target.checked; try { await api('/notify', 'PUT', { posts: n.posts, replies: n.replies }); } catch (x) { n[k] = e.target.checked = !n[k]; throw x; } }) }), h('span', null, label));
    return h('section', null, h('h2', null, 'Notifications'), on
      ? [tick('posts', 'New posts in what you follow. One for each title until you open it.'), tick('replies', "Comments on your posts and on posts you've commented on."), h('div', { class: 'act' }, h('button', { class: 'btn quiet', onclick: tried(async () => { await api('/notify/test', 'POST'); toast('Test sent'); }) }, 'Send a test'), h('button', { class: 'text', onclick: tried(async () => { await turnOff(); toast('Notifications are off on this device'); route(); }) }, 'Turn off on this device'))]
      : [h('p', null, 'Hear about new posts in what you follow, and replies to you.'), h('button', { class: 'btn', onclick: tried(turnOn) }, 'Turn on notifications')]);
  }
  navigator.serviceWorker?.addEventListener('message', e => { if (typeof e.data?.open === 'string' && e.data.open.startsWith('/')) go(e.data.open); });
  return { pictureBox, settings, row, sync, turnOff };
})();
