// Bill layout, preview, PDF / image export and share links (WhatsApp, email, native share).
import { esc, money, fmtDate, amountInWords } from './lib/format.js';
import { stateName, LINE_TYPES } from './lib/tax.js';
import { openModal, toast } from './ui.js';

const TYPE_TITLE = {
  estimate: 'ESTIMATE',
  invoice: 'TAX INVOICE',
};

export function docLabel(doc) {
  if (doc.docType === 'estimate') return 'estimate';
  return doc.totals?.taxTotal || doc.taxMode !== 'none' ? 'invoice' : 'bill';
}

export function docTitle(doc) {
  if (doc.docType === 'estimate') return TYPE_TITLE.estimate;
  return doc.taxMode === 'none' ? 'BILL OF SUPPLY' : TYPE_TITLE.invoice;
}

export function fileBase(doc) {
  const who = (doc.client?.name || 'customer').replace(/[^\w-]+/g, '_').slice(0, 30);
  return `${doc.number ? doc.number.replace(/[^\w-]+/g, '-') : 'DRAFT'}_${who}`;
}

// Only embedded pictures (data:image/...) are placed in the bill, never other links.
function safeImage(url) {
  return typeof url === 'string' && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(url) ? url : '';
}

/** The bill as HTML. Uses the same classes as the app so PDF/PNG look identical to the preview. */
export function billHTML(doc, s) {
  const t = doc.totals || {};
  const cur = (n) => money(n);
  // Non-tax bills (bill of supply) show no GST columns or tax rows.
  const noTax = doc.taxMode === 'none';
  const rows = (doc.lines || []).map((l, i) => {
    const lt = LINE_TYPES[l.type]?.label || 'Sale';
    const neg = (l.total || 0) < 0;
    return `
      <tr>
        <td>${i + 1}</td>
        <td><strong>${esc(l.name || '')}</strong>${l.description ? `<div class="bill-small">${esc(l.description)}</div>` : ''}</td>
        <td><span class="bill-type ${neg ? 'neg' : ''}">${esc(lt)}</span></td>
        <td>${esc(l.hsn || '')}</td>
        <td class="r">${Number(l.qty) || 0}</td>
        <td class="r">${cur(l.rate)}</td>
        ${noTax ? '' : `<td class="r">${Number(l.taxRate) || 0}%</td>
        <td class="r">${cur(l.taxable)}</td>
        <td class="r">${cur(l.tax)}</td>`}
        <td class="r"><strong>${cur(l.total)}</strong></td>
      </tr>`;
  }).join('');

  const taxRows = [];
  const intra = t.intra !== false;
  if (doc.taxMode !== 'none') {
    if (intra) {
      taxRows.push(`<tr><td>CGST</td><td class="r">${cur(t.cgst)}</td></tr>`, `<tr><td>SGST</td><td class="r">${cur(t.sgst)}</td></tr>`);
    } else {
      taxRows.push(`<tr><td>IGST</td><td class="r">${cur(t.igst)}</td></tr>`);
    }
  }
  if (t.roundOff) taxRows.push(`<tr><td>Round off</td><td class="r">${cur(t.roundOff)}</td></tr>`);

  const paid = Number(doc.paidAmount) || 0;
  const balance = (t.total || 0) - paid;
  const breakdown = doc.taxMode !== 'none' && (t.breakdown || []).some((b) => b.rate > 0) ? `
    <table class="bill-tax">
      <thead><tr><th>GST rate</th><th class="r">Taxable value</th>${intra ? '<th class="r">CGST</th><th class="r">SGST</th>' : '<th class="r">IGST</th>'}<th class="r">Total tax</th></tr></thead>
      <tbody>${t.breakdown.map((b) => `
        <tr><td>${b.rate}%</td><td class="r">${cur(b.taxable)}</td>
        ${intra ? `<td class="r">${cur(b.cgst)}</td><td class="r">${cur(b.sgst)}</td>` : `<td class="r">${cur(b.igst)}</td>`}
        <td class="r">${cur(b.tax)}</td></tr>`).join('')}
      </tbody>
    </table>` : '';

  const seller = doc.seller || s;
  // Branding (logo and banner) always comes from the business profile, not from the saved bill.
  const banner = safeImage(s?.bannerDataUrl);
  const logo = safeImage(s?.logoDataUrl);
  return `
  <div class="bill">
    ${banner ? `<img class="bill-banner" src="${banner}" alt="">` : ''}
    <div class="bill-head">
      <div class="bill-idblock">
        ${logo ? `<img class="bill-logo" src="${logo}" alt="">` : ''}
        <div>
        <div class="bill-biz">${esc(seller.name || 'Universal Exports')}</div>
        <div class="bill-small">${esc(seller.address || '')}</div>
        <div class="bill-small">${[seller.phone && 'Ph: ' + esc(seller.phone), seller.email && esc(seller.email)].filter(Boolean).join(' · ')}</div>
        ${seller.gstin ? `<div class="bill-small"><strong>GSTIN:</strong> ${esc(seller.gstin)}</div>` : ''}
        </div>
      </div>
      <div class="bill-title">
        <div class="bill-doc">${docTitle(doc)}</div>
        <div class="bill-small">No: <strong>${esc(doc.number || 'DRAFT')}</strong></div>
        <div class="bill-small">Date: ${fmtDate(doc.date)}</div>
        ${doc.dueDate ? `<div class="bill-small">${doc.docType === 'estimate' ? 'Valid until' : 'Due date'}: ${fmtDate(doc.dueDate)}</div>` : ''}
      </div>
    </div>

    <div class="bill-to">
      <div class="bill-label">Bill to</div>
      <div><strong>${esc(doc.client?.name || '')}</strong></div>
      ${doc.client?.address ? `<div class="bill-small">${esc(doc.client.address)}</div>` : ''}
      <div class="bill-small">${[doc.client?.phone, doc.client?.email].filter(Boolean).map(esc).join(' · ')}</div>
      ${doc.client?.gstin ? `<div class="bill-small"><strong>GSTIN:</strong> ${esc(doc.client.gstin)}</div>` : ''}
      ${doc.client?.stateCode ? `<div class="bill-small">Place of supply: ${esc(stateName(doc.client.stateCode))} (${esc(doc.client.stateCode)})</div>` : ''}
    </div>

    <table class="bill-lines">
      <thead>
        <tr><th>#</th><th>Item / description</th><th>Type</th><th>HSN/SAC</th><th class="r">Qty</th><th class="r">Rate</th>${noTax ? '' : '<th class="r">GST</th><th class="r">Taxable</th><th class="r">Tax</th>'}<th class="r">Amount</th></tr>
      </thead>
      <tbody>${rows || '<tr><td colspan="10">No items</td></tr>'}</tbody>
    </table>

    <div class="bill-bottom">
      <div class="bill-left">
        <div class="bill-words"><strong>Amount in words:</strong><br>${esc(amountInWords(t.total || 0))}</div>
        ${breakdown}
        ${doc.notes ? `<div class="bill-notes"><strong>Notes:</strong> ${esc(doc.notes)}</div>` : ''}
        ${seller.upi || seller.bank ? `<div class="bill-pay">
          ${seller.upi ? `<div><strong>UPI:</strong> ${esc(seller.upi)}</div>` : ''}
          ${seller.bank ? `<div style="white-space:pre-line">${esc(seller.bank)}</div>` : ''}
        </div>` : ''}
      </div>
      <div class="bill-totals">
        <table>
          ${noTax ? '' : `<tr><td>Taxable value</td><td class="r">${cur(t.subtotal)}</td></tr>`}
          ${taxRows.join('')}
          <tr class="grand"><td>Total</td><td class="r">${cur(t.total)}</td></tr>
          ${doc.docType === 'invoice' && doc.generated ? `
            <tr><td>Received</td><td class="r">${cur(paid)}</td></tr>
            <tr><td>Balance due</td><td class="r">${cur(balance)}</td></tr>` : ''}
        </table>
        <div class="bill-sign">
          <div>For ${esc(seller.name || 'Universal Exports')}</div>
          <div class="bill-sign-line">Authorised signatory</div>
        </div>
      </div>
    </div>
    <div class="bill-foot">${esc(seller.note || '')}</div>
  </div>`;
}

