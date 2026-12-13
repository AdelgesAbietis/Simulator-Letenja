package si.cessna.sim;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.DialogInterface;
import android.graphics.Color;
import android.hardware.input.InputManager;
import android.net.Uri;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.InputDevice;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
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
import java.util.Arrays;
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
                if (p.equals("ships")) return ships(u);
                if (p.contains("..")) return notFound();
                try {
                    InputStream in = getAssets().open(p);
                    Map<String, String> h = new HashMap<String, String>();
                    h.put("Access-Control-Allow-Origin", "*");
                    h.put("Cache-Control", "no-cache");
                    try { h.put("Content-Length", String.valueOf(getAssets().openFd(p).getLength())); } catch (Exception e) { }
                    return new WebResourceResponse(mime(p), mime(p).startsWith("text") || p.endsWith(".js") || p.endsWith(".json") ? "utf-8" : null, 200, "OK", h, in);
                } catch (Exception e) {
                    return notFound();
                }
            }
            @Override public boolean shouldOverrideUrlLoading(WebView v, String url) {
                return !HOST.equals(Uri.parse(url).getHost());
            }
        });
        web.addJavascriptInterface(pad, "AndroidPad");
        ((InputManager) getSystemService(INPUT_SERVICE)).registerInputDeviceListener(padGone, null);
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
                c.setRequestProperty("User-Agent", "CessnaSLO/2.9.1 (flight sim)");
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

    // live ships: the page asks every few seconds; AisLink keeps one WebSocket to aisstream.io open while it does
    static final AisLink AIS = new AisLink();
    static { AIS.agent = "CessnaSLO/2.9.1 (flight sim)"; }

    static double dnum(String v, double def) {
        try { double d = Double.parseDouble(v); return Double.isNaN(d) || Double.isInfinite(d) ? def : d; } catch (Exception e) { return def; }
    }

    static WebResourceResponse ships(Uri u) {
        String body = AIS.poll(u.getQueryParameter("key"), dnum(u.getQueryParameter("lat"), 45.6), dnum(u.getQueryParameter("lon"), 13.7), dnum(u.getQueryParameter("r"), 45));
        Map<String, String> h = new HashMap<String, String>();
        h.put("Cache-Control", "no-store");
        try {
            return new WebResourceResponse("application/json", "utf-8", 200, "OK", h, new ByteArrayInputStream(body.getBytes("UTF-8")));
        } catch (Exception e) {
            return notFound();
        }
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
    @Override protected void onDestroy() { ((InputManager) getSystemService(INPUT_SERVICE)).unregisterInputDeviceListener(padGone); AIS.stop(); web.destroy(); super.onDestroy(); }

    // ---- game controller: Android does not pass controllers to the WebView, so the page polls this state
    static class Pad {
        final float[] ax = new float[8];   // left x, left y, right x, right y, left trigger, right trigger, hat x, hat y
        int down, pressed;
        boolean told;
        @JavascriptInterface public synchronized String read() {
            StringBuilder b = new StringBuilder();
            for (float v : ax) b.append(Math.round(v * 1000) / 1000f).append(',');
            b.append(down).append(',').append(pressed);
            pressed = 0;
            return b.toString();
        }
    }
    final Pad pad = new Pad();
    // a pad that goes away (flat battery, out of Bluetooth range) does not always report its stick and buttons let go
    final InputManager.InputDeviceListener padGone = new InputManager.InputDeviceListener() {
        public void onInputDeviceAdded(int id) { }
        public void onInputDeviceChanged(int id) { }
        public void onInputDeviceRemoved(int id) { synchronized (pad) { Arrays.fill(pad.ax, 0); pad.down = 0; } }
    };

    static boolean isPad(InputDevice d) {
        if (d == null) return false;
        int s = d.getSources();
        return (s & InputDevice.SOURCE_GAMEPAD) == InputDevice.SOURCE_GAMEPAD || (s & InputDevice.SOURCE_JOYSTICK) == InputDevice.SOURCE_JOYSTICK;
    }
    static float axis(MotionEvent e, InputDevice d, int a) {
        InputDevice.MotionRange r = d.getMotionRange(a, e.getSource());
        if (r == null) return Float.NaN;
        float v = e.getAxisValue(a);
        return Math.abs(v) > Math.max(r.getFlat(), 0.04f) ? v : 0;
    }
    static float first(float a, float b) { return Float.isNaN(a) ? (Float.isNaN(b) ? 0 : b) : a; }
    static float trig(float a, float b) { return Math.max(Float.isNaN(a) ? 0 : a, Float.isNaN(b) ? 0 : b); }

    void padOn() {
        if (pad.told) return;
        pad.told = true;
        // the page sets window.__padOn only when it has loaded: until it answers 1, the next pad event tells it again
        web.post(new Runnable() { public void run() {
            web.evaluateJavascript("window.__padOn?(window.__padOn(),1):0", new ValueCallback<String>() {
                public void onReceiveValue(String v) { if (!"1".equals(v)) pad.told = false; } });
        } });
    }

    @Override public boolean dispatchGenericMotionEvent(MotionEvent e) {
        InputDevice d = e.getDevice();
        // the stick no longer reports here (the pad went away, or another window took the focus): it counts as let go
        if ((e.getSource() & InputDevice.SOURCE_CLASS_JOYSTICK) != 0 && e.getActionMasked() == MotionEvent.ACTION_CANCEL) synchronized (pad) { Arrays.fill(pad.ax, 0); }
        if ((e.getSource() & InputDevice.SOURCE_CLASS_JOYSTICK) != 0 && e.getAction() == MotionEvent.ACTION_MOVE && isPad(d)) {
            synchronized (pad) {
                pad.ax[0] = first(axis(e, d, MotionEvent.AXIS_X), Float.NaN);
                pad.ax[1] = first(axis(e, d, MotionEvent.AXIS_Y), Float.NaN);
                pad.ax[2] = first(axis(e, d, MotionEvent.AXIS_Z), axis(e, d, MotionEvent.AXIS_RX));
                pad.ax[3] = first(axis(e, d, MotionEvent.AXIS_RZ), axis(e, d, MotionEvent.AXIS_RY));
                pad.ax[4] = trig(axis(e, d, MotionEvent.AXIS_LTRIGGER), axis(e, d, MotionEvent.AXIS_BRAKE));
                pad.ax[5] = trig(axis(e, d, MotionEvent.AXIS_RTRIGGER), axis(e, d, MotionEvent.AXIS_GAS));
                pad.ax[6] = first(axis(e, d, MotionEvent.AXIS_HAT_X), Float.NaN);
                pad.ax[7] = first(axis(e, d, MotionEvent.AXIS_HAT_Y), Float.NaN);
            }
            padOn();
            return true;
        }
        return super.dispatchGenericMotionEvent(e);
    }

    static int bit(int k) {
        switch (k) {
            case KeyEvent.KEYCODE_BUTTON_A: return 0;
            case KeyEvent.KEYCODE_BUTTON_B: return 1;
            case KeyEvent.KEYCODE_BUTTON_X: return 2;
            case KeyEvent.KEYCODE_BUTTON_Y: return 3;
            case KeyEvent.KEYCODE_BUTTON_L1: return 4;
            case KeyEvent.KEYCODE_BUTTON_R1: return 5;
            case KeyEvent.KEYCODE_BUTTON_SELECT: case KeyEvent.KEYCODE_BACK: return 6;
            case KeyEvent.KEYCODE_BUTTON_START: case KeyEvent.KEYCODE_MENU: return 7;
            case KeyEvent.KEYCODE_BUTTON_THUMBL: return 8;
            case KeyEvent.KEYCODE_BUTTON_THUMBR: return 9;
            case KeyEvent.KEYCODE_DPAD_UP: return 10;
            case KeyEvent.KEYCODE_DPAD_DOWN: return 11;
            case KeyEvent.KEYCODE_DPAD_LEFT: return 12;
            case KeyEvent.KEYCODE_DPAD_RIGHT: return 13;
            case KeyEvent.KEYCODE_BUTTON_L2: return 14;
            case KeyEvent.KEYCODE_BUTTON_R2: return 15;
            default: return -1;
        }
    }

    @Override public boolean dispatchKeyEvent(KeyEvent e) {
        int b = bit(e.getKeyCode());
        // a pad that goes away lets go of its buttons with canceled ups, which may come when it is no longer known as a pad
        if (b >= 0 && e.getAction() == KeyEvent.ACTION_UP && e.isCanceled()) synchronized (pad) { pad.down &= ~(1 << b); }
        if (b >= 0 && isPad(e.getDevice())) {
            synchronized (pad) {
                if (e.getAction() == KeyEvent.ACTION_DOWN) { if (e.getRepeatCount() == 0) pad.pressed |= 1 << b; pad.down |= 1 << b; }
                else if (e.getAction() == KeyEvent.ACTION_UP) pad.down &= ~(1 << b);
            }
            padOn();
            return true;
        }
        return super.dispatchKeyEvent(e);
    }

    @Override public void onBackPressed() {
        web.evaluateJavascript("window.__pause&&window.__pause()", null);   // a dialog does not pause the activity: the page pauses the flight
        new AlertDialog.Builder(this).setMessage("Zapustim simulator?")
            .setPositiveButton("Zapusti", new DialogInterface.OnClickListener() {
                public void onClick(DialogInterface d, int w) { finish(); } })
            .setNegativeButton("Nadaljuj let", null).show();
    }
}
