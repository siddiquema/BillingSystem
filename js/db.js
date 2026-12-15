// Firestore access layer. Collections:
//   clients, items, documents   - one doc per record
//   settings/business           - the business profile (one doc)
//   counters/{type}_{FY}        - running numbers for bills and estimates
import {
  collection, doc, getDoc, getDocs, setDoc, addDoc, deleteDoc,
  runTransaction, serverTimestamp,
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import { db } from './firebase.js';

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
    return id;
  }
  const ref = await addDoc(collection(db, name), { ...payload, createdAt: serverTimestamp() });
  return ref.id;
}

export async function remove(name, id) {
  await deleteDoc(doc(db, name, id));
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

/** Everything in the database as one plain object (used for the backup file). */
export async function exportAll() {
  const [settings, clients, items, documents, counters] = await Promise.all([
    getSettings(), list('clients'), list('items'), list('documents'), list('counters'),
  ]);
  return {
    app: 'Universal Exports Billing',
    backupVersion: 1,
    exportedAt: new Date().toISOString(),
    settings,
    clients,
    items,
    documents,
    counters,
  };
}
