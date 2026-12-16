import { supabase } from '../supabaseClient.js?v=__ASSET_VERSION__';

const COLUMNS = [
  'display_name',
  'default_payment_mode',
  'default_expense_category_id',
  'default_income_category_id',
  'default_account_id',
  'number_format',
  'date_format',
  'theme',
  'language',
  'timezone',
  'avatar_path',
].join(', ');

// The signed-in user's profile, or null if they haven't saved one yet.
export async function getProfile() {
  const { data, error } = await supabase.from('profiles').select(COLUMNS).maybeSingle();
  if (error) throw error;
  return data;
}

// Create or update the profile. Only the fields in `changes` are written.
export async function saveProfile(userId, changes) {
  const { data, error } = await supabase
    .from('profiles')
    .upsert({ user_id: userId, ...changes }, { onConflict: 'user_id' })
    .select(COLUMNS)
    .single();
  if (error) throw error;
  return data;
}

// How many transactions they have logged (a split payment counts once),
// in how many different months, and the first month that has any
// ('YYYY-MM', or null).
export async function getProfileStats() {
  const [single, splits, months] = await Promise.all([
    supabase.from('transactions').select('id', { count: 'exact', head: true }).is('split_id', null),
    supabase.from('transactions').select('split_id').not('split_id', 'is', null),
    supabase.from('monthly_totals').select('month').order('month', { ascending: true }),
  ]);
  for (const result of [single, splits, months]) if (result.error) throw result.error;
  return {
    transactions: (single.count ?? 0) + new Set(splits.data.map((r) => r.split_id)).size,
    months: months.data?.length ?? 0,
    firstMonth: months.data?.[0]?.month?.slice(0, 7) || null,
  };
}

// Deletes every transaction of the signed-in user. Returns how many.
export async function startFresh() {
  const { data, error } = await supabase.rpc('start_fresh');
  if (error) throw error;
  return Number(data) || 0;
}

// Deletes the account and everything in it. There is no undo.
export async function deleteMyAccount() {
  const { error } = await supabase.rpc('delete_my_account');
  if (error) throw error;
}
