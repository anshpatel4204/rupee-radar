// Pinned (v4.4): an exact version never changes under the app, and the
// browser and the service worker can keep it for good. To update, change
// the version here and in scripts/build.mjs, then test.
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.121.0/+esm';
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from './config.js?v=__ASSET_VERSION__';
import { clearSnapshots } from './utils/snapshot.js?v=__ASSET_VERSION__';

export const isConfigured =
  !SUPABASE_URL.includes('YOUR-PROJECT-REF') &&
  !SUPABASE_PUBLISHABLE_KEY.startsWith('YOUR-');

export const supabase = isConfigured
  ? createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;

// Instant start (v4.4): any change made from this device (an entry, a
// category, an account, a default…) drops the pages' last-seen copies, so
// the next page waits for the server instead of showing what's just
// changed. Home saves a fresh copy after its own changes.
// The catch-up calls (adding due recurring entries, the starter accounts)
// and searches don't count: they run on almost every visit.
const KEEPS_COPIES = new Set(['search_transactions', 'post_due_recurring', 'ensure_accounts']);
if (supabase) {
  const from = supabase.from.bind(supabase);
  supabase.from = (table) => {
    const query = from(table);
    for (const method of ['insert', 'upsert', 'update', 'delete']) {
      const write = query[method]?.bind(query);
      if (write) {
        query[method] = (...args) => {
          clearSnapshots();
          return write(...args);
        };
      }
    }
    return query;
  };
  const rpc = supabase.rpc.bind(supabase);
  supabase.rpc = (fn, ...args) => {
    if (!KEEPS_COPIES.has(fn)) clearSnapshots();
    return rpc(fn, ...args);
  };
}
