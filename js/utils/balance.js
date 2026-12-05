// Carry forward: what's left at the end of one month opens the next.
//
// Nothing is stored per month. The money brought into a month is worked out
// from the starting balance plus every earlier month's (in − out), so editing
// an old transaction automatically corrects every month after it.

// monthlyTotals: rows from the monthly_totals view
//   [{ month: '2026-11-01', income_paise, expense_paise }, …]
// settings: { opening_balance_paise, start_month: '2026-11-01' } or null
//
// Returns
//   tracked:       false when the month is before the tracking start month
//   broughtForward paise carried into the month (0 when not tracked)
//   isStartMonth:  true for the tracking start month (carry = starting balance)
export function carryForward(monthKey, monthlyTotals, settings) {
  const monthStart = `${monthKey}-01`;
  const startMonth = settings?.start_month || null;

  if (startMonth && monthStart < startMonth) {
    return { tracked: false, broughtForward: 0, isStartMonth: false };
  }

  let broughtForward = Number(settings?.opening_balance_paise || 0);
  for (const row of monthlyTotals) {
    const month = String(row.month).slice(0, 10);
    if (month >= monthStart) continue;
    if (startMonth && month < startMonth) continue;
    broughtForward += Number(row.income_paise) - Number(row.expense_paise);
  }

  return { tracked: true, broughtForward, isStartMonth: monthStart === startMonth };
}
