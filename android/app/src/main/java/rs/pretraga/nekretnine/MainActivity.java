package rs.pretraga.nekretnine;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.provider.MediaStore;
import android.provider.Settings;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.common.api.Scope;

import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Pretraga nekretnina — Android aplikacija.
 * Prikazuje aplikaciju sa sajta (uvek najnovija verzija, radi i bez interneta iz keša)
 * i daje joj most AtmosAndroid: preuzimanje stranica sa sajtova za oglase (bez ograničenja
 * pregledača), obaveštenja, proveru u pozadini (BgJob) i čuvanje rezervne kopije u Preuzimanja.
 */
public class MainActivity extends Activity {

    static final String HOME = "https://vasserviserbgd.github.io/pretraga-nekretnina/";
    static final String START = HOME + "index.html?app=android";
    static final int FILE_REQ = 7;
    static final int AUTH_REQ = 8;
    static final int NOTIF_REQ = 9;
    static final String DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file";
    /** aplikacija je na ekranu – provera u pozadini se tada preskače */
    static volatile boolean visible;

    WebView web;
    ValueCallback<Uri[]> fileCb;
    final ExecutorService pool = Executors.newFixedThreadPool(4);
    final Handler ui = new Handler(Looper.getMainLooper());
    volatile String pageUrl = "";
    String userAgent;
    boolean openedNotifSettings;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().setStatusBarColor(Color.parseColor("#0d0e17"));
        getWindow().setNavigationBarColor(Color.parseColor("#0d0e17"));

