// The copilot's hands: it plays a plan's steps (plan.ts) on the Chart Room's real controls, as a player would,
// slowly enough to follow. A ghost pointer glides to each button and clicks it (a real click: the room's own handler
// runs), types into a field, clicks the chart or drags across it (pointer events on the canvas, at the chart point's
// place on screen), or presses a key; a caption says what each move is. Faster, or finish now (the rest without the
// show), or stop. The player's own clicks are held off while it plays (a shield under the copilot's panel).
import { draw, html } from '../../../../present/ui/kit';
import type { ChartPoint } from '../../content';
import type { Step, Target } from './plan';

/** What the driver needs of the chart: where a chart point is on screen, and its canvas. */
export interface DriverChart {
  canvas: HTMLCanvasElement;
  /** The point's place on the page (client px). */
  clientOf(p: ChartPoint): [number, number];
}

const sleep = (ms: number): Promise<void> =>
  new Promise((res) => {
    setTimeout(res, ms);
  });

/** The first shown element matching a target: its text exactly, else containing it. */
export function findTarget(t: Target): HTMLElement | null {
  const root = t.in ? findTarget(t.in) : document;

  if (!root) return null;

  const all = [...root.querySelectorAll<HTMLElement>(t.css)].filter(
    (e) => e.getClientRects().length > 0 && !e.closest('.hidden'),
  );

  if (t.text == null) return all[0] ?? null;

  const want = t.text,
    text = (e: HTMLElement) => (e.textContent ?? '').replace(/\s+/g, ' ').trim();

  return all.find((e) => text(e) === want) ?? all.find((e) => text(e).includes(want)) ?? null;
}

export class Driver {
  private ghost: HTMLElement;
  private say: HTMLElement;
  private shield: HTMLElement;
  /** 1: the show; 2: faster; 0: no show (the rest done at once). */
  private pace = 1;
  private stopped = false;
  private at: [number, number] = [innerWidth / 2, innerHeight / 2];

  /** `room`: where the shield, the pointer and its caption go (the room's own stacking: over its panels). */
  constructor(
    private chart: DriverChart,
    room: HTMLElement,
  ) {
    this.shield = Object.assign(document.createElement('div'), { id: 'cp-shield', className: 'hidden' });
    this.ghost = Object.assign(document.createElement('div'), { id: 'cp-ghost', className: 'hidden' });
    draw(
      this.ghost,
      html`<svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true"><path d="M3 2 L3 19 L8 14.5 L11.5 22 L14.5 20.6 L11 13.2 L17.5 13 Z"/></svg>`,
    );
    this.say = Object.assign(document.createElement('div'), { id: 'cp-say', className: 'hidden' });
    room.append(this.shield, this.ghost, this.say);
  }

  remove(): void {
    this.shield.remove();
    this.ghost.remove();
    this.say.remove();
  }

  faster(): void {
    this.pace = 2;
  }

  /** The rest at once, without the show. */
  finishNow(): void {
    this.pace = 0;
  }

  stop(): void {
    this.stopped = true;
  }

  /** Play the steps; resolves with null when done, or why it stopped. `onStep`: the step being played. */
  async run(steps: readonly Step[], onStep: (i: number, s: Step) => void): Promise<string | null> {
    this.pace = 1;
    this.stopped = false;
    this.shield.classList.remove('hidden');
    this.ghost.classList.remove('hidden');

    try {
      for (const [i, s] of steps.entries()) {
        if (this.stopped) return 'stopped';
        onStep(i, s);
        const why = await this.play(s);

        if (why) return why;
      }

      return null;
    } finally {
      this.shield.classList.add('hidden');
      this.ghost.classList.add('hidden');
      this.say.classList.add('hidden');
    }
  }

  private wait(ms: number): Promise<void> {
    return this.pace ? sleep(ms / this.pace) : Promise.resolve();
  }

