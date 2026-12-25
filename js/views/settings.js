// Business profile used on every bill, plus tax and numbering defaults.
import * as db from '../db.js';
import { STATES } from '../lib/tax.js';
import { buildBackup, verifyBackup } from '../lib/backup.js';
import { encryptBackup, decryptBackup, isEncryptedBackup } from '../lib/backup-crypto.js';
import { askPassphrase } from '../passphrase.js';
import { esc } from '../lib/format.js';
import { toast, errorText, setBusy, confirmBox, $ } from '../ui.js';
import { configured } from '../firebase.js';
import { firebaseConfig } from '../firebase-config.js';
import { shrinkImage } from '../lib/image.js';
import { refreshBusinessList } from '../business.js';

// Logo sits beside the business name; banner runs across the top of every bill and estimate.
const IMAGE_SPECS = {
  logo: { field: 'logoDataUrl', label: 'Logo', maxWidth: 400, maxHeight: 400, hint: 'Square or near-square works best, e.g. 400 × 400.' },
  banner: { field: 'bannerDataUrl', label: 'Banner', maxWidth: 1600, maxHeight: 500, hint: 'A wide picture works best, about 3:1, e.g. 1200 × 400.' },
};

function imageSlot(kind, dataUrl) {
  const spec = IMAGE_SPECS[kind];
  return `
    <div class="img-slot img-${kind}" data-slot="${kind}">
      <div class="small"><strong>${spec.label}</strong> <span class="muted">${spec.hint}</span></div>
      <div class="img-preview">${dataUrl ? `<img src="${dataUrl}" alt="${spec.label} preview">` : '<span class="muted small">Not set</span>'}</div>
      <div class="btn-row">
        <label class="btn btn-secondary btn-sm">Choose ${spec.label.toLowerCase()}
          <input type="file" accept="image/png,image/jpeg,image/webp" data-img-file="${kind}" hidden>
        </label>
        ${dataUrl ? `<button type="button" class="btn btn-ghost btn-sm" data-img-remove="${kind}">Remove</button>` : ''}
      </div>
    </div>`;
}

