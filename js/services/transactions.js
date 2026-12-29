import { supabase } from '../supabaseClient.js?v=__ASSET_VERSION__';

const COLUMNS =
  'id, type, amount_paise, date, payment_mode, note, created_at, category_id, account_id, to_account_id, split_id, recurring_id, recurring_date, category:categories(id, user_id, name, color, type)';

// All of the signed-in user's transactions with from <= date < to.
export async function listTransactions({ from, to }) {
  const { data, error } = await supabase
    .from('transactions')
    .select(COLUMNS)
    .gte('date', from)
    .lt('date', to)
    .order('date', { ascending: false })
    .order('created_at', { ascending: false });
  if (error) throw error;
  return data;
}

// Income and expense totals per month for the signed-in user (one row per
// month), from the monthly_totals view. Used for carry forward.
export async function listMonthlyTotals() {
  const { data, error } = await supabase
    .from('monthly_totals')
    .select('month, income_paise, expense_paise')
    .order('month', { ascending: true });
  if (error) throw error;
  return data;
}

const MAX_AMOUNT_PAISE = 100_000_000_000;
const PARALLEL_PAGES = 4;
const PAGE_SIZE = 1000; // Supabase returns at most 1000 rows per request

// Every transaction of the signed-in user, newest first, fetched page by page.
export async function listAllTransactions() {
  const page = async (index) => {
    const from = index * PAGE_SIZE;
    const { data, error } = await supabase
      .from('transactions')
      .select(COLUMNS)
      .order('date', { ascending: false })
      .order('created_at', { ascending: false })
      .order('id', { ascending: true })
      .range(from, from + PAGE_SIZE - 1);
    if (error) throw error;
    return data;
  };
  // The first page, then (when it's full) the next few pages at once (v4.4):
  // years of entries take a wait or two instead of one per thousand.
  const all = await page(0);
  if (all.length < PAGE_SIZE) return all;
  for (let next = 1; ; next += PARALLEL_PAGES) {
    const pages = await Promise.all(Array.from({ length: PARALLEL_PAGES }, (_, i) => page(next + i)));
    for (const rows of pages) {
      all.push(...rows);
      if (rows.length < PAGE_SIZE) return all;
    }
  }
}

// Search notes and category names (any case) across all months. A query that
// looks like an amount also matches that amount: "1299" finds ₹1,299.00 to
// ₹1,299.99, "1,299.50" finds exactly ₹1,299.50.
// categoryIds: categories whose translated name matches the query (the
// database only knows the English names), included as well.
export async function searchTransactions(query, limit = 200, categoryIds = []) {
  const cleaned = query.replace(/[,\s₹]/g, '');
  let min = null;
  let max = null;
  if (/^\d+(\.\d{1,2})?$/.test(cleaned)) {
    const [whole, fraction] = cleaned.split('.');
    const base = Number(whole) * 100;
    if (Number.isSafeInteger(base) && base <= MAX_AMOUNT_PAISE) {
      if (fraction === undefined) {
        min = base;
        max = base + 99;
      } else {
        min = max = base + Number(fraction.padEnd(2, '0'));
      }
    }
  }

  const { data, error } = await supabase
    .rpc('search_transactions', {
      p_query: query,
      p_amount_min: min,
      p_amount_max: max,
      p_limit: limit + 1, // one extra tells us whether there are more
    })
    .select(COLUMNS);
  if (error) throw error;
  if (!categoryIds.length) return { rows: data.slice(0, limit), truncated: data.length > limit };

  const byCategory = await supabase
    .from('transactions')
    .select(COLUMNS)
    .in('category_id', categoryIds)
    .order('date', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(limit + 1);
  if (byCategory.error) throw byCategory.error;
  const merged = new Map([...data, ...byCategory.data].map((row) => [row.id, row]));
  const rows = [...merged.values()].sort(
    (a, b) => b.date.localeCompare(a.date) || String(b.created_at).localeCompare(String(a.created_at)),
  );
  return {
    rows: rows.slice(0, limit),
    truncated: rows.length > limit || data.length > limit || byCategory.data.length > limit,
  };
}

// input: { type, amount_paise, category_id, date, payment_mode, note }
// user_id is filled in by the database (default auth.uid()).
export async function createTransaction(input) {
  const { data, error } = await supabase
    .from('transactions')
    .insert(input)
    .select(COLUMNS)
    .single();
  if (error) throw error;
  return data;
}

export async function updateTransaction(id, input) {
  const { data, error } = await supabase
    .from('transactions')
    .update(input)
    .eq('id', id)
    .select(COLUMNS)
    .single();
  if (error) throw error;
  return data;
}

export async function deleteTransaction(id) {
  const { error } = await supabase.from('transactions').delete().eq('id', id);
  if (error) throw error;
}

// Save one entry, or the 2 to 5 parts of a split payment, in place of an
// existing entry (replaceId) or split (replaceSplit), in one go on the
// server: everything is saved or nothing changes.
// rows: [{ type, amount_paise, category_id, account_id, to_account_id,
//          payment_mode, date, note }]
// Returns the split's id, or null for a single entry.
export async function saveEntries(rows, { replaceSplit = null, replaceId = null } = {}) {
  const { data, error } = await supabase.rpc('save_entries', {
    p_rows: rows,
    p_replace_split: replaceSplit,
    p_replace_id: replaceId,
  });
  if (error) throw error;
  return data || null;
}

// Deletes every part of a split payment.
export async function deleteSplit(splitId) {
  const { error } = await supabase.from('transactions').delete().eq('split_id', splitId);
  if (error) throw error;
}
