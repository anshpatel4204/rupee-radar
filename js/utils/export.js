// Build CSV / JSON exports in the browser and download them.
// Nothing is uploaded: the file is created on the device.
// Exports stay in English (headers, types, categories) whatever the
// language of the app, so files look the same for everyone. i18n-ignore-file

const PAYMENT_MODES = { upi: 'UPI', cash: 'Cash', card: 'Card', bank: 'Bank transfer' };
const TYPE_LABELS = { income: 'Money in', expense: 'Money out', transfer: 'Transfer' };
const ACCOUNT_TYPES = { cash: 'Cash', bank: 'Bank account', wallet: 'Wallet', savings: 'Savings & investments', credit_card: 'Credit card' };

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

const accountNamer = (accounts = []) => {
  const names = new Map(accounts.map((a) => [a.id, a.name]));
  return (id) => (id ? names.get(id) || '' : '');
};

// Lines that belong to one split payment (₹200 cash + ₹300 UPI) share a
// short split id, the same in every export.
const splitLabel = (id) => (id ? String(id).replace(/-/g, '').slice(0, 8) : '');

// A transfer's Account is where the money left, To account where it went.
// A split payment is one line per part, with the same Split value.
export function transactionsToCsv(transactions, accounts = []) {
  const nameOf = accountNamer(accounts);
  const header = ['Date', 'Type', 'Category', 'Amount (INR)', 'Account', 'To account', 'Payment mode', 'Note', 'Split'];
  const lines = [header.map((h) => csvCell(h)).join(',')];
  for (const t of transactions) {
    lines.push([
      csvCell(t.date),
      csvCell(TYPE_LABELS[t.type] || t.type),
      csvCell(t.category?.name || ''),
      csvCell(rupees(t.amount_paise), { numeric: true }),
      csvCell(nameOf(t.account_id)),
      csvCell(nameOf(t.to_account_id)),
      csvCell(PAYMENT_MODES[t.payment_mode] || t.payment_mode || ''),
      csvCell(t.note || ''),
      csvCell(splitLabel(t.split_id)),
    ].join(','));
  }
  // BOM so Excel reads the file as UTF-8 (₹, Hindi notes, emoji…); CRLF per RFC 4180.
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

// startMonth: '2026-11-01' or null. accounts: with their starting balances.
// rules: recurring payments (a full backup only), with categories to name
// theirs.
export function transactionsToJson({ transactions, range, startMonth = null, accounts = [], rules = null, budgets = null, categories = [] }) {
  const nameOf = accountNamer(accounts);
  const categoryOf = (id) => categories.find((c) => c.id === id)?.name || null;
  const payload = {
    app: 'Rupee Radar',
    format_version: 3,
    exported_at: new Date().toISOString(),
    range,
    currency: 'INR',
    note: 'amount_paise is the exact amount in paise (₹1 = 100 paise); amount is the same in rupees. A credit card\'s negative balance is money owed. Entries with the same split are the parts of one payment. recurring: true marks an entry a recurring payment added.',
    tracking_start_month: startMonth,
    accounts: accounts.map((a) => ({
      name: a.name,
      type: ACCOUNT_TYPES[a.type] || a.type,
      starting_balance_paise: Number(a.opening_balance_paise || 0),
      starting_balance: rupees(Number(a.opening_balance_paise || 0)),
      credit_limit_paise: a.credit_limit_paise === null || a.credit_limit_paise === undefined ? null : Number(a.credit_limit_paise),
      // Credit cards (v4.3): the bill's days of the month, minimum due and
      // interest a month, as set on the card (null when not set).
      ...(a.type === 'credit_card'
        ? {
            statement_day: a.statement_day ?? null,
            due_day: a.due_day ?? null,
            min_due_percent: a.min_due_percent === null || a.min_due_percent === undefined ? null : Number(a.min_due_percent),
            interest_percent: a.interest_percent === null || a.interest_percent === undefined ? null : Number(a.interest_percent),
          }
        : {}),
      archived: Boolean(a.archived),
    })),
    transaction_count: transactions.length,
    transactions: transactions.map((t) => ({
      date: t.date,
      type: t.type,
      amount_paise: t.amount_paise,
      amount: rupees(t.amount_paise),
      category: t.category?.name || null,
      account: nameOf(t.account_id) || null,
      to_account: nameOf(t.to_account_id) || null,
      payment_mode: t.payment_mode || null,
      note: t.note || null,
      split: splitLabel(t.split_id) || null,
      recurring: Boolean(t.recurring_id),
      created_at: t.created_at,
    })),
  };
  if (rules) {
    payload.recurring = rules.map((r) => ({
      name: r.name,
      type: r.type,
      amount_paise: Number(r.amount_paise),
      amount: rupees(Number(r.amount_paise)),
      amount_varies: Boolean(r.amount_varies),
      category: categoryOf(r.category_id),
      account: nameOf(r.account_id) || null,
      to_account: nameOf(r.to_account_id) || null,
      payment_mode: r.payment_mode || null,
      note: r.note || null,
      every: r.every,
      unit: r.unit,
      last_day_of_month: Boolean(r.last_day),
      start_date: r.start_date,
      end_date: r.end_date || null,
      times: r.max_count || null,
      when_due: r.auto_add ? 'add automatically' : 'ask first',
      paused: Boolean(r.paused),
      next_date: r.next_due,
      times_done: r.times_done,
    }));
  }
  // v4.1: each budget change, from its month on (category null: the monthly
  // total; amount null: the budget ended that month).
  if (budgets) {
    payload.budgets = budgets.map((b) => ({
      category: b.category_id ? categoryOf(b.category_id) : null,
      from_month: String(b.start_month).slice(0, 7),
      limit_paise: b.amount_paise === null || b.amount_paise === undefined ? null : Number(b.amount_paise),
      limit: b.amount_paise === null || b.amount_paise === undefined ? null : rupees(Number(b.amount_paise)),
    }));
  }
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
