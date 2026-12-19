package com.wealthtrack.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.webkit.WebView;

import androidx.annotation.NonNull;

import com.android.billingclient.api.AcknowledgePurchaseParams;
import com.android.billingclient.api.BillingClient;
import com.android.billingclient.api.BillingClientStateListener;
import com.android.billingclient.api.BillingFlowParams;
import com.android.billingclient.api.BillingResult;
import com.android.billingclient.api.PendingPurchasesParams;
import com.android.billingclient.api.ProductDetails;
import com.android.billingclient.api.Purchase;
import com.android.billingclient.api.PurchasesUpdatedListener;
import com.android.billingclient.api.QueryProductDetailsParams;
import com.android.billingclient.api.QueryPurchasesParams;

import org.json.JSONObject;

import java.util.Collections;
import java.util.List;
import java.util.Locale;

/**
 * Fortress Finance Pro: an auto-renewing Google Play subscription (product SUB_PRODUCT_ID) with two base
 * plans, PLAN_MONTHLY and PLAN_YEARLY. Prices are set in Play Console; the app only ever shows the
 * prices Google Play returns. An active subscription on either plan is Pro. Switching plans is done
 * on Google Play's manage-subscription page (there's no in-app upgrade/downgrade flow).
 *
 * Google Play is the source of truth. queryPurchasesAsync(SUBS) returns the subscription while it is
 * active (including cancelled-but-not-yet-expired); once it has expired it is no longer returned and
 * Pro turns off. The last answer is kept in SharedPreferences so Pro keeps working offline, and every
 * successful query of Play replaces it. A failed query (offline, Play error) keeps the saved answer.
 *
 * Early test builds sold a one-time product (LEGACY_PRODUCT_ID). Anyone who owns it stays Pro.
 *
 * Only built with BuildConfig.PRO_ENFORCED (the Play build); otherwise this class is never created
 * and the page treats every feature as unlocked.
 *
 * The page reads the state through WebAppBridge (proOwned, proPending, proAvailable, proPrice, proOffer,
 * proManageUrl, proAutoRenewing), buys with proPurchase(plan) and gets a window event "wtpro" with detail
 * {op: 'purchase'|'restore'|'status', ok, owned, pending, error}.
 */
final class ProBilling implements PurchasesUpdatedListener {
    /** The subscription in Play Console (Monetize → Subscriptions). Never reuse or rename. */
    static final String SUB_PRODUCT_ID = "fortressfinance_pro_sub";
    /** Auto-renewing base plan of SUB_PRODUCT_ID, billed every month. Also the default plan. */
    static final String PLAN_MONTHLY = "monthly";
    /** Auto-renewing base plan of SUB_PRODUCT_ID, billed every year. */
    static final String PLAN_YEARLY = "yearly";
    /** The old one-time in-app product from early test builds; owners keep Pro. */
    static final String LEGACY_PRODUCT_ID = "fortressfinance_pro";

    private static final String PREFS = "wt.pro";
    private static final String KEY_SUB = "owned";            // active subscription (the main answer)
    private static final String KEY_RENEWING = "autoRenewing"; // false once the user cancels (still active until it ends)
    private static final String KEY_LEGACY = "ownedLegacy";    // the old one-time product

    private final MainActivity activity;
    private final WebView webView;
    private final SharedPreferences prefs;
    private final BillingClient client;
    private volatile ProductDetails product;
    // the offer the Subscribe button buys on each base plan (null until loaded, or if the plan isn't active)
    private volatile ProductDetails.SubscriptionOfferDetails offerMonthly, offerYearly;
    private volatile boolean connected;
    private volatile boolean pendingSub, pendingLegacy;

    ProBilling(MainActivity activity, WebView webView) {
        this.activity = activity;
        this.webView = webView;
        this.prefs = activity.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        this.client = BillingClient.newBuilder(activity)
                .setListener(this)
                .enablePendingPurchases(PendingPurchasesParams.newBuilder().enableOneTimeProducts().build())
                .enableAutoServiceReconnection()
                .build();
        connect(null);
    }

    // ---------------------------------------------------------------- state for the page

    boolean subscribed() { return prefs.getBoolean(KEY_SUB, false); }
    boolean owned() { return subscribed() || prefs.getBoolean(KEY_LEGACY, false); }
    boolean pending() { return (pendingSub || pendingLegacy) && !owned(); }
    boolean available() { return connected && product != null && (offerMonthly != null || offerYearly != null); }