        web = new WebView(this);
        web.setLayoutParams(new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        web.setBackgroundColor(Color.parseColor("#0d0e17"));
        setContentView(web);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(false);
        s.setSupportMultipleWindows(false);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        web.setHorizontalScrollBarEnabled(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        s.setUserAgentString(s.getUserAgentString() + " PretragaNekretninaApp/" + appVersion());
        userAgent = WebSettings.getDefaultUserAgent(this);

        CookieManager cm = CookieManager.getInstance();
        cm.setAcceptCookie(true);
        cm.setAcceptThirdPartyCookies(web, true);

        web.addJavascriptInterface(new Bridge(), "AtmosAndroid");
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                return openOutside(r.getUrl().toString());
            }

            @Override
            public void onPageStarted(WebView v, String url, android.graphics.Bitmap icon) {
                pageUrl = url == null ? "" : url;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
                if (fileCb != null) fileCb.onReceiveValue(null);
                fileCb = cb;
                try {
                    startActivityForResult(p.createIntent(), FILE_REQ);
                } catch (ActivityNotFoundException e) {
                    fileCb = null;
                    return false;
                }
                return true;
            }
        });
        web.setDownloadListener((url, ua, cd, mime, len) -> openOutside(url));

        Notifier.channel(this);
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission("android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED
                && !prefs().getBoolean("notifAsked", false)) askNotif();

        if (state != null) web.restoreState(state);
        else web.loadUrl(START + ("oglasi".equals(getIntent().getStringExtra("tab")) ? "#oglasi" : ""));
    }

    SharedPreferences prefs() { return getSharedPreferences(Notifier.PREFS, MODE_PRIVATE); }

    void askNotif() {
        prefs().edit().putBoolean("notifAsked", true).apply();
        requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, NOTIF_REQ);
    }

    /** dozvola je odbijena ranije: Android više ne pita, pa otvaramo podešavanja obaveštenja za aplikaciju */
    void openNotifSettings() {
        Intent i;
        if (Build.VERSION.SDK_INT >= 26) {
            i = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName());
        } else {
            i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName()));
        }
        try { openedNotifSettings = true; startActivity(i); } catch (Exception e) { openedNotifSettings = false; }
    }

    void notifChanged() {
        ui.post(() -> { if (web != null) web.evaluateJavascript("window.__atmosNotifCb&&window.__atmosNotifCb()", null); });
    }

    @Override
    public void onRequestPermissionsResult(int req, String[] perms, int[] res) {
        super.onRequestPermissionsResult(req, perms, res);
        if (req == NOTIF_REQ) notifChanged();
    }

    @Override
    protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        if (i != null && "oglasi".equals(i.getStringExtra("tab")) && web != null)
            web.evaluateJavascript("location.hash='#oglasi'", null);
    }

    @Override
    protected void onResume() {
        super.onResume();
        visible = true;
        if (openedNotifSettings) { openedNotifSettings = false; notifChanged(); }
    }

    /** linkovi van aplikacije (oglasi, Viber, WhatsApp, e-pošta) otvaraju se u drugim aplikacijama */
    boolean openOutside(String url) {
        if (url == null) return true;
        if (url.startsWith(HOME)) return false;
        try {
            Intent i;
            if (url.startsWith("intent:")) i = Intent.parseUri(url, Intent.URI_INTENT_SCHEME);
            else i = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(i);
        } catch (Exception e) {
            Toast.makeText(this, "Nema aplikacije koja otvara ovaj link", Toast.LENGTH_SHORT).show();
        }
        return true;
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    public void onBackPressed() {
        if (web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        super.onActivityResult(req, res, data);
        if (req == AUTH_REQ) {
            try {
                driveReply(Identity.getAuthorizationClient(this).getAuthorizationResultFromIntent(data), null);
            } catch (ApiException e) {
                driveReply(null, res == RESULT_CANCELED ? "Prijava je otkazana" : "Prijava nije uspela");
            } catch (Exception e) {
                driveReply(null, "Prijava nije uspela");
            }
            return;
        }
        if (req == FILE_REQ && fileCb != null) {
            fileCb.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(res, data));
            fileCb = null;
        }
    }

    @Override
    protected void onPause() {
        super.onPause();
        visible = false;
        CookieManager.getInstance().flush();
    }

    @Override
    protected void onDestroy() {
        pool.shutdownNow();
        super.onDestroy();
    }

    String appVersion() { return versionOf(this); }

    static String versionOf(Context c) {
        try {
            return c.getPackageManager().getPackageInfo(c.getPackageName(), 0).versionName;
        } catch (Exception e) {
            return "1.0.0";
        }
    }

    boolean fromApp() {
        return pageUrl.startsWith(HOME);
    }

    void reply(String id, JSONObject o) {
        final String js = "window.__atmosCb&&window.__atmosCb(" + JSONObject.quote(id) + "," + o.toString() + ")";
        ui.post(() -> { if (web != null) web.evaluateJavascript(js, null); });
    }


    /** Google Drive: dozvola samo za fajl aplikacije (drive.file), preko sistemskog prozora za izbor naloga */
    void driveAuth(final boolean interactive) {
        AuthorizationRequest req = AuthorizationRequest.builder()
                .setRequestedScopes(Arrays.asList(new Scope(DRIVE_SCOPE)))
                .build();
        Identity.getAuthorizationClient(this).authorize(req)
                .addOnSuccessListener(r -> {
                    if (r.hasResolution()) {
                        if (!interactive || r.getPendingIntent() == null) {
                            driveReply(null, "Potrebna je potvrda – dodirni „Sinhronizuj“");
                            return;
                        }
                        try {
                            startIntentSenderForResult(r.getPendingIntent().getIntentSender(), AUTH_REQ, null, 0, 0, 0);
                        } catch (Exception e) {
                            driveReply(null, "Prijava nije uspela");
                        }
                    } else driveReply(r, null);
                })
                .addOnFailureListener(e -> driveReply(null, "Prijava nije uspela (" + e.getMessage() + ")"));
    }

    void driveReply(AuthorizationResult r, String error) {
        JSONObject o = new JSONObject();
        try {
            if (r != null && r.getAccessToken() != null) o.put("token", r.getAccessToken());
            else o.put("error", error == null ? "Dozvola nije data" : error);
        } catch (Exception ignored) { }
        final String js = "window.__atmosDriveCb&&window.__atmosDriveCb(" + o.toString() + ")";
        ui.post(() -> { if (web != null) web.evaluateJavascript(js, null); });
    }

    class Bridge {
        @JavascriptInterface
        public void driveAuth(final boolean interactive) {
            if (!fromApp()) return;
            ui.post(() -> MainActivity.this.driveAuth(interactive));
        }

        @JavascriptInterface
        public String version() {
            return appVersion();
        }

        /** Provera i instalacija nove verzije Android aplikacije (samo njen APK). */
        @JavascriptInterface
        public void apkUpdate() {
            if (!fromApp()) return;
            ui.post(() -> Updater.check(MainActivity.this));
        }

        @JavascriptInterface
        public void fetch(final String id, final String url, final boolean binary) {
            if (!fromApp()) return;
            if (url == null || !(url.startsWith("https://") || url.startsWith("http://"))) {
                reply(id, Net.err("neispravna adresa"));
                return;
            }
            pool.execute(() -> {
                try {
                    JSONObject o = Net.httpGet(url, binary, userAgent);
                    if (!binary && Net.isChallenge(o)) { Net.renderHidden(MainActivity.this, ui, url, r -> reply(id, r)); return; }
                    reply(id, o);
                } catch (Exception e) {
                    reply(id, Net.err("sajt nije dostupan (" + e.getClass().getSimpleName() + ")"));
                }
            });
        }

        @JavascriptInterface
        public void notify(String title, String body) {
            if (fromApp()) Notifier.show(MainActivity.this, title, body);
        }

        @JavascriptInterface
        public String notifState() {
            return Notifier.state(MainActivity.this);
        }

        /** prvi put sistemsko pitanje, posle (ako je odbijeno) podešavanja obaveštenja */
        @JavascriptInterface
        public void requestNotif() {
            if (!fromApp()) return;
            ui.post(() -> {
                String st = Notifier.state(MainActivity.this);
                if ("granted".equals(st)) { notifChanged(); return; }
                if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission("android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED
                        && (!prefs().getBoolean("notifAsked", false) || shouldShowRequestPermissionRationale("android.permission.POST_NOTIFICATIONS"))) askNotif();
                else openNotifSettings();
            });
        }

        @JavascriptInterface
        public boolean isBackground() { return false; }

        /** provera u pozadini (i kad je aplikacija zatvorena), na svakih „minutes“ minuta */
        @JavascriptInterface
        public void setBackground(boolean on, int minutes) {
            if (!fromApp()) return;
            prefs().edit().putBoolean("bg", on).putInt("bgMin", minutes).apply();
            BgJob.schedule(MainActivity.this, on, minutes);
        }

        @JavascriptInterface
        public void bgDone() { }

        /** rezervna kopija → Preuzimanja (Download) */
        @JavascriptInterface
        public boolean saveFile(String name, String text) {
            if (!fromApp()) return false;
            String safe = name == null ? "pretraga-nekretnina.json" : name.replaceAll("[^\\w.\\-]", "_");
            byte[] data = (text == null ? "" : text).getBytes(StandardCharsets.UTF_8);
            try {
                if (Build.VERSION.SDK_INT >= 29) {
                    ContentResolver cr = getContentResolver();
                    ContentValues v = new ContentValues();
                    v.put(MediaStore.MediaColumns.DISPLAY_NAME, safe);
                    v.put(MediaStore.MediaColumns.MIME_TYPE, "application/json");
                    v.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                    Uri u = cr.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
                    if (u == null) return false;
                    try (OutputStream os = cr.openOutputStream(u)) {
                        if (os == null) return false;
                        os.write(data);
                    }
                } else {
                    File dir = getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                    if (dir == null) return false;
                    try (FileOutputStream os = new FileOutputStream(new File(dir, safe))) {
                        os.write(data);
                    }
                }
                return true;
            } catch (Exception e) {
                return false;
            }
        }
    }
}
