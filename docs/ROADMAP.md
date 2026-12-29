# Rupee Radar roadmap

## v1: core tracker ✅

Ship each step, use it for real, then move on.

### v1.0: auth + transactions ✅
- [x] Register with email confirmation
- [x] Sign in / sign out, session persists across reloads
- [x] Forgot / reset password
- [x] Route guard: no session → `login.html`
- [x] Add / edit / delete transactions (type, amount, category, date, payment mode, note)
- [x] Monthly summary: balance, money in, money out, share of income spent
- [x] Month navigation with `?month=YYYY-MM` in the URL
- [x] Filter by type and category
- [x] Row Level Security on every table

### v1.1: carry forward ✅
- [x] Each month opens with what was left at the end of the month before (calculated, not stored, so editing an old transaction corrects every later month)
- [x] Starting balance + "tracking since" month (`user_settings` table, RLS)
- [x] Balance = brought forward + money in − money out; months before tracking starts show only their own in − out
- [x] Show / hide password button inside every password field, with a Caps Lock warning

### v1.2: custom categories ✅
- [x] Categories page: built-in and your own, grouped by money out / money in, with how many transactions use each
- [x] Add a category: type, name, colour (12 colours that match the built-ins)
- [x] Rename / recolour your own categories (type is fixed once created)
- [x] Delete your own category; if it's in use, pick a category to move its transactions to (`delete_category()`, one database transaction)
- [x] Duplicate names per type are blocked, including built-in names, ignoring upper/lower case

### v1.3: charts ✅
- [x] Where your money went: ranked category bars (one hue) with amount and share, and a thin colour strip of the split. A pie was dropped on purpose: bars compare close values precisely and work with any number of categories
- [x] Clicking a category filters the transaction list to it
- [x] Last 12 months: money in vs money out lines on one ₹ axis (Indian K / L ticks), crosshair tooltip, keyboard navigation, click a month to open it, table view
- [x] Lines start at the first tracked month; untracked months aren't drawn as ₹0
- [x] Hand-built SVG, no chart library; series colours checked for colour-blind separation

### v1.4: search + export ✅
- [x] Search notes, category names and amounts across all months (`search_transactions()`, 300 ms debounce, `/` shortcut, Esc clears)
- [x] Matches highlighted; type and category filters still apply to results; editing a result refreshes the search
- [x] Export this month or everything as CSV (Excel-ready: UTF-8 BOM, CRLF, formula injection neutralised) or JSON (exact paise, starting balance)
- [x] Everything export fetches page by page, so it isn't capped at Supabase's 1,000-row limit

### v1.5: more built-in categories ✅
- [x] 12 new built-in money-out categories, chosen by comparing 12 budget apps (Paytm, Jupiter, Walnut, Wallet, Monarch, PocketSmith, Monzo, Wise, Plum, Lunch Money, Money Lover, Monefy): Groceries, Fuel & vehicle, Travel, Household, Personal care, Insurance, Family & pets, Gifts & donations, Loans & EMI, Taxes & fees, Savings & investments, Cash withdrawal
- [x] Each of the 22 money-out categories has its own colour (no two closer than OKLab ΔE 8.5); Subscriptions moved off the grey it shared with Other
- [x] Migration merges a user's own category into a built-in with the same name, so no name is listed twice

### v1.6: more built-in money-in categories ✅
- [x] 9 new built-in money-in categories from the same comparison (Monarch, PocketSmith, Money Lover, Spiir, Jenius, Plaid, Cashify, Vertex42, MISA, ANZ): Bonus & commission, Investment returns, Rental income, Pension, Scholarships & grants, Pocket money, Alimony & child support, Loan received, Transfer in
- [x] Each of the 15 money-in categories has its own colour (no two closer than OKLab ΔE 8.6)

**v1 is complete.** Before calling it done in daily use: log a full real month, check the totals against your own count, and export once.

## v2

