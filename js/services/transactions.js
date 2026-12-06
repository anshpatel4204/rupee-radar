import { supabase } from '../supabaseClient.js?v=__ASSET_VERSION__';

const COLUMNS =
  'id, type, amount_paise, date, payment_mode, note, created_at, category_id, category:categories(id, name, color, type)';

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
const PAGE_SIZE = 1000; // Supabase returns at most 1000 rows per request

// Every transaction of the signed-in user, newest first, fetched page by page.
export async function listAllTransactions() {
  const all = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from('transactions')
      .select(COLUMNS)
      .order('date', { ascending: false })
      .order('created_at', { ascending: false })
      .order('id', { ascending: true })
      .range(from, from + PAGE_SIZE - 1);
    if (error) throw error;
    all.push(...data);
    if (data.length < PAGE_SIZE) return all;
  }
}

// Search notes and category names (any case) across all months. A query that
// looks like an amount also matches that amount: "1299" finds ₹1,299.00 to
// ₹1,299.99, "1,299.50" finds exactly ₹1,299.50.
export async function searchTransactions(query, limit = 200) {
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
  return { rows: data.slice(0, limit), truncated: data.length > limit };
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
