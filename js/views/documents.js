// Estimates and bills (invoices). One editor serves both.
//  - Save draft: keeps work without a bill number.
//  - Generate bill / estimate: assigns the next number (INV/26-27/0001) and marks it final.
//  - Each line has a Type dropdown: Sale, Extra charge, Discount, Buyback, Refund.
import * as db from '../db.js';
import { computeDocument, LINE_TYPES, GST_RATES, TAX_MODES, STATES, stateName, paymentStatus, round2 } from '../lib/tax.js';
import { esc, money, fmtDate, todayISO, addDays, financialYear, amountInWords } from '../lib/format.js';
import { toast, confirmBox, errorText, setBusy, refresh, $, $$ } from '../ui.js';
import { billPreview, docTitle } from '../share.js';

const STATUS_LABEL = {
  draft: 'Draft', unpaid: 'Unpaid', partial: 'Part paid', paid: 'Paid',
  open: 'Open', accepted: 'Accepted', converted: 'Converted',
};

function statusOf(d) {
  if (!d.generated) return 'draft';
  if (d.docType === 'invoice') return paymentStatus(d.totals?.total, d.paidAmount);
  return d.status || 'open';
}

function isOverdue(d) {
  return d.docType === 'invoice' && d.generated && ['unpaid', 'partial'].includes(statusOf(d))
    && d.dueDate && d.dueDate < todayISO();
}

// ---------- LIST ----------

export async function renderList(root, docType) {
  const all = await db.list('documents');
  const docs = all
    .filter((d) => d.docType === docType)
    .sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.number || '').localeCompare(a.number || ''));
  const isInv = docType === 'invoice';
  const statuses = isInv ? ['all', 'draft', 'unpaid', 'partial', 'paid'] : ['all', 'draft', 'open', 'accepted', 'converted'];

  root.innerHTML = `
    <div class="toolbar">
      <input class="search" id="q" placeholder="Search number or client…">
      <select id="st">${statuses.map((s) => `<option value="${s}">${s === 'all' ? 'All statuses' : STATUS_LABEL[s]}</option>`).join('')}</select>
      <a class="btn btn-primary" href="#/doc/new/${isInv ? 'invoice' : 'estimate'}">+ New ${isInv ? 'bill' : 'estimate'}</a>
    </div>
    <div class="card table-wrap">
      <table class="table">
        <thead><tr><th>Number</th><th>Date</th><th>Client</th><th class="num">Total</th>${isInv ? '<th class="num hide-sm">Balance</th>' : ''}<th>Status</th><th></th></tr></thead>
        <tbody id="rows"></tbody>
      </table>
    </div>`;

  const draw = async () => {
    const q = $('#q', root).value.trim().toLowerCase();
    const st = $('#st', root).value;
    const shown = docs.filter((d) => (!q || (d.number || '').toLowerCase().includes(q) || (d.client?.name || '').toLowerCase().includes(q))
      && (st === 'all' || statusOf(d) === st));
    const settings = await db.getSettings();
    $('#rows', root).innerHTML = shown.length ? shown.map((d) => {
      const s = statusOf(d);
      const balance = (d.totals?.total || 0) - (d.paidAmount || 0);
      return `
        <tr>
          <td><a href="#/doc/${d.id}"><strong>${esc(d.number || 'DRAFT')}</strong></a></td>
          <td>${fmtDate(d.date)}</td>
          <td>${esc(d.client?.name || '')}</td>
          <td class="num">${money(d.totals?.total)}</td>
          ${isInv ? `<td class="num hide-sm">${d.generated ? money(balance) : '–'}</td>` : ''}
          <td><span class="pill pill-${s}">${STATUS_LABEL[s]}</span>${isOverdue(d) ? ' <span class="pill pill-overdue">Overdue</span>' : ''}</td>
          <td class="actions">
            <button class="btn btn-sm btn-secondary" data-share="${d.id}">Share</button>
            ${!isInv && d.generated && d.status !== 'converted' ? `<button class="btn btn-sm btn-secondary" data-conv="${d.id}">Convert to bill</button>` : ''}
            ${d.generated ? '' : `<button class="btn btn-sm btn-ghost" data-del="${d.id}">Delete draft</button>`}
          </td>
        </tr>`;
    }).join('') : `<tr><td colspan="7" class="empty">No ${isInv ? 'bills' : 'estimates'} yet.</td></tr>`;
    root.dataset.settings = JSON.stringify(settings);
  };
  await draw();
  $('#q', root).addEventListener('input', draw);
  $('#st', root).addEventListener('change', draw);

  root.addEventListener('click', async (e) => {
    const share = e.target.closest('[data-share]');
    const del = e.target.closest('[data-del]');
    const conv = e.target.closest('[data-conv]');
    if (share) {
      const d = docs.find((x) => x.id === share.dataset.share);
      billPreview(d, JSON.parse(root.dataset.settings));
    }
    if (del) {
      const d = docs.find((x) => x.id === del.dataset.del);
      if (await confirmBox(`Delete the draft ${docTitle(d).toLowerCase()}? This cannot be undone.`, 'Delete draft')) {
        try { await db.removeDraft(d.id); toast('Draft deleted'); refresh(); }
        catch (err) { toast(errorText(err), 'error'); }
      }
    }
    if (conv) {
      const d = docs.find((x) => x.id === conv.dataset.conv);
      await convertEstimate(d);
    }
  });
}

