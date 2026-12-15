// Pure billing logic (no browser or Firebase code) so it can be unit-tested with Node.
// Indian GST rules: intra-state supply -> CGST + SGST (half each), inter-state -> IGST.

export const GST_RATES = [0, 0.25, 3, 5, 12, 18, 28];

// Each line "type" decides whether the amount adds to or reduces the bill.
export const LINE_TYPES = {
  sale: { label: 'Sale', sign: 1 },
  charge: { label: 'Extra charge', sign: 1 },
  discount: { label: 'Discount', sign: -1 },
  buyback: { label: 'Buyback (old item)', sign: -1 },
  refund: { label: 'Refund', sign: -1 },
};

export const TAX_MODES = {
  auto: 'GST (auto: CGST+SGST or IGST)',
  none: 'No GST (unregistered / exempt)',
};

// Indian state / UT codes (GST state codes)
export const STATES = [
  ['01', 'Jammu & Kashmir'], ['02', 'Himachal Pradesh'], ['03', 'Punjab'], ['04', 'Chandigarh'],
  ['05', 'Uttarakhand'], ['06', 'Haryana'], ['07', 'Delhi'], ['08', 'Rajasthan'],
  ['09', 'Uttar Pradesh'], ['10', 'Bihar'], ['11', 'Sikkim'], ['12', 'Arunachal Pradesh'],
  ['13', 'Nagaland'], ['14', 'Manipur'], ['15', 'Mizoram'], ['16', 'Tripura'],
  ['17', 'Meghalaya'], ['18', 'Assam'], ['19', 'West Bengal'], ['20', 'Jharkhand'],
  ['21', 'Odisha'], ['22', 'Chhattisgarh'], ['23', 'Madhya Pradesh'], ['24', 'Gujarat'],
  ['26', 'Dadra & Nagar Haveli and Daman & Diu'], ['27', 'Maharashtra'], ['29', 'Karnataka'],
  ['30', 'Goa'], ['31', 'Lakshadweep'], ['32', 'Kerala'], ['33', 'Tamil Nadu'],
  ['34', 'Puducherry'], ['35', 'Andaman & Nicobar Islands'], ['36', 'Telangana'],
  ['37', 'Andhra Pradesh'], ['38', 'Ladakh'], ['97', 'Other Territory'],
];

export function stateName(code) {
  return STATES.find(([c]) => c === code)?.[1] || '';
}

export function round2(n) {
  const v = Number(n) || 0;
  return Math.sign(v) * Math.round(Math.abs(v) * 100) / 100;
}

const num = (x) => Number(x) || 0;

/**
 * Compute one document.
 * input: { lines, taxMode: 'auto'|'none', inclusive: bool, sellerState, buyerState, roundOff: bool }
 * Each line: { type, qty, rate, taxRate }
 */
export function computeDocument(input = {}) {
  const {
    lines = [],
    taxMode = 'auto',
    inclusive = false,
    sellerState = '',
    buyerState = '',
    roundOff = true,
  } = input;

  const taxOn = taxMode !== 'none';
  // If either state is unknown we assume intra-state (CGST+SGST) - the common case for shops.
  const intra = !sellerState || !buyerState || sellerState === buyerState;

  const rows = lines.map((l) => {
    const sign = LINE_TYPES[l.type]?.sign ?? 1;
    const qty = num(l.qty);
    const rate = num(l.rate);
    const r = taxOn ? num(l.taxRate) : 0;
    const gross = round2(sign * qty * rate); // signed amount as typed (incl. tax if inclusive)

    let taxable = gross;
    let tax = 0;
    if (r > 0) {
      if (inclusive) {
        taxable = round2(gross / (1 + r / 100));
        tax = round2(gross - taxable);
      } else {
        tax = round2((gross * r) / 100);
      }
    }
    const cgst = intra ? round2(tax / 2) : 0;
    const sgst = intra ? round2(tax - cgst) : 0;
    const igst = intra ? 0 : tax;

    return {
      ...l,
      sign,
      qty,
      rate,
      taxRate: r,
      gross,
      taxable,
      tax,
      cgst,
      sgst,
      igst,
      total: round2(taxable + tax),
    };
  });

  const sum = (k) => round2(rows.reduce((a, r) => a + r[k], 0));
  const subtotal = sum('taxable');
  const cgst = sum('cgst');
  const sgst = sum('sgst');
  const igst = sum('igst');
  const taxTotal = round2(cgst + sgst + igst);
  const raw = round2(subtotal + taxTotal);
  const ro = roundOff ? round2(Math.round(raw) - raw) : 0;
  const total = round2(raw + ro);

  // Tax summary grouped by GST rate (printed on bills and used in GST reports)
  const byRate = {};
  for (const r of rows) {
    const k = String(r.taxRate);
    byRate[k] ||= { rate: r.taxRate, taxable: 0, cgst: 0, sgst: 0, igst: 0 };
    byRate[k].taxable += r.taxable;
    byRate[k].cgst += r.cgst;
    byRate[k].sgst += r.sgst;
    byRate[k].igst += r.igst;
  }
  const breakdown = Object.values(byRate)
    .sort((a, b) => a.rate - b.rate)
    .map((b) => ({
      ...b,
      taxable: round2(b.taxable),
      cgst: round2(b.cgst),
      sgst: round2(b.sgst),
      igst: round2(b.igst),
      tax: round2(b.cgst + b.sgst + b.igst),
    }));

  return { rows, subtotal, cgst, sgst, igst, taxTotal, roundOff: ro, total, intra, breakdown };
}

/** Payment state for a document. Estimates have no payment state. */
export function paymentStatus(total, paid) {
  const t = round2(total);
  const p = round2(paid);
  if (t > 0 && p >= t) return 'paid';
  if (p > 0) return 'partial';
  return 'unpaid';
}
