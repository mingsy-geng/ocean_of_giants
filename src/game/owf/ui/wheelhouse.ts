// The card's portrait: the wheelhouse window (a rounded rectangle in a brass rim). The horizon rolls with the
// ship, the sky follows the hour and the weather, wave glints drift past, stars at night; the captain stands in it;
// the on-air light shows while they talk.
import { vesselOf, wx } from '../queries';
import type { UiContext } from '../../../present/ui/context';
import { colour } from '../../../present/theme/palette';
import { inFolder } from '../../../platform/content';
import { found } from '../../../kernel';

type Portrait = HTMLImageElement & { headTop?: number };

const images: Record<string, Portrait> = {};

function image(id: string): Portrait {
  if (!images[id]) {
    const im: Portrait = new Image();
    im.onload = () => {
      im.headTop = headTop(im);
    };

    im.src = inFolder('portraits', `${id}_neutral.webp`);
    images[id] = im;
  }

  return images[id];
}

export function drawWheelhouse(canvas: HTMLCanvasElement, ctx: UiContext, id: string, t: number): void {
  const g = found(canvas.getContext('2d'), "the wheelhouse's drawing"),
    W = canvas.width,
    H = canvas.height,
    game = ctx.game(),
    w = wx(game);

  const onshore = id !== 'tow' && vesselOf(game, id).onshore;
  const roll = ctx.view.roll(id) * 3 + Math.sin(t * 0.5) * 0.01;

  const night = ctx.view.night,
    cloud = Math.min(1, Math.max(0, (w.u10 - 5) / 10));

  const mix = (a: number[], b: number[], k: number) => a.map((v, i) => Math.round(v + (b[i] - v) * k)),
    rgb = (c: number[]) => `rgb(${c[0]},${c[1]},${c[2]})`;

  let skyTop = mix([95, 160, 205], [12, 24, 48], night),
    skyLow = mix([205, 227, 228], [28, 50, 80], night);

  skyTop = mix(skyTop, [120, 132, 140], cloud * 0.6 * (1 - night));
  skyLow = mix(skyLow, [170, 180, 184], cloud * 0.6 * (1 - night));

  const sea = onshore
    ? mix([214, 190, 140], [60, 52, 40], night)
    : mix(mix([31, 124, 130], [10, 40, 56], night), [60, 90, 100], cloud * 0.4); // the crew looks at the dunes

  const R = 16,
    inset = 5;

  g.save();
  g.clearRect(0, 0, W, H);
  g.beginPath();
  g.roundRect(inset, inset, W - 2 * inset, H - 2 * inset, R);
  g.clip();
  // the window: sky, sea and the horizon rolling with the ship; wave glints drifting past; stars at night
  g.save();
  g.translate(W / 2, H * 0.6);
  g.rotate(roll);
  g.translate(-W / 2, -H * 0.6);
  const sky = g.createLinearGradient(0, 0, 0, H * 0.6);
  sky.addColorStop(0, rgb(skyTop));
  sky.addColorStop(1, rgb(skyLow));
  g.fillStyle = sky;
  g.fillRect(-40, -40, W + 80, H * 0.6 + 40);
  g.fillStyle = rgb(sea);
  g.fillRect(-40, H * 0.6, W + 80, H);
  g.strokeStyle = `rgba(255,255,255,${0.35 - night * 0.2})`;
  g.lineWidth = 1.5;

  if (!onshore)
    for (let i = 0; i < 7; i++) {
      const y = H * 0.64 + (i % 3) * 10,
        x = ((i * 47 + t * (12 + 4 * w.hs)) % (W + 40)) - 20;

      g.beginPath();
      g.moveTo(x, y);
      g.quadraticCurveTo(x + 7, y - 3 - w.hs, x + 14, y);
      g.stroke();
    }

  if (night > 0.5) {
    g.fillStyle = colour('x-fff0c8', 0.7);

    for (let i = 0; i < 10; i++) g.fillRect((i * 37) % W, (i * 23) % (H * 0.5), 1.5, 1.5);
  }

  g.restore();
  // the captain: the width of the window, the top of the head just under its top edge
  const img = image(id);

  if (img.complete && img.naturalWidth) {
    const s = (W - 2 * inset) / img.naturalWidth,
      ih = img.naturalHeight * s;

    let y = inset + 10 - (img.headTop ?? 0) * s;

    if (y + ih < H - inset) y = H - inset - ih; // a short bust: stand it on the sill
    g.drawImage(img, inset, y, W - 2 * inset, ih);
  }

  const gl = g.createLinearGradient(0, 0, W, H);
  gl.addColorStop(0, colour('surface-bright', 0.14));
  gl.addColorStop(0.35, colour('surface-bright', 0.0));
  g.fillStyle = gl;
  g.fillRect(0, 0, W, H);
  const v = g.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, H * 0.75);
  v.addColorStop(0, colour('x-000000', 0.0));
  v.addColorStop(1, colour('x-0a141e', 0.3));
  g.fillStyle = v;
  g.fillRect(0, 0, W, H);
  g.restore();
  // the brass rim with its rivets
  g.lineWidth = 7;
  g.strokeStyle = colour('x-b8893a');
  g.beginPath();
  g.roundRect(inset, inset, W - 2 * inset, H - 2 * inset, R);
  g.stroke();
  g.lineWidth = 2.5;
  g.strokeStyle = colour('ink');
  g.beginPath();
  g.roundRect(1.5, 1.5, W - 3, H - 3, R + 3);
  g.stroke();
  g.beginPath();
  g.roundRect(inset + 4, inset + 4, W - 2 * inset - 8, H - 2 * inset - 8, R - 4);
  g.stroke();
  g.fillStyle = colour('x-e9c77b');

  for (const [x, y] of [
    [11, 11],
    [W - 11, 11],
    [11, H - 11],
    [W - 11, H - 11],
    [W / 2, 6],
    [W / 2, H - 6],
  ] as const) {
    g.beginPath();
    g.arc(x, y, 2.4, 0, Math.PI * 2);
    g.fill();
  }

  if (ctx.audio.speaker === id && ctx.audio.voiceLevel() > 0.08) {
    // on air
    g.fillStyle = colour('x-f26b21');
    g.beginPath();
    g.arc(W - 22, 24, 7, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = colour('ink');
    g.lineWidth = 2;
    g.stroke();
  }
}

// The first row of a portrait with any opacity: the top of the captain's head (or hat).
function headTop(im: HTMLImageElement): number {
  const c = document.createElement('canvas');
  c.width = im.naturalWidth;
  c.height = im.naturalHeight;
  const g = found(c.getContext('2d'), 'a portrait canvas');
  g.drawImage(im, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height).data;

  for (let y = 0; y < c.height; y++)
    for (let x = 0; x < c.width; x += 2) if (d[(y * c.width + x) * 4 + 3] > 40) return y;

  return 0;
}
