package com.wealthtrack.app;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.webkit.WebView;

import androidx.core.content.FileProvider;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.security.MessageDigest;
import java.text.SimpleDateFormat;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.TimeZone;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Settings → About → "Check for updates", and the "new version is available" bar
 * (only in the Drive/sideload APK; the Google Play build
 * has no updater, because Play updates the app itself and Play doesn't allow
 * REQUEST_INSTALL_PACKAGES for an app like this one).
 *
 * The newest build is the APK that CI uploads to the user's own Google Drive
 * (.github/workflows/upload_to_drive.py). CI tags that file with appProperties
 * appId (the package name) / versionCode / versionName / buildMode, so the app finds it
 * whatever it is named and can tell whether it is newer than what's installed. The app reaches it with the same Google sign-in and drive.file
 * permission it uses for backups (same Google Cloud project as the uploader), so nothing
 * is ever made public.
 *
 * Install: the APK is downloaded to the app's cache, checked (same package, newer
 * version, same signing key), then handed to Android's package installer, which asks
 * the user to confirm. Data is kept, as with any update.
 *
 * Results go to the page as a window event "appupdate" with detail
 * {op: 'check'|'progress'|'install', ok, ...}.
 */
final class AppUpdater {
    // CI tags the APK in Drive with appProperties appId = the package name, which never changes, so the
    // updater doesn't care what the file is called (the app may be renamed again). Files uploaded before
    // that tag existed are matched by their old names.
    private static final String[] LEGACY_NAMES = {"Moneyfort.apk", "FortressFinance.apk"};
    private static final long MAX_APK_BYTES = 200L * 1024 * 1024;
    private static final long CHECK_MIN_GAP_MS = 5_000;
    private static final long QUIET_MIN_GAP_MS = 60_000;

    private final MainActivity activity;
    private final WebView webView;
    private final GoogleDriveBackup drive;
    private final ExecutorService io = Executors.newSingleThreadExecutor();

    // Set by the last successful check; install() only ever downloads this file, never an id from the page.
    private volatile String foundId;
    private volatile long foundCode = -1;
    private volatile boolean busy;
    private volatile boolean waitingForPermission;
    private long lastCheckAt;
    private long lastQuietAt;

    AppUpdater(MainActivity activity, WebView webView, GoogleDriveBackup drive) {
        this.activity = activity;
        this.webView = webView;
        this.drive = drive;
    }

    // ---------------------------------------------------------------- check

    void check() {
        long now = System.currentTimeMillis();
        if (busy || now - lastCheckAt < CHECK_MIN_GAP_MS) return;
        lastCheckAt = now;
        busy = true;
        drive.authorize(true, new GoogleDriveBackup.TokenCallback() {
            public void ok(String token) {
                io.execute(() -> {
                    try {
                        clearCache();
                        lookUp(token, false);
                    } catch (Exception e) {
                        emitError("check", e);
                    } finally {
                        busy = false;
                    }
                });
            }
            public void fail(String error) { busy = false; emitError("check", error); }
        });
    }

    /**
     * The check the app makes by itself, for the "new version is available" bar. It uses Drive access the user
     * already gave (no sign-in screen) and stays silent on any problem. It doesn't set busy, so it can't swallow
     * a tap on Check or Upgrade, and leaves the cache alone, because Android's installer may be reading from it.
     */
    void checkQuiet() {
        long now = System.currentTimeMillis();
        if (busy || now - lastQuietAt < QUIET_MIN_GAP_MS) return;
        lastQuietAt = now;
        drive.authorize(false, new GoogleDriveBackup.TokenCallback() {
            public void ok(String token) {
                io.execute(() -> {
                    try { lookUp(token, true); } catch (Exception ignored) { /* offline or Drive trouble: next time */ }
                });
            }
            public void fail(String error) { /* not signed in: Settings > About still has the button */ }
        });
    }

