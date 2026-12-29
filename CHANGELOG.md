# Changelog

What changed in each release of Rupee Radar. The plan behind each one is in [docs/ROADMAP.md](docs/ROADMAP.md); database changes are in [supabase/migrations](supabase/migrations).

## 4.4: speed, fixes, polish (29 Dec 2026)
- **Loads fast.** Every page asks for everything in one round (Home went from 4 rounds to 1). The app's files download together and stay on the device, so later visits barely touch the network. Home shows your last-seen numbers instantly, with a thin bar while the fresh ones arrive.
- **Insights no longer freezes** when your net worth is below ₹0.
- Home refreshes when you come back after 5 minutes away.
- **Delete with Undo**: an entry goes straight away, with Undo for 8 seconds.
- Clear errors with Try again on Home and Profile when the server can't be reached.
- A payment that follows a card's bill shows the bill in Due soon.
- A 404 page; a description and share preview on every page; the free database kept awake by a daily call.
- Database: `v4.4_keep_alive.sql`.

## 4.3: credit card bills (28 Dec 2026)
- Statement and due days on a card; the bill, minimum and due date worked out from your entries.
- Pay bill (full, minimum or another amount); bills due within a week in Due soon; recurring card payments follow the bill.
- Card EMIs count against the limit; the best card to use today; all cards together; the entries of each bill.
- Database: `v4.3_cards.sql`.

## 4.1: budgets (26 Dec 2026)
- A monthly total and limits per category; the Budgets page, a card on Home, alerts after saving, budget against actual in Insights.
- Database: `v4.1_budgets.sql`.

## 4.0: app lock
- A PIN (and fingerprint where the device has one) to open the app; both off until you turn them on in Profile.

## 3.5: install as an app
- Install Rupee Radar from Chrome on a phone or computer; an offline page.

## 3.4: instalment plans
- EMIs and other plans as recurring payments with a total, what's left and Pay extra.
- Database: `v3.4_instalments.sql`.

## 3.0–3.3: redesign
- A new look: sidebar on computers, tab bar on phones, balance card, stat cards, due tickets; privacy mode; a profile photo.
- Database: `v3.2_avatars.sql`.

## 2.3: insights
- The Insights page: any period, what changed, money flow, spending calendar, days, net worth over time.

## 2.2: recurring payments and income
- Rules that add entries on their date or ask first; Due now; expected balance; Repeat this.
- Database: `v2.2_recurring.sql`.

## 2.1: accounts and transfers
- Cash, bank, wallets, savings and credit cards; transfers between them; split payments.
- Database: `v2.1_accounts.sql`, `v2.1_split_payments.sql`.

## 2.0: profile, display, languages
- Profile and defaults; theme, number and date format, time zone; English, Hindi and Gujarati.
- Database: `v2.0_profile.sql`.

## 1.0–1.6: the core tracker
- Sign-in, entries, monthly summary, carry forward and starting balance, custom categories, charts, search across all months, CSV and JSON export, more built-in categories.
