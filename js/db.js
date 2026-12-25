// Firestore access layer. Every business has its own data, kept apart by path:
//   businesses/{businessId}                  - the business profile (name, address, GST, logo, banner...)
//   businesses/{businessId}/clients          - one doc per client
//   businesses/{businessId}/items            - products and services
//   businesses/{businessId}/documents        - estimates and bills
//   businesses/{businessId}/counters/{type}_{FY} - running bill and estimate numbers
//   businesses/{businessId}/auditLog         - who changed what, when
// Top-level clients, items, documents, counters and settings/business are the old single-business
// data. They are only read, once, to move them into the first business.
import {
  collection, doc, getDoc, getDocs, setDoc, addDoc, deleteDoc,
  runTransaction, serverTimestamp, writeBatch, Timestamp,
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import { db, auth } from './firebase.js';

export const DEFAULT_SETTINGS = {
  name: 'My business',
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
  logoDataUrl: '',   // small picture shown at the top of bills (image stored in the database)
  bannerDataUrl: '', // wide picture across the top of bills
};

// ----- Which business is open -----
let current = null;

export function setCurrentBusiness(id) {
  current = id;
}

export function currentBusinessId() {
  return current;
}

function requireBiz() {
  if (!current) throw new Error('No business is selected.');
  return current;
}

const bizCol = (name) => collection(db, 'businesses', requireBiz(), name);
const bizDoc = (name, id) => doc(db, 'businesses', requireBiz(), name, id);
const profileRef = () => doc(db, 'businesses', requireBiz());

// ----- Businesses -----

export async function listBusinesses() {
  const snap = await getDocs(collection(db, 'businesses'));
  return snap.docs
    .map((d) => ({ id: d.id, name: d.data().name || 'Unnamed business' }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function createBusiness(name) {
  const ref = doc(collection(db, 'businesses'));
  await setDoc(ref, {
    ...DEFAULT_SETTINGS,
    name: (name || '').trim() || 'My business',
    ownerUid: auth?.currentUser?.uid || '',
    createdAt: serverTimestamp(),
  });
  return ref.id;
}

async function writeInBatches(ops) {
  for (let i = 0; i < ops.length; i += 400) {
    const batch = writeBatch(db);
    for (const op of ops.slice(i, i + 400)) {
      if (op.merge) batch.set(op.ref, op.data, { merge: true });
      else batch.set(op.ref, op.data);
    }
    await batch.commit();
  }
}

const MIGRATED_ID = 'universal-exports-main';

/** Copies the old single-business data into a new business. Returns its id, or null if there was nothing. */
async function migrateLegacy() {
  const legacySettings = await getDoc(doc(db, 'settings', 'business'));
  const legacy = {};
  for (const c of ['clients', 'items', 'documents', 'counters']) {
    legacy[c] = (await getDocs(collection(db, c))).docs;
  }
  const hasData = legacySettings.exists() || Object.values(legacy).some((docs) => docs.length > 0);
  if (!hasData) return null;

  const id = MIGRATED_ID; // fixed id, so a retry overwrites the same records instead of making copies
  const profile = {
    ...DEFAULT_SETTINGS,
    ...(legacySettings.exists() ? legacySettings.data() : {}),
    ownerUid: auth?.currentUser?.uid || '',
    migratedFrom: 'single-business data',
    createdAt: serverTimestamp(),
  };
  // Each old record is written on its own, so a record the rules refuse is named on screen
  // instead of failing the whole copy without a reason.
  const failed = [];
  for (const c of Object.keys(legacy)) {
    for (const d of legacy[c]) {
      try {
        await setDoc(doc(db, 'businesses', id, c, d.id), d.data());
      } catch (err) {
        failed.push(`${c}/${d.id} (${err.code || err.message})`);
      }
    }
  }
  if (failed.length) {
    throw new Error(`${failed.length} old record(s) could not be copied, so the new business was not created. Refused: ${failed.slice(0, 15).join(', ')}`);
  }
  // The business profile is written last, so the copy is only "done" once every record has been copied.
  await setDoc(doc(db, 'businesses', id), profile);
  return id;
}

/**
 * Called when the owner signs in. Returns the business list.
 * If there are no businesses yet, the old data is moved into the first one.
 */
export async function startUp() {
  let list = await listBusinesses();
  if (list.length === 0) {
    const migrated = await migrateLegacy();
    if (!migrated) await createBusiness('My business');
    list = await listBusinesses();
  }
  return list;
}

// ----- Records -----

export async function list(name) {
  const snap = await getDocs(bizCol(name));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

export async function get(name, id) {
  const snap = await getDoc(bizDoc(name, id));
  return snap.exists() ? { id: snap.id, ...snap.data() } : null;
}

// Every save, delete and restore leaves a line in the business audit log: who, what, when.
// Only the id and bill number are recorded, not customer details.
async function audit(action, collectionName, recordId, number = '') {
  try {
    await addDoc(bizCol('auditLog'), {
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

/** Create (no id) or update (with id) a record. Returns the id. */
export async function save(name, data) {
  const { id, ...rest } = data;
  const payload = { ...rest, updatedAt: serverTimestamp() };
  if (id) {
    await setDoc(bizDoc(name, id), payload, { merge: true });
    await audit('update', name, id, rest.number);
    return id;
  }
  const ref = await addDoc(bizCol(name), { ...payload, createdAt: serverTimestamp() });
  await audit('create', name, ref.id, rest.number);
  return ref.id;
}

export async function remove(name, id) {
  await deleteDoc(bizDoc(name, id));
  await audit('delete', name, id);
}

/** Delete a draft. Numbered (generated) bills are refused, so bill numbers never have gaps. */
export async function removeDraft(id) {
  const existing = await get('documents', id);
  if (!existing) return;
  if (existing.generated) throw new Error('Numbered bills cannot be deleted. Keep bill numbers in sequence.');
  await deleteDoc(bizDoc('documents', id));
  await audit('delete', 'documents', id);
}

/** Next number like "INV/26-27/0001". Uses a transaction so two users cannot get the same number. */
export async function nextNumber(type, prefix, fy) {
  const ref = bizDoc('counters', `${type}_${fy}`);
  const n = await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    const next = (snap.exists() ? snap.data().next : 0) + 1;
    tx.set(ref, { next });
    return next;
  });
  return `${prefix}/${fy}/${String(n).padStart(4, '0')}`;
}

// ----- Business profile -----

export async function getSettings() {
  const snap = await getDoc(profileRef());
  return { ...DEFAULT_SETTINGS, ...(snap.exists() ? snap.data() : {}) };
}

export async function saveSettings(data) {
  await setDoc(profileRef(), { ...data, updatedAt: serverTimestamp() }, { merge: true });
}

// ----- Backup and restore (one business at a time) -----

/** Everything in the open business as plain JSON-safe data (timestamps become ISO text). */
export async function exportAll() {
  const [settings, clients, items, documents, counters] = await Promise.all([
    getSettings(), list('clients'), list('items'), list('documents'), list('counters'),
  ]);
  const out = {
    exportedAt: new Date().toISOString(),
    businessId: requireBiz(),
    businessName: settings.name,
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
 * Restore a verified backup into the open business. Records keep their original ids, so nothing is duplicated.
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
      ops.push({ ref: bizDoc(c, id), data: toFirestore(fields) });
      result.written[c]++;
    }
  }
  for (const k of data.counters) {
    const next = Math.max(existingCounters[k.id] || 0, k.next);
    ops.push({ ref: bizDoc('counters', k.id), data: { next } });
    result.written.counters++;
  }
  const profileSnap = await getDoc(profileRef());
  if (overwrite || !profileSnap.exists()) {
    // Owner and creation fields stay as they are on this business.
    const { ownerUid, createdAt, migratedFrom, ...profile } = data.settings;
    ops.push({ ref: profileRef(), data: toFirestore(profile), merge: true });
    result.settings = 'restored';
  }

  if (!dryRun) {
    await writeInBatches(ops);
    await audit('restore', 'backup', '', `${ops.length} writes, overwrite=${overwrite}`);
  }
  return result;
}
