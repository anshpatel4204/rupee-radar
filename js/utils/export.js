// Build CSV / JSON exports in the browser and download them.
// Nothing is uploaded: the file is created on the device.
// Exports stay in English (headers, types, categories) whatever the
// language of the app, so files look the same for everyone. i18n-ignore-file

const PAYMENT_MODES = { upi: 'UPI', cash: 'Cash', card: 'Card', bank: 'Bank transfer' };
const TYPE_LABELS = { income: 'Money in', expense: 'Money out' };

const rupees = (paise) => {
  const sign = paise < 0 ? '-' : '';
  const abs = Math.abs(paise);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
};

// One CSV cell.
// * Text that a spreadsheet would run as a formula (starts with = + - @, tab
//   or carriage return) gets a leading apostrophe, so a note like
//   "=HYPERLINK(...)" is shown as text instead of executed (CSV injection).
// * Cells with a comma, quote or line break are quoted, quotes doubled.
export function csvCell(value, { numeric = false } = {}) {
  let text = value === null || value === undefined ? '' : String(value);
  if (!numeric && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  if (/[",\r\n]/.test(text)) text = `"${text.replace(/"/g, '""')}"`;
  return text;
}

export function transactionsToCsv(transactions) {
  const header = ['Date', 'Type', 'Category', 'Amount (INR)', 'Payment mode', 'Note'];
  const lines = [header.map((h) => csvCell(h)).join(',')];
  for (const t of transactions) {
    lines.push([
      csvCell(t.date),
      csvCell(TYPE_LABELS[t.type] || t.type),
      csvCell(t.category?.name || ''),
      csvCell(rupees(t.amount_paise), { numeric: true }),
      csvCell(PAYMENT_MODES[t.payment_mode] || t.payment_mode || ''),
      csvCell(t.note || ''),
    ].join(','));
  }
  // BOM so Excel reads the file as UTF-8 (₹, Hindi notes, emoji…); CRLF per RFC 4180.
  return `﻿${lines.join('\r\n')}\r\n`;
}

export function transactionsToJson({ transactions, range, settings }) {
  const payload = {
    app: 'Rupee Radar',
    format_version: 1,
    exported_at: new Date().toISOString(),
    range,
    currency: 'INR',
    note: 'amount_paise is the exact amount in paise (₹1 = 100 paise); amount is the same in rupees.',
    starting_balance: settings
      ? { amount_paise: Number(settings.opening_balance_paise), amount: rupees(Number(settings.opening_balance_paise)), start_month: settings.start_month }
      : null,
    transaction_count: transactions.length,
    transactions: transactions.map((t) => ({
      date: t.date,
      type: t.type,
      amount_paise: t.amount_paise,
      amount: rupees(t.amount_paise),
      category: t.category?.name || null,
      payment_mode: t.payment_mode,
      note: t.note || null,
      created_at: t.created_at,
    })),
  };
  return `${JSON.stringify(payload, null, 2)}\n`;
}

export function downloadFile(filename, mimeType, content) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
