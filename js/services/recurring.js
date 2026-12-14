// Recurring payments and income: the rules, and their due entries.
import { supabase } from '../supabaseClient.js?v=__ASSET_VERSION__';

const COLUMNS =
  'id, name, type, amount_paise, amount_varies, category_id, account_id, to_account_id, payment_mode, note, ' +
  'every, unit, last_day, start_date, end_date, max_count, auto_add, paused, handled_through, times_done, next_due, created_at';

// The fields a person sets; the rest (next_due, times_done...) the
// database keeps.
const EDITABLE = [
  'name', 'type', 'amount_paise', 'amount_varies', 'category_id', 'account_id', 'to_account_id', 'payment_mode',
  'note', 'every', 'unit', 'last_day', 'start_date', 'end_date', 'max_count', 'auto_add', 'paused',
];
const pick = (data) => Object.fromEntries(EDITABLE.filter((k) => k in data).map((k) => [k, data[k]]));

export async function listRules() {
  const { data, error } = await supabase
    .from('recurring_rules')
    .select(COLUMNS)
    .order('next_due', { ascending: true })
    .order('created_at', { ascending: true });
  if (error) throw error;
  return data;
}

export async function createRule(data) {
  const { data: row, error } = await supabase.from('recurring_rules').insert(pick(data)).select(COLUMNS).single();
  if (error) throw error;
  return row;
}

export async function updateRule(id, data) {
  const { data: row, error } = await supabase.from('recurring_rules').update(pick(data)).eq('id', id).select(COLUMNS).single();
  if (error) throw error;
  return row;
}

export async function deleteRule(id) {
  const { error } = await supabase.from('recurring_rules').delete().eq('id', id);
  if (error) throw error;
}

// Adds the due entries of automatic rules (the server job does the same
// every hour). Returns how many were added.
export async function postDueRecurring() {
  const { data, error } = await supabase.rpc('post_due_recurring');
  if (error) throw error;
  return data || 0;
}

// Ask-first rules: 'add' the entry due on `date` (with `amount` paise if
// given) or 'skip' it. Returns the new entry's id, or null when skipped.
export async function handleDue(ruleId, date, action, amount = null) {
  const { data, error } = await supabase.rpc('handle_due', {
    p_rule: ruleId,
    p_date: date,
    p_action: action,
    p_amount: amount,
  });
  if (error) throw error;
  return data || null;
}
