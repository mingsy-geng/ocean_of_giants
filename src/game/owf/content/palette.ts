// The colours the chart view and the HUD's legend share: a site's stage and a
// cable's phase. They are the skin's chart palette: tokens (`--site-<stage>`, `--cable-<phase>`), so a
// skin recolours both adapters; the paper values are in present/theme/paper.css.
export const SITE_COLORS = {
  future: 'site-future',
  monopile: 'site-monopile',
  tp: 'site-tp',
  building: 'site-building',
  installed: 'site-installed',
  live: 'site-live',
} satisfies Record<string, string>;

export const CABLE_COLORS = {
  planned: 'cable-planned',
  laid: 'cable-laid',
  buried: 'cable-buried',
  live: 'cable-live',
  damaged: 'cable-damaged',
} satisfies Record<string, string>;
