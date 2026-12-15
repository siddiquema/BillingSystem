// Reports: sales summary, adjustments (discount / buyback / refund), GST summary, items, clients, receivables. CSV export.
import * as db from '../db.js';
import { LINE_TYPES, paymentStatus } from '../lib/tax.js';
import { esc, money, fmtDate, todayISO, financialYear } from '../lib/format.js';
import { toast, $ } from '../ui.js';

function range(preset) {
  const today = todayISO();
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7));
  const pad = (n) => String(n).padStart(2, '0');
  const lastDay = (yr, mo) => new Date(yr, mo, 0).getDate();
  switch (preset) {
    case 'this-month': return [`${y}-${pad(m)}-01`, `${y}-${pad(m)}-${lastDay(y, m)}`];
    case 'last-month': {
      const py = m === 1 ? y - 1 : y;
      const pm = m === 1 ? 12 : m - 1;
      return [`${py}-${pad(pm)}-01`, `${py}-${pad(pm)}-${lastDay(py, pm)}`];
    }
    case 'this-fy': {
      const start = m >= 4 ? y : y - 1;
      return [`${start}-04-01`, `${start + 1}-03-31`];
    }
    case 'last-fy': {
      const start = (m >= 4 ? y : y - 1) - 1;
      return [`${start}-04-01`, `${start + 1}-03-31`];
    }
    default: return ['2000-01-01', '2100-12-31'];
  }
}