    /** "monthly" or "yearly"; anything else (null, junk from the page) means monthly. */
    static String plan(String plan) {
        return plan != null && PLAN_YEARLY.equals(plan.trim().toLowerCase(Locale.ROOT)) ? PLAN_YEARLY : PLAN_MONTHLY;
    }

    private ProductDetails.SubscriptionOfferDetails offer(String plan) {
        return PLAN_YEARLY.equals(plan) ? offerYearly : offerMonthly;
    }

    /** Play's localized recurring price of the monthly base plan, e.g. "$3.99", or "" until it's loaded. */
    String price() {
        ProductDetails.PricingPhase p = recurringPhase(offerMonthly);
        return p == null ? "" : p.getFormattedPrice();
    }

    /**
     * Both plans as JSON for the page: {monthly: {...}, yearly: {...}}, each
     * {price, priceMicros, currency, period, trialPeriod, trialCycles} (periods are ISO 8601, e.g. "P1M",
     * "P1Y", "P7D"; trialPeriod is "" when the offer has no free trial). A plan that isn't loaded is left
     * out; "" when neither is.
     */
    String offerJson() {
        try {
            JSONObject j = new JSONObject();
            JSONObject m = planJson(offerMonthly), y = planJson(offerYearly);
            if (m != null) j.put(PLAN_MONTHLY, m);
            if (y != null) j.put(PLAN_YEARLY, y);
            return j.length() == 0 ? "" : j.toString();
        } catch (Exception e) {
            return "";
        }
    }

    private static JSONObject planJson(ProductDetails.SubscriptionOfferDetails o) throws Exception {
        ProductDetails.PricingPhase rec = recurringPhase(o);
        if (rec == null) return null;
        JSONObject j = new JSONObject()
                .put("price", rec.getFormattedPrice())
                .put("priceMicros", rec.getPriceAmountMicros())
                .put("currency", rec.getPriceCurrencyCode())
                .put("period", rec.getBillingPeriod());
        ProductDetails.PricingPhase trial = freePhase(o);
        j.put("trialPeriod", trial == null ? "" : trial.getBillingPeriod());
        j.put("trialCycles", trial == null ? 0 : Math.max(1, trial.getBillingCycleCount()));
        return j;
    }

    /** Google Play's page for managing (or cancelling) this subscription; "" when there is no subscription. */
    String manageUrl() {
        if (!subscribed()) return "";
        return "https://play.google.com/store/account/subscriptions?sku=" + SUB_PRODUCT_ID
                + "&package=" + activity.getPackageName();
    }

    /** False once the subscriber has cancelled (Pro stays on until the paid period ends). */
    boolean autoRenewing() { return subscribed() && prefs.getBoolean(KEY_RENEWING, true); }

    // ---------------------------------------------------------------- actions

    /** Subscribes to a base plan: "monthly" (the default) or "yearly". */
    void purchase(String planId) {
        final String plan = plan(planId);
        if (owned()) { emit("purchase", true, null); return; }
        if (!connected || product == null || offer(plan) == null) {
            connect(() -> {
                if (connected && product != null && offer(plan) != null) launch(plan);
                else emit("purchase", false, connected && product != null
                        ? "That plan isn't available to subscribe to yet."
                        : "Google Play isn't available right now. Check your connection and try again.");
            });
            return;
        }
        launch(plan);
    }

    /** Asks Google Play again (the "Restore subscription" button, and every time the app comes back). */
    void restore(boolean fromUser) {
        String op = fromUser ? "restore" : "status";
        if (!connected) { connect(() -> { if (connected) queryPurchases(op); else emit(op, false, "Google Play isn't available right now. Check your connection and try again."); }); return; }
        queryPurchases(op);
    }

    void close() {
        try { client.endConnection(); } catch (Exception ignored) { }
    }

    // ---------------------------------------------------------------- Play Billing

    private void connect(Runnable then) {
        if (client.isReady()) {
            connected = true;
            if (product == null || offerMonthly == null || offerYearly == null) queryProduct(then); else if (then != null) then.run();
            return;
        }
        try {
            client.startConnection(new BillingClientStateListener() {
                @Override
                public void onBillingSetupFinished(@NonNull BillingResult r) {
                    connected = r.getResponseCode() == BillingClient.BillingResponseCode.OK;
                    if (connected) { queryProduct(then); queryPurchases("status"); }
                    else if (then != null) then.run();
                }

                @Override
                public void onBillingServiceDisconnected() {
                    connected = false; // enableAutoServiceReconnection() reconnects on the next call
                }
            });
        } catch (Exception e) {
            connected = false;
            if (then != null) then.run();
        }
    }

