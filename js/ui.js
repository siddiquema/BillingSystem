// Small UI helpers: modal, toast, confirm, busy state.
import { esc } from './lib/format.js';

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function toast(message, kind = 'ok') {
  const el = document.createElement('div');
  el.className = `toast toast-${kind}`;
  el.textContent = message;
  document.body.appendChild(el);
  setTimeout(() => el.classList.add('show'), 10);
  setTimeout(() => {
    el.classList.remove('show');
    setTimeout(() => el.remove(), 300);
  }, 3000);
}

/**
 * Open a modal. body is an HTMLElement or HTML string.
 * Returns { close, el }. Closing calls onClose once.
 */
export function openModal({ title, body, actions = [], wide = false, onClose }) {
  const wrap = document.createElement('div');
  wrap.className = 'modal-backdrop';
  wrap.innerHTML = `
    <div class="modal ${wide ? 'modal-wide' : ''}" role="dialog" aria-modal="true">
      <header class="modal-head">
        <h3>${esc(title)}</h3>
        <button class="btn btn-ghost modal-x" aria-label="Close">&times;</button>
      </header>
      <div class="modal-body"></div>
      <footer class="modal-foot"></footer>
    </div>`;
  const bodyEl = $('.modal-body', wrap);
  if (typeof body === 'string') bodyEl.innerHTML = body;
  else bodyEl.appendChild(body);

  const foot = $('.modal-foot', wrap);
  for (const a of actions) {
    const b = document.createElement('button');
    b.className = `btn ${a.className || 'btn-secondary'}`;
    b.textContent = a.label;
    b.addEventListener('click', async () => {
      if (a.onClick) {
        const keep = await a.onClick(api);
        if (keep === false) return;
      }
      if (!a.keepOpen) api.close();
    });
    foot.appendChild(b);
  }

  let closed = false;
  const api = {
    el: wrap,
    close() {
      if (closed) return;
      closed = true;
      document.removeEventListener('keydown', onKey);
      wrap.remove();
      onClose?.();
    },
  };
  const onKey = (e) => { if (e.key === 'Escape') api.close(); };
  document.addEventListener('keydown', onKey);
  $('.modal-x', wrap).addEventListener('click', () => api.close());
  wrap.addEventListener('click', (e) => { if (e.target === wrap) api.close(); });
  document.body.appendChild(wrap);
  return api;
}

export function confirmBox(message, okLabel = 'Yes, continue') {
  return new Promise((resolve) => {
    let answered = false;
    const m = openModal({
      title: 'Please confirm',
      body: `<p>${esc(message)}</p>`,
      actions: [
        { label: 'Cancel', className: 'btn-secondary', onClick: () => { answered = true; resolve(false); } },
        { label: okLabel, className: 'btn-danger', onClick: () => { answered = true; resolve(true); } },
      ],
      onClose: () => { if (!answered) resolve(false); },
    });
    return m;
  });
}

/** Re-run the current page (used after saving so the list shows fresh data). */
export function refresh() {
  window.dispatchEvent(new Event('hashchange'));
}

export function setBusy(button, busy, label = 'Working…') {
  if (!button) return;
  if (busy) {
    button.dataset.label = button.textContent;
    button.textContent = label;
    button.disabled = true;
  } else {
    button.textContent = button.dataset.label || button.textContent;
    button.disabled = false;
  }
}

/** Friendly message for Firebase errors. */
export function errorText(err) {
  const code = err?.code || '';
  if (code.includes('permission-denied')) return 'Permission denied. Check that you are signed in and the Firestore rules are published.';
  if (code.includes('unavailable')) return 'You appear to be offline. Changes will sync when the connection returns.';
  return err?.message || String(err);
}
