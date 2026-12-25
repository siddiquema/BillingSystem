// App shell: sign-in gate, business switcher, navigation and hash routing (#/invoices, #/doc/new/invoice, ...)
import { configured, auth } from './firebase.js';
import {
  onAuthStateChanged, signInWithEmailAndPassword, signOut,
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import * as db from './db.js';
import { addBusiness, switchBusiness, rememberedBusinessId } from './business.js';
import { $, $$, toast, errorText, setBusy } from './ui.js';
import { esc } from './lib/format.js';
import * as dashboard from './views/dashboard.js';
import * as clients from './views/clients.js';
import * as items from './views/items.js';
import * as documents from './views/documents.js';
import * as reports from './views/reports.js';
import * as settings from './views/settings.js';

const NAV = [
  { key: 'dashboard', label: 'Dashboard', icon: '▦' },
  { key: 'invoices', label: 'Invoices / Bills', icon: '₹' },
  { key: 'estimates', label: 'Estimates', icon: '✎' },
  { key: 'clients', label: 'Clients', icon: '☺' },
  { key: 'items', label: 'Products & services', icon: '▤' },
  { key: 'reports', label: 'Reports', icon: '≡' },
  { key: 'settings', label: 'Business settings', icon: '⚙' },
];

const app = document.getElementById('app');
let businesses = []; // [{ id, name }] for this login

function renderSetupNeeded() {
  app.innerHTML = `
    <div class="auth-wrap"><div class="auth-card">
      <h1>Universal Exports – Billing</h1>
      <p class="muted">Firebase is not set up yet.</p>
      <ol class="steps">
        <li>Open <code>js/firebase-config.js</code>.</li>
        <li>Paste the web app config from the Firebase console (see README, Part 2).</li>
        <li>Refresh this page.</li>
      </ol>
    </div></div>`;
}

function renderLogin(message = '') {
  app.innerHTML = `
    <div class="auth-wrap"><div class="auth-card">
      <div class="brand-big">Universal Exports</div>
      <h1>Billing</h1>
      <form id="login-form" class="stack">
        <label>Email<input type="email" name="email" required autocomplete="username"></label>
        <label>Password<input type="password" name="password" required autocomplete="current-password"></label>
        <p class="error" id="login-error">${message}</p>
        <button class="btn btn-primary btn-block" type="submit">Sign in</button>
      </form>
      <p class="muted small">Accounts are created in the Firebase console (Authentication → Users).</p>
    </div></div>`;
  $('#login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const btn = f.querySelector('button');
    setBusy(btn, true, 'Signing in…');
    try {
      await signInWithEmailAndPassword(auth, f.email.value.trim(), f.password.value);
    } catch (err) {
      setBusy(btn, false);
      $('#login-error').textContent = 'Sign-in failed. Check the email and password.';
    }
  });
}

function renderShell(user) {
  app.innerHTML = `
    <div class="layout">
      <aside class="sidebar" id="sidebar">
        <div class="brand">
          <div class="brand-sub">Business</div>
          <select id="biz-select" class="biz-select" aria-label="Choose business"></select>
          <button class="btn btn-ghost btn-sm biz-add" id="biz-add" type="button">+ Add business</button>
        </div>
        <nav>
          ${NAV.map((n) => `<a href="#/${n.key}" data-nav="${n.key}"><span class="ico">${n.icon}</span>${n.label}</a>`).join('')}
          <a href="#/doc/new/invoice" class="nav-cta"><span class="ico">+</span>New bill</a>
        </nav>
        <div class="sidebar-foot">
          <div class="small muted">${esc(user.email || '')}</div>
          <button class="btn btn-ghost btn-block" id="signout">Sign out</button>
        </div>
      </aside>
      <div class="main">
        <header class="topbar">
          <button class="btn btn-ghost menu-btn" id="menu-btn" aria-label="Open menu">☰</button>
          <div class="topbar-title" id="page-title">Dashboard</div>
          <a class="btn btn-primary btn-sm" href="#/doc/new/invoice">+ New bill</a>
        </header>
        <main id="view" class="view"></main>
      </div>
    </div>`;

  $('#menu-btn').addEventListener('click', () => $('#sidebar').classList.toggle('open'));
  $('#signout').addEventListener('click', () => signOut(auth));
  $('#biz-add').addEventListener('click', () => addBusiness());
  $('#biz-select').addEventListener('change', (e) => switchBusiness(e.target.value));
  $$('#sidebar nav a').forEach((a) => a.addEventListener('click', () => $('#sidebar').classList.remove('open')));
}

