package rs.pretraga.nekretnine;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONObject;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Provera oglasa u pozadini, i kad je aplikacija zatvorena.
 * Android povremeno (po izabranom razmaku, najmanje 15 minuta) pokrene ovaj posao: aplikacija se otvori
 * nevidljivo, uradi jednu proveru istim motorom kao kad je otvorena, pošalje obaveštenja i zatvori se.
 */
public class BgJob extends JobService {
    static final int JOB_ID = 4711;
    static final long MAX_RUN = 9 * 60 * 1000L;

    final Handler ui = new Handler(Looper.getMainLooper());
    ExecutorService pool;
    WebView web;
    JobParameters params;
    volatile String pageUrl = "";
    String userAgent;
    boolean finished;

    /** uključi/isključi i podesi razmak; ne dira posao ako je već tako podešen */
    static void schedule(Context c, boolean on, int minutes) {
        JobScheduler js = (JobScheduler) c.getSystemService(Context.JOB_SCHEDULER_SERVICE);
        if (js == null) return;
        if (!on) { js.cancel(JOB_ID); return; }
        long every = Math.max(15, minutes) * 60000L;
        JobInfo cur = js.getPendingJob(JOB_ID);
        if (cur != null && cur.getIntervalMillis() == every) return;
        JobInfo.Builder b = new JobInfo.Builder(JOB_ID, new ComponentName(c, BgJob.class))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setPersisted(true)
                .setPeriodic(every);
        try { js.schedule(b.build()); } catch (Exception ignored) { }
    }

    @Override
    public boolean onStartJob(JobParameters p) {
        if (MainActivity.visible) return false;   // aplikacija je otvorena i sama proverava
        params = p;
        pool = Executors.newFixedThreadPool(3);
        try {
            userAgent = WebSettings.getDefaultUserAgent(this);
            web = new WebView(this);
            WebSettings s = web.getSettings();
            s.setJavaScriptEnabled(true);
            s.setDomStorageEnabled(true);
            s.setDatabaseEnabled(true);
            s.setAllowFileAccess(false);
            s.setBlockNetworkImage(true);
            s.setUserAgentString(s.getUserAgentString() + " PretragaNekretninaApp/" + MainActivity.versionOf(this));
            CookieManager.getInstance().setAcceptCookie(true);
            web.addJavascriptInterface(new Bridge(), "AtmosAndroid");
            web.setWebViewClient(new WebViewClient() {
                @Override
                public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                    return !r.getUrl().toString().startsWith(MainActivity.HOME);
                }

                @Override
                public void onPageStarted(WebView v, String url, android.graphics.Bitmap icon) {
                    pageUrl = url == null ? "" : url;
                }
            });
            web.loadUrl(MainActivity.START + "&bg=1");
        } catch (Exception e) {
            finish();
            return false;
        }
        ui.postDelayed(() -> {
            if (finished || web == null) return;
            web.evaluateJavascript("window.__atmosBgStop&&window.__atmosBgStop()", null);
            ui.postDelayed(this::finish, 2000);
        }, MAX_RUN);
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters p) {
        if (web != null) web.evaluateJavascript("window.__atmosBgStop&&window.__atmosBgStop()", null);
        ui.postDelayed(() -> cleanup(), 1500);
        return true;
    }

    void finish() {
        if (finished) return;
        finished = true;
        cleanup();
        try { jobFinished(params, false); } catch (Exception ignored) { }
    }

    void cleanup() {
        CookieManager.getInstance().flush();
        if (web != null) { try { web.stopLoading(); web.destroy(); } catch (Exception ignored) { } web = null; }
        if (pool != null) pool.shutdownNow();
    }

    boolean fromApp() { return pageUrl.startsWith(MainActivity.HOME); }

    void reply(String id, JSONObject o) {
        final String js = "window.__atmosCb&&window.__atmosCb(" + JSONObject.quote(id) + "," + o.toString() + ")";
        ui.post(() -> { if (web != null) web.evaluateJavascript(js, null); });
    }

    class Bridge {
        @JavascriptInterface public String version() { return MainActivity.versionOf(BgJob.this); }
        @JavascriptInterface public boolean isBackground() { return true; }
        @JavascriptInterface public String notifState() { return Notifier.state(BgJob.this); }
        @JavascriptInterface public void requestNotif() { }
        @JavascriptInterface public void setBackground(boolean on, int minutes) { }
        @JavascriptInterface public void driveAuth(boolean interactive) { }
        @JavascriptInterface public boolean saveFile(String name, String text) { return false; }

        @JavascriptInterface
        public void notify(String title, String body) {
            if (fromApp()) Notifier.show(BgJob.this, title, body);
        }

        @JavascriptInterface
        public void bgDone() {
            if (fromApp()) ui.postDelayed(BgJob.this::finish, 1500);
        }

        @JavascriptInterface
        public void fetch(final String id, final String url, final boolean binary) {
            if (!fromApp() || pool == null || pool.isShutdown()) return;
            if (url == null || !(url.startsWith("https://") || url.startsWith("http://"))) {
                reply(id, Net.err("neispravna adresa"));
                return;
            }
            pool.execute(() -> {
                try {
                    JSONObject o = Net.httpGet(url, binary, userAgent);
                    if (!binary && Net.isChallenge(o)) { Net.renderHidden(BgJob.this, ui, url, r -> reply(id, r)); return; }
                    reply(id, o);
                } catch (Exception e) {
                    reply(id, Net.err("sajt nije dostupan (" + e.getClass().getSimpleName() + ")"));
                }
            });
        }
    }
}
