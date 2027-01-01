'use strict';
// Light or dark, chosen in the menu and remembered here. Loaded in the head so a page never flashes the wrong colour.
window.theme = (() => {
  const COLOUR = { light: '#ffffff', dark: '#111827' };
  let now = 'light';
  try { if (localStorage.getItem('theme') === 'dark') now = 'dark'; } catch { /* private window */ }
  const paint = () => {
    document.documentElement.classList.toggle('dark', now === 'dark');
    document.querySelector('meta[name=theme-color]').content = COLOUR[now];
  };
  paint();
  return {
    dark: () => now === 'dark',
    flip() { now = now === 'dark' ? 'light' : 'dark'; try { localStorage.setItem('theme', now); } catch { /* private window */ } paint(); }
  };
})();