/** Fill the business switcher from the list, selecting the open business. */
function paintBusinessSwitch() {
  const sel = $('#biz-select');
  if (!sel) return;
  sel.innerHTML = businesses.map((b) => `<option value="${esc(b.id)}">${esc(b.name)}</option>`).join('');
  sel.value = db.currentBusinessId() || '';
}

const TITLES = {
  dashboard: 'Dashboard', invoices: 'Invoices / Bills', estimates: 'Estimates', clients: 'Clients',
  items: 'Products & services', reports: 'Reports', settings: 'Business settings',
};

async function route() {
  const parts = (location.hash || '#/dashboard').replace(/^#\/?/, '').split('/').filter(Boolean);
  const [page = 'dashboard', a, b] = parts;
  const root = $('#view');
  if (!root) return;

  $$('#sidebar nav a[data-nav]').forEach((el) => {
    el.classList.toggle('active', el.dataset.nav === page || (page === 'doc' && el.dataset.nav === (a === 'new' ? (b === 'estimate' ? 'estimates' : 'invoices') : '')));
  });

  let title = TITLES[page] || 'Billing';
  root.innerHTML = '<div class="loading">Loading…</div>';
  try {
    if (page === 'dashboard') await dashboard.render(root);
    else if (page === 'invoices') { title = 'Invoices / Bills'; await documents.renderList(root, 'invoice'); }
    else if (page === 'estimates') { title = 'Estimates'; await documents.renderList(root, 'estimate'); }
    else if (page === 'doc' && a === 'new') { title = b === 'estimate' ? 'New estimate' : 'New bill'; await documents.renderEditor(root, { type: b === 'estimate' ? 'estimate' : 'invoice' }); }
    else if (page === 'doc' && a) { title = 'Edit document'; await documents.renderEditor(root, { id: a }); }
    else if (page === 'clients') await clients.render(root);
    else if (page === 'items') await items.render(root);
    else if (page === 'reports') await reports.render(root);
    else if (page === 'settings') await settings.render(root);
    else root.innerHTML = '<p>Page not found.</p>';
  } catch (err) {
    root.innerHTML = `<div class="card error-card"><h3>Something went wrong</h3><p>${errorText(err)}</p></div>`;
  }
  $('#page-title').textContent = title;
  document.title = `${title} · Universal Exports Billing`;
}

window.addEventListener('hashchange', route);

// Business list changes: a new business, or a rename. Switching also reloads the open page.
async function syncBusinesses(reroute) {
  businesses = await db.listBusinesses();
  paintBusinessSwitch();
  if (reroute) route();
}
window.addEventListener('business-switched', () => syncBusinesses(true));
window.addEventListener('business-list-changed', () => syncBusinesses(false));

/** Sign-in: make sure every business exists (moving old single-business data into one, once), then open one. */
async function openFirstBusiness() {
  businesses = await db.startUp();
  const remembered = rememberedBusinessId();
  const pick = businesses.find((b) => b.id === remembered) || businesses[0];
  db.setCurrentBusiness(pick.id);
  try { localStorage.setItem('universal-exports-current-business', pick.id); } catch { /* ignore */ }
  paintBusinessSwitch();
}

if (!configured) {
  renderSetupNeeded();
} else {
  onAuthStateChanged(auth, async (user) => {
    if (!user) {
      renderLogin();
      return;
    }
    if (!$('#view')) renderShell(user);
    try {
      await openFirstBusiness();
    } catch (err) {
      $('#view').innerHTML = `<div class="card error-card"><h3>Could not load your businesses</h3><p>${errorText(err)}</p></div>`;
      return;
    }
    route();
  });
}

export { route, toast };
