import { nextFrame } from '../present/lifecycle';

// The loading screen (index.html #loading): the bar, the step and a tip while the world is built.
const TIPS = [
  'In the Chart Room, the Tutorial button at the top gives a spoken tour of the room, any time.',
  'Start the lidar and the bird counts early: they take a year or two whatever you pay.',
  'The ledger prices every stroke on the Drawing Board; the ? beside a number says why.',
  'The board is the next week at a glance: the curves are the forecast, the bars each vessel’s plan, green where the weather lets her work.',
  'Right-click a site for its jobs: who does each, and Next or Queue to choose what each vessel does there.',
  'Sounder surveys before anyone piles or lays cable: unmapped seabed stays under the chart’s fog.',
  'Crews change every two weeks: a port call does it, or the crew boats run out to them.',
  'A GO commits a whole task. The dial is the forecast’s confidence that the weather holds for it.',
  'Keys 1 to 5 set the speed; space pauses. Zoom right out for the chart.',
  'Piling is loud: a bubble curtain and a soft start keep the porpoises’ hearing safe, and the consent kept.',
  'In a storm call you choose who runs for the harbour. Those without a berth anchor inside the breakwaters.',
];

export interface Loading {
  set(f: number, text?: string): void;
  /** Let the page show the latest step. */
  paint(): Promise<void>;
  done(): void;
}

export function loadingScreen(): Loading {
  const el = document.getElementById('loading'),
    fill = document.getElementById('ldFill'),
    step = document.getElementById('ldStep'),
    tip = document.getElementById('ldTip');

  if (tip) tip.textContent = TIPS[Math.floor(Math.random() * TIPS.length)] ?? '';

  const L: Loading = {
    set(f, text) {
      if (fill) fill.style.width = `${Math.round(f * 100)}%`;

      if (text && step) step.textContent = text;
    },
    paint: () =>
      new Promise((r) => {
        void nextFrame().then(() => setTimeout(r, 0));
      }),
    done() {
      L.set(1, 'Ready');
      el?.classList.add('done');
      setTimeout(() => el?.remove(), 900);
    },
  };

  return L;
}
