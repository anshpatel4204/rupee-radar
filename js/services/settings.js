import { supabase } from '../supabaseClient.js?v=__ASSET_VERSION__';

// The signed-in user's settings row ({ start_month }), or null if they
// haven't set a tracking start month yet. Starting balances live on the
// accounts since v2.1 (js/services/accounts.js); the start month and the
// balances are saved together by setStartingBalances().
export async function getSettings() {
  const { data, error } = await supabase
    .from('user_settings')
    .select('start_month')
    .maybeSingle();
  if (error) throw error;
  return data;
}
