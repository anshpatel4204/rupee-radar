import { supabase } from '../supabaseClient.js?v=__ASSET_VERSION__';

// The signed-in user's settings row, or null if they haven't saved one yet.
export async function getSettings() {
  const { data, error } = await supabase
    .from('user_settings')
    .select('opening_balance_paise, start_month')
    .maybeSingle();
  if (error) throw error;
  return data;
}

// Create or update the row. RLS only allows user_id = the signed-in user.
export async function saveSettings(userId, { opening_balance_paise, start_month }) {
  const { data, error } = await supabase
    .from('user_settings')
    .upsert({ user_id: userId, opening_balance_paise, start_month }, { onConflict: 'user_id' })
    .select('opening_balance_paise, start_month')
    .single();
  if (error) throw error;
  return data;
}
