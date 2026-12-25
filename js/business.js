// Choosing and adding businesses on this login. Each business's data is kept apart in db.js.
// The chosen business is remembered on this device, so the same shop device opens the same one.
import * as db from './db.js';
import { openModal, errorText } from './ui.js';

const KEY = 'universal-exports-current-business';

export function rememberedBusinessId() {
  try { return localStorage.getItem(KEY); } catch { return null; }
}

/** Open a business. The app reloads the open page for it. */
export function switchBusiness(id) {
  db.setCurrentBusiness(id);
  try { localStorage.setItem(KEY, id); } catch { /* private mode: just not remembered */ }
  window.dispatchEvent(new Event('business-switched'));
}

/** Call after a business is renamed or created, so the switcher shows the new name. */
export function refreshBusinessList() {
  window.dispatchEvent(new Event('business-list-changed'));
}

/** Modal to create a business with its own empty data. Opens it when created. */
export function addBusiness() {
  const form = document.createElement('form');
  form.className = 'stack';
  form.innerHTML = `
    <p class="muted small">Each business keeps its own clients, products and services, bills, estimates, bill numbers, logo, banner and backup. Nothing is shared between businesses.</p>
    <label>Business name<input name="name" required maxlength="200" placeholder="e.g. Sri Murugan Traders"></label>
    <p class="error" id="biz-err"></p>`;
  const m = openModal({
    title: 'Add a business',
    body: form,
    actions: [
      { label: 'Cancel', className: 'btn-secondary' },
      {
        label: 'Create business', className: 'btn-primary', keepOpen: true,
        onClick: async (api) => {
          if (!form.reportValidity()) return false;
          try {
            const id = await db.createBusiness(form.name.value);
            api.close();
            switchBusiness(id);
          } catch (err) {
            form.querySelector('#biz-err').textContent = errorText(err);
            return false;
          }
        },
      },
    ],
  });
  m.el.querySelector('input').focus();
}
