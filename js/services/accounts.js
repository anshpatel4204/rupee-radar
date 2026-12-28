// Accounts: where money sits. Cash, bank accounts, wallets, savings and
// investments, credit cards. Each has a starting balance (its balance at
// the start of the tracking month); its balance after that is worked out
// from the entries, never stored.

import { supabase } from '../supabaseClient.js?v=__ASSET_VERSION__';
import { t, compareText } from '../i18n.js?v=__ASSET_VERSION__';

const COLUMNS =
  'id, user_id, name, type, color, opening_balance_paise, credit_limit_paise, statement_day, due_day, min_due_percent, interest_percent, archived, created_at';

// i18n: English keys, translated where shown
export const ACCOUNT_TYPES = [
  { type: 'cash', label: 'Cash', color: '#1F7A5C' },
  { type: 'bank', label: 'Bank account', color: '#3E7CB1' },
  { type: 'wallet', label: 'Wallet', color: '#2F9E8F' },
  { type: 'savings', label: 'Savings & investments', color: '#C9A227' },
  { type: 'credit_card', label: 'Credit card', color: '#C2477A' },
];

export const typeInfo = (type) => ACCOUNT_TYPES.find((a) => a.type === type) || ACCOUNT_TYPES[1];

// What each kind of account counts towards on the totals.
export const isCard = (account) => account.type === 'credit_card';
export const isSavings = (account) => account.type === 'savings';
export const isEveryday = (account) => ['cash', 'bank', 'wallet'].includes(account.type);

// The two accounts every user starts with are stored with English names.
// Until they are renamed, they are shown in the current language.
const STARTER_NAMES = ['Cash', 'Bank account'];
export function accountName(account) {
  if (!account) return '';
  return STARTER_NAMES.includes(account.name) ? t(account.name) : account.name;
}

// Everyday money first, then savings, then cards; by name within each.
const TYPE_ORDER = ACCOUNT_TYPES.map((a) => a.type);
export function sortAccounts(accounts) {
  return [...accounts].sort(
    (a, b) => TYPE_ORDER.indexOf(a.type) - TYPE_ORDER.indexOf(b.type) || compareText(accountName(a), accountName(b)),
  );
}

// The signed-in user's accounts, sorted. A new user gets "Cash" and
// "Bank account" the first time this runs.
export async function listAccounts() {
  let { data, error } = await supabase.from('accounts').select(COLUMNS);
  if (error) throw error;
  if (!data.length) {
    const made = await supabase.rpc('ensure_accounts');
    if (made.error) throw made.error;
    ({ data, error } = await supabase.from('accounts').select(COLUMNS));
    if (error) throw error;
  }
  return sortAccounts(data);
}

// input: { name, type, color, opening_balance_paise, credit_limit_paise }
export async function createAccount(input) {
  const { data, error } = await supabase.from('accounts').insert(input).select(COLUMNS).single();
  if (error) throw error;
  return data;
}

export async function updateAccount(id, changes) {
  const { data, error } = await supabase.from('accounts').update(changes).eq('id', id).select(COLUMNS).single();
  if (error) throw error;
  return data;
}

// Delete an account. Its entries move to moveTo first (one database
// transaction). Returns how many entries were moved.
export async function removeAccount(id, moveTo = null) {
  const { data, error } = await supabase.rpc('remove_account', { p_account_id: id, p_move_to: moveTo });
  if (error) throw error;
  return data;
}

// How much each account changed in each month, and how many entries it has.
//   [{ account_id, month: '2026-12-01', change_paise, transaction_count }]
export async function listAccountMonthly() {
  const { data, error } = await supabase
    .from('account_monthly')
    .select('account_id, month, change_paise, transaction_count')
    .order('month', { ascending: true });
  if (error) throw error;
  return data;
}

// Tracking start month ('2026-11-01') and every account's starting balance,
// saved together: all or nothing.
//   balances: [{ account_id, opening_balance_paise }]
export async function setStartingBalances(startMonth, balances) {
  const { error } = await supabase.rpc('set_starting_balances', {
    p_start_month: startMonth,
    p_balances: balances,
  });
  if (error) throw error;
}

// ---------------------------------------------------------------------------
// Balances
// ---------------------------------------------------------------------------

// Sum of every account's starting balance (what the dashboard carries
// forward from).
export function openingTotal(accounts) {
  return accounts.reduce((sum, a) => sum + Number(a.opening_balance_paise || 0), 0);
}

// Balance of each account at the end of monthKey ('2026-12'): starting
// balance + its changes from the tracking start month up to that month.
// Returns Map(account_id → paise). Without a start month every month counts.
export function balancesAt(monthKey, accounts, monthly, startMonth) {
  const end = `${monthKey}-01`;
  const balances = new Map(accounts.map((a) => [a.id, Number(a.opening_balance_paise || 0)]));
  for (const row of monthly) {
    const month = String(row.month).slice(0, 10);
    if (month > end) continue;
    if (startMonth && month < startMonth) continue;
    if (!balances.has(row.account_id)) continue;
    balances.set(row.account_id, balances.get(row.account_id) + Number(row.change_paise));
  }
  return balances;
}

// Entries per account (all months), for "can this be deleted" checks.
export function entryCounts(monthly) {
  const counts = new Map();
  for (const row of monthly) counts.set(row.account_id, (counts.get(row.account_id) || 0) + Number(row.transaction_count));
  return counts;
}

// The headline figures:
//   available: cash + bank + wallets
//   savings:   savings & investments
//   cardDues:  what is owed on cards (a positive number)
//   total:     everything together (available + savings − card dues)
export function summarize(accounts, balances) {
  let available = 0;
  let savings = 0;
  let cardDues = 0;
  for (const account of accounts) {
    const balance = balances.get(account.id) || 0;
    if (isCard(account)) cardDues -= balance;
    else if (isSavings(account)) savings += balance;
    else available += balance;
  }
  return { available, savings, cardDues, total: available + savings - cardDues };
}
