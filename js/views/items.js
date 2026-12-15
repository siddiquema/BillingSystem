// Products and services: name, HSN/SAC, unit price and GST rate.
import * as db from '../db.js';
import { GST_RATES } from '../lib/tax.js';
import { esc, money } from '../lib/format.js';
import { openModal, toast, confirmBox, errorText, refresh, $ } from '../ui.js';

const UNITS = ['pcs', 'nos', 'kg', 'g', 'litre', 'metre', 'box', 'set', 'hour', 'day', 'month', 'job'];

export async function render(root) {
  const all = await db.list('items');
  all.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
  let kind = 'all';

  root.innerHTML = `
    <div class="toolbar">
      <div class="seg" id="kind">
        <button data-k="all" class="on">All</button>
        <button data-k="product">Products</button>
        <button data-k="service">Services</button>
      </div>
      <button class="btn btn-primary" id="add">+ Add product / service</button>
    </div>
    <div class="card table-wrap">
      <table class="table">
        <thead><tr><th>Name</th><th>Type</th><th class="hide-sm">HSN / SAC</th><th class="num">Price</th><th class="num">GST</th><th></th></tr></thead>
        <tbody id="rows"></tbody>
      </table>
    </div>`;

  const draw = () => {
    const shown = all.filter((i) => kind === 'all' || i.kind === kind);
    $('#rows', root).innerHTML = shown.length ? shown.map((i) => `
      <tr class="${i.active === false ? 'muted' : ''}">
        <td><strong>${esc(i.name)}</strong>${i.active === false ? ' <span class="tag">inactive</span>' : ''}<div class="small muted">${esc(i.description || '')}</div></td>
        <td>${i.kind === 'service' ? 'Service' : 'Product'}</td>
        <td class="hide-sm">${esc(i.hsn || '')}</td>
        <td class="num">${money(i.price)} <span class="small muted">/ ${esc(i.unit || '')}</span></td>
        <td class="num">${Number(i.taxRate) || 0}%</td>
        <td class="actions">
          <button class="btn btn-sm btn-secondary" data-edit="${i.id}">Edit</button>
          <button class="btn btn-sm btn-ghost" data-del="${i.id}">Delete</button>
        </td>
      </tr>`).join('') : '<tr><td colspan="6" class="empty">Nothing here yet.</td></tr>';
  };
  draw();

  $('#kind', root).addEventListener('click', (e) => {
    const b = e.target.closest('button[data-k]');
    if (!b) return;
    kind = b.dataset.k;
    root.querySelectorAll('#kind button').forEach((x) => x.classList.toggle('on', x === b));
    draw();
  });
  $('#add', root).addEventListener('click', () => openForm(null));

  root.addEventListener('click', async (e) => {
    const edit = e.target.closest('[data-edit]');
    const del = e.target.closest('[data-del]');
    if (edit) openForm(all.find((i) => i.id === edit.dataset.edit));
    if (del) {
      const it = all.find((x) => x.id === del.dataset.del);
      if (await confirmBox(`Delete "${it.name}"? Old bills keep the saved name and price.`, 'Delete')) {
        try { await db.remove('items', it.id); toast('Deleted'); render(root); }
        catch (err) { toast(errorText(err), 'error'); }
      }
    }
  });
}

function openForm(item) {
  const it = item || { kind: 'product', unit: 'pcs', taxRate: 18, active: true };
  const form = document.createElement('form');
  form.className = 'form-grid';
  form.innerHTML = `
    <label>Type<select name="kind">
      <option value="product" ${it.kind !== 'service' ? 'selected' : ''}>Product</option>
      <option value="service" ${it.kind === 'service' ? 'selected' : ''}>Service</option>
    </select></label>
    <label>Name *<input name="name" required value="${esc(it.name || '')}"></label>
    <label>HSN (goods) / SAC (services)<input name="hsn" value="${esc(it.hsn || '')}"></label>
    <label>Unit<select name="unit">${UNITS.map((u) => `<option ${it.unit === u ? 'selected' : ''}>${u}</option>`).join('')}</select></label>
    <label>Price (₹, before GST)<input name="price" type="number" step="0.01" min="0" required value="${Number(it.price) || 0}"></label>
    <label>GST rate<select name="taxRate">${GST_RATES.map((r) => `<option value="${r}" ${Number(it.taxRate) === r ? 'selected' : ''}>${r}%</option>`).join('')}</select></label>
    <label class="span-2">Description<textarea name="description" rows="2">${esc(it.description || '')}</textarea></label>
    <label class="check span-2"><input type="checkbox" name="active" ${it.active !== false ? 'checked' : ''}> Active (show in bill item list)</label>`;

  openModal({
    title: item ? 'Edit product / service' : 'Add product / service',
    body: form,
    actions: [
      { label: 'Cancel', className: 'btn-secondary' },
      {
        label: 'Save', className: 'btn-primary', keepOpen: true,
        onClick: async (api) => {
          if (!form.reportValidity()) return false;
          const f = new FormData(form);
          const data = {
            kind: f.get('kind'),
            name: f.get('name').trim(),
            hsn: f.get('hsn').trim(),
            unit: f.get('unit'),
            price: Number(f.get('price')) || 0,
            taxRate: Number(f.get('taxRate')) || 0,
            description: f.get('description').trim(),
            active: form.active.checked,
          };
          try {
            await db.save('items', { ...data, id: it.id });
            toast('Saved');
            api.close();
            refresh();
          } catch (err) { toast(errorText(err), 'error'); return false; }
        },
      },
    ],
  });
}
