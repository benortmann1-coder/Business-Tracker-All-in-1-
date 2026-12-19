package com.wealthtrack.app;

import android.content.Intent;
import android.content.IntentSender;
import android.webkit.WebView;

import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.common.api.Scope;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * "Sign in with Google" for backups: asks the user for the Drive "drive.file" permission
 * (the app can only see files it creates) and keeps one file, FortressFinance-backup.json,
 * in their Google Drive. Drive keeps older versions of that file automatically.
 *
 * The app used to be called WealthTrack, then Moneyfort, and its backups were named
 * WealthTrack-backup*.json and Moneyfort-backup*.json. When only an older file exists, it is
 * found, restored from, and renamed to the new name on the next backup, so the same Drive file
 * (and its version history) carries on.
 *
 * Results go back to the page as a window event "googledrive" with
 * detail {op: 'signin'|'backup'|'restore', ok, email?, time?, error?}.
 * Restored data is fetched with WebAppBridge.googleRestoreData() so large backups
 * never pass through evaluateJavascript.
 *
 * Requires an Android OAuth client (package com.wealthtrack.app + the release signing
 * SHA-1) in the Google Cloud project — see fortress-finance/GOOGLE-SIGNIN.md.
 */
final class GoogleDriveBackup {
    static final int REQ_AUTH = 3001;
    private static final String SCOPE = "https://www.googleapis.com/auth/drive.file";
    private static final String FILE_NAME = "FortressFinance-backup.json";
    private static final String NEW_PREFIX = "FortressFinance-backup";
    // Older names, newest first.
    private static final String[] OLD_PREFIXES = { "Moneyfort-backup", "WealthTrack-backup" };
    // Each Fortress Finance account on the phone backs up to its own file, so a second account
    // can never overwrite the first one's backup. Only these exact shapes are accepted.
    private static final java.util.regex.Pattern FILE_RE = java.util.regex.Pattern.compile("^FortressFinance-backup(-[a-z0-9]{1,24})?\\.json$");
    private volatile String fileName = FILE_NAME;
    private static final String API = "https://www.googleapis.com/drive/v3/";
    private static final String UPLOAD = "https://www.googleapis.com/upload/drive/v3/";

    interface TokenCallback { void ok(String token); void fail(String error); }

    private final MainActivity activity;
    private final WebView webView;
    private final ExecutorService io = Executors.newSingleThreadExecutor();

    // Upload limits, enforced here so a bug or injected script in the page can't hammer the Drive API
    // (and the app's Google Cloud quota): uploads are at least 15 seconds apart, and at most 200 a day.
    // The page normally backs up a minute after changes, so real use never gets near either limit.
    static final long BACKUP_MIN_GAP_MS = 15_000;
    static final int BACKUPS_PER_DAY = 200;
    private long nextBackupAt = 0;   // only touched on the io thread
    private long backupDay = 0;
    private int backupsToday = 0;
    private TokenCallback pendingAuth;
    private volatile String restoreData;

    GoogleDriveBackup(MainActivity activity, WebView webView) {
        this.activity = activity;
        this.webView = webView;
    }

    // ---------------------------------------------------------------- public operations

    void signIn() {
        authorize(true, new TokenCallback() {
            public void ok(String token) {
                io.execute(() -> {
                    try {
                        JSONObject about = new JSONObject(request("GET", API + "about?fields=user(emailAddress)", token, null, null));
                        String email = about.optJSONObject("user") != null ? about.getJSONObject("user").optString("emailAddress", "") : "";
                        emit(new JSONObject().put("op", "signin").put("ok", true).put("email", email));
                    } catch (Exception e) { emitError("signin", e); }
                });
            }
            public void fail(String error) { emitError("signin", error); }
        });
    }