async function convertEstimate(est) {
  if (!await confirmBox(`Create a bill from estimate ${est.number}? The estimate will be marked Converted.`, 'Convert')) return;
  try {
    const { id, number, generated, status, convertedTo, createdAt, updatedAt, ...rest } = est;
    const newId = await db.save('documents', {
      ...rest,
      docType: 'invoice',
      number: null,
      generated: false,
      paidAmount: 0,
      convertedFrom: est.id,
      date: todayISO(),
      dueDate: addDays(todayISO(), 15),
    });
    await db.save('documents', { id: est.id, status: 'converted', convertedTo: newId });
    toast('Bill created from estimate. Review it, then generate the bill.');
    location.hash = `#/doc/${newId}`;
  } catch (err) { toast(errorText(err), 'error'); }
}

// ---------- EDITOR ----------

function blankDoc(docType, settings) {
  return {
    docType,
    number: null,
    generated: false,
    date: todayISO(),
    dueDate: addDays(todayISO(), docType === 'invoice' ? 15 : 30),
    client: { clientId: '', name: '', phone: '', email: '', gstin: '', address: '', stateCode: '' },
    taxMode: settings.nonTaxBusiness ? 'none' : (settings.defaultTaxMode || 'auto'),
    inclusive: !!settings.defaultInclusive,
    roundOff: settings.defaultRoundOff !== false,
    lines: [{ type: 'sale', itemId: '', name: '', description: '', hsn: '', qty: 1, rate: 0, taxRate: 18 }],
    notes: '',
    paidAmount: 0,
    status: 'open',
  };
}

/**
 * Turn the editor state into the object we save or preview.
 * Totals and per-line amounts are computed here so reports never need to recalculate.
 */
export function buildDocument(state, settings) {
  // A non-tax business never charges GST, whatever the document was saved with.
  const taxMode = settings.nonTaxBusiness ? 'none' : state.taxMode;
  const result = computeDocument({
    lines: state.lines,
    taxMode,
    inclusive: state.inclusive,
    sellerState: settings.stateCode,
    buyerState: state.client.stateCode,
    roundOff: state.roundOff,
  });
  return {
    ...state,
    taxMode,
    lines: result.rows.map((r) => ({
      type: r.type, itemId: r.itemId || '', name: r.name || '', description: r.description || '',
      hsn: r.hsn || '', qty: r.qty, rate: r.rate, taxRate: r.taxRate,
      taxable: r.taxable, tax: r.tax, total: r.total,
    })),
    totals: {
      subtotal: result.subtotal, cgst: result.cgst, sgst: result.sgst, igst: result.igst,
      taxTotal: result.taxTotal, roundOff: result.roundOff, total: result.total,
      intra: result.intra, breakdown: result.breakdown,
    },
    paidAmount: round2(state.paidAmount || 0),
    seller: {
      name: settings.name, address: settings.address, phone: settings.phone, email: settings.email,
      gstin: settings.gstin, stateCode: settings.stateCode, upi: settings.upi, bank: settings.bank,
      note: settings.note,
    },
  };
}

