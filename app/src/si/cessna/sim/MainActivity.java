package si.cessna.sim;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.DialogInterface;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.view.WindowManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.HashMap;
import java.util.Map;

public class MainActivity extends Activity {
    static final String HOST = "cessna.local";
    WebView web;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON | WindowManager.LayoutParams.FLAG_FULLSCREEN);
        web = new WebView(this);
        web.setBackgroundColor(Color.rgb(0x8f, 0xb7, 0xd9));
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        web.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                Uri u = r.getUrl();
                if (!HOST.equals(u.getHost())) return null;
                String p = u.getPath();
                if (p == null || p.equals("/") || p.isEmpty()) p = "/index.html";
                p = p.substring(1);
                if (p.equals("traffic")) return traffic(u);
                if (p.contains("..")) return notFound();
                try {
                    InputStream in = getAssets().open(p);
                    Map<String, String> h = new HashMap<String, String>();
                    h.put("Access-Control-Allow-Origin", "*");
                    h.put("Cache-Control", "no-cache");
                    return new WebResourceResponse(mime(p), mime(p).startsWith("text") || p.endsWith(".js") || p.endsWith(".json") ? "utf-8" : null, 200, "OK", h, in);
                } catch (Exception e) {
                    return notFound();
                }
            }
            @Override public boolean shouldOverrideUrlLoading(WebView v, String url) {
                return !HOST.equals(Uri.parse(url).getHost());
            }
        });
        setContentView(web);
        hideBars();
        if (b != null) web.restoreState(b);
        if (b == null || web.getUrl() == null) web.loadUrl("https://" + HOST + "/index.html");
    }

    static final String[] FEEDS = {
        "https://api.airplanes.live/v2/point/%s/%s/%s",
        "https://api.adsb.lol/v2/point/%s/%s/%s",
        "https://opendata.adsb.fi/api/v2/lat/%s/lon/%s/dist/%s"
    };
    static int feed = 0;

    static String num(String v, String def) {
        try { return String.valueOf(Double.parseDouble(v)); } catch (Exception e) { return def; }
    }

    static WebResourceResponse traffic(Uri u) {
        String lat = num(u.getQueryParameter("lat"), "46.12"), lon = num(u.getQueryParameter("lon"), "14.82"), r = num(u.getQueryParameter("r"), "140");
        for (int i = 0; i < FEEDS.length; i++) {
            int f = (feed + i) % FEEDS.length;
            HttpURLConnection c = null;
            try {
                c = (HttpURLConnection) new URL(String.format(FEEDS[f], lat, lon, r)).openConnection();
                c.setConnectTimeout(6000); c.setReadTimeout(8000);
                c.setRequestProperty("User-Agent", "CessnaSLO/1.5 (flight sim)");
                c.setRequestProperty("Accept", "application/json");
                if (c.getResponseCode() != 200) continue;
                InputStream in = c.getInputStream();
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                byte[] buf = new byte[16384]; int n;
                while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                in.close();
                feed = f;
                Map<String, String> h = new HashMap<String, String>();
                h.put("Cache-Control", "no-store");
                return new WebResourceResponse("application/json", "utf-8", 200, "OK", h, new ByteArrayInputStream(out.toByteArray()));
            } catch (Exception e) {
                // try the next feed
            } finally {
                if (c != null) c.disconnect();
            }
        }
        return new WebResourceResponse("application/json", "utf-8", 502, "Bad Gateway", new HashMap<String, String>(), new ByteArrayInputStream("{}".getBytes()));
    }

    static WebResourceResponse notFound() {
        return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", new HashMap<String, String>(), null);
    }

    static String mime(String p) {
        if (p.endsWith(".html")) return "text/html";
        if (p.endsWith(".js")) return "text/javascript";
        if (p.endsWith(".json")) return "application/json";
        if (p.endsWith(".css")) return "text/css";
        if (p.endsWith(".woff2")) return "font/woff2";
        if (p.endsWith(".png")) return "image/png";
        return "application/octet-stream";
    }

    void hideBars() {
        web.setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN
            | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
            | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN);
    }

    @Override public void onWindowFocusChanged(boolean f) { super.onWindowFocusChanged(f); if (f) hideBars(); }
    @Override protected void onSaveInstanceState(Bundle o) { super.onSaveInstanceState(o); web.saveState(o); }
    @Override protected void onPause() { web.onPause(); web.pauseTimers(); super.onPause(); }
    @Override protected void onResume() { super.onResume(); web.onResume(); web.resumeTimers(); hideBars(); }
    @Override protected void onDestroy() { web.destroy(); super.onDestroy(); }

    @Override public void onBackPressed() {
        new AlertDialog.Builder(this).setMessage("Zapustim simulator?")
            .setPositiveButton("Zapusti", new DialogInterface.OnClickListener() {
                public void onClick(DialogInterface d, int w) { finish(); } })
            .setNegativeButton("Nadaljuj let", null).show();
    }
}
