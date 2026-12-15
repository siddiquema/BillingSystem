import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeDocument, paymentStatus } from '../js/lib/tax.js';
import { amountInWords, financialYear } from '../js/lib/format.js';

test('intra-state GST splits into CGST and SGST', () => {
  const r = computeDocument({
    lines: [{ type: 'sale', qty: 2, rate: 100, taxRate: 18 }],
    sellerState: '33', buyerState: '33',
  });
  assert.equal(r.subtotal, 200);
  assert.equal(r.cgst, 18);
  assert.equal(r.sgst, 18);
  assert.equal(r.igst, 0);
  assert.equal(r.total, 236);
});

test('inter-state GST uses IGST', () => {
  const r = computeDocument({
    lines: [{ type: 'sale', qty: 1, rate: 1000, taxRate: 18 }],
    sellerState: '33', buyerState: '29',
  });
  assert.equal(r.igst, 180);
  assert.equal(r.cgst, 0);
  assert.equal(r.total, 1180);
});

test('discount, buyback and refund reduce the bill in the same invoice', () => {
  const r = computeDocument({
    lines: [
      { type: 'sale', qty: 1, rate: 1000, taxRate: 18 },
      { type: 'discount', qty: 1, rate: 100, taxRate: 18 },
      { type: 'buyback', qty: 1, rate: 200, taxRate: 0 },
      { type: 'refund', qty: 1, rate: 50, taxRate: 0 },
    ],
    sellerState: '33', buyerState: '33', roundOff: false,
  });
  // taxable: 1000 - 100 - 200 - 50 = 650; tax: 180 - 18 = 162
  assert.equal(r.subtotal, 650);
  assert.equal(r.taxTotal, 162);
  assert.equal(r.total, 812);
});

test('tax-inclusive prices back out the taxable value', () => {
  const r = computeDocument({
    lines: [{ type: 'sale', qty: 1, rate: 118, taxRate: 18 }],
    inclusive: true, sellerState: '33', buyerState: '33', roundOff: false,
  });
  assert.equal(r.subtotal, 100);
  assert.equal(r.taxTotal, 18);
  assert.equal(r.total, 118);
});

test('no-GST mode ignores tax rates', () => {
  const r = computeDocument({
    lines: [{ type: 'sale', qty: 3, rate: 10, taxRate: 18 }],
    taxMode: 'none', roundOff: false,
  });
  assert.equal(r.taxTotal, 0);
  assert.equal(r.total, 30);
});

test('round-off brings total to nearest rupee', () => {
  const r = computeDocument({
    lines: [{ type: 'sale', qty: 1, rate: 99.4, taxRate: 0 }],
    roundOff: true,
  });
  assert.equal(r.total, 99);
  assert.equal(r.roundOff, -0.4);
});

test('breakdown groups tax by rate', () => {
  const r = computeDocument({
    lines: [
      { type: 'sale', qty: 1, rate: 100, taxRate: 5 },
      { type: 'sale', qty: 1, rate: 100, taxRate: 18 },
    ],
    sellerState: '33', buyerState: '33', roundOff: false,
  });
  assert.deepEqual(r.breakdown.map((b) => b.rate), [5, 18]);
  assert.equal(r.breakdown[1].tax, 18);
});

test('payment status', () => {
  assert.equal(paymentStatus(100, 0), 'unpaid');
  assert.equal(paymentStatus(100, 40), 'partial');
  assert.equal(paymentStatus(100, 100), 'paid');
});

test('amount in words uses Indian units', () => {
  assert.equal(amountInWords(1), 'One Rupees Only');
  assert.equal(amountInWords(12345678.5), 'One Crore Twenty Three Lakh Forty Five Thousand Six Hundred Seventy Eight Rupees and Fifty Paise Only');
  assert.equal(amountInWords(0), 'Zero Rupees Only');
});

test('financial year starts in April', () => {
  assert.equal(financialYear('2026-12-15'), '26-27');
  assert.equal(financialYear('2027-02-01'), '26-27');
  assert.equal(financialYear('2027-04-01'), '27-28');
});