export async function renderEditor(root, { type, id }) {
  const [settings, clients, items, existing] = await Promise.all([
    db.getSettings(), db.list('clients'), db.list('items'), id ? db.get('documents', id) : null,
  ]);
  if (id && !existing) { root.innerHTML = '<p>Document not found.</p>'; return; }

  const state = existing ? structuredClone(existing) : blankDoc(type, settings);
  if (settings.nonTaxBusiness) state.taxMode = 'none';
  delete state.createdAt; delete state.updatedAt;
  const isInv = state.docType === 'invoice';
  const activeItems = items.filter((i) => i.active !== false).sort((a, b) => a.name.localeCompare(b.name));
  clients.sort((a, b) => (a.name || '').localeCompare(b.name || ''));

  root.innerHTML = `
    <form id="doc" class="doc-form" autocomplete="off">
      <section class="card doc-head">
        <div class="doc-title-row">
          <h2>${isInv ? 'Bill / Invoice' : 'Estimate'}</h2>
          <span class="pill ${state.generated ? 'pill-paid' : 'pill-draft'}">${state.generated ? esc(state.number) : 'Draft – not generated'}</span>
        </div>
        <div class="form-grid">
          <label>Date<input type="date" id="d-date" value="${esc(state.date)}"></label>
          <label>${isInv ? 'Due date' : 'Valid until'}<input type="date" id="d-due" value="${esc(state.dueDate || '')}"></label>
          <label ${settings.nonTaxBusiness ? 'hidden' : ''}>Tax<select id="d-tax">
            ${Object.entries(TAX_MODES).map(([k, v]) => `<option value="${k}" ${state.taxMode === k ? 'selected' : ''}>${esc(v)}</option>`).join('')}
          </select></label>
          <label class="check" ${settings.nonTaxBusiness ? 'hidden' : ''}><input type="checkbox" id="d-incl" ${state.inclusive ? 'checked' : ''}> Prices include GST</label>
          <label class="check"><input type="checkbox" id="d-round" ${state.roundOff ? 'checked' : ''}> Round total to ₹1</label>
          ${!isInv ? `<label>Status<select id="d-status">
            ${['open', 'accepted'].map((s) => `<option value="${s}" ${state.status === s ? 'selected' : ''}>${STATUS_LABEL[s]}</option>`).join('')}
            ${state.status === 'converted' ? '<option value="converted" selected>Converted</option>' : ''}
          </select></label>` : ''}
        </div>
      </section>

      <section class="card">
        <h3>Bill to</h3>
        <div class="form-grid">
          <label class="span-2">Saved client<select id="c-pick"><option value="">— Walk-in / type details below —</option>
            ${clients.map((c) => `<option value="${c.id}" ${state.client.clientId === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
          </select></label>
          <label>Name *<input id="c-name" required value="${esc(state.client.name)}"></label>
          <label>Phone<input id="c-phone" inputmode="tel" value="${esc(state.client.phone)}"></label>
          <label>Email<input id="c-email" type="email" value="${esc(state.client.email)}"></label>
          <label>GSTIN<input id="c-gstin" maxlength="15" value="${esc(state.client.gstin)}"></label>
          <label>State (place of supply)<select id="c-state"><option value="">— Select —</option>
            ${STATES.map(([c, n]) => `<option value="${c}" ${state.client.stateCode === c ? 'selected' : ''}>${esc(n)}</option>`).join('')}
          </select></label>
          <label class="span-2">Address<textarea id="c-address" rows="2">${esc(state.client.address)}</textarea></label>
        </div>
      </section>

      <section class="card">
        <div class="line-head">
          <h3>Items</h3>
          <div class="btn-row">
            <select id="pick-item" aria-label="Add a saved product or service"><option value="">+ Add saved product / service…</option>
              ${activeItems.map((i) => `<option value="${i.id}">${esc(i.name)} – ${money(i.price)}</option>`).join('')}
            </select>
            <button type="button" class="btn btn-secondary" id="add-line">+ Blank line</button>
          </div>
        </div>
        <p class="small muted">Type: <strong>Sale</strong> and <strong>Extra charge</strong> add to the bill. <strong>Discount</strong>, <strong>Buyback</strong> and <strong>Refund</strong> reduce it. You can mix them in one bill.</p>
        <div class="table-wrap">
          <table class="table lines ${settings.nonTaxBusiness ? 'no-tax' : ''}">
            <thead><tr><th>Type</th><th>Item / description</th><th>HSN</th><th class="num">Qty</th><th class="num">Rate ₹</th><th class="num gst-col">GST %</th><th class="num">Amount ₹</th><th></th></tr></thead>
            <tbody id="lines"></tbody>
          </table>
        </div>
      </section>

      <div class="grid-2">
        <section class="card">
          <label>Notes / terms<textarea id="d-notes" rows="4">${esc(state.notes)}</textarea></label>
        </section>
        <section class="card totals">
          <div class="trow"><span>Taxable value</span><span id="t-sub"></span></div>
          <div class="trow" id="t-cgst-row"><span>CGST</span><span id="t-cgst"></span></div>
          <div class="trow" id="t-sgst-row"><span>SGST</span><span id="t-sgst"></span></div>
          <div class="trow" id="t-igst-row"><span>IGST</span><span id="t-igst"></span></div>
          <div class="trow" id="t-ro-row"><span>Round off</span><span id="t-ro"></span></div>
          <div class="trow grand"><span>Total</span><span id="t-total"></span></div>
          <div class="words" id="t-words"></div>
          ${isInv ? `
          <div class="trow pay"><label for="d-paid">Amount received ₹</label><input type="number" id="d-paid" step="0.01" min="0" value="${state.paidAmount || 0}"></div>
          <div class="trow"><span>Balance due</span><span id="t-bal"></span></div>` : ''}
        </section>
      </div>

      <div class="actions-bar">
        <button type="button" class="btn btn-secondary" id="save">Save draft</button>
        <button type="button" class="btn btn-secondary" id="preview">Preview &amp; share</button>
        <button type="button" class="btn btn-primary" id="gen">${state.generated ? 'Save changes' : (isInv ? 'Generate bill' : 'Generate estimate')}</button>
        ${!isInv && state.generated && state.status !== 'converted' ? '<button type="button" class="btn btn-secondary" id="conv">Convert to bill</button>' : ''}
        ${id && !state.generated ? '<button type="button" class="btn btn-ghost btn-danger-text" id="del">Delete draft</button>' : ''}
        ${state.generated ? '<span class="small muted">Numbered bills cannot be deleted, to keep bill numbers in sequence.</span>' : ''}
      </div>
    </form>`;

  const form = $('#doc', root);
  const linesEl = $('#lines', root);

  const lineRow = (l, i) => `
    <tr data-i="${i}">
      <td><select data-f="type" aria-label="Line type">
        ${Object.entries(LINE_TYPES).map(([k, v]) => `<option value="${k}" ${l.type === k ? 'selected' : ''}>${esc(v.label)}</option>`).join('')}
      </select></td>
      <td><input data-f="name" class="input-wide" placeholder="Item name" value="${esc(l.name)}">
          <input data-f="description" class="input-wide input-sub" placeholder="Description (optional)" value="${esc(l.description || '')}"></td>
      <td><input data-f="hsn" class="input-sm" value="${esc(l.hsn || '')}"></td>
      <td><input data-f="qty" class="input-num" type="number" step="any" min="0" value="${l.qty ?? 1}"></td>
      <td><input data-f="rate" class="input-num" type="number" step="0.01" value="${l.rate ?? 0}"></td>
      <td class="gst-col"><select data-f="taxRate" class="input-sm" aria-label="GST rate">
        ${GST_RATES.map((r) => `<option value="${r}" ${Number(l.taxRate) === r ? 'selected' : ''}>${r}%</option>`).join('')}
      </select></td>
      <td class="num" data-out="amount"></td>
      <td><button type="button" class="btn btn-sm btn-ghost" data-rm aria-label="Remove line">✕</button></td>
    </tr>`;

  const drawLines = () => {
    linesEl.innerHTML = state.lines.map(lineRow).join('') || '<tr><td colspan="8" class="empty">No items. Add one above.</td></tr>';
    recalc();
  };

  const collectHeader = () => {
    state.date = $('#d-date', root).value;
    state.dueDate = $('#d-due', root).value;
    state.taxMode = $('#d-tax', root).value;
    state.inclusive = $('#d-incl', root).checked;
    state.roundOff = $('#d-round', root).checked;
    state.notes = $('#d-notes', root).value;
    if (isInv) state.paidAmount = Number($('#d-paid', root).value) || 0;
    else state.status = $('#d-status', root).value;
    state.client = {
      clientId: state.client.clientId || '',
      name: $('#c-name', root).value.trim(),
      phone: $('#c-phone', root).value.trim(),
      email: $('#c-email', root).value.trim(),
      gstin: $('#c-gstin', root).value.trim().toUpperCase(),
      address: $('#c-address', root).value.trim(),
      stateCode: $('#c-state', root).value,
    };
  };

  const recalc = () => {
    collectHeader();
    const r = computeDocument({
      lines: state.lines, taxMode: state.taxMode, inclusive: state.inclusive,
      sellerState: settings.stateCode, buyerState: state.client.stateCode, roundOff: state.roundOff,
    });
    $$('tr[data-i]', linesEl).forEach((tr) => {
      const row = r.rows[Number(tr.dataset.i)];
      const cell = $('[data-out]', tr);
      if (row) { cell.textContent = money(row.total); cell.classList.toggle('neg', row.total < 0); }
    });
    $('#t-sub', root).textContent = money(r.subtotal);
    const intra = r.intra;
    $('#t-cgst-row', root).hidden = !(state.taxMode !== 'none' && intra);
    $('#t-sgst-row', root).hidden = !(state.taxMode !== 'none' && intra);
    $('#t-igst-row', root).hidden = !(state.taxMode !== 'none' && !intra);
    $('#t-cgst', root).textContent = money(r.cgst);
    $('#t-sgst', root).textContent = money(r.sgst);
    $('#t-igst', root).textContent = money(r.igst);
    $('#t-ro-row', root).hidden = !state.roundOff;
    $('#t-ro', root).textContent = money(r.roundOff);
    $('#t-total', root).textContent = money(r.total);
    $('#t-words', root).textContent = amountInWords(r.total);
    if (isInv) $('#t-bal', root).textContent = money(r.total - (state.paidAmount || 0));
  };

  // Header and client fields only update totals, so typing never loses focus.
  form.addEventListener('input', (e) => {
    if (e.target.closest('#lines')) return;
    recalc();
  });
  form.addEventListener('change', (e) => {
    if (e.target.id === 'c-pick') {
      const c = clients.find((x) => x.id === e.target.value);
      if (c) {
        $('#c-name', root).value = c.name; $('#c-phone', root).value = c.phone || ''; $('#c-email', root).value = c.email || '';
        $('#c-gstin', root).value = c.gstin || ''; $('#c-address', root).value = c.address || ''; $('#c-state', root).value = c.stateCode || '';
        state.client.clientId = c.id;
      } else {
        state.client.clientId = '';
      }
    }
    recalc();
  });
  form.addEventListener('submit', (e) => e.preventDefault());

  // Line edits: write straight into state, then recalc amounts.
  linesEl.addEventListener('input', (e) => {
    const tr = e.target.closest('tr[data-i]');
    if (!tr) return;
    const i = Number(tr.dataset.i);
    const f = e.target.dataset.f;
    if (!f) return;
    state.lines[i][f] = ['qty', 'rate'].includes(f) ? Number(e.target.value) || 0 : e.target.value;
    recalc();
  });
  linesEl.addEventListener('change', (e) => {
    const tr = e.target.closest('tr[data-i]');
    if (!tr) return;
    const i = Number(tr.dataset.i);
    const f = e.target.dataset.f;
    if (!f) return;
    if (f === 'type') {
      // A discount, buyback or refund reduces the taxable value of what it refers to,
      // so it takes the GST rate of the last sale line (the user can still change it).
      const reduces = (LINE_TYPES[e.target.value]?.sign ?? 1) < 0;
      const wasReduces = (LINE_TYPES[state.lines[i].type]?.sign ?? 1) < 0;
      state.lines[i].type = e.target.value;
      if (reduces && !wasReduces) {
        const ref = state.lines.filter((l, j) => j !== i && (LINE_TYPES[l.type]?.sign ?? 1) > 0).pop();
        if (ref) state.lines[i].taxRate = Number(ref.taxRate) || 0;
      }
      drawLines();
      return;
    }
    state.lines[i][f] = f === 'taxRate' ? Number(e.target.value) : e.target.value;
    recalc();
  });
  linesEl.addEventListener('click', (e) => {
    const rm = e.target.closest('[data-rm]');
    if (!rm) return;
    const i = Number(rm.closest('tr[data-i]').dataset.i);
    state.lines.splice(i, 1);
    drawLines();
  });

  $('#add-line', root).addEventListener('click', () => {
    state.lines.push({ type: 'sale', itemId: '', name: '', description: '', hsn: '', qty: 1, rate: 0, taxRate: 18 });
    drawLines();
  });
  $('#pick-item', root).addEventListener('change', (e) => {
    const it = items.find((x) => x.id === e.target.value);
    if (!it) return;
    state.lines.push({
      type: 'sale', itemId: it.id, name: it.name, description: it.description || '',
      hsn: it.hsn || '', qty: 1, rate: Number(it.price) || 0, taxRate: Number(it.taxRate) || 0,
    });
    e.target.value = '';
    drawLines();
  });

  const validate = () => {
    collectHeader();
    if (!state.client.name) throw new Error('Enter the client name.');
    if (!state.lines.length) throw new Error('Add at least one item.');
    if (state.lines.some((l) => !l.name)) throw new Error('Every line needs an item name.');
  };

  async function persist(generate) {
    validate();
    const btn = generate ? $('#gen', root) : $('#save', root);
    setBusy(btn, true, 'Saving…');
    try {
      const built = buildDocument(state, settings);
      if (generate && !built.number) {
        built.number = await db.nextNumber(built.docType, built.docType === 'invoice' ? settings.invoicePrefix : settings.estimatePrefix, financialYear(built.date));
      }
      if (generate) built.generated = true;
      const newId = await db.save('documents', { ...built, id });
      toast(generate ? `${isInv ? 'Bill' : 'Estimate'} ${built.number} generated` : 'Draft saved');
      if (!id) { location.hash = `#/doc/${newId}`; return { ...built, id: newId }; }
      refresh();
      return { ...built, id: newId };
    } catch (err) {
      toast(err.message || errorText(err), 'error');
      return null;
    } finally {
      setBusy(btn, false);
    }
  }

  $('#save', root).addEventListener('click', () => persist(false));
  $('#gen', root).addEventListener('click', async () => {
    const saved = await persist(true);
    if (saved) billPreview(saved, settings);
  });
  $('#preview', root).addEventListener('click', () => {
    try {
      validate();
      billPreview(buildDocument(state, settings), settings);
    } catch (err) { toast(err.message, 'error'); }
  });
  $('#conv', root)?.addEventListener('click', async () => {
    if (await confirmBox('Create a bill from this estimate? The estimate will be marked Converted.', 'Convert')) {
      const saved = await persist(false);
      if (saved) await convertEstimate({ ...saved, id: saved.id });
    }
  });
  $('#del', root)?.addEventListener('click', async () => {
    if (await confirmBox('Delete this draft? This cannot be undone.', 'Delete draft')) {
      try {
        await db.removeDraft(id);
        toast('Deleted');
        location.hash = isInv ? '#/invoices' : '#/estimates';
      } catch (err) { toast(errorText(err), 'error'); }
    }
  });

  drawLines();
}
