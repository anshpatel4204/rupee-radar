// Turn Supabase / Postgres errors into messages a person can act on.
// overrides: { [code]: message } for codes that mean something else on a page.
export function friendlyDbError(error, overrides = {}) {
  const code = error?.code || '';
  const messages = {
    42501: 'You don’t have permission to do that. Check the category and try again.',
    23503: 'That category is still used by transactions. Move them to another category first.',
    23505: 'You already have a category with that name.',
    23514: 'One of the values is out of range. Check the amount, name or note.',
    P0002: 'That category can’t be deleted. Built-in categories are shared by everyone.',
    22023: 'Pick a different category to move the transactions to.',
    PGRST202: 'This feature isn’t set up on the server yet. Run the latest file in supabase/migrations/ in Supabase.',
    PGRST301: 'Your session has expired. Sign in again.',
    PGRST303: 'Your session has expired. Sign in again.',
  };
  if (overrides[code]) return overrides[code];
  if (messages[code]) return messages[code];
  if (error?.message?.includes('Failed to fetch')) {
    return 'Can’t reach the server. Check your internet connection and try again.';
  }
  return error?.message || 'Something went wrong. Try again.';
}
