// Titles without artwork get their own modernist poster, drawn from the name with plain shapes.
(() => {
  // background, main shape, second shape, text
  const INK = [['#1F2A6B', '#FF7A59', '#FFD166', '#FFFFFF'], ['#F2C230', '#D7263D', '#1B1B3A', '#1B1B3A'], ['#0E6E78', '#F7F3E8', '#FF9F68', '#FFFFFF'], ['#C9243F', '#FFC83D', '#FFFFFF', '#FFFFFF'], ['#DCE6F2', '#2B59C3', '#E4433F', '#14213D'], ['#3A1D4F', '#F25F8B', '#8FD6E8', '#FFFFFF'], ['#F4A7B9', '#7A1737', '#FFFFFF', '#4A0D22'], ['#22252B', '#6FB7FF', '#F4F4F6', '#FFFFFF']];
  const range = n => Array.from({ length: n }, (_, i) => i);
  // Each scene fills a w by h area.
  const SCENE = [
    (w, h, a, b) => `<path d="M0 ${h * .1}L${w} ${h * .42}V${h * 1.02}H${w * .55}z" fill="${a}"/><circle cx="${w * .74}" cy="${h * .72}" r="${h * .19}" fill="${b}"/>`,
    (w, h, a, b, g) => `<circle cx="${w / 2}" cy="${h * .56}" r="${h * .38}" fill="${a}"/>` + range(4).map(i => `<rect y="${h * (.6 + i * .1)}" width="${w}" height="${h * (.018 + i * .012)}" fill="${g}"/>`).join('') + `<circle cx="${w * .14}" cy="${h * .15}" r="${h * .06}" fill="${b}"/>`,
    (w, h, a, b) => range(6).map(i => `<rect x="${w * i / 6}" y="${h * (.92 - i * .13)}" width="${w / 6 + .5}" height="${h}" fill="${a}"/>`).join('') + `<circle cx="${w * .27}" cy="${h * .3}" r="${h * .15}" fill="${b}"/>`,
    (w, h, a, b, g) => [1, .8, .6, .4, .2].map((k, i) => `<circle cx="0" cy="${h}" r="${h * .98 * k}" fill="${[a, g, b, g, a][i]}"/>`).join('') + (w > h * 1.4 ? [1, .8, .6, .4, .2].map((k, i) => `<circle cx="${w}" cy="0" r="${h * .98 * k}" fill="${[a, g, b, g, a][i]}"/>`).join('') : ''),
    (w, h, a, b, g) => [a, g, b, g, a].map((c, i) => `<rect x="${w * (.1 + i * .08)}" y="${h * (.16 + i * .085)}" width="${w * (.8 - i * .16)}" height="${h * (.84 - i * .085)}" fill="${c}"/>`).join(''),
    (w, h, a, b) => range(3).map(i => `<path d="M0 ${h * (.42 + i * .2)}${range(4).map(n => `q${w / 8} ${(n % 2 ? 1 : -1) * h * .16} ${w / 4} 0`).join('')}V${h}H0z" fill="${i % 2 ? b : a}" opacity="${i ? 1 : .55}"/>`).join('') + `<circle cx="${w * .3}" cy="${h * .2}" r="${h * .1}" fill="${b}"/>`,
    (w, h, a, b) => [.34, .62, .48, .8, .55, .7, .38].map((k, i) => `<rect x="${w * i / 7}" y="${h * (1 - k)}" width="${w / 7 + .5}" height="${h * k}" fill="${i % 3 === 1 ? b : a}"/>`).join(''),
    (w, h, a, b) => range(Math.ceil(w / 34) + 4).map(i => `<path d="M${i * 34 - 110} ${h}l${h * .55} ${-h}h15l${-h * .55} ${h}z" fill="${i % 3 ? a : b}"/>`).join('') ];
  const seed = s => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.codePointAt(0), 16777619); h ^= h >>> 15; h = Math.imul(h, 2246822507); return (h ^ h >>> 13) >>> 0; };
  const pick = s => { const n = seed(s); return { c: INK[n % INK.length], f: SCENE[(n >>> 6) % SCENE.length], flip: n >>> 20 & 1 }; };
  const uri = svg => 'data:image/svg+xml,' + encodeURIComponent(svg);
  window.poster = {
    colour: s => { const { c } = pick(s); return [c[0], c[3]]; },
    tall(s) { const { c: [g, a, b], f, flip } = pick(s); return uri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 300"><rect width="200" height="300" fill="${g}"/><clipPath id="c"><rect width="200" height="196"/></clipPath><g clip-path="url(#c)"${flip ? ' transform="matrix(-1 0 0 1 200 0)"' : ''}>${f(200, 196, a, b, g)}</g></svg>`); },
    wide(s) { const { c: [g, a, b], f } = pick(s); return uri(`<svg xmlns="http://www.w3.org/2000/svg" width="1060" height="260" viewBox="0 0 1060 260"><rect width="1060" height="260" fill="${g}"/>${f(1060, 260, a, b, g)}</svg>`); }
  };
})();
