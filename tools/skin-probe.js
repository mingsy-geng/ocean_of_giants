// The skin-coverage probe, run in the page by
// tools/skin-probe.ts: every token of the paper skin gets a colour of its own from a probe palette, then every
// element's computed colours are read. A colour that isn't a probe colour (or a mix of them, which carries alpha)
// came from a literal, not a token. Returns what it found.
(async () => {
  const skin = await (await fetch('data/skins/paper/skin.json')).json();
  const root = document.documentElement;
  const probe = new Set();
  let n = 0;

  for (const [k, v] of Object.entries(skin.tokens)) {
    if (!v.startsWith('#')) continue;

    // a distinct, unnatural colour per token: magenta to green ramps, never a paper colour
    const r = 200 + (n % 7) * 7,
      g = 10 + (Math.floor(n / 7) % 7) * 9,
      b = 190 + Math.floor(n / 49) * 9;

    n++;
    root.style.setProperty(`--${k}`, `rgb(${r}, ${g}, ${b})`);
    probe.add(`${r},${g},${b}`);
  }

  await new Promise((res) => {
    setTimeout(res, 600);
  });

  const props = [
    'color',
    'background-color',
    'border-top-color',
    'border-bottom-color',
    'border-left-color',
    'border-right-color',
    'outline-color',
  ];

  // fill and stroke paint SVG only; form controls keep the browser's own look (paper does too: a skin may style them)
  const svgProps = ['fill', 'stroke'];
  const bad = new Map();
  const rgbs = (s) => [...s.matchAll(/rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)/g)];

  for (const el of document.querySelectorAll('body *')) {
    if (el.closest('canvas, svg defs')) continue;

    if (el.matches('input, select, option, textarea')) continue;
    const cs = getComputedStyle(el);

    for (const p of el instanceof SVGElement ? [...props, ...svgProps] : props) {
      const v = cs.getPropertyValue(p);

      for (const m of rgbs(v)) {
        const a = m[4] === undefined ? 1 : Number(m[4]);

        if (a === 0) continue;
        const key = `${Math.round(m[1])},${Math.round(m[2])},${Math.round(m[3])}`;

        // a translucent probe colour keeps its rgb; currentColor and inherited text are probe colours too
        if (probe.has(key) || (key === '0,0,0' && a < 1)) continue;

        // an svg's, a group's or a line's fill paints nothing of its own (the browser's default black)
        if (p === 'fill' && key === '0,0,0' && el.matches('svg, g, line, polyline')) continue;
        const id = `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${el.getAttribute('class') ? '.' + el.getAttribute('class').split(' ').join('.') : ''} ${p} ${v}`;
        bad.set(id, (bad.get(id) ?? 0) + 1);
      }
    }
  }

  return {
    tokens: n,
    elements: document.querySelectorAll('body *').length,
    literals: [...bad.keys()].slice(0, 40),
    count: bad.size,
  };
})();