/** Off-screen element used for PDF / PNG capture. Caller must call .remove(). */
function captureNode(doc, s) {
  const wrap = document.createElement('div');
  wrap.className = 'bill-capture';
  wrap.innerHTML = billHTML(doc, s);
  document.body.appendChild(wrap);
  return wrap;
}

async function canvasOf(doc, s) {
  if (!window.html2canvas) throw new Error('Image export needs an internet connection (html2canvas did not load).');
  const node = captureNode(doc, s);
  try {
    return await window.html2canvas(node.firstElementChild, { scale: 2, backgroundColor: '#ffffff', useCORS: true });
  } finally {
    node.remove();
  }
}

/** Build a multi-page A4 PDF from the bill. Returns a jsPDF object. */
export async function makePdf(doc, s) {
  if (!window.jspdf) throw new Error('PDF export needs an internet connection (jsPDF did not load).');
  const canvas = await canvasOf(doc, s);
  const { jsPDF } = window.jspdf;
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
  const pageW = pdf.internal.pageSize.getWidth();
  const pageH = pdf.internal.pageSize.getHeight();
  const imgH = (canvas.height * pageW) / canvas.width;
  const img = canvas.toDataURL('image/png');
  pdf.addImage(img, 'PNG', 0, 0, pageW, imgH);
  let left = imgH - pageH;
  let y = 0;
  while (left > 0) {
    y -= pageH;
    pdf.addPage();
    pdf.addImage(img, 'PNG', 0, y, pageW, imgH);
    left -= pageH;
  }
  return pdf;
}

