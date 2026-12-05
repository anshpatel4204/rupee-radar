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
