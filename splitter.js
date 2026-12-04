'use strict';
// splitter.js: a bar between two panels that you drag to resize one of them,
// or move with the arrow keys once it has focus. Taken from python-editor's
// makeSplitter (app.js), made self-contained so other apps can copy it.
//
//   makeSplitter(bar, {
//     kind: 'v',                    // 'v': an upright bar (resizes a width); 'h': a level bar (a height)
//     variable: '--side-w',         // the CSS custom property on <html> that holds the panel's size
//     measure: e => …,              // the size, in pixels, for a pointer event's position
//     limits: () => ({ min, max }), // the smallest and largest size allowed just now
//     size: 240,                    // optional: the size to start with
//     changed: size => …,           // optional: called at the end of a drag or key press (to save it)
//     moved: size => …,             // optional: called on every move (for example to refresh an editor)
//   });
//
// The bar needs the classes "splitter splitter-v" (or "splitter-h"); the
// styles are in the app's CSS (see text-editor's style.css, "Splitters").

function makeSplitter(bar, { kind, variable, measure, limits, size = null, changed = null, moved = null }) {
  const root = document.documentElement;
  const current = () => parseFloat(getComputedStyle(root).getPropertyValue(variable)) || 0;
  let grab = 0;   // where on the bar it was grabbed, so it doesn't jump by that much

  function apply(want, done) {
    const { min, max } = limits();
    const px = Math.round(Math.max(min, Math.min(max, want)));
    root.style.setProperty(variable, px + 'px');
    if (moved)
      moved(px);
    if (done && changed)
      changed(px);
  }

  if (size > 0)
    apply(size, false);

  bar.setAttribute('role', 'separator');
  bar.setAttribute('aria-orientation', kind === 'v' ? 'vertical' : 'horizontal');
  if (!bar.hasAttribute('tabindex'))
    bar.tabIndex = 0;

  bar.addEventListener('pointerdown', e => {
    if (e.button !== 0)
      return;
    e.preventDefault();
    grab = measure(e) - current();
    bar.setPointerCapture(e.pointerId);
    bar.classList.add('dragging');
    document.body.classList.add('resizing', 'resizing-' + kind);
  });
  bar.addEventListener('pointermove', e => {
    if (bar.hasPointerCapture(e.pointerId))
      apply(measure(e) - grab, false);
  });
  const end = e => {
    if (!bar.hasPointerCapture(e.pointerId))
      return;
    bar.releasePointerCapture(e.pointerId);
    bar.classList.remove('dragging');
    document.body.classList.remove('resizing', 'resizing-v', 'resizing-h');
    apply(measure(e) - grab, true);
  };
  bar.addEventListener('pointerup', end);
  bar.addEventListener('pointercancel', end);

  // An arrow key moves the bar 16 pixels
  bar.addEventListener('keydown', e => {
    const steps = kind === 'v' ? { ArrowLeft: -16, ArrowRight: 16 } : { ArrowUp: 16, ArrowDown: -16 };
    if (!(e.key in steps))
      return;
    e.preventDefault();
    apply(current() + steps[e.key], true);
  });
}