### v2.0: profile
Opened from an avatar menu in the header (Profile, Sign out). Scope chosen after comparing the profile and settings pages of Monarch, YNAB, Money Lover, Money Manager, Wallet, Finly, Fold, Monize, Lunch Money and Expensify.
- [x] **You:** name (shown in the header; asked at sign-up too), initials avatar in a colour circle, member since, small stats (transactions logged, months tracked)
- [x] **Sign-in & security:** change email (confirmation link), change password (asks for the current one; signs out other devices), sign out everywhere. Plain "Sign out" now signs out only this device
- [x] **Money:** starting balance + tracking since (the dashboard keeps its shortcut), default payment mode and money-out / money-in category for new transactions
- [x] **Display & region:** light / dark / match-device theme (with live previews, no flash on load), number format (Indian ₹12,34,567 / international ₹1,234,567, also on chart axes), date format (4 Dec 2026 / 04/12/2026 / 2026-12-04), time zone (decides "today" and the current month; offers the device's zone when it differs). Saved to the profile so they follow you to every device; exports stay ISO
- [x] **Languages:** English, हिन्दी, ગુજરાતી for every page, message, chart and built-in category; switch on the profile (live, no reload) or on the sign-in pages; picked at sign-up it becomes the account's language. Search finds built-in categories by their translated name. Fonts: Anek Devanagari and Anek Gujarati, loaded only when needed. `scripts/check-i18n.mjs` checks every string has a translation
- [x] **Your data:** export everything, start fresh (delete transactions, keep the account), delete account permanently (both ask for your password)

**v2.0 is complete.** The Hindi and Gujarati text was written for the app and should be read once by a native speaker before it goes live; wording changes only touch `js/i18n/hi.js` and `js/i18n/gu.js`.

### v2.1: accounts and transfers
Chosen 6 Dec 2026, before budgets: budgets need spending to be right first, and today an ATM withdrawal counts as spending.
- [x] **Accounts:** cash, bank accounts, wallets, savings & investments, and a basic credit card account (amount owed, optional limit). Each has its own starting balance and colour; rename, archive or delete them (a used one moves its entries to another account first)
- [x] **Totals:** total across accounts, cash + bank + wallets, savings, and owed on cards. The dashboard balance is the same total
- [x] **Starting balances:** one per account plus the tracking start month, saved together; replaces the single starting balance
- [x] **Your data moved over:** every user gets Cash and Bank account; cash-paid entries go to Cash, the rest to Bank account; the old starting balance goes to Bank account. Old Cash withdrawal and Transfer in entries become transfers, and those two categories are retired
- [x] **Transfers** are listed on the dashboard and left out of money in, money out and each day's total
- [x] **Account on every entry:** picked when adding or editing; it follows the payment mode (cash → Cash, a card account → card) and the other way round. Each row shows its account
- [x] **Add and edit transfers:** Money out / Money in / Transfer in the same form, From and To accounts; a purchase can be turned into a transfer and back
- [x] **Filters:** Transfers, and any one account (its entries and the transfers in and out of it); search results follow them
- [x] **Default account** for new entries on the profile; Move money and "Show this account's transactions" on the Accounts page
- [x] `v2.1_accounts.sql` run on the live project (6 Dec 2026)
- [x] Final polish and visual review: light and dark, Hindi and Gujarati, phone and desktop
- [x] **Split payment** (asked for 7 Dec 2026): one purchase paid two to five ways (₹200 cash + ₹300 UPI), or money received two ways. Saved as linked entries (one per account, same category, date and note) and listed as one row with its parts; the last part fills itself with what's left; edit, delete, or turn it back into one entry; search finds a split by its total; exports mark the parts with a shared Split value; counted once in the profile stats
- [x] `v2.1_split_payments.sql` run on the live project (7 Dec 2026)

### v2.2: recurring payments and income
Chosen 14 Dec 2026: ask first by default, a server job adds automatic ones, no split payments in a rule.
- [x] **Recurring rules:** money out, money in or a transfer; amount (or "changes each time", always asked), category, account and payment mode; every N days / weeks / months / years from a date (monthly on the last day if wanted); ends never, on a date or after N times; ask first or add automatically; pause and resume (missed dates are skipped); delete keeps the entries already added
- [x] **Recurring page:** rules grouped (money out, money in, transfers, paused, ended) with their schedule in words and next date; what they come to every month; ideas to start from
- [x] **Automatic rules:** `post_due_recurring()` adds every due date once (also missed ones), when the app opens and every hour from a server job (Supabase Cron)
- [x] Deleting a category or account moves its rules (to "Other", or with the entries)
- [x] **Due card** on the dashboard and the Recurring page: add (with this time's amount) or skip each due date of ask-first rules, oldest first, one date at a time; entries made by a rule carry a ↻ mark
- [x] **Next 30 days** on the Recurring page, day by day, with what comes in and goes out
- [x] **Expected balance** by the end of the month on the dashboard (this month, and months ahead with a running balance)
- [x] **"Repeat this"** on an entry: a recurring payment from it, monthly from its next date; an entry a rule added leads to its rule
- [x] Recurring transfers (SIPs, moving money to savings), and recurring payments in the JSON backup
- [x] Polish and review: light / dark, English / Hindi / Gujarati, phone / desktop; README
- [x] `v2.2_recurring.sql` run on the live project on 14 Dec 2026, with the Supabase Cron job `rupee-radar-recurring` (hourly at :07)

**v2.2 is complete.**

### v2.3: insights
Chosen 14 Dec 2026: more analysis on a new Insights page, built in three steps. Ansh added the Days card.
- [x] **Insights page:** a period picker (month, 3 months, year or your own dates; earlier / later; kept in the address), and Insights in the menu (it scrolls sideways on a phone when it must). The dashboard links to its month there
- [x] **Summary vs the period before:** money in, money out, money saved and savings rate, each with how it moved. While a period is still going on it's compared with the same number of days of the one before (1–14 Dec with 1–14 Nov)
- [x] **Where your money came from:** money in by category
- [x] **How you paid:** money out by payment mode or by account, with the change since the period before
- [x] **What changed in your spending:** each category against the period before, or against your usual (the average of the 3 periods before, like for like), as bars either side of a centre line; biggest moves first. Click one for its close-up
- [x] **Category close-up:** any category's last 12 months (the period's months in full colour, a dashed average line), this period, monthly average, highest month and its biggest entries
- [x] **Fixed and flexible:** money out added by recurring payments against everything else, with the change; a pointer to the Recurring page when there are none
- [x] **Biggest expenses:** the period's 10 largest payments (a split payment counts once)
- [x] **Money flow:** where the money came from and where it went in one picture: money in by category on the left, money out by category and what was left over on the right (or "From your balance" when more went out than came in), bands as thick as their amounts
- [x] **Spending calendar:** a month as a calendar, longer periods as weeks side by side (up to 400 days), darker for more money out; pick any day (mouse or arrow keys) to see its payments
- [x] **Days** (Ansh's idea): the biggest day and what it was mostly, average a day, days with no spending, each weekday's average with the costliest one named, and the 5 biggest days (each opens in the calendar)
- [x] **Net worth over time:** what all accounts add up to at the end of each month (12 to 36 months), from the tracking start month, with the change; hover for cash and bank, savings and card dues

**v2.3 is complete.**
- Later: year in review, PDF report, a 90-day forecast

## v3: redesign
Chosen 16 Dec 2026 from three mockups: option A, an app-style layout in the same brand, with option B's ticket-style upcoming payments. Built in four steps, each its own release (v3.0 to v3.3). Ansh added privacy mode and avatar photo upload from the backlog.
- [x] **v3.0, app shell:** on wide screens the menu runs down the left side with icons, and the account sits at its foot (its menu opens upwards). On phones and tablets a slim top bar, and a tab bar at the bottom: Home, Insights, a big + to add a transaction from any page, Accounts, and More (Recurring, Categories, Profile). The end of Profile shows which version this is and its build (the commit), with a link to what's new. Live 16 Dec 2026 (build `4db16ec`)
- [x] **v3.1, dashboard:** the balance on a lavender card with where it was brought forward from, the expected balance, how much of the month's income is spent against how much of the month has gone (a white mark for today, and a line on whether spending is slower or faster than the month), and each account's balance (tap one for its entries). **Due soon** as tickets: what's due now with Add and Skip (the amount can still be changed), then the next 30 days with "Added for you" or "Asks you first". Money in, money out and left over, each with last month's figure and a small 12-month line. Where the money went as a ring with its list. The list of entries as a table-like card, by day. The filters no longer push past a 320px phone. **Privacy mode:** an eye button in the header (the sidebar on wide screens) hides every amount on every page as ₹•••• until you show them again; kept on this device, never on the profile, and exports keep the real amounts
- [x] **v3.2, the other pages** in the same style: one width for every page and smaller page titles. Accounts and Recurring get the lavender hero card; accounts, recurring payments, categories and the Profile settings are groups in cards (Categories shows money out and money in side by side on wide screens). Recurring's Due now is a card of tickets (two to a row on wide screens), and its next 30 days are tickets too, tomorrow in yellow. Insights' summary figures are cards. Dialogs are rounder. The sign-in pages already had the look, so they stay. **Profile photo:** add, change or remove one on Profile. It's cut to a square and shrunk to 256 × 256 WebP in the browser (no EXIF), uploaded to a private bucket folder only its owner can reach, and shown through a signed link kept on the device, in the header on every page. Needs `v3.2_avatars.sql`, run on the live project 17 Dec 2026 (checked: `avatar_path` column and its check, private `avatars` bucket at 512 KB for WebP/JPEG, the 4 own-folder policies, RLS on, 103 transactions intact)
- [x] **v3.3, polish:** **Dark theme** checked page by page: menus sit on a raised surface with their own border, the spending calendar's busier days and the balance card's account chips were re-coloured so every text pair is 4.5:1 or more in both themes (the amber for "Due" got a shade darker in the light theme), and the phone's browser bar takes the page colour. A contrast check over every page, both themes, desktop and phone, is now part of the tests. **Motion:** dialogs rise into place and the phone sheet slides up; the radar on the balance card sweeps once as the dashboard opens; the ring and the small 12-month lines draw in; a due ticket slides away after Add or Skip; the entry you just saved glows once in the list; hiding amounts cross-fades. Nothing moves when the device asks for less motion. **Hindi and Gujarati** checked down to a 320px phone: no page scrolls sideways, names in the next 30 days wrap between words with the amount under them, "Tomorrow" in Gujarati is the shorter "કાલે", Profile's stats sit in two rows, and the export buttons wrap. (A sideways scroll on Recurring at 320px, in English too, is fixed.)

## v3.4: instalment plans
Asked for on 19 Dec 2026: "I have set a ₹5,000 EMI for 6 months; if I pay ₹10,000 one month, one EMI is less and it should end in the 5th month, not go on to the 6th."
- [x] **Version number** on Profile and the sign-in page: just "Version 3.4", like any app (the build stays out of sight).
- [x] **Instalment plans:** a recurring payment can end when a total is paid. The money decides, not the count: paying more means fewer instalments (and a note of the new end date), paying less means more, and the last one asks for only what's left. A paid-off plan closes and moves to Finished. A progress bar on the Recurring page, **Pay extra** for a payment on top, "Paid before" for a loan started before the app. Editing or deleting one of its entries works it out again. `supabase/migrations/v3.4_instalments.sql` ran on the live project on 19 Dec 2026 (checked: the 3 new columns and 3 checks, the trigger on transactions, `pay_extra()` for signed-in users only, the hourly job still scheduled, all 113 transactions and 3 recurring payments intact).
- Also fixed: on a 320px phone the Money out / in / Transfer switch and the recurring form's buttons pushed the form wider than the screen.

## v3.5: install as an app
Asked for on 20 Dec 2026: "when the app is open in Chrome on a phone, it should offer to install and use it like an app", popping up by itself on the website.
- [x] **Install pop-up:** "Install Rupee Radar" appears by itself on Android Chrome and on Chrome or Edge on a computer, and Install opens the browser's own prompt. On an iPhone or iPad it shows the steps (Share, then Add to Home Screen). "Not now" waits 14 days; never in the installed app or once installed.
- [x] **The app:** `manifest.webmanifest` (full screen, splash, shortcuts for Add expense and Insights), icons made from the radar logo (192, 512, a round-Android one and an iPhone one).
- [x] **Offline page:** `sw.js` keeps only the offline page and its files. Pages always come from the network, so releases show at once; without internet the app shows "You're offline" in your language and carries on when it's back.
- Full offline use (see and add entries without internet, synced later) stays in v5.

## v4
Chosen 26 Dec 2026: security first, starting with the app lock. Faster entries moved to v5.

### v4.0: app lock
Ansh's ask: app lock and fingerprint, both turned on from the settings, off to begin with.
- [x] **App lock** (Profile → Sign-in & security, off until you turn it on): a 4 or 6 digit PIN asked when Rupee Radar opens on this device, and again after it has been in the background longer than you chose: right away, or after 1, 5 or 15 minutes (1 minute to start). Easy PINs such as 1111 or 1234 aren't allowed. **Lock now** in the account menu. A page behind the lock doesn't load until it is unlocked, and a page with the lock due never paints first.
- [x] **Fingerprint or face:** its own switch, also off until you turn it on (it shows once the app lock is on, greyed out where the device has none). It asks for the PIN, then the device's fingerprint, face or screen lock (a passkey kept on the device). The lock screen asks for it first, and the PIN always works.
- [x] **Wrong PINs:** after 5, a wait (30 seconds, then 1, 2, 4 and 8 minutes); the 10th signs this device out. **Forgot PIN?** signs out too, then you sign in with your password and set a new PIN. Turning the lock off or changing the PIN asks for the PIN, or the account password if you forgot it. Signing out always removes the lock from the device.
- What it guards against: someone holding your unlocked phone or laptop. The PIN stays on the device (a salted PBKDF2 hash, never the PIN). The account itself is guarded by the password; two-step sign-in comes next.

### v4.1: budgets
Chosen 26 Dec 2026: option C, a monthly total plus limits for the categories you pick; monthly, repeating until changed; no carrying over of what's left (later); recurring payments shown as already committed. Its own page (More on phones, the sidebar on computers).
- [x] **Step 1: the Budgets page.** `budgets` table (one row per change: a limit holds from its start month until the next row; an empty row ends it) and `set_budget()` (from this month on, in the person's time zone; earlier months keep theirs), with RLS (own rows; money-out categories only). Migration `supabase/migrations/v4.1_budgets.sql`, run on the live project on 26 Dec 2026 (checked: the table with RLS on and its 4 policies, one row per budget a month with empty categories counted as equal, `set_budget()` security invoker, nothing for anon; 141 transactions, 4 recurring rules and 35 categories untouched).
  - The monthly total card: spent of the limit, a bar with recurring payments still to come (striped) and a mark for today, what's left, a daily amount for the days left, and the pace (everyday spending carried on to the month's end, plus fixed and still-to-come payments).
  - Category budgets: one card each, over first, then the closest to their limit; green, amber from 80%, red when over.
  - No budget yet: categories spent on this month, with Set budget; new limits suggest the last 3 months' average, rounded up.
  - Earlier months (24 back): read-only, with how each budget ended (under or over).
- [x] **Step 2: Budgets on the dashboard, and alerts.**
  - A Budgets card on the dashboard for the month shown: the monthly total (with its pace) and the 3 budgets closest to their limit, linking to the Budgets page. With no budgets yet, a short invitation on this month; a month without budgets shows nothing.
  - An alert added to the "saved" message when an entry takes a budget past 80% or over ("Food: 85% of the ₹1,000 budget used.", "Food is over budget: ₹1,060 of ₹1,000."): from the entry form (splits and edits too, counting only what the change adds), and from adding a due recurring payment on the dashboard or the Recurring page. Only a change of level is told, the category before the monthly total, two at most; an entry in another month names that month.
- [x] **Step 3: budgets in Insights, and polish.**
  - A Budgets panel in Insights for the months of the chosen period (up to 12; a budget is monthly, so a month counts in full): each month against its monthly total (under or over, this month "so far" with today marked), and a table of each category budget: months within it, what was spent a month on average, the latest limit, and the most it went over. Hidden until there are budgets; "No budgets in this period" otherwise.
  - Full JSON backups carry the budgets too (each change from its month on).
  - Budget cards on the Budgets page tell screen readers what they show, not only what they do.
  - The dashboard's Money in / Money out / Left over amounts stay on one line in narrow cards (they broke as "₹52,000.0 / 0" beside the sidebar): the sparkline gives way and the amount shrinks a little.
- Later: carrying what's left into the next month; a month that starts on payday

### v4.3: credit card bills
Chosen 28 Dec 2026 from Ansh's idea: a card with its limit should be tracked and managed, and a recurring card payment should manage its bill too. Due date as a fixed day of the month; all four extras in. Spending after the statement date bills in the next cycle; the whole bill paid by the due date means no interest.
- [x] **Step 1: bill dates, the bill, this cycle and the limit.** `accounts` gets `statement_day`, `due_day`, `min_due_percent` (5% unless set; at least ₹200, never more than the bill) and `interest_percent` (a month), all optional, with checks (credit cards only, the two days together). Migration `supabase/migrations/v4.3_cards.sql`. The bill is worked out from the card's entries: owed on the statement day, payments and refunds since, what's left, the minimum still due, status (paid, due, partly paid, overdue); month ends handled. Each card's row says what's to pay and when; tapping it opens the card sheet (the bill, spending since the statement, interest-free until, the limit used and available, late fee and interest notes). The limit bar turns red at 80%.
- [x] **Step 2: paying bills.** Pay bill (full, minimum, all owed or another amount; from the usual account; says what it does), saved as a transfer to the card. Bills due within a week or overdue in Home's Due soon. A recurring payment into a card shows the card's bill and suggests it when its amount varies; Match the bill sets one up on the due day. Going past 80% of a limit, or over it, is said after saving.
- [x] **Step 3: card EMIs, best card, all cards, statement view.** Card EMIs still to be billed hold the limit (striped on the bar, listed on the card). With two or more cards: owed and to pay across them, the limit used, and the best card to use today. The card sheet lists the entries of the last bill and of this cycle. The entry form shows until when money out on a card is interest-free.
- Later: reward points, a bill's own amount typed in when it differs, statements imported (v6)

### v4.4: speed, bug fixes, professional polish
Chosen 29 Dec 2026, after Ansh found the app slow to load (the live Home took about 3.6 s: 50 JS files found one after another, then 4 rounds of queries). Option C, everything: speed, a bug hunt, polish, Undo and keep-alive. Savings goals moved to v4.5.
- [x] **Step 1: speed.** Every page preloads its modules (`scripts/build.mjs` writes the lists); the service worker keeps the release's files and the pinned Supabase library (2.121.0) on the device; preconnect to the database and the CDN; one round of queries on every page (Home 4 → 1, Budgets 3 → 1, Recurring and Accounts 2 → 1), due recurring entries added in the background; years of entries fetched a few pages at a time; Home's instant start from the last-seen copy (per person, dropped on sign-out and on any change from the device, kept with a notice when offline).
- [x] **Step 2: bug hunt and fixes.** A sweep of every page × English/Hindi/Gujarati × light/dark × 320–1280 px, and behaviour checks (a new person, the server down, saving twice). Fixed: Insights froze when net worth was below ₹0 in every month; Home and Profile with the server down; double submits; a faint negative expected balance. Added: Home refreshes after 5 minutes away; a card bill payment shows the bill in Due soon.
- [x] **Step 3: polish and extras.** Delete an entry straight away with Undo (8 seconds; a split comes back whole); a 404 page in three languages; a description, theme colour and share preview on every page; keep-alive (`keep_alive()` + a daily GitHub Action); CHANGELOG.md.

### Next in v4
- v4.5: savings goals
- Two-step sign-in (authenticator app codes; moved up from v5)

## v5
- Faster entries (moved from v4 on 26 Dec 2026): a row of favourites on the dashboard for one-tap entries (suggested from your most common ones, or pinned by you), and a quicker form (categories as buttons, the account and payment mode remembered per category, note suggestions, Today and Yesterday, Save & add another)
- Works offline: see and add entries without internet, synced later (installing came in v3.5)
- Google sign-in

## v6
- Import bank statement CSV
- Auto-categorise transactions from their description

## Later versions (backlog)
Deferred on purpose. Review this list at the start of every main version and pick what goes in.
- Month start day (e.g. a month that runs from payday)
- First day of week
- Weekly summary email
- Restore from a Rupee Radar backup (bank statement import is v6)
- More currencies
- List of signed-in devices
- Daily "log your spending" reminder
- Loans: money you owe and money owed to you (decide how Loan received fits)
