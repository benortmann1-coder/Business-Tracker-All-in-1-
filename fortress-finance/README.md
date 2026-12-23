# Fortress Finance

Personal finance and bill tracker. It works offline, needs no account or bank connection, and keeps all data on your device.

## Get it

| How | File |
|---|---|
| **Android app** | `FortressFinance.apk` in your Google Drive: every build replaces it there (see DRIVE-SETUP.md). It's also attached to each "Build Fortress Finance APK" run on GitHub Actions. Open it on your phone and install it; you'll need to allow "Install unknown apps" for Drive or your Files app. After that, **Settings → About → Check for updates** finds newer builds there and installs them for you. |
| **Any browser (phone or computer)** | `dist/FortressFinance.html`: one file. Open it in Chrome, Edge, Safari or Firefox and it works offline. |
| CI build | Every push that changes `fortress-finance/**` runs the **Build Fortress Finance APK** workflow. It uploads the APK as a build artifact, and also to Google Drive once the `GDRIVE_SA_JSON` / `GDRIVE_FOLDER_ID` secrets are set (see `../BUILD-APK.md`). |

Each install keeps its own data. The Android app, Chrome on your laptop and Safari on your phone don't share data. To move data between them, use **Settings → Back up all data**, then **Restore** on the other device.

## What's in it