export async function render(root) {
  const s = await db.getSettings();
  root.innerHTML = `
    <form id="f" class="stack-lg">
      <section class="card">
        <h3>Business profile</h3>
        <p class="muted small">Printed on every bill and estimate.</p>
        <div class="form-grid">
          <label class="span-2">Business name<input name="name" required value="${esc(s.name)}"></label>
          <label class="span-2">Address<textarea name="address" rows="2">${esc(s.address)}</textarea></label>
          <label>Phone<input name="phone" value="${esc(s.phone)}"></label>
          <label>Email<input name="email" type="email" value="${esc(s.email)}"></label>
          <label>GSTIN<input name="gstin" maxlength="15" value="${esc(s.gstin)}" placeholder="Leave blank if not registered"></label>
          <label>Business state (for GST)<select name="stateCode"><option value="">— Select —</option>
            ${STATES.map(([c, n]) => `<option value="${c}" ${s.stateCode === c ? 'selected' : ''}>${esc(n)}</option>`).join('')}
          </select></label>
          <label>UPI ID (shown on bill)<input name="upi" value="${esc(s.upi)}" placeholder="name@bank"></label>
          <label class="span-2">Bank details (shown on bill)<textarea name="bank" rows="2">${esc(s.bank)}</textarea></label>
          <label class="span-2">Footer note<input name="note" value="${esc(s.note)}"></label>
        </div>
      </section>

      <section class="card" id="images-card">
        <h3>Logo and banner</h3>
        <p class="muted small">Shown at the top of every bill and estimate for this business. Pictures are shrunk automatically to keep them small. They are saved as soon as you choose them.</p>
        <div class="img-grid">
          ${imageSlot('logo', s.logoDataUrl)}
          ${imageSlot('banner', s.bannerDataUrl)}
        </div>
      </section>

      <section class="card">
        <h3>Tax and numbering defaults</h3>
        <div class="form-grid">
          <label class="check span-2"><input type="checkbox" name="nonTaxBusiness" ${s.nonTaxBusiness ? 'checked' : ''}> Non-tax business: do not show or charge GST on bills and estimates</label>
          <label class="check"><input type="checkbox" name="defaultInclusive" ${s.defaultInclusive ? 'checked' : ''}> Prices are GST-inclusive by default</label>
          <label class="check"><input type="checkbox" name="defaultRoundOff" ${s.defaultRoundOff ? 'checked' : ''}> Round total to nearest rupee by default</label>
          <label>Invoice / bill prefix<input name="invoicePrefix" value="${esc(s.invoicePrefix)}"></label>
          <label>Estimate prefix<input name="estimatePrefix" value="${esc(s.estimatePrefix)}"></label>
        </div>
        <p class="muted small">Numbers look like <code>INV/26-27/0001</code> and restart every financial year (April to March).</p>
      </section>

      <section class="card">
        <h3>Connection</h3>
        <p class="small">Firebase project: <strong>${configured ? esc(firebaseConfig.projectId) : 'not connected'}</strong></p>
      </section>

      <section class="card">
        <h3>Backup</h3>
        <p class="muted small">Downloads every client, product or service, bill, estimate, setting and bill counter as one encrypted file. You choose the passphrase. Without it the file cannot be opened, so keep the passphrase safe.</p>
        <button type="button" class="btn btn-secondary" id="backup">Download full backup</button>
      </section>

      <section class="card" id="restore-card">
        <h3>Restore from backup</h3>
        <p class="muted small">Choose a backup file. It is checked first (checksum, record ids, bill numbers and totals). Nothing is written until you confirm. Records keep their original ids, so restoring the same file twice does not duplicate anything.</p>
        <input type="file" id="restore-file" accept="application/json,.json">
        <div id="restore-report" class="restore-report"></div>
        <fieldset class="restore-mode" id="restore-mode" hidden>
          <legend class="small">Records that already exist in the database</legend>
          <label class="check"><input type="radio" name="mode" value="skip" checked> Skip them (recommended)</label>
          <label class="check"><input type="radio" name="mode" value="overwrite"> Overwrite them with the backup copy</label>
        </fieldset>
        <div class="actions-bar"><button type="button" class="btn btn-primary" id="restore-go" disabled>Restore this backup</button></div>
      </section>

      <div class="actions-bar"><button class="btn btn-primary" type="submit">Save settings</button></div>
    </form>`;

  // Logo and banner: handled here, saved straight away. Listeners sit on this card, which is redrawn each visit.
  $('#images-card', root).addEventListener('change', async (e) => {
    const input = e.target.closest('[data-img-file]');
    if (!input || !input.files[0]) return;
    const kind = input.dataset.imgFile;
    const spec = IMAGE_SPECS[kind];
    try {
      const img = await shrinkImage(input.files[0], spec);
      await db.saveSettings({ [spec.field]: img.dataUrl });
      $(`[data-slot="${kind}"]`, root).outerHTML = imageSlot(kind, img.dataUrl);
      toast(`${spec.label} saved (${Math.round(img.bytes / 1024)} KB, ${img.width} × ${img.height})`);
    } catch (err) {
      toast(errorText(err), 'error');
    } finally {
      input.value = '';
    }
  });
  $('#images-card', root).addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-img-remove]');
    if (!btn) return;
    const kind = btn.dataset.imgRemove;
    const spec = IMAGE_SPECS[kind];
    if (!await confirmBox(`Remove the ${spec.label.toLowerCase()} from this business's bills?`, 'Remove')) return;
    try {
      await db.saveSettings({ [spec.field]: '' });
      $(`[data-slot="${kind}"]`, root).outerHTML = imageSlot(kind, '');
      toast(`${spec.label} removed`);
    } catch (err) {
      toast(errorText(err), 'error');
    }
  });

  $('#backup', root).addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const passphrase = await askPassphrase({
      title: 'Passphrase for this backup',
      message: 'The backup is encrypted with this passphrase. Without it the file cannot be restored. Write it down somewhere safe; it cannot be recovered.',
      confirm: true,
    });
    if (!passphrase) return;
    setBusy(btn, true, 'Encrypting…');
    try {
      const data = await db.exportAll();
      const backup = await buildBackup(data);
      const json = JSON.stringify(await encryptBackup(backup, passphrase), null, 2);
      const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `universal-exports-backup-${new Date().toLocaleDateString('en-CA')}-encrypted.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      toast(`Backup downloaded: ${data.documents.length} documents, ${data.clients.length} clients`);
    } catch (err) {
      toast(errorText(err), 'error');
    } finally {
      setBusy(btn, false);
    }
  });

  // ----- Restore: pick file -> verify -> preview -> confirm -> write -----
  let pending = null; // { data, verification } for the chosen file
  const report = $('#restore-report', root);
  const goBtn = $('#restore-go', root);
  const modeBox = $('#restore-mode', root);

  const showPreview = async () => {
    if (!pending) return;
    const overwrite = root.querySelector('input[name=mode]:checked').value === 'overwrite';
    const v = pending.verification;
    if (!v.ok) {
      // A failed file is never previewed or written: show only the reasons.
      report.innerHTML = `<div class="verify-bad"><strong>Not restored. The file failed verification:</strong><ul>${v.errors.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>`;
      modeBox.hidden = true;
      goBtn.disabled = true;
      return;
    }
    const preview = await db.restoreBackup(pending.data, { overwrite, dryRun: true });
    const rows = ['clients', 'items', 'documents', 'counters'].map((c) => `
      <tr><td>${c}</td><td class="num">${v.counts[c] ?? 0}</td><td class="num">${preview.written[c]}</td><td class="num">${preview.skipped[c] || 0}</td></tr>`).join('');
    const errs = v.errors.length
      ? `<div class="verify-bad"><strong>Not restored. The file failed verification:</strong><ul>${v.errors.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>`
      : `<div class="verify-ok"><strong>Verified.</strong> Checksum, record ids, bill numbers and totals all check out.</div>`;
    const warn = v.warnings.map((w) => `<div class="small muted">Note: ${esc(w)}</div>`).join('');
    const skippedNums = preview.skippedNumbers.length
      ? `<div class="verify-bad small">These bills were skipped because their number is already used by a different bill: ${preview.skippedNumbers.map(esc).join(', ')}</div>` : '';
    report.innerHTML = `
      ${errs}${warn}
      <table class="table small"><thead><tr><th>Records</th><th class="num">In file</th><th class="num">Will write</th><th class="num">Skip</th></tr></thead><tbody>${rows}</tbody></table>
      <div class="small">Business settings: ${preview.settings === 'restored' ? 'will be restored from the file' : 'your current settings are kept'}</div>
      ${skippedNums}`;
    modeBox.hidden = false;
    goBtn.disabled = !v.ok;
    pending.overwrite = overwrite;
  };

  $('#restore-file', root).addEventListener('change', async (e) => {
    const file = e.target.files[0];
    pending = null;
    goBtn.disabled = true;
    modeBox.hidden = true;
    report.innerHTML = '';
    if (!file) return;
    report.innerHTML = '<div class="muted small">Checking file…</div>';
    try {
      const text = await file.text();
      let obj;
      try { obj = JSON.parse(text); } catch { report.innerHTML = '<div class="verify-bad">This file is not valid JSON, so it cannot be a backup.</div>'; return; }
      let encrypted = false;
      if (isEncryptedBackup(obj)) {
        encrypted = true;
        const passphrase = await askPassphrase({
          title: 'Backup passphrase',
          message: 'Enter the passphrase this backup was encrypted with.',
        });
        if (!passphrase) { report.innerHTML = '<div class="muted small">Restore cancelled.</div>'; return; }
        try {
          obj = await decryptBackup(obj, passphrase);
        } catch (err) {
          report.innerHTML = `<div class="verify-bad">${esc(err.message)}</div>`;
          return;
        }
      }
      const verification = await verifyBackup(obj);
      if (!encrypted) verification.warnings.push('This backup is not encrypted. New backups are encrypted with a passphrase.');
      pending = { data: obj, verification };
      await showPreview();
    } catch (err) {
      report.innerHTML = `<div class="verify-bad">${esc(errorText(err))}</div>`;
    }
  });

  root.querySelectorAll('input[name=mode]').forEach((r) => r.addEventListener('change', showPreview));

  goBtn.addEventListener('click', async () => {
    if (!pending || !pending.verification.ok) return;
    const mode = pending.overwrite ? 'overwrite existing records with the backup copy' : 'skip records that already exist';
    const what = `${pending.data.documents.length} documents and ${pending.data.clients.length} clients`;
    if (!await confirmBox(`Restore ${what}? Mode: ${mode}. This writes to your live database.`, 'Restore now')) return;
    setBusy(goBtn, true, 'Restoring…');
    try {
      const r = await db.restoreBackup(pending.data, { overwrite: pending.overwrite });
      const total = Object.values(r.written).reduce((a, b) => a + b, 0);
      toast(`Restore complete: ${total} records written${r.skippedNumbers.length ? `, ${r.skippedNumbers.length} bill(s) skipped` : ''}.`);
      render(root);
    } catch (err) {
      toast(errorText(err), 'error');
      setBusy(goBtn, false);
    }
  });

  $('#f', root).addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const btn = f.querySelector('button[type=submit]');
    const d = Object.fromEntries(new FormData(f));
    const nonTax = f.nonTaxBusiness.checked;
    const data = {
      ...d,
      nonTaxBusiness: nonTax,
      defaultTaxMode: nonTax ? 'none' : 'auto',
      defaultInclusive: f.defaultInclusive.checked,
      defaultRoundOff: f.defaultRoundOff.checked,
    };
    setBusy(btn, true, 'Saving…');
    try {
      await db.saveSettings(data);
      refreshBusinessList(); // the business name may have changed in the switcher
      toast('Settings saved');
    } catch (err) {
      toast(errorText(err), 'error');
    } finally {
      setBusy(btn, false);
    }
  });
}