    void backup(String json) {
        if (json == null || json.length() > 40_000_000) { emitError("backup", "Backup is too large"); return; }
        authorize(false, new TokenCallback() {
            public void ok(String token) {
                io.execute(() -> {
                    try {
                        long wait = nextBackupAt - System.currentTimeMillis();
                        if (wait > 0) Thread.sleep(wait);
                        long now = System.currentTimeMillis();
                        if (now / 86_400_000L != backupDay) { backupDay = now / 86_400_000L; backupsToday = 0; }
                        if (backupsToday >= BACKUPS_PER_DAY) { emitError("backup", "Daily backup limit reached. Backups resume tomorrow."); return; }
                        backupsToday++;
                        nextBackupAt = now + BACKUP_MIN_GAP_MS;
                        String id = findBackupId(token);
                        boolean legacy = false;
                        if (id == null) { id = findLegacyId(token); legacy = id != null; }
                        byte[] body = json.getBytes(StandardCharsets.UTF_8);
                        if (id != null) {
                            request("PATCH", UPLOAD + "files/" + id + "?uploadType=media&fields=id", token, "application/json", body);
                            if (legacy) {
                                // Give the old WealthTrack-named file the new name. If this fails, the next backup tries again.
                                try {
                                    byte[] meta = new JSONObject().put("name", fileName).toString().getBytes(StandardCharsets.UTF_8);
                                    request("PATCH", API + "files/" + id + "?fields=id", token, "application/json; charset=UTF-8", meta);
                                } catch (Exception ignored) { }
                            }
                        } else {
                            String boundary = "fortress-finance" + System.nanoTime();
                            String meta = new JSONObject().put("name", fileName).put("mimeType", "application/json").toString();
                            ByteArrayOutputStream out = new ByteArrayOutputStream();
                            out.write(("--" + boundary + "\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n" + meta + "\r\n--" + boundary + "\r\nContent-Type: application/json\r\n\r\n").getBytes(StandardCharsets.UTF_8));
                            out.write(body);
                            out.write(("\r\n--" + boundary + "--").getBytes(StandardCharsets.UTF_8));
                            request("POST", UPLOAD + "files?uploadType=multipart&fields=id", token, "multipart/related; boundary=" + boundary, out.toByteArray());
                        }
                        emit(new JSONObject().put("op", "backup").put("ok", true).put("time", System.currentTimeMillis()));
                    } catch (Exception e) { emitError("backup", e); }
                });
            }
            public void fail(String error) { emitError("backup", error); }
        });
    }

    void restore() {
        authorize(true, new TokenCallback() {
            public void ok(String token) {
                io.execute(() -> {
                    try {
                        String id = findBackupId(token);
                        if (id == null) id = findLegacyId(token);
                        if (id == null) { emitError("restore", "No Fortress Finance backup was found in this Google Drive yet"); return; }
                        restoreData = request("GET", API + "files/" + id + "?alt=media", token, null, null);
                        emit(new JSONObject().put("op", "restore").put("ok", true));
                    } catch (Exception e) { emitError("restore", e); }
                });
            }
            public void fail(String error) { emitError("restore", error); }
        });
    }

    /** Which Drive file this account uses; anything that isn't a Fortress Finance backup name is refused. */
    boolean setFileName(String name) {
        if (name == null || !FILE_RE.matcher(name).matches()) return false;
        fileName = name;
        return true;
    }

    String takeRestoreData() { String d = restoreData; restoreData = null; return d; }

    // ---------------------------------------------------------------- Google authorization

    private void authorize(boolean interactive, TokenCallback cb) {
        AuthorizationRequest req = AuthorizationRequest.builder()
                .setRequestedScopes(Collections.singletonList(new Scope(SCOPE)))
                .build();
        activity.runOnUiThread(() -> Identity.getAuthorizationClient(activity).authorize(req)
                .addOnSuccessListener(res -> {
                    if (res.hasResolution()) {
                        if (!interactive) { cb.fail("signin-required"); return; }
                        try {
                            pendingAuth = cb;
                            activity.startIntentSenderForResult(res.getPendingIntent().getIntentSender(), REQ_AUTH, null, 0, 0, 0, null);
                        } catch (IntentSender.SendIntentException e) {
                            pendingAuth = null;
                            cb.fail("Couldn't open Google sign-in");
                        }
                    } else if (res.getAccessToken() != null) {
                        cb.ok(res.getAccessToken());
                    } else {
                        cb.fail("Google didn't return access");
                    }
                })
                .addOnFailureListener(e -> cb.fail(describe(e))));
    }

    /** Called from MainActivity.onActivityResult for REQ_AUTH. */
    void onAuthResult(int resultCode, Intent data) {
        TokenCallback cb = pendingAuth; pendingAuth = null;
        if (cb == null) return;
        if (resultCode != MainActivity.RESULT_OK || data == null) { cb.fail("cancelled"); return; }
        try {
            AuthorizationResult r = Identity.getAuthorizationClient(activity).getAuthorizationResultFromIntent(data);
            if (r.getAccessToken() != null) cb.ok(r.getAccessToken()); else cb.fail("Google didn't return access");
        } catch (ApiException e) {
            cb.fail(describe(e));
        }
    }

    // ---------------------------------------------------------------- Drive REST helpers

    private String findBackupId(String token) throws Exception {
        return findByName(token, fileName);
    }

    /** Finds this account's backup under one of the app's older names, or returns null. */
    private String findLegacyId(String token) throws Exception {
        String n = fileName;
        if (!n.startsWith(NEW_PREFIX)) return null;
        String rest = n.substring(NEW_PREFIX.length());
        for (String old : OLD_PREFIXES) {
            String id = findByName(token, old + rest);
            if (id != null) return id;
        }
        return null;
    }

