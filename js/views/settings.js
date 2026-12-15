// Business profile used on every bill, plus tax and numbering defaults.
import * as db from '../db.js';
import { STATES } from '../lib/tax.js';
import { esc } from '../lib/format.js';
import { toast, errorText, setBusy, $ } from '../ui.js';
import { configured } from '../firebase.js';
import { firebaseConfig } from '../firebase-config.js';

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

      <section class="card">
        <h3>Tax and numbering defaults</h3>
        <div class="form-grid">
          <label>Default tax mode<select name="defaultTaxMode">
            <option value="auto" ${s.defaultTaxMode !== 'none' ? 'selected' : ''}>GST (CGST+SGST or IGST by state)</option>
            <option value="none" ${s.defaultTaxMode === 'none' ? 'selected' : ''}>No GST (unregistered / exempt)</option>
          </select></label>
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
        <p class="muted small">Downloads every client, product or service, bill, estimate, setting and bill counter as one JSON file. It contains customer details, so store it safely.</p>
        <button type="button" class="btn btn-secondary" id="backup">Download full backup</button>
      </section>

      <div class="actions-bar"><button class="btn btn-primary" type="submit">Save settings</button></div>
    </form>`;

  $('#backup', root).addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    setBusy(btn, true, 'Preparing…');
    try {
      const data = await db.exportAll();
      // Firestore timestamps become ISO text so the file is plain JSON.
      const json = JSON.stringify(data, (k, v) => (v && typeof v.toDate === 'function' ? v.toDate().toISOString() : v), 2);
      const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `universal-exports-backup-${new Date().toLocaleDateString('en-CA')}.json`;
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

  $('#f', root).addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const btn = f.querySelector('button[type=submit]');
    const d = Object.fromEntries(new FormData(f));
    const data = {
      ...d,
      defaultInclusive: f.defaultInclusive.checked,
      defaultRoundOff: f.defaultRoundOff.checked,
    };
    setBusy(btn, true, 'Saving…');
    try {
      await db.saveSettings(data);
      toast('Settings saved');
    } catch (err) {
      toast(errorText(err), 'error');
    } finally {
      setBusy(btn, false);
    }
  });
}
