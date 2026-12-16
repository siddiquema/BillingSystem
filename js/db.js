// Firestore access layer. Collections:
//   clients, items, documents   - one doc per record
//   settings/business           - the business profile (one doc)
//   counters/{type}_{FY}        - running numbers for bills and estimates
import {
  collection, doc, getDoc, getDocs, setDoc, addDoc, deleteDoc,
  runTransaction, serverTimestamp, writeBatch, Timestamp,
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import { db, auth } from './firebase.js';

// Every save, delete and restore leaves a line in auditLog: who, what, when.
// Only the id and bill number are recorded, not customer details.
async function audit(action, collectionName, recordId, number = '') {
  try {
    await addDoc(collection(db, 'auditLog'), {
      action,
      collection: collectionName,
      recordId: recordId || '',
      number: number || '',
      by: auth?.currentUser?.uid || '',
      at: serverTimestamp(),
    });
  } catch (err) {
    // An audit failure must not hide a successful save, but it is reported in the console.
    console.error('Audit log write failed', err);
  }
}

export const DEFAULT_SETTINGS = {
  name: 'Universal Exports',
  address: '',
  phone: '',
  email: '',
  gstin: '',
  stateCode: '',
  upi: '',
  bank: '',
  invoicePrefix: 'INV',
  estimatePrefix: 'EST',
  defaultTaxMode: 'auto',
  nonTaxBusiness: false, // true = bills and estimates never show or charge GST
  defaultInclusive: false,
  defaultRoundOff: true,
  note: 'Thank you for your business!',
};

export async function list(name) {
  const snap = await getDocs(collection(db, name));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

export async function get(name, id) {
  const snap = await getDoc(doc(db, name, id));
  return snap.exists() ? { id: snap.id, ...snap.data() } : null;
}

/** Create (no id) or update (with id) a record. Returns the id. */
export async function save(name, data) {
  const { id, ...rest } = data;
  const payload = { ...rest, updatedAt: serverTimestamp() };
  if (id) {
    await setDoc(doc(db, name, id), payload, { merge: true });
    await audit('update', name, id, rest.number);
    return id;
  }
  const ref = await addDoc(collection(db, name), { ...payload, createdAt: serverTimestamp() });
  await audit('create', name, ref.id, rest.number);
  return ref.id;
}

export async function remove(name, id) {
  await deleteDoc(doc(db, name, id));
  await audit('delete', name, id);
}

/** Delete a draft. Numbered (generated) bills are refused, so bill numbers never have gaps. */
export async function removeDraft(id) {
  const existing = await get('documents', id);
  if (!existing) return;
  if (existing.generated) throw new Error('Numbered bills cannot be deleted. Keep bill numbers in sequence.');
  await deleteDoc(doc(db, 'documents', id));
  await audit('delete', 'documents', id);
}

/** Next number like "INV/26-27/0001". Uses a transaction so two users cannot get the same number. */
export async function nextNumber(type, prefix, fy) {
  const ref = doc(db, 'counters', `${type}_${fy}`);
  const n = await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    const next = (snap.exists() ? snap.data().next : 0) + 1;
    tx.set(ref, { next });
    return next;
  });
  return `${prefix}/${fy}/${String(n).padStart(4, '0')}`;
}

export async function getSettings() {
  const snap = await getDoc(doc(db, 'settings', 'business'));
  return { ...DEFAULT_SETTINGS, ...(snap.exists() ? snap.data() : {}) };
}

export async function saveSettings(data) {
  await setDoc(doc(db, 'settings', 'business'), { ...data, updatedAt: serverTimestamp() }, { merge: true });
}

/** Everything in the database as plain JSON-safe data (timestamps become ISO text). */
export async function exportAll() {
  const [settings, clients, items, documents, counters] = await Promise.all([
    getSettings(), list('clients'), list('items'), list('documents'), list('counters'),
  ]);
  const out = {
    exportedAt: new Date().toISOString(),
    settings,
    clients,
    items,
    documents,
    counters,
  };
  return JSON.parse(JSON.stringify(out, (k, v) => (v && typeof v.toDate === 'function' ? v.toDate().toISOString() : v)));
}

const TIME_KEYS = ['createdAt', 'updatedAt'];
function toFirestore(fields) {
  const out = { ...fields };
  for (const k of TIME_KEYS) {
    if (typeof out[k] === 'string' && !Number.isNaN(Date.parse(out[k]))) out[k] = Timestamp.fromDate(new Date(out[k]));
  }
  return out;
}

/**
 * Restore a verified backup. Records keep their original ids, so nothing is duplicated.
 *  - overwrite false (default): records that already exist are left alone.
 *  - a bill whose number is already used by a different record is skipped and reported.
 *  - bill counters only move forward, so a restored number is never handed out again.
 *  - dryRun true: returns the same report without writing anything (used for the preview).
 */
export async function restoreBackup(data, { overwrite = false, dryRun = false } = {}) {
  const result = {
    written: { clients: 0, items: 0, documents: 0, counters: 0 },
    skipped: { clients: 0, items: 0, documents: 0, counters: 0 },
    skippedNumbers: [],
    settings: 'kept',
  };
  const existingIds = {};
  for (const c of ['clients', 'items', 'documents']) {
    existingIds[c] = new Set((await list(c)).map((r) => r.id));
  }
  const existingDocs = await list('documents');
  const numberOwner = {};
  for (const d of existingDocs) if (d.number) numberOwner[`${d.docType}|${d.number}`] = d.id;
  const existingCounters = Object.fromEntries((await list('counters')).map((c) => [c.id, c.next || 0]));

  const ops = [];
  for (const c of ['clients', 'items', 'documents']) {
    for (const rec of data[c]) {
      if (existingIds[c].has(rec.id) && !overwrite) {
        result.skipped[c]++;
        continue;
      }
      if (c === 'documents' && rec.number) {
        const owner = numberOwner[`${rec.docType}|${rec.number}`];
        if (owner && owner !== rec.id) {
          result.skipped.documents++;
          result.skippedNumbers.push(rec.number);
          continue;
        }
      }
      const { id, ...fields } = rec;
      ops.push({ ref: doc(db, c, id), data: toFirestore(fields) });
      result.written[c]++;
    }
  }
  for (const k of data.counters) {
    const next = Math.max(existingCounters[k.id] || 0, k.next);
    ops.push({ ref: doc(db, 'counters', k.id), data: { next } });
    result.written.counters++;
  }
  const settingsSnap = await getDoc(doc(db, 'settings', 'business'));
  if (overwrite || !settingsSnap.exists()) {
    ops.push({ ref: doc(db, 'settings', 'business'), data: toFirestore(data.settings) });
    result.settings = 'restored';
  }

  if (!dryRun) {
    for (let i = 0; i < ops.length; i += 400) {
      const batch = writeBatch(db);
      for (const op of ops.slice(i, i + 400)) batch.set(op.ref, op.data);
      await batch.commit();
    }
    await audit('restore', 'backup', '', `${ops.length} writes, overwrite=${overwrite}`);
  }
  return result;
}