  private async play(s: Step): Promise<string | null> {
    switch (s.do) {
      case 'click':
      case 'type': {
        // (a card already open: its button would close it)
        if (s.do === 'click' && s.unless && document.querySelector(s.unless)) return null;
        const el = await this.find(s.at);

        // (a close button on no card: nothing to close)
        if (!el) return s.at.css.includes('[data-close]') ? null : `couldn't find “${s.at.text ?? s.at.css}”`;

        await this.glide(centre(el), s.say);

        if (s.do === 'type' && el instanceof HTMLInputElement) {
          el.focus();
          el.value = s.value;
          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
          await this.wait(500);
          // (let go of the field: the room holds a card still while a number is being typed in it)
          el.blur();
        } else {
          this.ripple();
          el.click();
        }

        await this.wait(650);

        return null;
      }

      case 'tap': {
        const xy = this.chart.clientOf(s.on);

        await this.glide(xy, s.say);
        this.ripple();
        this.pointer('pointerdown', xy, 1);
        this.pointer('pointerup', xy, 0);
        await this.wait(500);

        return null;
      }

      case 'drag': {
        const a = this.chart.clientOf(s.from),
          b = this.chart.clientOf(s.to);

        await this.glide(a, s.say);
        this.pointer('pointerdown', a, 1);
        const n = this.pace ? 24 : 2;

        for (let k = 1; k <= n; k++) {
          const xy: [number, number] = [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n];
          this.pointer('pointermove', xy, 1);
          this.place(xy);
          await this.wait(40);
        }

        this.pointer('pointerup', b, 0);
        await this.wait(600);

        return null;
      }

      case 'key':
        this.caption(s.say);
        await this.wait(500);
        dispatchEvent(new KeyboardEvent('keydown', { key: s.key, bubbles: true }));
        await this.wait(600);

        return null;
    }
  }

  /** A target, waiting a moment for a card to draw it. */
  private async find(t: Target): Promise<HTMLElement | null> {
    for (let k = 0; k < 12; k++) {
      const el = findTarget(t);

      if (el) return el;
      await sleep(100);
    }

    return null;
  }

  private async glide(xy: [number, number], say: string): Promise<void> {
    this.caption(say);
    const far = Math.hypot(xy[0] - this.at[0], xy[1] - this.at[1]);

    this.ghost.style.transitionDuration = this.pace ? `${Math.min(900, 250 + far * 0.6) / this.pace}ms` : '0ms';
    this.place(xy);
    await this.wait(Math.min(900, 250 + far * 0.6) + 250);
  }

  private place([x, y]: [number, number]): void {
    this.at = [x, y];
    this.ghost.style.transform = `translate(${x - 3}px, ${y - 2}px)`;
    this.say.style.transform = `translate(${Math.min(innerWidth - 300, x + 22)}px, ${y + 22}px)`;
  }

  private caption(text: string): void {
    this.say.textContent = text;
    this.say.classList.remove('hidden');
  }

  /** A ring where the pointer clicks (the Web Animations API: no frame of the game's loop). */
  private ripple(): void {
    const ring = Object.assign(document.createElement('i'), { className: 'cp-ripple' });

    this.ghost.append(ring);
    ring.animate(
      [
        { transform: 'scale(0.3)', opacity: 1 },
        { transform: 'scale(1.4)', opacity: 0 },
      ],
      { duration: this.pace ? 520 / this.pace : 1, easing: 'ease-out' },
    ).onfinish = () => ring.remove();
  }

  /** A pointer event on the chart's canvas, as the mouse would send it. */
  private pointer(type: string, [x, y]: [number, number], buttons: number): void {
    this.chart.canvas.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        clientX: x,
        clientY: y,
        button: 0,
        buttons,
        pointerId: 1,
        pointerType: 'mouse',
        isPrimary: true,
      }),
    );
  }
}

const centre = (el: HTMLElement): [number, number] => {
  const r = el.getBoundingClientRect();

  return [r.left + r.width / 2, r.top + r.height / 2];
};
