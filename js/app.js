// App shell: sign-in gate, navigation and hash routing (#/invoices, #/doc/new/invoice, ...)
import { configured, auth } from './firebase.js';
import {
  onAuthStateChanged, signInWithEmailAndPassword, signOut,
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import { $, $$, toast, errorText, setBusy } from './ui.js';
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
          <div class="brand-name">Universal Exports</div>
          <div class="brand-sub">Billing</div>
        </div>
        <nav>
          ${NAV.map((n) => `<a href="#/${n.key}" data-nav="${n.key}"><span class="ico">${n.icon}</span>${n.label}</a>`).join('')}
          <a href="#/doc/new/invoice" class="nav-cta"><span class="ico">+</span>New bill</a>
        </nav>
        <div class="sidebar-foot">
          <div class="small muted">${user.email || ''}</div>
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
  $$('#sidebar nav a').forEach((a) => a.addEventListener('click', () => $('#sidebar').classList.remove('open')));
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

if (!configured) {
  renderSetupNeeded();
} else {
  onAuthStateChanged(auth, (user) => {
    if (!user) {
      renderLogin();
      return;
    }
    if (!$('#view')) renderShell(user);
    route();
  });
}

export { route, toast };
