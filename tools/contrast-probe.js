// The contrast probe's page half, loaded by tools/contrast_probe.py (a label must stand out from
// the bar or panel behind it, in every skin). `window.__contrast.read(skin)` wears the skin, lists every visible label (its text colour
// and the boxes its own text fills), then hides all text, so the screenshot taken next shows only what is painted
// behind each label: stripes, frames, grids and the 3D world included. The script compares the two.
window.__contrast = {
  hide: null,

  async read(skin) {
    this.hide?.remove();
    this.hide = null;
    const a = window.oogGame ?? window.oogChartRoom;

    if (a?.setSkin) await a.setSkin(skin);
    else document.querySelector(`[data-skin="${skin}"]`)?.click();
    await new Promise((res) => {
      setTimeout(res, 900);
    });

    const W = innerWidth,
      H = innerHeight;

    const name = (el) =>
      `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${[...el.classList].map((c) => `.${c}`).join('')}`;

    const where = (el) => {
      const path = [];

      for (let e = el; e && e !== document.body && path.length < 4; e = e.parentElement) {
        path.unshift(name(e));

        if (e.id) break;
      }

      return path.join(' > ');
    };

    const shown = (el, x, y) => {
      const top = document.elementFromPoint(x, y);

      return !top || top.contains(el) || el.contains(top);
    };

    // (every element hit-tested while the labels are read: a label the pointer passes through still shows)
    const hits = document.createElement('style');
    hits.textContent = '* { pointer-events: auto !important; }';
    document.head.appendChild(hits);

    const labels = [];

    for (const el of document.querySelectorAll('body *')) {
      if (el.closest('canvas, script, style, template, defs')) continue;
      const svgText = el instanceof SVGElement;

      if (svgText && !el.matches('text, tspan, textPath')) continue;
      const nodes = [...el.childNodes].filter((n) => n.nodeType === 3 && /[\p{L}\p{N}]/u.test(n.textContent));

      if (!nodes.length) continue;

      // (a disabled control may be faint: it says so)
      if (el.closest(':disabled, [aria-disabled="true"]')) continue;

      if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      const rects = [];
      const cs = getComputedStyle(el);

      // (inside its own border: a bar's text is clipped to the bar, and its edge is not behind the text)
      const box = el.getBoundingClientRect(),
        bw = (k) => (svgText ? 0 : parseFloat(cs[k]) || 0),
        inner = [
          box.left + bw('borderLeftWidth'),
          box.top + bw('borderTopWidth'),
          box.right - bw('borderRightWidth'),
          box.bottom - bw('borderBottomWidth'),
        ];

      // (and inside every ancestor that clips: a label scrolled out of its list is not shown)
      for (let e = el.parentElement; e && e !== document.body; e = e.parentElement) {
        const o = getComputedStyle(e);

        if (o.overflowX === 'visible' && o.overflowY === 'visible') continue;
        const c = e.getBoundingClientRect();
        inner[0] = Math.max(inner[0], c.left);
        inner[1] = Math.max(inner[1], c.top);
        inner[2] = Math.min(inner[2], c.right);
        inner[3] = Math.min(inner[3], c.bottom);
      }

      for (const n of nodes) {
        const r = document.createRange();
        r.selectNodeContents(n);

        for (const b of r.getClientRects()) {
          const x0 = Math.max(0, b.left, inner[0]),
            y0 = Math.max(0, b.top, inner[1]),
            x1 = Math.min(W, b.right, inner[2]),
            y1 = Math.min(H, b.bottom, inner[3]);

          if (x1 - x0 >= 2 && y1 - y0 >= 2 && shown(el, (x0 + x1) / 2, (y0 + y1) / 2))
            rects.push([x0 + 1, y0 + 1, x1 - 1, y1 - 1].map(Math.round)); // (a line box's edge may touch a border)
        }
      }

      if (!rects.length) continue;

      labels.push({
        at: where(el),
        text: nodes
          .map((n) => n.textContent.trim())
          .join(' ')
          .slice(0, 40),
        fg: svgText ? cs.fill : cs.color,
        size: parseFloat(cs.fontSize),
        bold: Number(cs.fontWeight) >= 700,
        // (a halo: a text shadow that the label is read against, over the 3D world)
        halo: cs.textShadow === 'none' ? null : cs.textShadow,
        rects: rects.slice(0, 8),
      });
    }

    hits.remove();

    this.hide = document.createElement('style');
    this.hide.textContent = `*, *::before, *::after { color: transparent !important; -webkit-text-fill-color: transparent !important;
      text-shadow: none !important; caret-color: transparent !important; text-decoration-color: transparent !important; }
      text, tspan, textPath { fill: transparent !important; stroke: transparent !important; }`;
    document.head.appendChild(this.hide);

    return labels;
  },
};
