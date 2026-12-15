// Backup creation and verification. Pure JavaScript (no Firebase) so it can be tested with Node.
// A backup file carries a SHA-256 checksum of its contents, and it is checked before any restore:
// checksum, app and version, record ids, bill numbers, and bill totals recalculated from the lines.
import { computeDocument } from './tax.js';

export const BACKUP_APP = 'Universal Exports Billing';
export const BACKUP_VERSION = 1;
const COLLECTIONS = ['clients', 'items', 'documents', 'counters'];
const ID_RE = /^[A-Za-z0-9_-]{1,128}$/;

export async function sha256Hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** data: plain object from db.exportAll(). Returns the object to save as JSON, with a checksum. */
export async function buildBackup(data) {
  const body = {
    app: BACKUP_APP,
    backupVersion: BACKUP_VERSION,
    exportedAt: data.exportedAt,
    settings: data.settings,
    clients: data.clients,
    items: data.items,
    documents: data.documents,
    counters: data.counters,
  };
  const checksum = await sha256Hex(JSON.stringify(body));
  return { ...body, checksum };
}

/** Returns { ok, errors, warnings, counts }. ok is false if anything would break or duplicate data. */
export async function verifyBackup(obj) {
  const errors = [];
  const warnings = [];
  const counts = {};
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    return { ok: false, errors: ['The file is not a backup object.'], warnings, counts };
  }
  if (obj.app !== BACKUP_APP) errors.push('This file is not a Universal Exports billing backup.');
  if (obj.backupVersion !== BACKUP_VERSION) errors.push(`Unsupported backup version: ${obj.backupVersion}.`);

  if (typeof obj.checksum !== 'string') {
    errors.push('The backup has no checksum, so it cannot be verified.');
  } else {
    const { checksum, ...body } = obj;
    const actual = await sha256Hex(JSON.stringify(body));
    if (actual !== checksum) errors.push('Checksum mismatch: the file was changed or damaged after it was made.');
  }

  if (!obj.settings || typeof obj.settings !== 'object') errors.push('The settings section is missing.');

  for (const c of COLLECTIONS) {
    if (!Array.isArray(obj[c])) {
      errors.push(`The "${c}" section is missing or is not a list.`);
      continue;
    }
    counts[c] = obj[c].length;
    const seen = new Set();
    for (const r of obj[c]) {
      if (!r || typeof r !== 'object' || typeof r.id !== 'string' || !ID_RE.test(r.id)) {
        errors.push(`A record in "${c}" has a missing or invalid id.`);
        continue;
      }
      if (seen.has(r.id)) errors.push(`Record id ${r.id} appears twice in "${c}". Restoring would create duplicates.`);
      seen.add(r.id);
    }
  }

  for (const k of Array.isArray(obj.counters) ? obj.counters : []) {
    if (!Number.isInteger(k?.next) || k.next < 0) errors.push(`Bill counter ${k?.id} has an invalid value.`);
  }

  const numbers = new Set();
  for (const d of Array.isArray(obj.documents) ? obj.documents : []) {
    if (!d || typeof d !== 'object') continue;
    const label = d.number || d.id;
    if (!['invoice', 'estimate'].includes(d.docType)) {
      errors.push(`${label} has an unknown document type.`);
      continue;
    }
    if (!Array.isArray(d.lines) || !d.totals || typeof d.totals.total !== 'number') {
      errors.push(`${label} has no lines or no total.`);
      continue;
    }
    if (d.number) {
      const key = `${d.docType}|${d.number}`;
      if (numbers.has(key)) errors.push(`Bill number ${d.number} appears more than once.`);
      numbers.add(key);
    }
    // Recalculate the total from the saved lines; a mismatch means the file was edited or damaged.
    const r = computeDocument({
      lines: d.lines,
      taxMode: d.taxMode,
      inclusive: d.inclusive,
      sellerState: d.seller?.stateCode || obj.settings?.stateCode || '',
      buyerState: d.client?.stateCode || '',
      roundOff: d.roundOff,
    });
    if (Math.abs(r.total - d.totals.total) > 0.005) {
      errors.push(`The total of ${label} does not match its lines (file says ${d.totals.total}, recalculated ${r.total}).`);
    }
  }

  const drafts = (obj.documents || []).filter((d) => d && !d.generated).length;
  if (drafts) warnings.push(`${drafts} unnumbered draft(s) included.`);

  return { ok: errors.length === 0, errors, warnings, counts };
}
