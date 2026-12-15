// Client details: list, add, edit, delete.
import * as db from '../db.js';
import { STATES, stateName } from '../lib/tax.js';
import { esc, money } from '../lib/format.js';
import { openModal, toast, confirmBox, errorText, refresh, $ } from '../ui.js';

export async function render(root) {
  const [clients, docs] = await Promise.all([db.list('clients'), db.list('documents')]);
  const billed = {};
  for (const d of docs) {
    if (d.docType === 'invoice' && d.generated && d.client?.clientId) {
      billed[d.client.clientId] = (billed[d.client.clientId] || 0) + (d.totals?.total || 0);
    }
  }
  clients.sort((a, b) => (a.name || '').localeCompare(b.name || ''));

  root.innerHTML = `
    <div class="toolbar">
      <input class="search" id="q" placeholder="Search name, phone, GSTIN…">
      <button class="btn btn-primary" id="add">+ Add client</button>
    </div>
    <div class="card table-wrap">
      <table class="table">
        <thead><tr><th>Name</th><th class="hide-sm">Phone</th><th class="hide-sm">Email</th><th class="hide-sm">GSTIN</th><th class="hide-sm">State</th><th class="num">Total billed</th><th></th></tr></thead>
        <tbody id="rows"></tbody>
      </table>
    </div>`;

  const draw = () => {
    const q = $('#q', root).value.trim().toLowerCase();
    const shown = clients.filter((c) => !q || [c.name, c.phone, c.gstin, c.email].some((v) => (v || '').toLowerCase().includes(q)));
    $('#rows', root).innerHTML = shown.length ? shown.map((c) => `
      <tr>
        <td><strong>${esc(c.name)}</strong><div class="small muted">${esc(c.address || '')}</div></td>
        <td class="hide-sm">${esc(c.phone || '')}</td>
        <td class="hide-sm">${esc(c.email || '')}</td>
        <td class="hide-sm">${esc(c.gstin || '')}</td>
        <td class="hide-sm">${esc(stateName(c.stateCode))}</td>
        <td class="num">${money(billed[c.id] || 0)}</td>
        <td class="actions">
          <button class="btn btn-sm btn-secondary" data-edit="${c.id}">Edit</button>
          <button class="btn btn-sm btn-ghost" data-del="${c.id}">Delete</button>
        </td>
      </tr>`).join('') : '<tr><td colspan="7" class="empty">No clients yet. Add your first client.</td></tr>';
  };
  draw();
  $('#q', root).addEventListener('input', draw);
  $('#add', root).addEventListener('click', () => openForm(null));

  root.addEventListener('click', async (e) => {
    const edit = e.target.closest('[data-edit]');
    const del = e.target.closest('[data-del]');
    if (edit) openForm(clients.find((c) => c.id === edit.dataset.edit));
    if (del) {
      const c = clients.find((x) => x.id === del.dataset.del);
      if (await confirmBox(`Delete client "${c.name}"? Existing bills keep their saved client details.`, 'Delete client')) {
        try {
          await db.remove('clients', c.id);
          toast('Client deleted');
          render(root);
        } catch (err) { toast(errorText(err), 'error'); }
      }
    }
  });
}

function openForm(client) {
  const c = client || {};
  const form = document.createElement('form');
  form.className = 'form-grid';
  form.innerHTML = `
    <label class="span-2">Name *<input name="name" required value="${esc(c.name || '')}"></label>
    <label>Phone<input name="phone" inputmode="tel" value="${esc(c.phone || '')}"></label>
    <label>Email<input name="email" type="email" value="${esc(c.email || '')}"></label>
    <label>GSTIN (optional)<input name="gstin" maxlength="15" value="${esc(c.gstin || '')}"></label>
    <label>State (for GST)<select name="stateCode"><option value="">— Select —</option>
      ${STATES.map(([code, name]) => `<option value="${code}" ${c.stateCode === code ? 'selected' : ''}>${esc(name)}</option>`).join('')}
    </select></label>
    <label class="span-2">Address<textarea name="address" rows="2">${esc(c.address || '')}</textarea></label>`;

  openModal({
    title: client ? 'Edit client' : 'Add client',
    body: form,
    actions: [
      { label: 'Cancel', className: 'btn-secondary' },
      {
        label: 'Save client', className: 'btn-primary', keepOpen: true,
        onClick: async (api) => {
          if (!form.reportValidity()) return false;
          const data = Object.fromEntries(new FormData(form));
          Object.keys(data).forEach((k) => (data[k] = String(data[k]).trim()));
          try {
            await db.save('clients', { ...data, id: c.id });
            toast('Client saved');
            api.close();
            refresh();
          } catch (err) { toast(errorText(err), 'error'); return false; }
        },
      },
    ],
  });
}
