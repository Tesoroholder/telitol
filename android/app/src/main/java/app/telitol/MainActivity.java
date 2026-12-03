package app.telitol;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.pm.PackageInfo;
import android.os.Handler;
import android.os.Looper;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import org.json.JSONObject;
import android.content.Intent;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import java.util.LinkedHashSet;
import java.util.Set;
import android.view.View;
import android.view.Window;
import android.webkit.CookieManager;
import android.webkit.MimeTypeMap;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

public class MainActivity extends Activity {
    public static final String LIVE_URL = "https://telitol-67uk.vercel.app/";
    private static final java.util.Set<String> IN_APP_HOSTS = new java.util.HashSet<>(java.util.Arrays.asList(
            "telitol-67uk.vercel.app",
            "telitol.vercel.app",
            "accounts.google.com",
            "x.com",
            "api.x.com",
            "twitter.com",
            "api.twitter.com"));
    private static final int PICK_FILE = 1001;
    /** Published with the website: the newest app version and where to get it. */
    private static final String VERSION_URL = LIVE_URL + "android-version.json";
    /** Only TeliTol's own release downloads are offered as updates. */
    private static final String APK_PREFIX =
            "https://github.com/Tesoroholder/telitol/releases/";
    /** After this long in the background, reopening reloads the latest site. */
    private static final long RELOAD_AFTER_MS = 30L * 60 * 1000;
    private long pausedAt = 0;
    private long lastUpdateCheck = 0;
    private boolean updateDialogShowing = false;
    private WebView web;
    private boolean isError = false;
    /** Waiting <input type="file"> from the page; answered in onActivityResult. */
    private ValueCallback<Uri[]> pendingFiles;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Window window = getWindow();
        window.setStatusBarColor(0xFFFFFFFF);
        window.setNavigationBarColor(0xFFFFFFFF);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            window.getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR);
        }

        web = new WebView(this);
        setContentView(web);

        CookieManager cookieManager = CookieManager.getInstance();
        cookieManager.setAcceptCookie(true);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            cookieManager.setAcceptThirdPartyCookies(web, true);
        }

        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(true);
        settings.setUserAgentString(settings.getUserAgentString() + " TeliTolApp/" + versionName());

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return handleUrl(request.getUrl());
            }

            @SuppressWarnings("deprecation")
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return handleUrl(Uri.parse(url));
            }

            private boolean handleUrl(Uri uri) {
                if (uri == null) return false;
                String scheme = uri.getScheme();
                if ("tel".equalsIgnoreCase(scheme)) {
                    Intent intent = new Intent(Intent.ACTION_DIAL, uri);
                    startActivity(intent);
                    return true;
                }
                if ("mailto".equalsIgnoreCase(scheme)) {
                    Intent intent = new Intent(Intent.ACTION_SENDTO, uri);
                    startActivity(intent);
                    return true;
                }
                // Only TeliTol itself and its sign-in providers stay inside the
                // app; every other site opens in the browser. Exact hosts, so
                // look-alikes (other *.vercel.app apps, "dropbox.com") don't.
                String host = uri.getHost();
                if (host != null && IN_APP_HOSTS.contains(host.toLowerCase())) {
                    return false;
                }
                Intent intent = new Intent(Intent.ACTION_VIEW, uri);
                startActivity(intent);
                return true;
            }

            @Override
            public void onPageStarted(WebView view, String url, Bitmap favicon) {
                isError = false;
                super.onPageStarted(view, url, favicon);
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) {
                    isError = true;
                    showOfflinePage();
                }
            }

            @SuppressWarnings("deprecation")
            @Override
            public void onReceivedError(WebView view, int errorCode, String description, String failingUrl) {
                isError = true;
                showOfflinePage();
            }
        });

        // Without this, "Add photo" buttons (<input type="file">) do nothing in a WebView.
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                             FileChooserParams params) {
                if (pendingFiles != null) {
                    pendingFiles.onReceiveValue(null);
                }
                pendingFiles = callback;
                Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
                // The page's accept list mixes ".pdf" and "application/pdf";
                // the picker wants MIME types only.
                Set<String> mimes = new LinkedHashSet<>();
                String[] accepts = params.getAcceptTypes();
                if (accepts != null) {
                    for (String entry : accepts) {
                        for (String raw : entry.split(",")) {
                            String type = raw.trim().toLowerCase();
                            if (type.startsWith(".")) {
                                type = MimeTypeMap.getSingleton()
                                        .getMimeTypeFromExtension(type.substring(1));
                            }
                            if (type != null && type.contains("/")) mimes.add(type);
                        }
                    }
                }
                boolean photosOnly = !mimes.isEmpty();
                for (String type : mimes) {
                    if (!type.startsWith("image/")) photosOnly = false;
                }
                if (mimes.size() == 1) {
                    intent.setType(mimes.iterator().next());
                } else {
                    intent.setType(mimes.isEmpty() ? "*/*" : (photosOnly ? "image/*" : "*/*"));
                    if (mimes.size() > 1) {
                        intent.putExtra(Intent.EXTRA_MIME_TYPES, mimes.toArray(new String[0]));
                    }
                }
                intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE,
                        params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
                if (!photosOnly) {
                    // Documents, audio and video: open Android's own file browser
                    // (Downloads, Documents, Music, Movies, internal storage, Drive)
                    // instead of a list of apps where Gallery only shows pictures.
                    intent.setAction(Intent.ACTION_OPEN_DOCUMENT);
                }
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                try {
                    if (photosOnly) {
                        startActivityForResult(
                                Intent.createChooser(intent, "Choose a photo"), PICK_FILE);
                    } else {
                        startActivityForResult(intent, PICK_FILE);
                    }
                } catch (Exception e) {
                    // No file browser on this phone: fall back to any app that can share files.
                    try {
                        intent.setAction(Intent.ACTION_GET_CONTENT);
                        startActivityForResult(
                                Intent.createChooser(intent, "Choose a file"), PICK_FILE);
                    } catch (Exception again) {
                        pendingFiles = null;
                        callback.onReceiveValue(null);
                        return false;
                    }
                }
                return true;
            }
        });

        web.loadUrl(LIVE_URL);
        checkForUpdate();
    }

    @Override
    protected void onPause() {
        super.onPause();
        pausedAt = System.currentTimeMillis();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (pausedAt > 0 && System.currentTimeMillis() - pausedAt > RELOAD_AFTER_MS) {
            // Back after a long while: show the latest version of the site.
            web.reload();
        }
        checkForUpdate();
    }

    private long versionCode() {
        try {
            PackageInfo info = getPackageManager().getPackageInfo(getPackageName(), 0);
            return Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                    ? info.getLongVersionCode() : info.versionCode;
        } catch (Exception e) {
            return Long.MAX_VALUE;
        }
    }

    private String versionName() {
        try {
            return getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
        } catch (Exception e) {
            return "?";
        }
    }

    /** Google Play updates apps itself, and its rules forbid other update routes. */
    private boolean installedFromPlay() {
        try {
            String installer = Build.VERSION.SDK_INT >= Build.VERSION_CODES.R
                    ? getPackageManager().getInstallSourceInfo(getPackageName()).getInstallingPackageName()
                    : getPackageManager().getInstallerPackageName(getPackageName());
            return "com.android.vending".equals(installer);
        } catch (Exception e) {
            return false;
        }
    }

    /**
     * Ask the website which app version is newest (at most every 6 hours, and
     * on every launch). If this one is older, offer the update.
     */
    private void checkForUpdate() {
        long now = System.currentTimeMillis();
        if (updateDialogShowing || now - lastUpdateCheck < 6L * 60 * 60 * 1000) return;
        if (installedFromPlay()) return;
        lastUpdateCheck = now;
        final long current = versionCode();
        final Handler main = new Handler(Looper.getMainLooper());
        new Thread(() -> {
            try {
                HttpURLConnection conn = (HttpURLConnection) new URL(VERSION_URL + "?t=" + now).openConnection();
                conn.setConnectTimeout(8000);
                conn.setReadTimeout(8000);
                conn.setUseCaches(false);
                if (conn.getResponseCode() != 200) return;
                ByteArrayOutputStream body = new ByteArrayOutputStream();
                try (InputStream in = conn.getInputStream()) {
                    byte[] buf = new byte[4096];
                    int n;
                    while ((n = in.read(buf)) > 0 && body.size() < 64 * 1024) body.write(buf, 0, n);
                }
                JSONObject latest = new JSONObject(body.toString("UTF-8"));
                long code = latest.optLong("versionCode", 0);
                String name = latest.optString("versionName", "");
                String apk = latest.optString("apk", "");
                String notes = latest.optString("notes", "");
                if (code <= current || !apk.startsWith(APK_PREFIX)) return;
                main.post(() -> showUpdateDialog(name, notes, apk));
            } catch (Exception ignored) {
                // Offline or the check failed: try again next time.
            }
        }).start();
    }

    private void showUpdateDialog(String name, String notes, String apk) {
        if (isFinishing() || updateDialogShowing) return;
        updateDialogShowing = true;
        String message = "TeliTol " + name + " is ready. You're on " + versionName() + ".";
        if (!notes.isEmpty()) message += "\n\nWhat's new: " + notes;
        message += "\n\nTap Update, then open the download and tap Update or Install.";
        new AlertDialog.Builder(this)
                .setTitle("Update available")
                .setMessage(message)
                .setPositiveButton("Update", (dialog, which) -> {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(apk)));
                    } catch (Exception ignored) {
                        // No browser: nothing more we can do here.
                    }
                })
                .setNegativeButton("Later", null)
                .setOnDismissListener(dialog -> updateDialogShowing = false)
                .show();
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode != PICK_FILE) {
            super.onActivityResult(requestCode, resultCode, data);
            return;
        }
        if (pendingFiles == null) return;
        Uri[] result = null;
        if (resultCode == RESULT_OK && data != null) {
            if (data.getClipData() != null) {
                int count = data.getClipData().getItemCount();
                result = new Uri[count];
                for (int i = 0; i < count; i++) {
                    result[i] = data.getClipData().getItemAt(i).getUri();
                }
            } else if (data.getData() != null) {
                result = new Uri[] { data.getData() };
            }
        }
        pendingFiles.onReceiveValue(result);
        pendingFiles = null;
    }

    private void showOfflinePage() {
        String offlineHtml = "<!DOCTYPE html><html><head><meta charset='utf-8'>"
                + "<meta name='viewport' content='width=device-width, initial-scale=1'>"
                + "<style>body{font-family:sans-serif;text-align:center;padding:3rem 1.5rem;background:#f4f7f5;color:#0b2340;}"
                + "h2{font-size:1.5rem;margin-bottom:0.5rem;}p{color:#5c6d7e;margin-bottom:1.5rem;}"
                + "button{background:#0e9f6e;color:#fff;border:none;border-radius:999px;padding:0.75rem 2rem;font-size:1rem;font-weight:600;cursor:pointer;}"
                + "</style></head><body>"
                + "<h2>You're offline</h2>"
                + "<p>TeliTol couldn't connect to the live community. Check your internet connection and try again.</p>"
                + "<button onclick='location.href=\"" + LIVE_URL + "\"'>Retry</button>"
                + "</body></html>";
        web.loadDataWithBaseURL(LIVE_URL, offlineHtml, "text/html", "UTF-8", null);
    }

    @Override
    public void onBackPressed() {
        if (web != null && web.canGoBack()) {
            web.goBack();
        } else {
            super.onBackPressed();
        }
    }
}
