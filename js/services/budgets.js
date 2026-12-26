// Budgets (v4.1): monthly limits on money out, for the total or for one
// money-out category. Each row holds from its start month until a later
// row of the same budget; an empty amount ends it. See set_budget() in
// supabase/schema.sql.

import { supabase } from '../supabaseClient.js?v=__ASSET_VERSION__';

export async function listBudgets() {
  const { data, error } = await supabase
    .from('budgets')
    .select('id, category_id, amount_paise, start_month')
    .order('start_month', { ascending: true });
  if (error) throw error;
  return data;
}

// From this month on. categoryId null: the monthly total. amountPaise null:
// remove the budget (earlier months keep theirs).
export async function setBudget(categoryId, amountPaise) {
  const { error } = await supabase.rpc('set_budget', {
    p_category: categoryId ?? null,
    p_amount_paise: amountPaise ?? null,
  });
  if (error) throw error;
}
