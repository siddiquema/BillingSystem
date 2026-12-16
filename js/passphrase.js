// Asks the user for a backup passphrase in a modal. Resolves to the passphrase, or null if cancelled.
import { openModal } from './ui.js';
import { esc } from './lib/format.js';

export function askPassphrase({ title, message, confirm = false }) {
  return new Promise((resolve) => {
    const form = document.createElement('form');
    form.className = 'stack';
    form.innerHTML = `
      <p class="muted small">${esc(message)}</p>
      <label>Passphrase<input type="password" name="p1" autocomplete="new-password" required minlength="8"></label>
      ${confirm ? '<label>Type it again<input type="password" name="p2" autocomplete="new-password" required minlength="8"></label>' : ''}
      <p class="error" id="pp-err"></p>`;
    let done = false;
    const finish = (value) => { if (!done) { done = true; resolve(value); } };
    const m = openModal({
      title,
      body: form,
      actions: [
        { label: 'Cancel', className: 'btn-secondary', onClick: () => finish(null) },
        {
          label: 'Continue', className: 'btn-primary', keepOpen: true,
          onClick: (api) => {
            const p1 = form.p1.value;
            const p2 = confirm ? form.p2.value : p1;
            if (!form.reportValidity()) return false;
            if (p1 !== p2) { form.querySelector('#pp-err').textContent = 'The two passphrases do not match.'; return false; }
            finish(p1);
            api.close();
          },
        },
      ],
      onClose: () => finish(null),
    });
    m.el.querySelector('input').focus();
  });
}
