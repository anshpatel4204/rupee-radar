import { supabase } from '../supabaseClient.js?v=__ASSET_VERSION__';
import { categoryName, compareText } from '../i18n.js?v=__ASSET_VERSION__';

// Colours offered for custom categories. They all read well on the light
// background and match the built-in categories.
// i18n: English keys, translated where shown
export const CATEGORY_COLORS = [
  { value: '#D9822B', name: 'Orange' },
  { value: '#C9A227', name: 'Gold' },
  { value: '#8C6D1F', name: 'Bronze' },
  { value: '#4C8C2B', name: 'Leaf green' },
  { value: '#1F7A5C', name: 'Green' },
  { value: '#2F9E8F', name: 'Teal' },
  { value: '#3E7CB1', name: 'Blue' },
  { value: '#4F5BD5', name: 'Indigo' },
  { value: '#6B5CA5', name: 'Lavender' },
  { value: '#A64AC9', name: 'Purple' },
  { value: '#C2477A', name: 'Pink' },
  { value: '#7A7486', name: 'Grey' },
];

// Defaults (user_id null) + the user's own categories. RLS filters the rest.
export async function listCategories() {
  const { data, error } = await supabase
    .from('categories')
    .select('id, user_id, name, type, color, icon')
    .order('name', { ascending: true });
  if (error) throw error;
  return sortCategories(data);
}

// Alphabetical in the current language, with "Other" always last.
// Call again after a language change.
export function sortCategories(categories) {
  const isOther = (c) => !c.user_id && c.name === 'Other';
  return [...categories].sort((a, b) => {
    if (isOther(a) !== isOther(b)) return isOther(a) ? 1 : -1;
    return compareText(categoryName(a), categoryName(b));
  });
}

// { [category_id]: number of the user's transactions using it }
export async function getCategoryUsage() {
  const { data, error } = await supabase
    .from('category_usage')
    .select('category_id, transaction_count');
  if (error) throw error;
  return Object.fromEntries(data.map((r) => [r.category_id, Number(r.transaction_count)]));
}

// user_id is filled in by the database (default auth.uid()).
export async function createCategory({ name, type, color }) {
  const { data, error } = await supabase
    .from('categories')
    .insert({ name, type, color })
    .select('id, user_id, name, type, color, icon')
    .single();
  if (error) throw error;
  return data;
}

// Only name and colour can change. Type is fixed once transactions use it.
export async function updateCategory(id, { name, color }) {
  const { data, error } = await supabase
    .from('categories')
    .update({ name, color })
    .eq('id', id)
    .select('id, user_id, name, type, color, icon')
    .single();
  if (error) throw error;
  return data;
}

// Moves the category's transactions to moveToId (if given), then deletes it.
// Runs as one database transaction. Returns how many transactions moved.
export async function deleteCategory(id, moveToId = null) {
  const { data, error } = await supabase.rpc('delete_category', {
    p_category_id: id,
    p_move_to: moveToId,
  });
  if (error) throw error;
  return Number(data) || 0;
}