    private void queryProduct(Runnable then) {
        QueryProductDetailsParams params = QueryProductDetailsParams.newBuilder()
                .setProductList(Collections.singletonList(QueryProductDetailsParams.Product.newBuilder()
                        .setProductId(SUB_PRODUCT_ID)
                        .setProductType(BillingClient.ProductType.SUBS)
                        .build()))
                .build();
        client.queryProductDetailsAsync(params, (r, result) -> {
            if (r.getResponseCode() == BillingClient.BillingResponseCode.OK && result != null) {
                for (ProductDetails d : result.getProductDetailsList()) {
                    if (SUB_PRODUCT_ID.equals(d.getProductId())) {
                        ProductDetails.SubscriptionOfferDetails m = pickOffer(d, PLAN_MONTHLY), y = pickOffer(d, PLAN_YEARLY);
                        if (m != null || y != null) { product = d; offerMonthly = m; offerYearly = y; }
                    }
                }
            }
            if (then != null) then.run();
            emitStatus(); // the prices are known now
        });
    }

    /**
     * The offer to buy on one base plan. Play only lists offers this account is eligible for,
     * so a free-trial offer is preferred when there is one; otherwise the plain base plan.
     */
    private static ProductDetails.SubscriptionOfferDetails pickOffer(ProductDetails d, String basePlanId) {
        List<ProductDetails.SubscriptionOfferDetails> offers = d.getSubscriptionOfferDetails();
        if (offers == null) return null;
        ProductDetails.SubscriptionOfferDetails base = null, trial = null;
        for (ProductDetails.SubscriptionOfferDetails o : offers) {
            if (!basePlanId.equals(o.getBasePlanId()) || recurringPhase(o) == null) continue;
            if (o.getOfferId() == null) { if (base == null) base = o; }
            else if (trial == null && freePhase(o) != null) trial = o;
        }
        return trial != null ? trial : base;
    }

    /** The phase that repeats until cancelled (the plan's monthly or yearly price). */
    private static ProductDetails.PricingPhase recurringPhase(ProductDetails.SubscriptionOfferDetails o) {
        if (o == null || o.getPricingPhases() == null) return null;
        for (ProductDetails.PricingPhase p : o.getPricingPhases().getPricingPhaseList()) {
            if (p.getRecurrenceMode() == ProductDetails.RecurrenceMode.INFINITE_RECURRING) return p;
        }
        return null;
    }

    /** A free trial phase (price 0), or null. */
    private static ProductDetails.PricingPhase freePhase(ProductDetails.SubscriptionOfferDetails o) {
        if (o == null || o.getPricingPhases() == null) return null;
        for (ProductDetails.PricingPhase p : o.getPricingPhases().getPricingPhaseList()) {
            if (p.getPriceAmountMicros() == 0 && p.getRecurrenceMode() != ProductDetails.RecurrenceMode.INFINITE_RECURRING) return p;
        }
        return null;
    }

    private void launch(String plan) {
        final ProductDetails p = product;
        final ProductDetails.SubscriptionOfferDetails o = offer(plan);
        if (p == null || o == null) { emit("purchase", false, "Pro isn't available to subscribe to yet."); return; }
        activity.runOnUiThread(() -> {
            BillingFlowParams flow = BillingFlowParams.newBuilder()
                    .setProductDetailsParamsList(Collections.singletonList(
                            BillingFlowParams.ProductDetailsParams.newBuilder()
                                    .setProductDetails(p)
                                    .setOfferToken(o.getOfferToken())
                                    .build()))
                    .build();
            BillingResult r = client.launchBillingFlow(activity, flow);
            int code = r.getResponseCode();
            if (code == BillingClient.BillingResponseCode.ITEM_ALREADY_OWNED) queryPurchases("restore");
            else if (code != BillingClient.BillingResponseCode.OK) emit("purchase", false, message(r));
        });
    }

    @Override
    public void onPurchasesUpdated(@NonNull BillingResult r, List<Purchase> purchases) {
        int code = r.getResponseCode();
        if (code == BillingClient.BillingResponseCode.OK && purchases != null) {
            // only what just changed: it can turn Pro on, never off
            handleSub(purchases, false);
            handleLegacy(purchases, false);
            emit("purchase", true, null);
            return;
        }
        if (code == BillingClient.BillingResponseCode.USER_CANCELED) { emit("purchase", false, "cancelled"); return; }
        if (code == BillingClient.BillingResponseCode.ITEM_ALREADY_OWNED) { queryPurchases("restore"); return; }
        emit("purchase", false, message(r));
    }

