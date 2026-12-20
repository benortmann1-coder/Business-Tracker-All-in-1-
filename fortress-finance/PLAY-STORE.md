# Putting Fortress Finance on Google Play

This is the full path from "APK in my Google Drive" to "anyone can install it from Google Play". Plan on about 3–4 weeks, most of it waiting on the 14-day closed test.

Everything you need to paste into Play Console is in [`store-listing/`](store-listing/). The privacy policy page is [`privacy/index.html`](privacy/index.html).

**Things only you can fill in** are marked **YOU:** below.

---

## 0. Before you start: three decisions

1. **Account type.**
   - **Personal account** (simplest). You must run a closed test with **12 testers for 14 days straight** before you can publish.
   - **Organization account** skips the tester rule, but needs a registered business (e.g. an LLC) and a free **D-U-N-S number** from Dun & Bradstreet. If PCSS is a registered business, this is worth considering.
2. **Your public address.** Fortress Finance will sell a Pro upgrade, so Google Play shows the **full address** from your payments profile on the store page (consumer-protection rule for any account that sells something). If you don't want your home address public, get a PO box or use a business address **before** you create the payments profile. The payments profile's country can't be changed later.
3. **App name and package name.** The package name `com.wealthtrack.app` is permanent once uploaded, and it must be unique on Google Play. If Play Console says it's taken, it has to change in `android/app/build.gradle` (`applicationId`) before the first upload. Search Google Play for "Fortress Finance" too: if another finance app already uses the name, pick a variation (e.g. "Fortress Finance: Bills & Budget") to avoid a trademark complaint.

## 1. Create the developer account (day 1)

1. Go to https://play.google.com/console and sign in with the Google account you want to own the app.
2. Choose **Personal** (or Organization), pay the **$25 one-time fee**.
3. **Verify your identity**: legal name and address (from your Google payments profile) and an ID document.
4. **Verify an Android device**: install the **Play Console** app on your phone and sign in. New personal accounts must prove they have a real Android phone.
5. Verify your contact email (and phone, for organizations).

Verification can take a few days. You can set up the app while you wait.

## 2. Publish the privacy policy (day 1, 10 minutes)

Google requires a public privacy policy URL. The repo is public, so GitHub Pages can host it for free:

