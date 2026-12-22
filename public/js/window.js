'use strict';
/* Desktop app window: drag it from any empty spot, resize it with the bottom-left grip. */
(() => {
  if (!APP?.drag) return;
  // Things you click, type in, select or scroll — everything else moves the window.
  const NO_DRAG = 'input, textarea, select, button, a, label, .combo, .sl, .log, .res, .pop, .grip, [contenteditable], .acc-list, .modal-bg';
  let drag = null;

  const onScrollbar = (el, e) => {
    if (!(el instanceof Element)) return false;
    const r = el.getBoundingClientRect();
    return (el.scrollHeight > el.clientHeight && e.clientX >= r.left + el.clientLeft + el.clientWidth) ||
           (el.scrollWidth > el.clientWidth && e.clientY >= r.top + el.clientTop + el.clientHeight);
  };

  document.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.pointerType === 'touch' || e.target.closest(NO_DRAG) || onScrollbar(e.target, e)) return;
    drag = { x: e.screenX, y: e.screenY, id: e.pointerId, el: e.target, started: false };
    APP.drag('start'); // the app remembers where the press happened; nothing moves until you actually drag
  });
  document.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.started) {
      if (Math.abs(e.screenX - drag.x) + Math.abs(e.screenY - drag.y) < 4) return; // a click, not a drag
      drag.started = true;
      try { drag.el.setPointerCapture(drag.id); } catch {}
      document.body.classList.add('dragging');
    }
    APP.drag('move');
  });
  const endDrag = () => {
    if (drag?.started) { APP.drag('end'); document.body.classList.remove('dragging'); }
    drag = null;
  };
  document.addEventListener('pointerup', endDrag);
  document.addEventListener('pointercancel', endDrag);
  // a drag must not turn into a click on whatever is under the mouse
  document.addEventListener('click', (e) => { if (document.body.classList.contains('dragging')) e.stopPropagation(); }, true);

  // ---------- resize grip (bottom-left corner) ----------
  const grip = $('grip');
  grip.hidden = false;
  let rs = null;
  grip.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    rs = e.pointerId;
    grip.setPointerCapture(rs);
    document.body.classList.add('resizing');
    APP.resize('start');
  });
  grip.addEventListener('pointermove', (e) => { if (rs === e.pointerId) APP.resize('move'); });
  const endResize = () => { if (rs === null) return; rs = null; document.body.classList.remove('resizing'); APP.resize('end'); };
  grip.addEventListener('pointerup', endResize);
  grip.addEventListener('pointercancel', endResize);
})();
