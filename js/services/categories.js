import { supabase } from '../supabaseClient.js';

// Defaults (user_id null) + the user's own categories. RLS filters the rest.
export async function listCategories() {
  const { data, error } = await supabase
    .from('categories')
    .select('id, user_id, name, type, color, icon')
    .order('name', { ascending: true });
  if (error) throw error;
  return sortCategories(data);
}

// Alphabetical, with "Other" always last.
export function sortCategories(categories) {
  return [...categories].sort((a, b) => {
    if (a.name === 'Other') return 1;
    if (b.name === 'Other') return -1;
    return a.name.localeCompare(b.name, 'en-IN');
  });
}
