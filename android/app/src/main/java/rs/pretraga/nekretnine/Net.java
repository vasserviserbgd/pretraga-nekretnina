package rs.pretraga.nekretnine;

import android.content.Context;
import android.os.Handler;
import android.util.Base64;
import android.webkit.CookieManager;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Preuzimanje stranica sa sajtova za oglase — isto za otvorenu aplikaciju i za proveru u pozadini. */
final class Net {
    static final int MAX_BYTES = 10 * 1024 * 1024;

    interface Reply { void done(JSONObject o); }

    private Net() { }

    static JSONObject err(String msg) {
        JSONObject o = new JSONObject();
        try { o.put("error", msg); } catch (Exception ignored) { }
        return o;
    }

    /** kolačići se dele sa WebView-om, isti User-Agent kao pregledač */
    static JSONObject httpGet(String url, boolean binary, String userAgent) throws Exception {
        String cur = url;
        HttpURLConnection c = null;
        int code = 0;
        for (int hop = 0; hop < 6; hop++) {
            c = (HttpURLConnection) new URL(cur).openConnection();
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(20000);
            c.setReadTimeout(30000);
            c.setRequestProperty("User-Agent", userAgent);
            c.setRequestProperty("Accept", binary ? "image/avif,image/webp,image/*,*/*;q=0.8" : "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8");
            c.setRequestProperty("Accept-Language", "sr-RS,sr;q=0.9,en;q=0.8");
            String ck = CookieManager.getInstance().getCookie(cur);
            if (ck != null && !ck.isEmpty()) c.setRequestProperty("Cookie", ck);
            code = c.getResponseCode();
            Map<String, List<String>> hs = c.getHeaderFields();
            for (Map.Entry<String, List<String>> h : hs.entrySet()) {
                if (h.getKey() != null && h.getKey().equalsIgnoreCase("Set-Cookie"))
                    for (String v : h.getValue()) CookieManager.getInstance().setCookie(cur, v);
            }
            if (code >= 300 && code < 400 && c.getHeaderField("Location") != null) {
                cur = new URL(new URL(cur), c.getHeaderField("Location")).toString();
                c.disconnect();
                continue;
            }
            break;
        }
        InputStream in = code >= 400 ? c.getErrorStream() : c.getInputStream();
        byte[] bytes = new byte[0];
        if (in != null) {
            ByteArrayOutputStream bo = new ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            int n;
            while ((n = in.read(buf)) > 0) {
                bo.write(buf, 0, n);
                if (bo.size() > MAX_BYTES) break;
            }
            in.close();
            bytes = bo.toByteArray();
        }
        String type = c.getContentType();
        c.disconnect();
        JSONObject o = new JSONObject();
        o.put("status", code);
        o.put("url", cur);
        o.put("type", type == null ? "" : type);
        if (binary) o.put("body", Base64.encodeToString(bytes, Base64.NO_WRAP));
        else o.put("body", new String(bytes, charsetOf(type)));
        return o;
    }

    static Charset charsetOf(String type) {
        if (type != null) {
            Matcher m = Pattern.compile("charset=([\\w\\-]+)", Pattern.CASE_INSENSITIVE).matcher(type);
            if (m.find()) {
                try { return Charset.forName(m.group(1)); } catch (Exception ignored) { }
            }
        }
        return StandardCharsets.UTF_8;
    }

    static boolean isChallenge(JSONObject o) {
        int st = o.optInt("status");
        if (st != 403 && st != 429 && st != 503) return false;
        String b = o.optString("body", "");
        return b.contains("Just a moment") || b.contains("cf-chl") || b.contains("challenge-platform") || b.contains("Checking your browser");
    }

    /** sajt traži proveru pregledača (Cloudflare): otvori stranicu u nevidljivom WebView-u i uzmi gotov HTML */
    static void renderHidden(final Context ctx, final Handler ui, final String url, final Reply cb) {
        ui.post(() -> {
            final WebView h = new WebView(ctx);
            h.getSettings().setJavaScriptEnabled(true);
            h.getSettings().setDomStorageEnabled(true);
            h.getSettings().setBlockNetworkImage(true);
            CookieManager.getInstance().setAcceptThirdPartyCookies(h, true);
            final boolean[] done = {false};
            final Runnable[] poll = new Runnable[1];
            final int[] tries = {0};
            poll[0] = () -> {
                if (done[0]) return;
                h.evaluateJavascript("document.documentElement?document.documentElement.outerHTML:''", v -> {
                    if (done[0]) return;
                    String html = "";
                    try { html = new org.json.JSONTokener(v).nextValue().toString(); } catch (Exception ignored) { }
                    boolean wait = html.isEmpty() || html.contains("Just a moment") || html.contains("challenge-platform");
                    if (wait && ++tries[0] < 12) { ui.postDelayed(poll[0], 2000); return; }
                    done[0] = true;
                    JSONObject o = new JSONObject();
                    try {
                        o.put("status", wait ? 503 : 200);
                        o.put("body", html);
                        o.put("url", url);
                    } catch (Exception ignored) { }
                    CookieManager.getInstance().flush();
                    cb.done(o);
                    h.destroy();
                });
            };
            h.setWebViewClient(new WebViewClient() {
                @Override
                public void onPageFinished(WebView v, String u) {
                    ui.postDelayed(poll[0], 1500);
                }
            });
            h.loadUrl(url);
        });
    }
}