- **Ahead (home).** Says whether your money lasts, through which date, and the lowest it will get in the next 7 weeks, with the balance drawn day by day. Under it is "the road": every late bill, bill and payday in order, with what each one leaves. If the checking balance isn't known it asks for it instead of guessing. Month totals, the current paycheck, charts, budgets, goals and net worth are in the collapsed "This month" section; show, hide and reorder them in Settings.
- **Forecast (Budget).** The same 7 weeks, with what-ifs: spend money, pay extra on a debt, or move a bill. Trying one changes nothing until you tap its button.
- **Add (+).** One sheet for a purchase, bill, income or transfer, which shows what it does to your lowest point.
- **Bills.**
  - Recurring bills: weekly, every 2 weeks, monthly, quarterly, yearly, custom (every N days/weeks/months/years) or one time.
  - Each month gets its own copy of each bill, with its own paid/unpaid status.
  - You can make partial payments and pay future months early.
  - Edits apply to the month you edit and every month after it; earlier months and months already paid keep their amounts. (To change one month's date only, use Change due date or drag it on the Calendar.)
  - You can move one month's due date, skip a month, or pause, cancel or delete a bill.
  - Delete bills and subscriptions with the trash button (All bills, Subscriptions, or the Delete button when editing a bill). The bill disappears from this month on; every payment already recorded stays in History. Deleted bills are hidden under **Show deleted bills** on the All bills tab.
  - **Due on the last day of each month** (monthly, quarterly and yearly bills): tick it and the date picker becomes a small month picker; the bill is then due Nov 30, Dec 31, Feb 28 and so on.
  - Subscriptions can be edited (pencil button) or deleted right from the Subscriptions tab.
  - One **Sort & group** dropdown on the bill lists: sort by due date, status or name, or group by category or paycheck. Paid bills sit together at the top (except with Status, which puts overdue first).
  - **Upcoming → Through a date…** lists every unpaid bill due up to the end of a day you pick (defaults to the 1st of next month), with the total and the paychecks coming before then. Use it to pay bills due on the 1st during the month before.
  - **Refresh due dates** (bottom of the month view): a bill you moved into another month (say November's bill to Oct 31) stays in that month for good, with its payments, and the month it left gets its normal bill back.
  - **Generate next month** and **Reset this month's statuses** each ask you to confirm. The reset voids payments; it never deletes them.
- **Paycheck planner.**
  - Multiple jobs, paid weekly, every 2 weeks, twice a month or monthly. Pay can be net or gross.
  - Opens on your latest paycheck by itself. Once every bill on it is paid it moves ahead to the next one, and it always moves on payday. A paycheck you tap stays picked for the rest of the day.
  - Each paycheck shows its date, the days until (or since) payday, and which due dates it covers.
  - Bills on a paycheck are split into To pay and Paid, each with its total. Mark a bill paid there, on Plan ahead or on the Bills tab and it shows paid in all three.
  - Cost breakdown for every paycheck: paycheck, bills paid, bills still to pay, set-asides and what's left, plus the bills added up by category. **Every paycheck** lists the next six paychecks; tap one to see its breakdown and bills.
  - Each bill is automatically assigned to the last paycheck before its due date. Use Move to pay it from a different check.
  - Per-paycheck set-asides, such as food and gas.
  - Shows what's left from each check and warns you when the *next* check will come up short.
  - Records deposits, plus bonuses and overtime.
- **Expenses.**
  - Categories, including custom ones, and receipt photos.
  - Search, filter and sort.
  - Shows spending by category.
  - Warns when an expense looks like a duplicate of a bill payment.
- **Debt.**
  - Credit cards and loans: APR, minimum payment, due day, credit limit and utilization.
  - Interest is added automatically each month, once per month.
  - Paying a linked bill lowers the debt's balance.
  - Also: charges, extra payments, statement balance updates and history.
  - Payoff calculator comparing snowball, avalanche and minimum-only, with total interest saved.
- **Budgets.** A monthly limit per category, alerts at 80% and 100%, and optional rollover of unused money.
- **Calendar.** Shows bills, paychecks and payments. Tap a day to view, add or pay bills. Drag a bill to another day to move it for that month only.
- **Savings goals.** Shows progress and projected finish date. Contributions are transfers between your own accounts, not spending.
- **Reports and History.** Month-to-month comparison, 12-month trends, debt trend, yearly table, and a searchable list of every transaction.
- **Color themes (Pro).** Ocean, Plum, Slate, Espresso and High contrast, each in light and dark, on top of System / Light / Dark (Settings → App theme). Every theme passes WCAG AA contrast (`tests/themes.test.js`); the Android status and navigation bars follow the theme.
- **Data.**
  - Stored in IndexedDB on your device.
  - Export to Excel (.xlsx, several sheets) and CSV.
  - JSON backup, optionally encrypted with a password; restore asks before replacing anything.
  - Optional PIN lock that encrypts data on the device with AES-256-GCM.
  - Android bill reminders work even when the app is closed.
  - **Home-screen widgets (Android, Pro):** a small "money left + next bill" widget and an "upcoming bills" list. They show only what the app last sent (web/widget.js → WidgetData.java); with the PIN lock on they show no amounts.
  - **Custom reminders (Pro):** lead days from 2 weeks to the day of, any time in 15-minute steps, a daily reminder for up to 2 weeks while a bill is overdue, and per-bill rules (Edit bill → Reminders: your settings, custom, or none). Free keeps the standard choices.

- **Preferred pay day** (Edit bill, monthly bills that aren't auto-pay; pick a date on the calendar, it repeats on that day each month): the day you like to pay it, e.g. the 30th for rent due the 1st. On the Bills screen and Calendar the bill shows both dates ("Pay by Nov 30 · due Dec 1") and sits on the pay-by date until it passes unpaid, then goes back to its real due date (amber; overdue only after the due date). Nothing else changes: paychecks, forecast, reminders, Smart Budget, reports, exports and Reset this month all keep using the real due date. Code: `WT.payByDate`, `WT.effDate`, `WT.billsShownInMonth` in `web/core.js`.
- **Quick tour.** New users get a one-minute guided tour: a card walks through every page (opening each one) and spotlights where to find it, with Pro features labelled for free users. It runs once per account (over the demo, or after the setup wizard closes); Settings → Your data → App tour replays it. Code: `web/tour.js`.
- **Check for updates** (Settings → About, Drive APK only). Finds the `FortressFinance.apk` that CI keeps in your Google Drive, using the same Google sign-in as backups (nothing is made public), and installs it if it's newer. CI tags that file with Drive `appProperties` (`appId` = the package name, `versionCode`, `versionName`, `buildMode`; see `.github/workflows/upload_to_drive.py`), so the app finds it by package name whatever the file is called and compares version codes; a file uploaded before tagging is compared by date. The download is checked (same package, newer version, same signing key) before Android's installer opens, and Android asks once to "Allow from this source". The Google Play build has no updater and no install-packages permission (`src/sideload/AndroidManifest.xml` is left out with `-PplayBuild=true`), because Play updates its own installs. Code: `android/.../AppUpdater.java`, `UPD` in `web/app.js`, test `tests/updater.js`.
- **New version notice** (Drive APK only). The app runs the same check by itself when it opens, and again when you come back to it after 30 minutes or more. When a newer build is in Drive, a bar at the top of every page says "A new version is available" with **Upgrade** and **Later** (hides it until tomorrow, or until an even newer build). This check never opens Google sign-in, so it only works once you've signed in with Google for backups or used Check for updates. Code: `UPD.auto` and `updBar` in `web/app.js`, `checkQuiet` in `AppUpdater.java`.
- **Accounts.** Several separate accounts on one device (Settings → Personal info → Fortress Finance account). Each has its own data, PIN, reminders, widgets and Google Drive backup file (`FortressFinance-backup-<id>.json`; the first account uses `FortressFinance-backup.json`, and older `WealthTrack-backup*.json` files are picked up and renamed). Sign out to get the account picker; a new account opens blank, like a fresh install. Fingerprint unlock stays with the first account. Code: `web/accounts.js`.
  - **Preview as a free user** (Settings → Fortress Finance Pro, only in the Drive APK and browser): locks the Pro features in that account so you can see what a free Google Play user gets.

- **Fortress Finance Pro** (auto-renewing Google Play subscription, product ID `fortressfinance_pro_sub`, with two base plans: `monthly`, US $3.99 a month, and `yearly`, US $29.99 a year; prices come from Google Play, never from the code, and the yearly "Save X%" badge is computed from the two prices Play returns). An active subscription on either plan is Pro; subscribers switch plans on Google Play's manage page. Anyone who bought the old one-time test product `fortressfinance_pro` stays Pro. When a subscription is cancelled Pro stays on until the paid period ends, then turns off.
  - Pro adds: automatic Google Drive backup, Reports, Excel/CSV export, the debt payoff planner, Smart Budget, custom reminders, home-screen widgets and color themes. Bills, paychecks, expenses, debts, goals, calendar, history and file backup/restore stay free.
  - Locked features never hide or delete data. Restoring an existing Drive backup is always free.
  - Only the Google Play build enforces Pro (`./gradlew bundleRelease -PplayBuild=true`, which CI uses for the `.aab`). The Drive APK and the browser version have everything unlocked, because Play Billing only works for apps installed from Google Play.
  - Code: `web/pro.js` (the single `isPro()` answer), `android/.../ProBilling.java` (Play Billing Library 8). The upgrade dialog lets you pick Monthly or Yearly. Settings → Fortress Finance Pro has Subscribe, Restore subscription and, for subscribers, Manage subscription (opens Google Play's subscriptions page to cancel or switch plans).

### Not double counting

- Credit-card bill payments are **not** counted as spending, because the purchases on the card already were (when you enter them as expenses paid with that card).
- Savings goal contributions and transfers between accounts are not spending.
- Expenses paid with a card raise that card's balance.
- Each bill is assigned to exactly one paycheck, so it can't be subtracted twice.

## Starting data

A new install starts **blank**: the built-in categories and an empty Checking account, nothing else. Add your paychecks, bills and debts in the app, or restore a backup.

**Setup wizard.** On a blank install (after the demo, if you looked at it), a short skippable wizard walks you through your checking balance, paychecks, bills (with one-tap presets like Rent and Electric) and credit cards or loans, then shows your next paycheck's plan. Closing it keeps what you entered and it won't come back on its own; **Settings → Your data → Setup wizard** runs it again (`web/setup-wizard.js`).

The automated tests use made-up example data from `tests/fixtures/sample-data.js`. It is never included in the app.

Full audit results: [AUDIT-REPORT.md](AUDIT-REPORT.md). Publishing on Google Play: [PLAY-STORE.md](PLAY-STORE.md) (privacy policy in `privacy/`, listing text and images in `store-listing/`).

## Developing

```
fortress-finance/
  web/        the app: index.html, styles.css, core.js (logic), store.js (IndexedDB+crypto), seed.js, xlsx.js, app.js (UI), setup-wizard.js (first-run setup)
  android/    native WebView wrapper (see android/README.md)
  tests/      core.test.js, pro.test.js (node:test), e2e.js, pro-ui.js (Playwright)
  build.js    bundles web/ into dist/FortressFinance.html
```

Money is always stored as integer cents and parsed from strings, never with floating-point math. Data is kept in three separate layers:

- **templates:** recurring bill definitions, with dated schedule versions
- **instances:** one row per bill per period. The id is `i_<template>_<periodKey>`, so generating a month twice can't create duplicates.
- **payments:** voided instead of deleted

```
node --test fortress-finance/tests/core.test.js fortress-finance/tests/security.test.js   # unit tests
node fortress-finance/tests/e2e.js          # browser smoke test (needs playwright)
node fortress-finance/tests/functional.js   # clicks through every screen and action
node fortress-finance/tests/road.js         # Ahead page, forecast what-ifs, late cards, Add sheet (uses dist/)
node fortress-finance/tests/mobile.js       # phone layout at 360/390/412px, tablet, landscape
node fortress-finance/tests/security.js     # XSS / malicious-restore checks
node fortress-finance/tests/perf.js         # speed on 10 years of data
node fortress-finance/build.js                      # rebuild dist/FortressFinance.html
BUILD_TYPE=release fortress-finance/android/build-apk.sh   # rebuild the APK (needs Android SDK)
```
