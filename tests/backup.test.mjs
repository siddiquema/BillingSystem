import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildBackup, verifyBackup } from '../js/lib/backup.js';
import { computeDocument } from '../js/lib/tax.js';

function bill(id, number, lines) {
  const totals = computeDocument({ lines, sellerState: '33', buyerState: '33', roundOff: false });
  return {
    id, docType: 'invoice', number, generated: true, date: '2026-12-15',
    client: { name: 'George', stateCode: '33' }, taxMode: 'auto', inclusive: false, roundOff: false,
    lines: totals.rows.map((r) => ({ type: r.type, name: r.name, qty: r.qty, rate: r.rate, taxRate: r.taxRate, taxable: r.taxable, tax: r.tax, total: r.total })),
    totals: { subtotal: totals.subtotal, total: totals.total, taxTotal: totals.taxTotal },
    paidAmount: 0,
  };
}

function sample() {
  return {
    exportedAt: '2026-12-15T10:00:00.000Z',
    settings: { name: 'Universal Exports', stateCode: '33' },
    clients: [{ id: 'c1', name: 'George' }],
    items: [{ id: 'i1', name: 'Printer', price: 20000 }],
    documents: [bill('d1', 'INV/26-27/0001', [
      { type: 'sale', name: 'Printer', qty: 1, rate: 20000, taxRate: 18 },
      { type: 'discount', name: 'Discount', qty: 1, rate: 500, taxRate: 18 },
    ])],
    counters: [{ id: 'invoice_26-27', next: 1 }],
  };
}

test('a fresh backup verifies', async () => {
  const file = JSON.parse(JSON.stringify(await buildBackup(sample())));
  const v = await verifyBackup(file);
  assert.equal(v.ok, true, v.errors.join('; '));
  assert.equal(v.counts.documents, 1);
});

test('editing the file breaks the checksum', async () => {
  const file = JSON.parse(JSON.stringify(await buildBackup(sample())));
  file.clients[0].name = 'Someone else';
  const v = await verifyBackup(file);
  assert.equal(v.ok, false);
  assert.match(v.errors.join(' '), /Checksum mismatch/);
});

test('a duplicate record id is rejected', async () => {
  const data = sample();
  data.clients.push({ id: 'c1', name: 'George again' });
  const v = await verifyBackup(JSON.parse(JSON.stringify(await buildBackup(data))));
  assert.equal(v.ok, false);
  assert.match(v.errors.join(' '), /appears twice/);
});

test('a bill number used twice is rejected', async () => {
  const data = sample();
  data.documents.push(bill('d2', 'INV/26-27/0001', [{ type: 'sale', name: 'Pen', qty: 1, rate: 10, taxRate: 0 }]));
  const v = await verifyBackup(JSON.parse(JSON.stringify(await buildBackup(data))));
  assert.equal(v.ok, false);
  assert.match(v.errors.join(' '), /more than once/);
});

test('a bill whose total does not match its lines is rejected', async () => {
  const data = sample();
  data.documents[0].totals.total = 99999;
  const v = await verifyBackup(JSON.parse(JSON.stringify(await buildBackup(data))));
  assert.equal(v.ok, false);
  assert.match(v.errors.join(' '), /does not match its lines/);
});

test('a file that is not a billing backup is rejected', async () => {
  const v = await verifyBackup({ hello: 'world' });
  assert.equal(v.ok, false);
  assert.match(v.errors.join(' '), /not a Universal Exports billing backup/);
});
