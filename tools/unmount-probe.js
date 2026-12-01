// "Unmount is clean": in a page already booted, count the listeners on the window
// and the document still alive (added, not removed, their signal not aborted), the frame loop's subscribers and the
// page's elements; then mount and unmount each activity again and again through the shell, and count again.
(async () => {
  const live = new Set();

  const add = EventTarget.prototype.addEventListener,
    remove = EventTarget.prototype.removeEventListener;

  EventTarget.prototype.addEventListener = function (type, fn, opts) {
    if (this === window || this === document) {
      const rec = { target: this, type, fn };
      live.add(rec);
      const signal = opts instanceof Object ? opts.signal : undefined;
      signal?.addEventListener('abort', () => live.delete(rec), { once: true });

      if (opts instanceof Object && opts.once) add.call(this, type, () => live.delete(rec), { once: true });
    }

    return add.call(this, type, fn, opts);
  };

  EventTarget.prototype.removeEventListener = function (type, fn, opts) {
    for (const r of live) if (r.target === this && r.type === type && r.fn === fn) live.delete(r);

    return remove.call(this, type, fn, opts);
  };

  const wait = (ms) =>
    new Promise((r) => {
      setTimeout(r, ms);
    });

  const count = () => ({
    listeners: live.size,
    frames: window.oogShell.frames.size,
    elements: document.getElementsByTagName('*').length,
  });

  const shell = window.oogShell;
  const out = {};

  for (const [name, q, n, ms] of [
    ['menu', '', 8, 1500],
    ['chartroom', '?mode=develop&new=1&seed=7', 8, 3500],
    ['world', '?mode=classic&seed=7', 3, 9000],
  ]) {
    await shell.open(q, false);
    await wait(ms);
    const first = count();

    // there and back: to another activity, then to this one again
    for (let i = 0; i < n; i++) {
      await shell.open(q ? '' : '?mode=develop&seed=7', false);
      await wait(q ? 1500 : 3500);
      await shell.open(q, false);
      await wait(ms);
    }

    out[name] = { cycles: n, first, last: count() };
  }

  return out;
})();