export async function render(root) {
  const docs = await db.list('documents');
  const presetLabels = [['this-month', 'This month'], ['last-month', 'Last month'], ['this-fy', 'This financial year'], ['last-fy', 'Last financial year'], ['all', 'All time']];

  root.innerHTML = `
    <div class="toolbar wrap">
      <select id="preset">${presetLabels.map(([k, l]) => `<option value="${k}" ${k === 'this-fy' ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <label class="inline">From <input type="date" id="from"></label>
      <label class="inline">To <input type="date" id="to"></label>
      <button class="btn btn-secondary" id="csv">Download bills (CSV)</button>
    </div>
    <div id="report"></div>`;

  const setRange = (p) => {
    const [f, t] = range(p);
    $('#from', root).value = f;
    $('#to', root).value = t;
  };
  setRange('this-fy');
  $('#preset', root).addEventListener('change', (e) => { setRange(e.target.value); draw(); });
  $('#from', root).addEventListener('change', () => { $('#preset', root).value = 'custom'; draw(); });
  $('#to', root).addEventListener('change', () => { $('#preset', root).value = 'custom'; draw(); });

  const inRange = () => {
    const f = $('#from', root).value || '0000-01-01';
    const t = $('#to', root).value || '9999-12-31';
    return docs.filter((d) => d.docType === 'invoice' && d.generated && d.date >= f && d.date <= t);
  };

  const draw = () => {
    const bills = inRange();
    const sum = (fn) => bills.reduce((a, b) => a + fn(b), 0);
    const billed = sum((b) => b.totals?.total || 0);
    const taxable = sum((b) => b.totals?.subtotal || 0);
    const cgst = sum((b) => b.totals?.cgst || 0);
    const sgst = sum((b) => b.totals?.sgst || 0);
    const igst = sum((b) => b.totals?.igst || 0);
    const received = sum((b) => b.paidAmount || 0);
    const outstanding = sum((b) => Math.max(0, (b.totals?.total || 0) - (b.paidAmount || 0)));

    // Adjustments by type across all lines
    const byType = Object.fromEntries(Object.keys(LINE_TYPES).map((k) => [k, { n: 0, amt: 0 }]));
    for (const b of bills) for (const l of b.lines || []) {
      const t = byType[l.type] || (byType[l.type] = { n: 0, amt: 0 });
      t.n += 1;
      t.amt += l.total || 0;
    }

    // GST by rate
    const rateMap = {};
    for (const b of bills) for (const r of b.totals?.breakdown || []) {
      const k = String(r.rate);
      rateMap[k] ||= { rate: r.rate, taxable: 0, cgst: 0, sgst: 0, igst: 0, tax: 0 };
      rateMap[k].taxable += r.taxable; rateMap[k].cgst += r.cgst; rateMap[k].sgst += r.sgst;
      rateMap[k].igst += r.igst; rateMap[k].tax += r.tax;
    }
    const rates = Object.values(rateMap).sort((a, b) => a.rate - b.rate);

    // Items
    const itemMap = {};
    for (const b of bills) for (const l of b.lines || []) {
      const k = `${l.name}|${l.type}`;
      itemMap[k] ||= { name: l.name, type: l.type, qty: 0, amt: 0 };
      itemMap[k].qty += Number(l.qty) || 0;
      itemMap[k].amt += l.total || 0;
    }
    const itemRows = Object.values(itemMap).sort((a, b) => b.amt - a.amt).slice(0, 15);

    // Clients
    const clientMap = {};
    for (const b of bills) {
      const k = b.client?.name || '—';
      clientMap[k] ||= { name: k, bills: 0, billed: 0, outstanding: 0 };
      clientMap[k].bills += 1;
      clientMap[k].billed += b.totals?.total || 0;
      clientMap[k].outstanding += Math.max(0, (b.totals?.total || 0) - (b.paidAmount || 0));
    }
    const clientRows = Object.values(clientMap).sort((a, b) => b.billed - a.billed);

    // Receivables
    const open = bills
      .filter((b) => paymentStatus(b.totals?.total, b.paidAmount) !== 'paid')
      .sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || ''));
    const today = todayISO();

    $('#report', root).innerHTML = `
      <div class="kpis">
        <div class="kpi"><div class="kpi-label">Bills</div><div class="kpi-value">${bills.length}</div></div>
        <div class="kpi"><div class="kpi-label">Taxable value</div><div class="kpi-value">${money(taxable)}</div></div>
        <div class="kpi"><div class="kpi-label">Total billed</div><div class="kpi-value">${money(billed)}</div></div>
        <div class="kpi"><div class="kpi-label">Received</div><div class="kpi-value">${money(received)}</div></div>
        <div class="kpi kpi-warn"><div class="kpi-label">Outstanding</div><div class="kpi-value">${money(outstanding)}</div></div>
      </div>

      <div class="grid-2">
        <section class="card">
          <h3>Adjustments in these bills</h3>
          <table class="table"><thead><tr><th>Type</th><th class="num">Lines</th><th class="num">Amount</th></tr></thead><tbody>
            ${Object.entries(LINE_TYPES).map(([k, v]) => `<tr><td>${esc(v.label)}</td><td class="num">${byType[k]?.n || 0}</td><td class="num ${(byType[k]?.amt || 0) < 0 ? 'neg' : ''}">${money(byType[k]?.amt || 0)}</td></tr>`).join('')}
          </tbody></table>
        </section>

        <section class="card">
          <h3>GST summary</h3>
          <table class="table"><thead><tr><th>Rate</th><th class="num">Taxable</th><th class="num">CGST</th><th class="num">SGST</th><th class="num">IGST</th><th class="num">Total tax</th></tr></thead><tbody>
            ${rates.length ? rates.map((r) => `<tr><td>${r.rate}%</td><td class="num">${money(r.taxable)}</td><td class="num">${money(r.cgst)}</td><td class="num">${money(r.sgst)}</td><td class="num">${money(r.igst)}</td><td class="num">${money(r.tax)}</td></tr>`).join('') : '<tr><td colspan="6" class="empty">No bills in this period.</td></tr>'}
          </tbody><tfoot><tr><th>Total</th><th class="num">${money(taxable)}</th><th class="num">${money(cgst)}</th><th class="num">${money(sgst)}</th><th class="num">${money(igst)}</th><th class="num">${money(cgst + sgst + igst)}</th></tr></tfoot></table>
        </section>
      </div>

      <div class="grid-2">
        <section class="card">
          <h3>Top items and services</h3>
          <table class="table"><thead><tr><th>Item</th><th>Type</th><th class="num">Qty</th><th class="num">Amount</th></tr></thead><tbody>
            ${itemRows.length ? itemRows.map((r) => `<tr><td>${esc(r.name)}</td><td>${esc(LINE_TYPES[r.type]?.label || r.type)}</td><td class="num">${r.qty}</td><td class="num ${r.amt < 0 ? 'neg' : ''}">${money(r.amt)}</td></tr>`).join('') : '<tr><td colspan="4" class="empty">No items.</td></tr>'}
          </tbody></table>
        </section>

        <section class="card">
          <h3>Sales by client</h3>
          <table class="table"><thead><tr><th>Client</th><th class="num">Bills</th><th class="num">Billed</th><th class="num">Outstanding</th></tr></thead><tbody>
            ${clientRows.length ? clientRows.map((c) => `<tr><td>${esc(c.name)}</td><td class="num">${c.bills}</td><td class="num">${money(c.billed)}</td><td class="num">${money(c.outstanding)}</td></tr>`).join('') : '<tr><td colspan="4" class="empty">No bills.</td></tr>'}
          </tbody></table>
        </section>
      </div>

      <section class="card">
        <h3>Money to collect</h3>
        <table class="table"><thead><tr><th>Bill</th><th>Client</th><th>Due</th><th class="num">Balance</th><th>Status</th></tr></thead><tbody>
          ${open.length ? open.map((b) => {
            const bal = (b.totals?.total || 0) - (b.paidAmount || 0);
            const late = b.dueDate && b.dueDate < today;
            return `<tr><td><a href="#/doc/${b.id}">${esc(b.number)}</a></td><td>${esc(b.client?.name || '')}</td><td>${fmtDate(b.dueDate)}</td><td class="num">${money(bal)}</td><td>${late ? '<span class="pill pill-overdue">Overdue</span>' : esc(paymentStatus(b.totals?.total, b.paidAmount))}</td></tr>`;
          }).join('') : '<tr><td colspan="5" class="empty">Nothing outstanding. Well done.</td></tr>'}
        </tbody></table>
      </section>
      <p class="small muted">Financial year ${financialYear($('#from', root).value || todayISO())} is the default period. Figures use the bill date and the saved line amounts.</p>`;
  };

  $('#csv', root).addEventListener('click', () => {
    const bills = inRange();
    if (!bills.length) { toast('No bills in this period', 'error'); return; }
    const head = ['Bill no', 'Date', 'Due date', 'Client', 'GSTIN', 'Place of supply', 'Taxable', 'CGST', 'SGST', 'IGST', 'Round off', 'Total', 'Received', 'Balance', 'Status'];
    const csvRows = bills.map((b) => [
      b.number, b.date, b.dueDate || '', b.client?.name || '', b.client?.gstin || '', b.client?.stateCode || '',
      b.totals?.subtotal, b.totals?.cgst, b.totals?.sgst, b.totals?.igst, b.totals?.roundOff, b.totals?.total,
      b.paidAmount || 0, (b.totals?.total || 0) - (b.paidAmount || 0), paymentStatus(b.totals?.total, b.paidAmount),
    ]);
    const csv = [head, ...csvRows].map((r) => r.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `bills_${$('#from', root).value}_to_${$('#to', root).value}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  });

  draw();
}