    private String findByName(String token, String name) throws Exception {
        String q = URLEncoder.encode("name = '" + name + "' and trashed = false", "UTF-8");
        JSONObject res = new JSONObject(request("GET", API + "files?spaces=drive&orderBy=modifiedTime%20desc&fields=files(id)&q=" + q, token, null, null));
        JSONArray files = res.optJSONArray("files");
        return files != null && files.length() > 0 ? files.getJSONObject(0).getString("id") : null;
    }

    private static String request(String method, String url, String token, String contentType, byte[] body) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        try {
            c.setConnectTimeout(20000);
            c.setReadTimeout(60000);
            // HttpURLConnection has no PATCH; Google APIs accept the override header
            if ("PATCH".equals(method)) { c.setRequestMethod("POST"); c.setRequestProperty("X-HTTP-Method-Override", "PATCH"); }
            else c.setRequestMethod(method);
            c.setRequestProperty("Authorization", "Bearer " + token);
            if (body != null) {
                c.setDoOutput(true);
                c.setRequestProperty("Content-Type", contentType);
                c.setFixedLengthStreamingMode(body.length);
                try (OutputStream os = c.getOutputStream()) { os.write(body); }
            }
            int code = c.getResponseCode();
            String text = read(code >= 400 ? c.getErrorStream() : c.getInputStream());
            if (code >= 400) {
                String msg = "Google Drive error " + code;
                try { msg = new JSONObject(text).getJSONObject("error").optString("message", msg); } catch (Exception ignored) { }
                throw new Exception(msg);
            }
            return text;
        } finally {
            c.disconnect();
        }
    }

    private static String read(InputStream in) throws Exception {
        if (in == null) return "";
        try (InputStream s = in) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[16384]; int n;
            while ((n = s.read(buf)) > 0) out.write(buf, 0, n);
            return out.toString("UTF-8");
        }
    }

    // ---------------------------------------------------------------- results back to the page

    // Shown when the phone can't reach Google (no internet, no DNS, Private DNS / VPN / ad-blocker
    // blocking it, a dropped connection). The page treats {offline:true} as "waiting", not a failure,
    // and tries again when the phone is back online.
    static final String OFFLINE = "No internet connection. Backup will try again when you're back online.";

    private static String describe(Exception e) {
        if (isOffline(e)) return OFFLINE;
        if (e instanceof ApiException) {
            int code = ((ApiException) e).getStatusCode();
            if (code == 10) return "Google sign-in isn't set up for this app yet (developer error 10)";
            if (code == 16 || code == 12501) return "cancelled";
            return "Google sign-in failed (code " + code + ")";
        }
        return e.getMessage() != null ? e.getMessage() : e.toString();
    }

    /** True when the error means the network couldn't be reached (rather than Google refusing). */
    static boolean isOffline(Throwable e) {
        for (int depth = 0; e != null && depth < 8; depth++, e = e.getCause()) {
            if (e instanceof ApiException && ((ApiException) e).getStatusCode() == 7) return true; // NETWORK_ERROR
            if (e instanceof java.net.UnknownHostException // "Unable to resolve host": no internet / DNS
                    || e instanceof java.net.ConnectException
                    || e instanceof java.net.SocketTimeoutException
                    || e instanceof java.net.NoRouteToHostException
                    || e instanceof java.net.PortUnreachableException
                    || e instanceof java.io.InterruptedIOException
                    || e instanceof java.io.EOFException) return true;
            if (e instanceof java.security.cert.CertificateException) return false; // a real certificate problem
            if (e instanceof java.net.SocketException) return true; // "Network is unreachable", "Connection reset", "Software caused connection abort"
            if (e instanceof javax.net.ssl.SSLException) {
                // a handshake cut off by a dropped connection (common when Wi-Fi drops) vs a certificate problem
                String m = String.valueOf(e.getMessage()).toLowerCase(java.util.Locale.ROOT);
                if (m.contains("connection reset") || m.contains("connection closed") || m.contains("broken pipe")
                        || m.contains("timed out") || m.contains("i/o error") || m.contains("unexpected end")) return true;
            }
        }
        return false;
    }

    private void emitError(String op, Exception e) {
        if (isOffline(e)) emitOffline(op); else emitError(op, describe(e));
    }

    private void emitError(String op, String error) {
        if (OFFLINE.equals(error)) { emitOffline(op); return; }
        try { emit(new JSONObject().put("op", op).put("ok", false).put("error", error)); } catch (Exception ignored) { }
    }

    private void emitOffline(String op) {
        String msg = "backup".equals(op) ? OFFLINE : "No internet connection. Connect to the internet and try again.";
        try { emit(new JSONObject().put("op", op).put("ok", false).put("offline", true).put("error", msg)); } catch (Exception ignored) { }
    }

    private void emit(JSONObject detail) {
        String js = "window.dispatchEvent(new CustomEvent('googledrive',{detail:" + detail.toString() + "}));";
        webView.post(() -> webView.evaluateJavascript(js, null));
    }
}
