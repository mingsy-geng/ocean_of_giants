// The 3D app leaving the page (the shell swaps activities; docs/architecture.md sections 7 and 12): it
// saves as a page leaving did, aborts its life (every listener and frame it and its panels took), lets the audio
// device and the WebGL context go, and gives up the page's handles. The shell clears the DOM after it.
import type { App } from './app';

export function unmount3d(app: App): void {
  try {
    app.keepOnLeaving();
  } finally {
    app.life.abort();
    app.audio?.close();
    app.renderer?.dispose();
    app.renderer?.forceContextLoss();

    // the canvas keeps its lost context: the next 3D activity gets a fresh canvas, or it couldn't draw
    const canvas = app.renderer?.domElement;

    if (canvas?.isConnected) canvas.replaceWith(canvas.cloneNode(false));

    if (window.oogGame === app) window.oogGame = undefined;
    window.oog = undefined;
  }
}