    /** Finds the newest build in Drive, remembers it for install() and tells the page. Runs on io. */
    private void lookUp(String token, boolean quiet) throws Exception {
        StringBuilder match = new StringBuilder("appProperties has { key='appId' and value='" + activity.getPackageName() + "' }");
        for (String n : LEGACY_NAMES) match.append(" or name = '").append(n).append("'");
        String q = URLEncoder.encode("(" + match + ") and trashed = false", "UTF-8");
        JSONObject res = new JSONObject(GoogleDriveBackup.request("GET", GoogleDriveBackup.API
                + "files?spaces=drive&orderBy=modifiedTime%20desc&pageSize=10&fields=files(id,size,modifiedTime,appProperties)&q=" + q,
                token, null, null));
        JSONArray files = res.optJSONArray("files");
        JSONObject file = null;
        for (int i = 0; files != null && i < files.length(); i++) {
            JSONObject f = files.getJSONObject(i);
            JSONObject p = f.optJSONObject("appProperties");
            if (p != null && "debug".equals(p.optString("buildMode"))) continue; // debug builds can't install over the release app
            file = f;
            break;
        }
        if (file == null) {
            foundId = null;
            emit(new JSONObject().put("op", "check").put("ok", false).put("notFound", true).put("quiet", quiet)
                    .put("error", "Couldn't find the app's install file in your Google Drive from inside the app."));
            return;
        }
        PackageInfo me = installed();
        long myCode = versionCode(me);
        JSONObject props = file.optJSONObject("appProperties");
        long code = -1;
        String name = "";
        if (props != null) {
            try { code = Long.parseLong(props.optString("versionCode", "-1")); } catch (NumberFormatException ignored) { }
            name = props.optString("versionName", "");
        }
        boolean known = code > 0;
        if (quiet && !known) return; // only a guess by date is possible: never announce that unasked
        boolean available;
        if (known) {
            available = code > myCode;
        } else {
            // Uploaded before CI tagged versions: newer if Drive got it well after this copy was installed.
            long modified = parseTime(file.optString("modifiedTime"));
            available = modified > me.lastUpdateTime + 10 * 60_000L;
        }
        foundId = available ? file.getString("id") : null;
        foundCode = code;
        JSONObject out = new JSONObject().put("op", "check").put("ok", true)
                .put("available", available).put("known", known).put("quiet", quiet)
                .put("version", name).put("current", me.versionName);
        long size = file.optLong("size", 0);
        if (size > 0) out.put("sizeMb", Math.round(size / 104857.6) / 10.0);
        emit(out);
    }

    // ---------------------------------------------------------------- install