// ---- Android app (Capacitor). Inside the app, files go to the phone's share sheet,
// because browser downloads do not work in an Android WebView. In a browser these return null.
function capPlugins() {
  return window.Capacitor?.isNativePlatform?.() ? window.Capacitor.Plugins : null;
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

async function shareBlobNative(blob, name, { title, text }) {
  const { Filesystem, Share } = capPlugins();
  const written = await Filesystem.writeFile({
    path: name, data: await blobToBase64(blob), directory: 'CACHE', recursive: true,
  });
  await Share.share({ title, text, files: [written.uri], dialogTitle: title || 'Share bill' });
}

export async function downloadPdf(doc, s) {
  const pdf = await makePdf(doc, s);
  if (capPlugins()) {
    return shareBlobNative(pdf.output('blob'), `${fileBase(doc)}.pdf`, { title: docTitle(doc), text: summaryText(doc, s) });
  }
  pdf.save(`${fileBase(doc)}.pdf`);
}

export async function downloadPng(doc, s) {
  const canvas = await canvasOf(doc, s);
  if (capPlugins()) {
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    return shareBlobNative(blob, `${fileBase(doc)}.png`, { title: docTitle(doc), text: summaryText(doc, s) });
  }
  canvas.toBlob((blob) => saveBlob(blob, `${fileBase(doc)}.png`), 'image/png');
}

function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/** Share the PDF through the phone/computer share sheet (WhatsApp, Gmail, etc. appear there). */
export async function nativeShare(doc, s) {
  const pdf = await makePdf(doc, s);
  const blob = pdf.output('blob');
  if (capPlugins()) {
    return shareBlobNative(blob, `${fileBase(doc)}.pdf`, { title: docTitle(doc), text: summaryText(doc, s) });
  }
  const file = new File([blob], `${fileBase(doc)}.pdf`, { type: 'application/pdf' });
  if (!navigator.canShare || !navigator.canShare({ files: [file] })) {
    toast('This browser cannot share files. Download the PDF and attach it manually.', 'error');
    return;
  }
  await navigator.share({ files: [file], title: docTitle(doc), text: summaryText(doc, s) });
}

export function summaryText(doc, s) {
  const t = doc.totals || {};
  const balance = (t.total || 0) - (Number(doc.paidAmount) || 0);
  const lines = [
    `Dear ${doc.client?.name || 'Customer'},`,
    '',
    `Please find your ${docLabel(doc)} ${doc.number ? doc.number : '(draft)'} dated ${fmtDate(doc.date)}.`,
    `Total: ${money(t.total)}`,
  ];
  if (doc.docType === 'invoice' && doc.generated && balance > 0) lines.push(`Balance due: ${money(balance)}`);
  if (doc.dueDate && doc.docType === 'invoice') lines.push(`Due date: ${fmtDate(doc.dueDate)}`);
  lines.push('', `Thank you. ${(doc.seller || s).name || ''}`.trim());
  return lines.join('\n');
}

/** WhatsApp chat link. Browsers cannot attach files to these links: download the PDF and attach it in WhatsApp. */
export function whatsappLink(doc, s) {
  let digits = String(doc.client?.phone || '').replace(/\D/g, '');
  if (digits.length === 10) digits = '91' + digits; // assume Indian mobile numbers
  const base = digits ? `https://wa.me/${digits}` : 'https://wa.me/';
  return `${base}?text=${encodeURIComponent(summaryText(doc, s))}`;
}

export function emailLink(doc, s) {
  const subject = `${docTitle(doc)} ${doc.number || '(draft)'} from ${(doc.seller || s).name || 'us'}`;
  const to = doc.client?.email || '';
  return `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(summaryText(doc, s) + '\n\n(Attached: the PDF bill.)')}`;
}

/**
 * Preview modal with every export and share action.
 * doc: a saved or unsaved document object (with totals and lines computed).
 */
export function billPreview(doc, s, { onPrint } = {}) {
  const native = !!capPlugins();
  const body = document.createElement('div');
  body.className = 'bill-preview';
  body.innerHTML = `
    <p class="hint small">${native
      ? 'Share opens the phone\'s share sheet with the PDF attached. Choose WhatsApp, Gmail or Files.'
      : 'Download the PDF or image, then attach it in WhatsApp or email. Browsers cannot attach files to these links.'}</p>
    <div class="bill-scroll"><div class="bill-print">${billHTML(doc, s)}</div></div>`;

  const withErrors = (fn) => async () => {
    try { await fn(); } catch (err) { toast(err.message || String(err), 'error'); }
    return false;
  };

  const actions = [
    { label: native ? 'Share PDF' : 'Download PDF', className: 'btn-primary', keepOpen: true, onClick: withErrors(() => (native ? nativeShare(doc, s) : downloadPdf(doc, s))) },
  ];
  if (!native) {
    actions.push({ label: 'Download image', className: 'btn-secondary', keepOpen: true, onClick: withErrors(() => downloadPng(doc, s)) });
  } else {
    actions.push({ label: 'Share image', className: 'btn-secondary', keepOpen: true, onClick: withErrors(() => downloadPng(doc, s)) });
  }
  if (!native && navigator.canShare) {
    actions.push({ label: 'Share file', className: 'btn-secondary', keepOpen: true, onClick: withErrors(() => nativeShare(doc, s)) });
  }
  if (native) {
    actions.push({ label: 'WhatsApp', className: 'btn-whatsapp', keepOpen: true, onClick: withErrors(() => nativeShare(doc, s)) });
    actions.push({ label: 'Email', className: 'btn-secondary', keepOpen: true, onClick: withErrors(() => nativeShare(doc, s)) });
  } else {
    actions.push(
      { label: 'WhatsApp', className: 'btn-whatsapp', keepOpen: true, onClick: () => { window.open(whatsappLink(doc, s), '_blank', 'noopener'); return false; } },
      { label: 'Email', className: 'btn-secondary', keepOpen: true, onClick: () => { window.location.href = emailLink(doc, s); return false; } },
      { label: 'Print', className: 'btn-secondary', keepOpen: true, onClick: () => { printBill(); return false; } },
    );
  }
  actions.push({ label: 'Close', className: 'btn-ghost' });

  return openModal({ title: `${docTitle(doc)} · ${doc.number || 'Draft'}`, body, actions, wide: true, onClose: onPrint });
}

function printBill() {
  document.body.classList.add('print-bill');
  const done = () => { document.body.classList.remove('print-bill'); window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  window.print();
}
