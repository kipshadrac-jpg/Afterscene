'use strict';
// How pictures and videos look in a post: each fills the width in its own shape.
// Videos play by themselves, silently, and show controls only when tapped.
const clips = (() => {
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const auto = () => !calm.matches && !navigator.connection?.saveData;
  const seen = new Map();
  let sound = false, playing = null;

  // Very tall or very wide files are trimmed a little so one post can't take over the page.
  const shape = (el, w, h) => { if (w > 0 && h > 0) { el.style.aspectRatio = String(Math.max(9 / 16, Math.min(2.4, w / h))); el.dispatchEvent(new CustomEvent('shaped', { bubbles: true })); } };

  /* ---- Which video plays ---- */
  function choose() {
    let best = null, most = .55;
    for (const [c, part] of seen) if (part > most && !c.held && !document.hidden && !c.el.closest('.veiled')) { best = c; most = part; }
    if (playing && playing !== best) { playing.video.pause(); playing = null; }
    if (best && (auto() || best.asked) && best.video.paused) { playing = best; best.play(); } else if (best) playing = best;
  }
  const watch = new IntersectionObserver(list => {
    for (const e of list) {
      const c = e.target.clip, room = Math.min(e.boundingClientRect.height, e.rootBounds?.height || innerHeight) * e.boundingClientRect.width || 1;
      if (e.isIntersecting) seen.set(c, e.intersectionRect.height * e.intersectionRect.width / room);
      else { seen.delete(c); c.held = c.asked = false; c.video.pause(); c.show(false); }
    }
    choose();
  }, { threshold: [0, .2, .4, .56, .7, .85, 1] });
  document.addEventListener('visibilitychange', choose);
  document.addEventListener('click', () => setTimeout(choose, 60)); // a spoiler may have just been uncovered

  const clock = s => { s = Math.floor(s || 0); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  const I = { play: 'M8 5l11 7-11 7z', pause: 'M8 5v14M16 5v14', on: 'M4 9.500h3.500L12 6v12l-4.500-3.500H4zM15.500 9a4 4 0 0 1 0 6M18 6.500a8 8 0 0 1 0 11', off: 'M4 9.500h3.500L12 6v12l-4.500-3.500H4zM16 9.500l5 5M21 9.500l-5 5', full: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5' };
  const pic = n => h('span', { innerHTML: `<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="${I[n]}"/></svg>` }).firstChild;

  function clip(m, name) {
    const video = h('video', { src: '/media/' + m.id + '#t=0.01', preload: 'metadata', loop: true, playsinline: true, muted: true, tabindex: -1, disablepictureinpicture: true });
    const big = h('button', { type: 'button', class: 'big' }), snd = h('button', { type: 'button', class: 'icon' }), full = h('button', { type: 'button', class: 'icon', 'aria-label': 'Full screen' }, pic('full'));
    const line = h('input', { type: 'range', min: 0, max: 1000, value: 0, 'aria-label': 'Position' }), time = h('span', null, '0:00');
    const bar = h('div', { class: 'ctl' }, snd, line, time, full);
    const el = h('div', { class: 'frame clip', tabindex: 0, role: 'group', 'aria-label': `Video from ${name}. Press Enter for controls.` }, video, big, bar);
    const c = el.clip = { el, video, held: false, asked: false, show, play };
    let hide, drag = false;
    function show(on, stay) {
      clearTimeout(hide); el.classList.toggle('shown', on); bar.inert = !on;
      if (on && !stay) hide = setTimeout(() => { if (drag || el.querySelector('.ctl :focus-visible, .big:focus-visible')) show(true); else show(false); }, 2800);
    }
    async function play() {
      video.muted = !sound;
      try { await video.play(); c.refused = false; } catch (e) {
        if (e.name !== 'NotAllowedError') return;
        // The browser may refuse sound, or refuse to start at all (battery saver on some phones).
        video.muted = true;
        try { await video.play(); } catch { c.refused = true; }
      }
      draw();
    }
    function draw() {
      const still = video.paused;
      big.replaceChildren(pic(still ? 'play' : 'pause')); big.setAttribute('aria-label', still ? 'Play' : 'Pause');
      snd.replaceChildren(pic(video.muted ? 'off' : 'on')); snd.setAttribute('aria-label', video.muted ? 'Turn sound on' : 'Turn sound off');
      // Only a video that won't start by itself keeps a play button on it.
      el.classList.toggle('waiting', still && (c.held || !auto() || c.refused === true));
    }
    big.onclick = () => { if (video.paused) { c.held = false; c.asked = true; if (playing && playing !== c) playing.video.pause(); playing = c; play(); show(true); } else { c.held = true; video.pause(); show(true, true); } };
    snd.onclick = () => { sound = video.muted; video.muted = !sound; if (video.paused) { c.held = false; c.asked = true; playing = c; play(); } draw(); show(true); };
    full.onclick = () => { if (video.requestFullscreen) video.requestFullscreen().catch(() => {}); else video.webkitEnterFullscreen?.(); };
    video.addEventListener('fullscreenchange', () => { video.controls = document.fullscreenElement === video; });
    line.oninput = () => { drag = true; if (video.duration) video.currentTime = line.value / 1000 * video.duration; show(true); };
    line.onchange = () => { drag = false; };
    video.ontimeupdate = () => { if (video.duration && !drag) line.value = video.currentTime / video.duration * 1000; time.textContent = clock(video.currentTime); };
    video.onplay = video.onpause = video.onvolumechange = draw;
    video.onloadedmetadata = () => { shape(el, video.videoWidth, video.videoHeight); draw(); };
    el.addEventListener('click', e => { if (!e.composedPath().some(x => x === bar || x === big)) show(!el.classList.contains('shown'), video.paused); });
    el.addEventListener('keydown', e => { if (e.target === el && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); show(true); big.focus(); } });
    shape(el, m.w, m.h); show(false); draw(); watch.observe(el);
    return el;
  }
  function photo(m, label) {
    const el = h('div', { class: 'frame' }, h('img', { src: '/media/' + m.id, alt: label, loading: 'lazy', onload: e => shape(el, e.target.naturalWidth, e.target.naturalHeight) }));
    shape(el, m.w, m.h);
    return el;
  }
  // In a post with several, the height glides from one shape to the next as you swipe.
  function glide(row) {
    const fit = () => {
      if (!row.clientWidth) return;
      const at = Math.max(0, row.scrollLeft / row.clientWidth), i = Math.min(row.children.length - 1, Math.floor(at)), a = row.children[i], b = row.children[i + 1] || a;
      row.style.height = a.offsetHeight + (b.offsetHeight - a.offsetHeight) * (at - i) + 'px';
    };
    row.addEventListener('scroll', fit, { passive: true }); row.addEventListener('shaped', fit);
    new ResizeObserver(fit).observe(row.children[0]);
  }
  // Reads the size before sharing, so posts open in the right shape without jumping.
  const measure = async file => {
    try {
      if (file.type.startsWith('image/')) { const b = await createImageBitmap(file); return [b.width, b.height]; }
      const v = h('video', { preload: 'metadata', muted: true }), url = URL.createObjectURL(file);
      try { return await new Promise((ok, no) => { v.onloadedmetadata = () => ok(v.videoWidth ? [v.videoWidth, v.videoHeight] : null); v.onerror = no; setTimeout(no, 4000); v.src = url; }); } finally { URL.revokeObjectURL(url); }
    } catch { return null; }
  };
  return { clip, photo, glide, measure };
})();
