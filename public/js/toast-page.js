'use strict';
/* Corner notification window: shown while the app is hidden in the tray. */
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const APP = window.apathy;
const s = document.createElement('script'); s.src = 'js/toast.js'; document.head.appendChild(s);
s.onload = () => {
  const box = $('toasts');
  APP.onToast((d) => renderToast(box, d.title, d.msg, {
    ...d.opts,
    onCopy: (c) => APP.copy(c),
    onAction: (id) => APP.toastAction(id),
    onOpen: () => APP.toastAction('open'),
  }));
  // tell the main process how tall the stack is, so the window hugs it (0 = hide)
  const report = () => APP.toastSize(box.children.length ? box.offsetHeight + 16 : 0);
  new ResizeObserver(report).observe(box);
  new MutationObserver(report).observe(box, { childList: true });
  APP.toastReady();
};