    void install() {
        if (busy) return;
        String id = foundId;
        if (id == null) { emitError("install", "Check for updates first"); return; }
        if (!canInstall()) {
            // Android asks once per app: "Allow from this source". We carry on when the user comes back.
            waitingForPermission = true;
            emitJson("install", false, "needsPermission");
            activity.runOnUiThread(() -> {
                try {
                    activity.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                            Uri.parse("package:" + activity.getPackageName())));
                } catch (ActivityNotFoundException e) {
                    waitingForPermission = false;
                    emitError("install", "Couldn't open the setting that lets Fortress Finance install updates");
                }
            });
            return;
        }
        busy = true;
        drive.authorize(true, new GoogleDriveBackup.TokenCallback() {
            public void ok(String token) {
                io.execute(() -> {
                    try {
                        File apk = download(id, token);
                        String problem = verify(apk);
                        if (problem != null) {
                            //noinspection ResultOfMethodCallIgnored
                            apk.delete();
                            emitError("install", problem);
                            return;
                        }
                        Uri uri = FileProvider.getUriForFile(activity, activity.getPackageName() + ".fileprovider", apk);
                        Intent i = new Intent(Intent.ACTION_VIEW)
                                .setDataAndType(uri, "application/vnd.android.package-archive")
                                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                        activity.runOnUiThread(() -> {
                            try {
                                activity.startActivity(i);
                                emitJson("install", true, null);
                            } catch (ActivityNotFoundException e) {
                                emitError("install", "Android's installer didn't open");
                            }
                        });
                    } catch (Exception e) {
                        emitError("install", e);
                    } finally {
                        busy = false;
                    }
                });
            }
            public void fail(String error) { busy = false; emitError("install", error); }
        });
    }

    /** MainActivity.onResume: the user may have just allowed installs from Fortress Finance. */
    void onResume() {
        if (waitingForPermission && canInstall()) {
            waitingForPermission = false;
            install();
        }
    }

    private boolean canInstall() {
        return Build.VERSION.SDK_INT < 26 || activity.getPackageManager().canRequestPackageInstalls();
    }

    // ---------------------------------------------------------------- download + checks

    private File updatesDir() {
        File dir = new File(activity.getCacheDir(), "updates");
        //noinspection ResultOfMethodCallIgnored
        dir.mkdirs();
        return dir;
    }

    private void clearCache() {
        File[] old = updatesDir().listFiles();
        if (old != null) for (File f : old) //noinspection ResultOfMethodCallIgnored
            f.delete();
    }

    private File download(String id, String token) throws Exception {
        File out = new File(updatesDir(), "FortressFinance-update.apk");
        HttpURLConnection c = (HttpURLConnection) new URL(GoogleDriveBackup.API + "files/" + URLEncoder.encode(id, "UTF-8") + "?alt=media").openConnection();
        try {
            c.setConnectTimeout(20000);
            c.setReadTimeout(60000);
            c.setRequestProperty("Authorization", "Bearer " + token);
            int code = c.getResponseCode();
            if (code >= 400) throw new Exception("Google Drive error " + code + " while downloading the update");
            long total = c.getContentLengthLong();
            if (total > MAX_APK_BYTES) throw new Exception("The update file is too large");
            long done = 0;
            int lastPct = -1;
            try (InputStream in = c.getInputStream(); OutputStream os = new FileOutputStream(out)) {
                byte[] buf = new byte[65536];
                int n;
                while ((n = in.read(buf)) > 0) {
                    done += n;
                    if (done > MAX_APK_BYTES) throw new Exception("The update file is too large");
                    os.write(buf, 0, n);
                    if (total > 0) {
                        int pct = (int) (done * 100 / total);
                        if (pct / 10 != lastPct / 10) { lastPct = pct; emit(new JSONObject().put("op", "progress").put("pct", pct)); }
                    }
                }
            }
            return out;
        } catch (Exception e) {
            //noinspection ResultOfMethodCallIgnored
            out.delete();
            throw e;
        } finally {
            c.disconnect();
        }
    }

    /** Null when the downloaded APK is a newer Fortress Finance signed with the same key; otherwise why not. */
    @SuppressWarnings("deprecation")
    private String verify(File apk) throws Exception {
        PackageManager pm = activity.getPackageManager();
        int flags = Build.VERSION.SDK_INT >= 28 ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
        PackageInfo theirs = pm.getPackageArchiveInfo(apk.getAbsolutePath(), flags);
        if (theirs == null) return "The downloaded file isn't a working app. Try again in a minute.";
        if (!activity.getPackageName().equals(theirs.packageName)) return "The file in Drive isn't Fortress Finance, so it wasn't installed.";
        PackageInfo mine = Build.VERSION.SDK_INT >= 28
                ? pm.getPackageInfo(activity.getPackageName(), PackageManager.GET_SIGNING_CERTIFICATES)
                : pm.getPackageInfo(activity.getPackageName(), PackageManager.GET_SIGNATURES);
        if (versionCode(theirs) <= versionCode(mine)) return "You already have this version (" + mine.versionName + ").";
        Set<String> a = certs(mine), b = certs(theirs);
        // Android refuses an update signed with another key ("App not installed"); say so plainly instead.
        if (!a.isEmpty() && !b.isEmpty() && !a.equals(b)) return "That build was signed with a different key, so Android can't install it over this app.";
        return null;
    }

    @SuppressWarnings("deprecation")
    private static Set<String> certs(PackageInfo pi) throws Exception {
        Signature[] sigs = null;
        if (Build.VERSION.SDK_INT >= 28) {
            if (pi.signingInfo != null) sigs = pi.signingInfo.getApkContentsSigners();
        } else {
            sigs = pi.signatures;
        }
        Set<String> out = new HashSet<>();
        if (sigs == null) return out;
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        for (Signature s : sigs) {
            StringBuilder hex = new StringBuilder();
            for (byte x : md.digest(s.toByteArray())) hex.append(String.format(Locale.ROOT, "%02x", x));
            out.add(hex.toString());
        }
        return out;
    }

    private PackageInfo installed() throws Exception {
        return activity.getPackageManager().getPackageInfo(activity.getPackageName(), 0);
    }

    @SuppressWarnings("deprecation")
    private static long versionCode(PackageInfo pi) {
        return Build.VERSION.SDK_INT >= 28 ? pi.getLongVersionCode() : pi.versionCode;
    }

    private static long parseTime(String rfc3339) {
        if (rfc3339 == null || rfc3339.isEmpty()) return 0;
        try {
            SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss", Locale.ROOT);
            f.setTimeZone(TimeZone.getTimeZone("UTC"));
            java.util.Date d = f.parse(rfc3339.length() >= 19 ? rfc3339.substring(0, 19) : rfc3339);
            return d == null ? 0 : d.getTime();
        } catch (Exception e) {
            return 0;
        }
    }

    // ---------------------------------------------------------------- results back to the page

    private void emitJson(String op, boolean ok, String flag) {
        try {
            JSONObject d = new JSONObject().put("op", op).put("ok", ok);
            if (flag != null) d.put(flag, true);
            emit(d);
        } catch (Exception ignored) { }
    }

    private void emitError(String op, Exception e) {
        if (GoogleDriveBackup.isOffline(e)) emitError(op, "No internet connection. Connect to the internet and try again.");
        else emitError(op, GoogleDriveBackup.describe(e));
    }

    private void emitError(String op, String error) {
        if (GoogleDriveBackup.OFFLINE.equals(error)) error = "No internet connection. Connect to the internet and try again.";
        try { emit(new JSONObject().put("op", op).put("ok", false).put("error", error)); } catch (Exception ignored) { }
    }

    private void emit(JSONObject detail) {
        String js = "window.dispatchEvent(new CustomEvent('appupdate',{detail:" + detail.toString() + "}));";
        webView.post(() -> webView.evaluateJavascript(js, null));
    }
}