1. **YOU:** open `privacy/index.html` and replace `[YOUR CONTACT EMAIL]` with the email users should write to (use one you're fine showing publicly). Commit.
2. On GitHub: **Settings → Pages → Build and deployment → Source: Deploy from a branch**, pick the branch that has the `fortress-finance/` folder and the `/ (root)` folder, **Save**.
3. After a minute the policy is at
   `https://benortmann1-coder.github.io/Business-Tracker-All-in-1-/fortress-finance/privacy/`
   Open it to check, then use that URL in Play Console.

## 3. Get the upload file (AAB)

Google Play needs an **Android App Bundle (.aab)**, not the APK.

1. On GitHub: **Actions → Build Fortress Finance APK → Run workflow**, build mode **release**.
2. When it finishes, open the run and download the **`fortress-finance-release-aab`** artifact (a zip with the `.aab` inside).

Make sure the `WT_KEYSTORE_B64` and `WT_KEYSTORE_PASSWORD` secrets are set (they already are if updates install over your phone's copy). The run log says "Signing with the Fortress Finance release key" when they are. **Never lose that keystore file or its password**: it's your **upload key**.

## 4. Create the app in Play Console

1. **Create app** → name, default language English (US), **App**, **Free** (Free is correct even with an in-app subscription. A free app can never be switched to paid later, and that's fine here).
2. Accept the declarations.

### Play App Signing

On the first upload Play Console turns on **Play App Signing**: Google keeps the final signing key and your existing Fortress Finance keystore becomes the **upload key**. Accept it.

Two consequences:

- **Copies installed from Google Play are signed by Google's key**, not yours. Your sideloaded copy from Drive can't update to the Play copy or the other way round. When you switch your own phone to the Play version: **back up first** (Settings → Your data → Back up now, or the Drive backup), uninstall the sideloaded app, install from Play, restore.
- **Google sign-in needs Google's key too.** In Play Console go to **Test and release → App integrity → App signing**, copy the **App signing key certificate SHA-1**, and add a **second Android OAuth client** with that SHA-1 (same steps as [GOOGLE-SIGNIN.md](GOOGLE-SIGNIN.md)). Without it, "Sign in with Google" fails with developer error 10 for everyone who installs from Play. Keep the existing client too, so your sideloaded builds keep working.

### Google sign-in for the public

While your Google Cloud **OAuth consent screen** is in **Testing**, only the test users listed there can sign in, and their sign-in expires every 7 days. Before release:

1. Go to https://console.cloud.google.com/auth/audience (WealthTrack uploader project) and click **Publish app** to move it to **In production**.
2. On https://console.cloud.google.com/auth/branding set the app name to **Fortress Finance**, add the privacy policy URL, and your support email.

Fortress Finance only asks for the `drive.file` scope (files it created), which isn't a sensitive or restricted scope, so this shouldn't need Google's verification review. If Google asks for verification anyway, follow its prompts.

## 5. App content (Policy → App content)

Answer every section. Exact answers are in `store-listing/`:

| Section | Answer |
|---|---|
| Privacy policy | the GitHub Pages URL from step 2 |
| App access | **All functionality is available without special access** ("Continue as guest" skips sign-in; no account is needed) |
| Ads | **No, my app does not contain ads** |
| Content rating | Fill in the IARC questionnaire: see `store-listing/content-rating.md`. Expect **Everyone / PEGI 3** |
| Target audience | **18 and over** only. Don't include any under-13 age group (that triggers the Families policy) |
| News app | No |
| Data safety | see `store-listing/data-safety.md` |
| Government app | No |
| **Financial features** | Fortress Finance is a personal budgeting and bill tracker. It does **not** offer loans, banking, payments between people, crypto, investing or trading. Pick the option for personal finance management / budgeting if it's listed; otherwise the option saying the app provides none of the listed financial services. Don't tick anything about loans. |
| Health apps | No health features |
| Advertising ID | **No** (the app doesn't use it) |

## 6. Store listing (Grow → Store presence → Main store listing)

Copy from `store-listing/listing.md`:

- App name (30 characters max)
- Short description (80 max)
- Full description (4,000 max)
- **App icon:** `store-listing/icon-512.png`
- **Feature graphic:** `store-listing/feature-graphic-1024x500.png`
- **Phone screenshots:** `store-listing/screenshots/*.png` (1080×1920; upload 4–8, dashboard first)
- Category: **Finance**. Tags: budgeting, bill tracker, personal finance.
- **YOU:** contact email (shown publicly) and, optionally, a website.

The screenshots use made-up sample data. Regenerate them after UI changes with `node fortress-finance/store-listing/make-assets.js`.

## 7. Set up the Pro subscription (Monetize → Products → Subscriptions)

Pro is **one auto-renewing subscription with two base plans**: **US $3.99 a month** or **US $29.99 a year** (the yearly plan is about 37% less than 12 monthly payments). You can only create products after a build that includes Google Play Billing has been uploaded (any testing track counts), and after a payments profile is linked.

1. **Monetize → Monetization setup**: link or create the **payments profile** (this is where the address from step 0 comes from) and set up payouts.
2. **Products → Subscriptions → Create subscription**:
   - Product ID: **`fortressfinance_pro_sub`** (must match `SUB_PRODUCT_ID` in `ProBilling.java` exactly; a product ID can never be reused or changed). Don't use `fortressfinance_pro`: that was the old one-time product, and a one-time product's ID can't be reused for a subscription.
   - Name: `Fortress Finance Pro`
   - Benefits / description: e.g. `Google Drive backup, Reports and Excel export, the debt payoff planner and Smart Budget.`
3. **Add the monthly base plan**:
   - Base plan ID: **`monthly`** (must match `PLAN_MONTHLY` in `ProBilling.java`)
   - Type: **Auto-renewing**, billing period **Monthly** (every 1 month)
   - Price: **US $3.99**. Set the US price and let Google Play convert it for other countries. The app never has a price written in it: it shows whatever Google Play returns.
   - Grace period / account hold: the defaults are fine. Pro turns off by itself once Google Play stops returning the subscription.
   - **Activate** the base plan.
4. **Add the yearly base plan** on the same subscription:
   - Base plan ID: **`yearly`** (must match `PLAN_YEARLY` in `ProBilling.java`)
   - Type: **Auto-renewing**, billing period **Yearly** (every 1 year)
   - Price: **US $29.99**, and let Google Play convert it for other countries.
   - **Activate** the base plan.
   - The app's "Save X%" badge on Yearly is worked out from the two prices Google Play returns, so it stays right in every country and if you change a price.
5. Optional **free trial offer** on either base plan (e.g. 7 days, eligibility "New customer acquisition"). The app picks it up automatically and shows the trial length and the price after it.
6. Subscribers switch between monthly and yearly on Google Play's own page (Settings → Fortress Finance Pro → Manage subscription). There's no in-app plan switch. Either plan, while active, turns Pro on.
7. **Test Pro for free:** **Settings (gear, left menu) → License testing** → add your Gmail (and anyone helping you test) → response **RESPOND_NORMALLY**. License testers see test cards in the purchase sheet ("Test card, always approves") and are never charged. **Test subscriptions renew fast** (a monthly plan every 5 minutes, a yearly plan every 30 minutes) and end by themselves after 6 renewals, so you can check that Pro turns off again after cancelling. Subscribing only works in a copy installed **from Google Play** (any test track), not your sideloaded APK. Settings → Fortress Finance Pro → Manage subscription opens Google Play's page to cancel or switch plans.

## 8. Closed test: 12 testers for 14 days (personal accounts)

1. **Test and release → Testing → Closed testing → Create track** (or use the default "Alpha").
2. **Testers:** create an email list and add at least **12** people's Gmail addresses (recruit 15–20 in case some drop out). Coworkers, friends, family.
3. **Create release** → upload the `.aab` from step 3 → release notes → **Review release → Start rollout**.
4. Send testers the **opt-in link** (shown on the track's Testers tab). Each must open it, tap **Become a tester**, then install from Google Play.
5. They need to **stay opted in for 14 days in a row** and actually use the app. Google checks engagement. Ask them to add a few bills, mark one paid, and send you feedback.
6. Ship an update or two during the test (bump `versionCode` and `versionName` in `android/app/build.gradle` each time; Play rejects a reused versionCode).

## 9. Apply for production

1. When the 14 days are done, **Dashboard → Apply for production**. Answer the questions about your test (how you recruited testers, what feedback you got and what you changed). Real, specific answers help.
2. Google decides in about **2 days**.
3. Then **Production → Create release** → upload the latest `.aab` → **Send for review**. Review takes up to about **7 days** for a new app.
4. Approved → it's live. Share the Play link everywhere.

## Every update after launch

1. Bump `versionCode` (+1) and `versionName` in `android/app/build.gradle`.
2. Run the workflow in **release** mode, download the new AAB, upload it to the track (Production, or a test track first).
3. Keep the target API level current: Google raises it every August (Android 16 / API 36 is required for new apps and updates since Aug 31 2026). `compileSdk`/`targetSdk` live in `android/app/build.gradle`.

## Checklist: what you need to supply

- [ ] Contact email in `privacy/index.html` (and in the Play listing)
- [ ] Turn on GitHub Pages and confirm the privacy URL works
- [ ] Address you're OK being public (PO box?) before creating the payments profile
- [ ] Check `com.wealthtrack.app` and the "Fortress Finance" name are free on Google Play
- [ ] Second Android OAuth client with the **Play app signing** SHA-1
- [ ] Publish the OAuth consent screen to **In production**
- [ ] Pro price
- [ ] 12+ testers' Gmail addresses
