# Rupee Radar

Track every rupee: where it comes from and where it goes.

A personal budget tracker built with plain HTML, CSS and JavaScript (ES modules), [Supabase](https://supabase.com) for auth and the database, and GitHub Pages for hosting. No build step.

## Status: v4.4 (speed, bug fixes, polish) built; savings goals (v4.5) and two-step sign-in next in v4

| Step | Scope | Status |
|---|---|---|
| v1.0 | Auth, add / edit / delete transactions, monthly summary, filters | ✅ Built |
| v1.1 | Carry forward + starting balance, show / hide password | ✅ Built |
| v1.2 | Custom categories | ✅ Built |
| v1.3 | Spending by category, 12-month trend | ✅ Built |
| v1.4 | Search across all months, export to CSV / JSON | ✅ Built |
| v1.5 | 22 built-in money-out categories | ✅ Built |
| v1.6 | 15 built-in money-in categories | ✅ Built |
| v2.0 | Profile: name, security, defaults, display & region (language, theme, number and date format, time zone), your data | ✅ Built |
| v2.1 | Accounts (cash, bank, wallet, savings, credit card), transfers and split payments | ✅ Built |
| v2.2 | Recurring payments, income and transfers | ✅ Built |
| v2.3 | Insights: any period compared with the one before, money flow, what changed, category close-up, calendar and days, net worth | ✅ Built |
| v3.0 | Redesign, step 1: sidebar on wide screens, tab bar with a + on phones, version at the end of Profile | ✅ Built |
| v3.1 | Redesign, step 2: the dashboard (balance card with accounts and the month's pace, Due soon tickets, stat cards, ring) and privacy mode | ✅ Built |
| v3.2 | Redesign, step 3: every other page in the new style (lavender hero cards, groups as cards, tickets on Recurring) and a profile photo | ✅ Built |
| v3.3 | Redesign, step 4: polish. Dark theme checked page by page, motion (off when your device asks for less), Hindi and Gujarati checked down to a 320px phone | ✅ Built |
| v3.4 | Instalment plans (an EMI that ends when its total is paid; pay more one month and it ends sooner), Pay extra, and the version number on Profile and the sign-in page | ✅ Built |
| v3.5 | Install as an app: an install pop-up on phones and computers (with the Add to Home Screen steps on iPhone), app icons, full screen, an offline page | ✅ Built |
| v4.0 | App lock: a PIN on this device, and fingerprint or face; both off until you turn them on in Profile | ✅ Built |
| v4.1 | Budgets: a monthly total and limits per category; the Budgets page, a dashboard card, alerts, and budget against actual in Insights | ✅ Built |
| v4.3 | Credit card bills: statement and due days, the bill and minimum worked out from your entries, Pay bill, bill reminders on Home, card EMIs on the limit, the best card to use today | ✅ Built |
| v4.4 | Speed and polish: every page loads in one round, files kept on the device, Home shows your last-seen numbers instantly; Insights no longer freezes below ₹0; delete with Undo; a 404 page; the free database kept awake | ✅ Built |

Full plan: [docs/ROADMAP.md](docs/ROADMAP.md)

## Features

- Register with email confirmation, sign in, sign out, forgot / reset password
- Show / hide button on every password field
- Pages behind sign-in redirect to `login.html`
- Add, edit and delete transactions: money out, money in or a transfer; amount, category, date, account, payment mode, note
- Monthly view with previous / next month and a shareable `?month=2026-12` URL
- **Dashboard:** the balance on a card with each account's balance (tap one to see its entries), how much of the month's income is spent against how much of the month has gone, and **Due soon** as tickets (what's due now, with Add and Skip, then the next 30 days). Money in, money out and left over each with last month's figure and a small 12-month line, and where the money went as a ring
- **Privacy mode:** the eye button hides every amount on every page (₹••••) until you show them again. It stays on this device only, and exports keep the real amounts
- **Profile photo:** add, change or remove one on the Profile page. It's cut to a square and shrunk to 256 × 256 in your browser before it's uploaded (which also drops the place and camera details a phone photo carries), and only you can see it
- Carry forward: each month opens with what was left at the end of the month before
- **Accounts:** cash, bank accounts, wallets, savings & investments and credit cards, each with its own balance. Every entry belongs to an account, picked in the form (it follows the payment mode: cash → Cash, a card account → card). Moving money between your own accounts (an ATM withdrawal, paying a card bill) is a transfer: it isn't counted as money in or out. Filter the list by account or show only transfers
- **Split payment:** one purchase paid two to five ways (₹200 cash + ₹300 UPI), or money received two ways. Each part goes to its own account; the list shows one row with its parts
- **Recurring payments and income:** rent, salary, subscriptions, SIPs. Set one up once: amount (or "changes each time"), category, account, every N days / weeks / months / years from a date (or the last day of the month), until a date, after N times or for ever. Each one is either **asked about first** (a ticket in the dashboard's Due soon card to add it, change this time's amount or skip it) or **added automatically** on its date, by the server every hour and when the app opens. Pause and resume, edit or delete (entries already added stay)
- **Instalment plans (EMIs):** a recurring payment can end **when a total is paid** instead of on a date or after a number of times. Set ₹5,000 × 6 instalments and the total is ₹30,000. The money decides, not the count: pay ₹10,000 one month and the plan needs one instalment fewer, so it closes in the 5th month; pay less and it runs longer. The last instalment asks for only what's left (also when it's added automatically), and once nothing is left the plan closes and moves to **Finished**. Each plan shows a progress bar (paid, instalments left, when it ends), says how a payment changes the end date, and has **Pay extra** for a payment on top of its instalments. "Paid before" covers a loan you started before the app. Editing or deleting one of its entries works out what's left again, and opens a paid-off plan if money is owed again. Works for money in too (a friend paying you back in parts)
- **Next 30 days** on the Recurring page, day by day, and the **expected balance** by the end of the month on the dashboard
- **Insights** page: pick a month, 3 months, a year or your own dates. See money in, money out, money saved and your savings rate, each compared with the period before (like for like while the period is still going on), and:
  - **Money flow:** where the money came from and where it went, in one picture
  - **What changed in your spending:** each category against the period before or your usual, biggest moves first
  - **Category close-up:** any category's last 12 months, average, highest month and biggest entries
  - **Fixed and flexible:** recurring payments against everything else
  - **Where your money came from** and **how you paid** (payment mode or account)
  - **Spending calendar** and **Days:** the busiest days, average a day, days with no spending, the costliest weekday
  - **Biggest expenses** and **net worth over time**
- **Repeat this** on any entry makes it a recurring payment, monthly from its next date. Entries a recurring payment added show a ↻ mark
- Starting balances: what each account held when you started tracking (can be negative; for a card, what you owed)
- Balance (brought forward + money in − money out), and how much of the month's income is spent
- Filter by type and category
- Built-in categories, each with its own colour. Money out (21): Food, Groceries, Transport, Fuel & vehicle, Travel, Rent, Household, Bills, Subscriptions, Shopping, Personal care, Health, Insurance, Education, Entertainment, Family & pets, Gifts & donations, Loans & EMI, Taxes & fees, Savings & investments, Other. Money in (14): Salary, Bonus & commission, Freelance, Interest, Investment returns, Rental income, Pension, Scholarships & grants, Pocket money, Alimony & child support, Gift, Refund, Loan received, Other
- Categories page: add your own categories with a name and colour, rename or recolour them, and see how many transactions use each
- Deleting a category that's in use moves its transactions to another category of the same type first, in one database transaction
- **Where your money went:** the month's money out ranked by category, with each category's amount, share and bar, plus a colour strip of the split. Click a category to see its transactions
- **Last 12 months:** money in and money out as two lines. Hover or use the arrow keys to read any month, click to open it, or show the same numbers as a table
- **Search** notes, category names and amounts across every month (press `/` to jump to it). Matches are highlighted, and the type / category filters still apply
- **Export** a month or everything as CSV (opens in Excel / Google Sheets) or JSON (full backup with your accounts, starting balances, recurring payments and budgets). Files are made in the browser; nothing is uploaded
- **Profile** (avatar menu, top right): your name and initials avatar, member since and stats; change email or password (asks for your current password; a new password signs out your other devices); sign out everywhere; accounts and starting balances; defaults for new transactions (account, payment mode, money-out and money-in category); display & region (English, Hindi or Gujarati; light, dark or match-device theme; Indian or international number grouping; date format; time zone); export everything; start fresh (delete all transactions, keep the account); delete account permanently
- **Languages:** English, हिन्दी and ગુજરાતી for every page, message and built-in category (pick one on the sign-in pages or the profile). Your notes and your own category names stay as typed; amounts keep ₹ and Latin digits; exports stay in English
- **Install it like an app (PWA):** on Android Chrome (and Chrome or Edge on a computer) an **"Install Rupee Radar"** pop-up appears by itself; Install opens the browser's own prompt. On an iPhone or iPad it shows the steps instead (Share, then Add to Home Screen). "Not now" puts it away for 14 days, and it never shows in the installed app. The app opens full screen from its icon, with a splash screen, and a long press on the icon offers **Add expense** and **Insights**. Without internet it shows a "You're offline" page (in your language) and carries on when the connection is back. Nothing of yours is kept on the phone: pages always come from the network, so a new release shows straight away
- **Budgets** (Budgets page; More on phones): a limit for all money out in the month, and limits for the money-out categories you choose. Each bar shows what's spent, the recurring payments still to come this month (striped), and a mark for today, so you can see at a glance if you're ahead of pace. It says what's left, a daily amount for the rest of the month, and where the month is heading at this pace (everyday spending carried on, plus rent and EMIs as they are). Green, amber from 80%, red when over; over budgets come first. Money spent on categories without a budget is listed with a **Set budget** button, and a new limit suggests the last 3 months' average. A change starts in the current month; earlier months keep their limits and show how each budget ended. The dashboard has a Budgets card (the total and the 3 closest to their limit), saving an entry that takes a budget past 80% or over says so in the message, and Insights shows each month of a period against its monthly total and how each category budget did
- **Credit card bills** (Accounts; tap a card): add the statement day and due day from your card bill (and, if you like, how the minimum due is worked out and the interest a month). Rupee Radar then works out each bill from the card's entries: what was owed on the statement day, what you've paid since, what's left, the minimum still due, and whether it's paid, due or overdue. Spending after the statement waits for the next bill, and the card says until when today's spending stays interest-free. **Pay bill** pays the full bill, the minimum, everything owed or another amount from your bank, cash or wallet (saved as a transfer to the card) and says what that does: clears the bill, costs interest, or risks a late fee. Bills due within a week, or overdue, show in **Due soon** on Home. A recurring payment into a card shows the card's bill when it asks (and suggests it when its amount changes each time), and **Match the bill** sets one up on the card's due day. The limit counts card EMIs still to be billed; 80% of the limit or more turns red, and an entry that takes a card past 80% or over says so. With two or more cards: what's owed and to pay across them, and the best card to use today (the one whose bill for today's spending comes last). The entry form shows the interest-free date for money out on a card. A card's sheet lists the entries of the last bill and of this cycle. No card numbers are stored
- **App lock** (Profile → Sign-in & security; off until you turn it on): a 4 or 6 digit PIN asked when Rupee Radar opens on this device, and again after it has been in the background longer than you chose (right away, or after 1, 5 or 15 minutes). **Fingerprint or face** is a second switch, also off until you turn it on: the lock screen asks for it first and the PIN always works. **Lock now** in the account menu. After 5 wrong PINs it makes you wait, and the 10th signs this device out; **Forgot PIN?** signs out too, so you sign in with your password and set a new one. Only this device is locked: your other phones and computers keep their own setting
- **Light and dark:** every text and background pair is at least 4.5:1 (3:1 for large text) in both themes, checked by the tests on every page. Menus sit on a raised surface in the dark theme, and the phone's browser bar takes the page colour
- **Motion, kept small:** dialogs rise into place (a sheet slides up on phones), the radar on the balance card makes one sweep as the dashboard opens, the spending ring and the 12-month lines draw in, a due ticket slides away after Add or Skip, the entry you just saved glows once, and hiding amounts cross-fades. All of it is off when your device is set to reduce motion
- Each user sees only their own data (Postgres Row Level Security)

## Project structure

```
rupee-radar/
├── index.html               Dashboard (signed-in only)
├── accounts.html            Accounts, balances, starting balances (signed-in only)
├── insights.html            Insights over any period (signed-in only)
├── recurring.html           Recurring payments and income, next 30 days (signed-in only)
├── budgets.html             Budgets: the monthly total and category limits (signed-in only)
├── categories.html          Manage categories (signed-in only)
├── profile.html             Profile, security, defaults, display, your data (signed-in only)
├── login.html
├── register.html
├── forgot-password.html
├── reset-password.html
├── offline.html             What the installed app shows without internet
├── manifest.webmanifest     The app: name, icons, full screen, shortcuts
├── sw.js                    Service worker: makes it installable, answers with the offline page
├── assets/                  Logo, and the app icons (192, 512, round-Android and iPhone)
├── css/styles.css
├── js/
│   ├── config.js            Supabase URL + publishable key
│   ├── supabaseClient.js
│   ├── auth.js              Route guards, sign out, auth error messages
│   ├── theme-init.js        Puts the saved theme on the page before it paints (plain script)
│   ├── lock-init.js         Keeps a locked page hidden until the lock screen is up (plain script)
│   ├── prefs.js             Display preferences: theme, number / date format, time zone, language
│   ├── i18n.js              t() and friends: translations, plurals, built-in category names
│   ├── i18n/                hi.js and gu.js dictionaries (English is the key)
│   ├── version.js           The version shown on Profile and the sign-in page (the deploy stamps the build)
│   ├── pwa.js               Starts the service worker and shows the install pop-up
│   ├── offline.js           The offline page in Hindi and Gujarati (works without the internet)
│   ├── services/            Database calls (accounts, categories, transactions, recurring, budgets, card bills, settings, profile, profile photo), and the app lock kept on this device
│   ├── ui/                  Shared pieces of the page (account menu, tab bar More menu, privacy button, language switch, account icons, starting balances, recurring form, Pay extra, Due now card, lock screen, PIN keys, app lock settings, budget sheet and alerts, card sheet, Pay bill)
│   ├── charts/              Category breakdown and ring, 12-month trend, small 12-month lines, money flow, calendar, month bars, net worth (SVG, no chart library)
│   ├── utils/               Formatting, carry forward, recurring dates, periods, budgets, card bill cycles, export, error messages, DOM and motion helpers
│   └── pages/               One script per page
├── supabase/
│   ├── schema.sql           Full schema: tables, RLS policies, monthly_totals view
│   ├── seed.sql             Default categories
│   └── migrations/          Changes to run on an existing project, one file per version
├── docs/ROADMAP.md
├── scripts/check-i18n.mjs  Checks every interface string has a Hindi and Gujarati translation
└── .github/workflows/deploy.yml   Publishes to GitHub Pages, stamps the asset version
```

## Setup

### 1. Create the Supabase project

1. Go to [supabase.com/dashboard](https://supabase.com/dashboard) and sign in with GitHub.
2. Create an organization on the **Free** plan if it asks, then click **New project**:
   - **Name**: `rupee-radar`
   - **Database password**: click **Generate a password** and save it in your password manager. The app never uses it, but you need it for direct database access later.
   - **Region**: **South Asia (Mumbai)**, or **Southeast Asia (Singapore)** if Mumbai isn't available.
3. Wait a couple of minutes for the project to finish setting up.
4. Open **SQL Editor → New query**, paste [`supabase/schema.sql`](supabase/schema.sql) and click **Run**.
5. Run [`supabase/seed.sql`](supabase/seed.sql) the same way to add the default categories.

**Already set up with an earlier version?** Don't rerun `schema.sql`. Run the files in [`supabase/migrations/`](supabase/migrations/) that are newer than your setup, in order. Coming from v1.0, that's `v1.1_user_settings.sql`, `v1.2_categories.sql`, `v1.4_search.sql`, `v1.5_more_categories.sql`, `v1.6_more_income_categories.sql`, `v2.0_profile.sql`, `v2.1_accounts.sql`, `v2.1_split_payments.sql`, `v2.2_recurring.sql`, `v3.2_avatars.sql`, `v3.4_instalments.sql`, `v4.1_budgets.sql`, `v4.3_cards.sql`, then `v4.4_keep_alive.sql`.

`v2.2_recurring.sql` (and `schema.sql`) also turns on **Supabase Cron** (the `pg_cron` extension) and schedules the job `rupee-radar-recurring`, which adds automatic recurring entries at 7 minutes past every hour. You can see it under **Integrations → Cron**. Where Cron isn't available the file says so and carries on; automatic entries are then added when the app opens.

Free projects pause after a week with no database activity. Using the app regularly keeps it awake; a paused project can be resumed from the dashboard with its data intact.

### 2. Configure auth

In **Authentication**:

- **Sign In / Providers → Email**: enabled, with **Confirm email** turned on.
- **Password requirements**: minimum length 8 (the app also checks this).
- **URL Configuration**:
  - **Site URL**: `https://anshpatel4204.github.io/rupee-radar/`
  - **Redirect URLs**: add both
    - `http://localhost:5500/**`
    - `https://anshpatel4204.github.io/rupee-radar/**`

The confirmation and password-reset emails send users back to these URLs, so links break if they're missing.

### 3. Add your keys

Click **Connect** at the top of the project dashboard. Copy the **Project URL** and the **publishable key** (`sb_publishable_…`) into [`js/config.js`](js/config.js). All keys are also listed under **Settings → API Keys**. Use the publishable key rather than the legacy `anon` key, which Supabase is phasing out.

The publishable key is public by design and safe to commit. **Never** commit the secret / `service_role` key: it bypasses Row Level Security.

### 4. Using the app: no local server needed

Once it's on GitHub Pages (step 5), just open `https://anshpatel4204.github.io/rupee-radar/` on your laptop or phone. GitHub serves it, so nothing runs on your machine. Bookmark it.

A local server is only for **development**, to preview changes before you push them. Pick one:

- **VS Code Live Server** (easiest): install the *Live Server* extension, open the folder, click **Go Live**. It reloads the page every time you save.
- **Double-click `start.bat`**: starts a server with Python or Node.js and opens the sign-in page. Close the window to stop it.

Opening `login.html` directly from File Explorer (`file://`) won't work: browsers block ES modules there, and Supabase can't send email links back to a `file://` address.

### 5. Deploy to GitHub Pages

The repo is at [github.com/anshpatel4204/rupee-radar](https://github.com/anshpatel4204/rupee-radar).

- `main` is the live site; build features on `ansh-dev` and merge them into `main` with a pull request.
- Every push to `main` runs [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml), which publishes the site with GitHub Actions.
- One-time setting: **Settings → Pages → Build and deployment → Source: GitHub Actions**.

**Cache busting.** Every local CSS, JS and image URL ends in `?v=__ASSET_VERSION__`, including the `import` lines inside the JS files. The deploy workflow swaps that token for the commit hash (`styles.css?v=1a2b3c4`), so each release gets new URLs and browsers never mix a new page with an old cached stylesheet or script. Locally the token stays as it is, which works fine. When you add a new file or import, give it the same `?v=__ASSET_VERSION__` ending.

**After adding, moving or removing a JS file or an import, run `node scripts/build.mjs`** (v4.4). It rewrites the list of modules each page preloads (so they download together, not one after another) and the service worker's list of the app's files (kept on the device, so later visits barely touch the network). `node scripts/build.mjs --check` only says whether they're up to date. Nothing is bundled: the site still runs straight from the folder.

**Keeping the free database awake** (v4.4). Supabase pauses a free project after about a week unused. `.github/workflows/keep-alive.yml` calls `keep_alive()` (migration `v4.4_keep_alive.sql`) once a day with the public key; it reads and changes nothing. GitHub turns off scheduled workflows in a repository with no activity for 60 days: re-enable it under Actions if that happens.

The site goes live at `https://anshpatel4204.github.io/rupee-radar/`.

## Translations

The English text is the key. In JS, wrap interface text in `t('…')` (with `{placeholders}` for values) or `tp(count, 'one', 'other')` for plurals; in HTML, add `data-i18n` to an element with plain text, or `data-i18n-attr="placeholder aria-label"` for attributes. Built-in category names are translated with `categoryName(category)`.

After adding or changing text, add its Hindi and Gujarati in [`js/i18n/hi.js`](js/i18n/hi.js) and [`js/i18n/gu.js`](js/i18n/gu.js), then run:

```
node scripts/check-i18n.mjs
```

It lists missing translations, mismatched `{placeholders}`, unused entries and JS strings that look like interface text but aren't wrapped, and exits with an error if anything is missing.

## Security notes

- **Row Level Security** is on for every table. Policies use `auth.uid()`, so a user can only read and change their own rows.
- Transaction insert/update policies also check the category: it must be a default or the user's own, and its type must match. A foreign key alone ignores RLS, so without this check a user could attach someone else's category ID. The same goes for accounts: an entry's account, and a transfer's second account, must be your own.
- A check constraint keeps every row's shape right: money in / out has a category and a payment mode, a transfer has a second, different account and no category.
- `monthly_totals`, `category_usage` and `account_monthly` are created with `security_invoker = true`. Without it, a view runs as its owner and would expose every user's data.
- `delete_category()` runs with the caller's rights (`security invoker`), so RLS still decides which transactions it can move and which category it can delete. Built-in categories can't be deleted.
- `search_transactions()` is also `security invoker`, so it only ever sees your own rows. `%` and `_` in a search are escaped and match literally, and results are capped at 500.
- `profiles` has the same per-user RLS, and its default categories must be ones you can see, of the right type. `start_fresh()` is `security invoker`. `delete_my_account()` has to be `security definer` (only the database owner may delete from `auth.users`), so it takes no arguments and only ever deletes the caller's own rows. The page also asks for your password before either one runs, and before an email or password change.
- Name and preferences live in `profiles`, not `user_settings`: a `user_settings` row means the tracking start month was set, so saving a name must not create one.
- `set_starting_balances()` and `remove_account()` are `security invoker`: they only touch your own accounts, and fail as a whole if any part does.
- `save_entries()` (split payments) is `security invoker` too: every part goes through the same row checks as any entry, a split can only replace your own entries, and it saves all parts or none.
- `recurring_rules` has the same per-user RLS, and its insert/update policies check the category and both accounts the same way as entries do. `handle_due()` (add or skip a due date) and `post_due_recurring()` (add every due automatic entry) are `security invoker`: called from the app they only see your own rules. Each date is added at most once: a unique index on (rule, date) and a row lock on the rule stop a double add from two devices or the hourly job.
- `budgets` has the same per-user RLS; its insert/update policies only allow a money-out category that is a built-in or your own (or none, for the monthly total). `set_budget()` is `security invoker`, changes only the current month's row and drops any later one, so earlier months keep their limits.
- Card bill details (`statement_day`, `due_day`, `min_due_percent`, `interest_percent` on `accounts`) are kept under the accounts' own RLS; check constraints allow them only on credit cards, the two days together and within 1–31, and sensible percents. Bills themselves are worked out in the app from your own entries; nothing new is stored for them, and no card numbers are.
- Instalment plans: `paid_paise` on a rule is worked out by the database (a trigger on the rule, and one on transactions when an entry of a plan is added, changed or deleted), so it can't be set by hand, and it counts only the rule owner's own entries. `handle_due()` and `pay_extra()` refuse more than what's left and a paid-off plan; `post_due_recurring()` adds only what's left and stops.
- The hourly Cron job runs `post_due_recurring()` as the database owner, so it covers every user. It takes no arguments, writes each entry with its rule's owner, account and category (all checked when the rule was saved), and works out "today" in each user's own time zone. `anon` can't call it.
- **Profile photos** are in a private `avatars` bucket (512 KB at most, WebP or JPEG only). Storage policies let each signed-in person read, add, replace and delete only the files in their own folder (`<user id>/…`); nobody else can, signed in or not. A photo is shown through a signed link that lasts a week, never a public one. `profiles.avatar_path` can only point into your own folder (a check constraint). Deleting your account deletes the photo first, since the database can't remove stored files.
- CSV exports neutralise spreadsheet formulas: a note starting with `=`, `+`, `-` or `@` gets a leading `'`, so opening the file can't run it (CSV injection).
- The `anon` role has no access to the tables. Everything needs a signed-in user.
- User text (notes, category names) is rendered with `textContent`, never `innerHTML`, so it can't inject HTML or scripts.
- Each page sets a Content Security Policy that only allows scripts from this site and `cdn.jsdelivr.net`, network calls only to Supabase, and images only from this site and Supabase (the signed photo links).
- **App lock** is kept on the device and never sent anywhere. The PIN isn't stored: only a PBKDF2-SHA-256 hash of it (150,000 rounds, a random 16-byte salt). Wrong PINs are counted on the device, with waits from the 5th and a sign-out on the 10th; turning the lock off or changing the PIN asks for the PIN or the account password. Fingerprint or face uses a passkey on the device with user verification required, and the app checks the "user verified" flag in the answer. Signing out removes the lock. It stops someone holding your unlocked phone or laptop; it can't stop someone who can open the browser's developer tools on it, so the account itself relies on the password (and, next, two-step sign-in).
- The forgot-password page shows the same message whether or not the email has an account, so it can't be used to find registered emails.
- Amounts are stored as integer paise (`bigint`), so there are no floating-point rounding errors.

### Test the RLS yourself

1. Register two accounts, A and B.
2. As A, add a transaction. Note its `id` (browser DevTools → Network → the `transactions` response).
3. Sign in as B and run this in the DevTools console:

   ```js
   const { supabase } = await import('./js/supabaseClient.js');
   await supabase.from('transactions').select('*').eq('id', '<A-transaction-id>');
   // expected: data = []
   await supabase.from('transactions').delete().eq('id', '<A-transaction-id>');
   // expected: no error, but nothing deleted. Check as A that it still exists.
   ```

## Never commit real data

`.gitignore` blocks `*.csv`, `exports/` and `backups/`. Keep any exports of your real transactions out of this repo, because the repo and the Pages site are public.
