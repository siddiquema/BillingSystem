// Dashboard: this month's numbers, money still to collect, and recent bills.
import * as db from '../db.js';
import { paymentStatus } from '../lib/tax.js';
import { esc, money, fmtDate, todayISO } from '../lib/format.js';

export async function render(root) {
  const [docs, clients, items] = await Promise.all([db.list('documents'), db.list('clients'), db.list('items')]);
  const today = todayISO();
  const month = today.slice(0, 7);
  const bills = docs.filter((d) => d.docType === 'invoice' && d.generated);
  const estimates = docs.filter((d) => d.docType === 'estimate' && d.generated && d.status !== 'converted');

  const thisMonth = bills.filter((d) => (d.date || '').startsWith(month));
  const billedMonth = thisMonth.reduce((a, d) => a + (d.totals?.total || 0), 0);
  const receivedMonth = thisMonth.reduce((a, d) => a + (d.paidAmount || 0), 0);
  const unpaid = bills.filter((d) => (d.totals?.total || 0) - (d.paidAmount || 0) > 0.005);
  const outstanding = unpaid.reduce((a, d) => a + (d.totals.total - (d.paidAmount || 0)), 0);
  const overdue = unpaid.filter((d) => d.dueDate && d.dueDate < today);
  const overdueAmt = overdue.reduce((a, d) => a + (d.totals.total - (d.paidAmount || 0)), 0);

  // Last six months of billing, for the bar chart
  const months = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(today + 'T00:00:00');
    d.setDate(1);
    d.setMonth(d.getMonth() - i);
    const key = d.toLocaleDateString('en-CA').slice(0, 7);
    const label = d.toLocaleDateString('en-IN', { month: 'short' });
    const total = bills.filter((b) => (b.date || '').startsWith(key)).reduce((a, b) => a + (b.totals?.total || 0), 0);
    months.push({ key, label, total });
  }
  const maxM = Math.max(1, ...months.map((m) => m.total));

  const recent = [...bills, ...estimates]
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''))
    .slice(0, 6);

  root.innerHTML = `
    <div class="kpis">
      <div class="kpi"><div class="kpi-label">Billed this month</div><div class="kpi-value">${money(billedMonth)}</div><div class="kpi-sub">${thisMonth.length} bill(s)</div></div>
      <div class="kpi"><div class="kpi-label">Received this month</div><div class="kpi-value">${money(receivedMonth)}</div><div class="kpi-sub">on bills dated this month</div></div>
      <div class="kpi kpi-warn"><div class="kpi-label">Outstanding</div><div class="kpi-value">${money(outstanding)}</div><div class="kpi-sub">${unpaid.length} unpaid bill(s)</div></div>
      <div class="kpi ${overdue.length ? 'kpi-bad' : ''}"><div class="kpi-label">Overdue</div><div class="kpi-value">${money(overdueAmt)}</div><div class="kpi-sub">${overdue.length} past due</div></div>
      <div class="kpi"><div class="kpi-label">Open estimates</div><div class="kpi-value">${estimates.filter((e) => e.status !== 'accepted').length}</div><div class="kpi-sub">${estimates.length} generated in total</div></div>
      <div class="kpi"><div class="kpi-label">Clients · Items</div><div class="kpi-value">${clients.length} · ${items.length}</div><div class="kpi-sub"><a href="#/clients">Clients</a> · <a href="#/items">Products & services</a></div></div>
    </div>

    <div class="grid-2 dash">
      <section class="card">
        <h3>Billing – last 6 months</h3>
        <div class="bars">
          ${months.map((m) => `
            <div class="bar-col" title="${esc(m.label)}: ${money(m.total)}">
              <div class="bar-val">${m.total ? money(m.total).replace('.00', '') : ''}</div>
              <div class="bar" style="height:${Math.round((m.total / maxM) * 100)}%"></div>
              <div class="bar-lbl">${esc(m.label)}</div>
            </div>`).join('')}
        </div>
      </section>

      <section class="card">
        <div class="line-head"><h3>Recent documents</h3><a href="#/invoices">View all bills →</a></div>
        ${recent.length ? `<ul class="list">${recent.map((d) => {
          const s = d.docType === 'estimate' ? (d.status || 'open') : paymentStatus(d.totals?.total, d.paidAmount);
          return `<li>
            <a href="#/doc/${d.id}"><strong>${esc(d.number || '')}</strong> · ${esc(d.client?.name || '')}</a>
            <span class="small muted">${fmtDate(d.date)}</span>
            <span class="right">${money(d.totals?.total)} <span class="pill pill-${s}">${esc(s)}</span></span>
          </li>`;
        }).join('')}</ul>` : '<p class="empty">No bills yet. <a href="#/doc/new/invoice">Create your first bill</a>.</p>'}
      </section>
    </div>

    <section class="card quick">
      <h3>Quick actions</h3>
      <a class="btn btn-primary" href="#/doc/new/invoice">+ New bill</a>
      <a class="btn btn-secondary" href="#/doc/new/estimate">+ New estimate</a>
      <a class="btn btn-secondary" href="#/clients">Add client</a>
      <a class="btn btn-secondary" href="#/items">Add product / service</a>
      <a class="btn btn-secondary" href="#/reports">Reports</a>
    </section>`;
}