    /** Asks Play for the subscription, then for the old one-time product, then tells the page. */
    private void queryPurchases(String op) {
        client.queryPurchasesAsync(
                QueryPurchasesParams.newBuilder().setProductType(BillingClient.ProductType.SUBS).build(),
                (rs, subs) -> {
                    final boolean subsOk = rs.getResponseCode() == BillingClient.BillingResponseCode.OK;
                    // a successful answer is complete: no active subscription in it means Pro is off.
                    // An error keeps the saved answer: being offline must not take Pro away.
                    if (subsOk) handleSub(subs, true);
                    client.queryPurchasesAsync(
                            QueryPurchasesParams.newBuilder().setProductType(BillingClient.ProductType.INAPP).build(),
                            (ri, inapp) -> {
                                if (ri.getResponseCode() == BillingClient.BillingResponseCode.OK) handleLegacy(inapp, true);
                                if (subsOk) emit(op, true, null);
                                else if (!"status".equals(op)) emit(op, false, message(rs));
                            });
                });
    }

    /** complete: the list is everything Play has for this account, so "not in it" means "not subscribed". */
    private void handleSub(List<Purchase> list, boolean complete) {
        boolean active = false, isPending = false, renewing = false;
        if (list != null) {
            for (Purchase p : list) {
                if (!p.getProducts().contains(SUB_PRODUCT_ID)) continue;
                int state = p.getPurchaseState();
                if (state == Purchase.PurchaseState.PURCHASED) {
                    active = true;
                    renewing |= p.isAutoRenewing();
                    if (!p.isAcknowledged()) acknowledge(p);
                } else if (state == Purchase.PurchaseState.PENDING) {
                    isPending = true;
                }
            }
        }
        pendingSub = isPending && !active;
        if (active || complete) prefs.edit().putBoolean(KEY_SUB, active).putBoolean(KEY_RENEWING, active && renewing).apply();
    }

    private void handleLegacy(List<Purchase> list, boolean complete) {
        boolean has = false, isPending = false;
        if (list != null) {
            for (Purchase p : list) {
                if (!p.getProducts().contains(LEGACY_PRODUCT_ID)) continue;
                int state = p.getPurchaseState();
                if (state == Purchase.PurchaseState.PURCHASED) {
                    has = true;
                    if (!p.isAcknowledged()) acknowledge(p);
                } else if (state == Purchase.PurchaseState.PENDING) {
                    isPending = true;
                }
            }
        }
        pendingLegacy = isPending && !has;
        if (has || complete) prefs.edit().putBoolean(KEY_LEGACY, has).apply();
    }

    private void acknowledge(Purchase p) {
        // Play refunds purchases (and cancels subscriptions) that aren't acknowledged within 3 days.
        client.acknowledgePurchase(AcknowledgePurchaseParams.newBuilder().setPurchaseToken(p.getPurchaseToken()).build(), r -> { });
    }

    private static String message(BillingResult r) {
        switch (r.getResponseCode()) {
            case BillingClient.BillingResponseCode.SERVICE_UNAVAILABLE:
            case BillingClient.BillingResponseCode.SERVICE_DISCONNECTED:
            case BillingClient.BillingResponseCode.NETWORK_ERROR:
                return "Can't reach Google Play. Check your connection and try again.";
            case BillingClient.BillingResponseCode.BILLING_UNAVAILABLE:
                return "Google Play billing isn't available on this phone or account.";
            case BillingClient.BillingResponseCode.ITEM_UNAVAILABLE:
                return "Pro isn't available to subscribe to yet.";
            default:
                return "Google Play error (" + r.getResponseCode() + "). Try again.";
        }
    }

    // ---------------------------------------------------------------- events to the page

    private void emitStatus() { emit("status", true, null); }

    private void emit(String op, boolean ok, String error) {
        try {
            JSONObject d = new JSONObject().put("op", op).put("ok", ok).put("owned", owned()).put("pending", pending());
            if (error != null) d.put("error", error);
            String js = "window.dispatchEvent(new CustomEvent('wtpro',{detail:" + d + "}));";
            webView.post(() -> webView.evaluateJavascript(js, null));
        } catch (Exception ignored) { }
    }
}
