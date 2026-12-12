package si.cessna.sim;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.EOFException;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.security.SecureRandom;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.zip.DataFormatException;
import java.util.zip.Inflater;
import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLParameters;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.SSLSocketFactory;

/**
 * Live ships (AIS) from aisstream.io. The service is a WebSocket: after connecting, the client sends its API key and the
 * area it wants, then the service streams every AIS message from that area. The page polls this class every few seconds;
 * each poll returns the newest message of each kind for each ship that came since the previous poll. The connection is
 * opened on the first poll, follows the player (a new area when the player leaves the old one) and closes when the page
 * stops polling. Plain Java, no Android classes, so it can be tested on a desktop.
 */
final class AisLink implements Runnable {
    String host = "stream.aisstream.io", path = "/v0/stream", agent = "CessnaSLO (flight sim)";
    int port = 443;
    boolean tls = true;
    static final long IDLE_MS = 45000;
    static final int MAX_NEW = 5000;

    private final LinkedHashMap<String, String> fresh = new LinkedHashMap<String, String>();
    private final SecureRandom rnd = new SecureRandom();
    private String key = "", badKey = null, state = "idle", err = "";
    private double la0, lo0, la1, lo1;          // the subscribed area
    private boolean areaSet, redo;
    private long lastPoll, total;
    private Thread th;
    private Socket sock;

    /** One poll from the page: the area it wants (centre and radius in km) and the API key. Returns JSON. */
    synchronized String poll(String k, double lat, double lon, double rKm) {
        lastPoll = System.currentTimeMillis();
        k = k == null ? "" : k.trim();
        if (k.isEmpty()) { stopLocked(); return "{\"st\":\"nokey\",\"m\":[]}"; }
        if (k.equals(badKey)) return "{\"st\":\"key\",\"err\":" + q(err) + ",\"m\":[]}";
        rKm = Math.max(5, Math.min(rKm, 300));
        double dla = rKm / 111.2, dlo = rKm / (111.2 * Math.max(0.2, Math.cos(Math.toRadians(lat))));
        // a new area when the wanted one is not inside the subscribed one; the new one has room to move
        boolean inside = areaSet && lat - dla >= la0 && lat + dla <= la1 && lon - dlo >= lo0 && lon + dlo <= lo1;
        if (!k.equals(key) || !inside) {
            key = k;
            la0 = clampLat(lat - dla * 1.4); la1 = clampLat(lat + dla * 1.4);
            lo0 = clampLon(lon - dlo * 1.4); lo1 = clampLon(lon + dlo * 1.4);
            areaSet = true;
            if (th != null) { redo = true; closeQuietly(sock); th.interrupt(); }
        }
        if (th == null) {
            th = new Thread(this, "ais");
            th.setDaemon(true);
            state = "conn";
            th.start();
        }
        StringBuilder b = new StringBuilder(256 + fresh.size() * 400);
        b.append("{\"st\":\"").append(state).append("\",\"n\":").append(total).append(",\"err\":").append(q(err))
            .append(",\"box\":[").append(la0).append(',').append(lo0).append(',').append(la1).append(',').append(lo1).append("],\"m\":[");
        boolean first = true;
        for (String m : fresh.values()) { if (!first) b.append(','); b.append(m); first = false; }
        fresh.clear();
        return b.append("]}").toString();
    }

    synchronized void stop() { stopLocked(); }

    private void stopLocked() {
        lastPoll = 0;
        if (th != null) closeQuietly(sock);
    }

    static double clampLat(double v) { return Math.max(-90, Math.min(90, v)); }
    static double clampLon(double v) { return Math.max(-180, Math.min(180, v)); }

    static String q(String s) {
        if (s == null) return "\"\"";
        StringBuilder b = new StringBuilder(s.length() + 2).append('"');
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c == '"' || c == '\\') b.append('\\').append(c);
            else if (c < 32) b.append(' ');
            else b.append(c);
        }
        return b.append('"').toString();
    }

    static void closeQuietly(Socket s) { try { if (s != null) s.close(); } catch (Exception e) { } }

    // ---- the connection thread: connect, subscribe, read; reconnect after a failure, with growing pauses
    public void run() {
        int fails = 0;
        while (true) {
            String k;
            double a0, b0, a1, b1;
            long n0;
            synchronized (this) {
                if (System.currentTimeMillis() - lastPoll > IDLE_MS || key.isEmpty() || key.equals(badKey)) { th = null; sock = null; if (!"key".equals(state)) state = "idle"; return; }
                k = key; a0 = la0; b0 = lo0; a1 = la1; b1 = lo1; redo = false; n0 = total;
            }
            boolean again = false;
            try {
                session(k, a0, b0, a1, b1);
                fails = 0;
            } catch (Exception e) {
                boolean got;
                synchronized (this) {
                    again = redo; got = total > n0;
                    if (!again && !"key".equals(state)) { state = "err"; err = String.valueOf(e.getMessage()); }
                }
                if (got) fails = 0;   // a connection that brought ships worked: the pauses start again from the shortest
                if (!again) fails++;
            }
            synchronized (this) { closeQuietly(sock); sock = null; if (redo) again = true; }   // also a socket open() could not hand over
            if (!again) {
                long pause = Math.min(60000, 1500L << Math.min(fails, 5));
                try { Thread.sleep(pause); } catch (InterruptedException e) { }
            }
        }
    }

    private Socket open() throws IOException {
        Socket s = new Socket();
        s.connect(new InetSocketAddress(host, port), 10000);
        s.setSoTimeout(20000);              // the TLS handshake waits at most this long too (0 would be forever)
        synchronized (this) { sock = s; }   // from now on stop() and a new area can close it, also during the handshake
        if (!tls) return s;
        SSLSocket ss = (SSLSocket) ((SSLSocketFactory) SSLSocketFactory.getDefault()).createSocket(s, host, port, true);
        // the certificate must be for this host: the endpoint check where the platform has it (Java 7, Android 7 and
        // later; called by name because Android 6 lacks it), and on Android always the platform's own verifier as well
        try {
            SSLParameters sp = ss.getSSLParameters();
            SSLParameters.class.getMethod("setEndpointIdentificationAlgorithm", String.class).invoke(sp, "HTTPS");
            ss.setSSLParameters(sp);
        } catch (Exception e) {
            // not on this platform: the verifier below checks the name
        }
        ss.startHandshake();
        if ("Dalvik".equals(System.getProperty("java.vm.name")) && !HttpsURLConnection.getDefaultHostnameVerifier().verify(host, ss.getSession())) {
            ss.close();
            throw new IOException("certificate does not match " + host);
        }
        return ss;
    }

    private void session(String k, double a0, double b0, double a1, double b1) throws IOException {
        Socket s = open();
        synchronized (this) {
            if (redo || System.currentTimeMillis() - lastPoll > IDLE_MS) { s.close(); return; }
            sock = s;
        }
        try {
            s.setSoTimeout(20000);
            InputStream in = new BufferedInputStream(s.getInputStream());
            OutputStream out = s.getOutputStream();
            byte[] nonce = new byte[16];
            rnd.nextBytes(nonce);
            String req = "GET " + path + " HTTP/1.1\r\nHost: " + host + "\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
                + "Sec-WebSocket-Key: " + b64(nonce) + "\r\nSec-WebSocket-Version: 13\r\n"
                + "Sec-WebSocket-Extensions: permessage-deflate; client_max_window_bits\r\nUser-Agent: " + agent + "\r\n\r\n";
            out.write(req.getBytes("UTF-8"));
            out.flush();
            String head = readHead(in), low = head.toLowerCase(Locale.ROOT);
            if (!head.startsWith("HTTP/1.1 101")) throw new IOException("handshake: " + head.split("\r\n")[0]);
            boolean deflate = false, noCtx = false;
            for (String line : low.split("\r\n")) if (line.startsWith("sec-websocket-extensions:") && line.contains("permessage-deflate")) { deflate = true; noCtx = line.contains("server_no_context_takeover"); }
            String sub = String.format(Locale.ROOT, "{\"APIKey\":%s,\"BoundingBoxes\":[[[%.4f,%.4f],[%.4f,%.4f]]],\"FilterMessageTypes\":[\"PositionReport\",\"StandardClassBPositionReport\",\"ExtendedClassBPositionReport\",\"ShipStaticData\",\"StaticDataReport\"]}",
                q(k), a0, b0, a1, b1);
            send(out, 1, sub.getBytes("UTF-8"));
            synchronized (this) { if ("conn".equals(state) || "err".equals(state) || "idle".equals(state)) state = "wait"; err = ""; }
            Inflater inf = deflate ? new Inflater(true) : null;
            ByteArrayOutputStream msg = new ByteArrayOutputStream(4096);
            boolean zipped = false, inMsg = false;
            byte[] hdr = new byte[8];
            while (true) {
                synchronized (this) { if (redo || System.currentTimeMillis() - lastPoll > IDLE_MS || k.equals(badKey)) break; }
                int b0r;
                try { b0r = in.read(); } catch (SocketTimeoutException e) { send(out, 9, new byte[0]); continue; }
                if (b0r < 0) throw new EOFException("closed by the service");
                int b1r = readByte(in), op = b0r & 15;
                boolean fin = (b0r & 0x80) != 0, rsv1 = (b0r & 0x40) != 0, masked = (b1r & 0x80) != 0;
                long len = b1r & 127;
                if (len == 126) { readFully(in, hdr, 2); len = ((hdr[0] & 255) << 8) | (hdr[1] & 255); }
                else if (len == 127) { readFully(in, hdr, 8); len = 0; for (int i = 0; i < 8; i++) len = (len << 8) | (hdr[i] & 255); }
                if (len > 8 << 20) throw new IOException("frame too large");
                byte[] mk = null;
                if (masked) { mk = new byte[4]; readFully(in, mk, 4); }
                byte[] p = new byte[(int) len];
                readFully(in, p, p.length);
                if (mk != null) for (int i = 0; i < p.length; i++) p[i] ^= mk[i & 3];
                if (op == 8) {
                    String why = p.length > 2 ? new String(p, 2, p.length - 2, "UTF-8") : "";
                    try { send(out, 8, new byte[0]); } catch (IOException e) { }
                    if (why.toLowerCase(Locale.ROOT).contains("key")) keyRefused(k, why);
                    throw new EOFException(why.isEmpty() ? "closed by the service" : why);
                }
                if (op == 9) { send(out, 10, p); continue; }
                if (op == 10) continue;
                if (op == 1 || op == 2) { msg.reset(); zipped = rsv1; inMsg = true; }
                else if (op != 0 || !inMsg) continue;
                msg.write(p, 0, p.length);
                if (!fin) continue;
                inMsg = false;
                byte[] m = msg.toByteArray();
                if (zipped && inf != null) {
                    if (noCtx) inf.reset();
                    m = inflate(inf, m);
                }
                take(k, new String(m, "UTF-8"));
            }
            try { send(out, 8, new byte[] { 3, (byte) 232 }); } catch (IOException e) { }
        } finally {
            s.close();
        }
    }

    private synchronized void keyRefused(String k, String why) {
        badKey = k; state = "key"; err = why.length() > 200 ? why.substring(0, 200) : why;
    }

    /** One message from the service: kept (the newest of its kind for its ship), or an error. */
    void take(String k, String m) {
        int e = m.indexOf("\"error\"");
        if (e >= 0 && e < 8) {
            String low = m.toLowerCase(Locale.ROOT);
            if (low.contains("key")) keyRefused(k, m);
            else synchronized (this) { state = "err"; err = m.length() > 200 ? m.substring(0, 200) : m; }
            return;
        }
        String type = field(m, "MessageType"), id = number(m, "MMSI");
        if (type == null || id == null) return;
        synchronized (this) {
            String slot = id + ':' + type;
            if ("StaticDataReport".equals(type)) { int a = after(m, "PartNumber"); slot += a >= 0 && m.startsWith("true", a) ? ":B" : ":A"; }   // part A has the name, part B type and size
            fresh.remove(slot);
            fresh.put(slot, m);
            if (fresh.size() > MAX_NEW) { Iterator<String> it = fresh.keySet().iterator(); it.next(); it.remove(); }
            total++;
            state = "ok";
        }
    }

    /** The value after "name": (a string), allowing spaces around the colon. */
    static String field(String m, String name) {
        int a = after(m, name);
        if (a < 0 || a >= m.length() || m.charAt(a) != '"') return null;
        int b = m.indexOf('"', a + 1);
        return b > a ? m.substring(a + 1, b) : null;
    }

    /** The whole number after "name": */
    static String number(String m, String name) {
        int a = after(m, name);
        if (a < 0) return null;
        int b = a;
        while (b < m.length() && Character.isDigit(m.charAt(b))) b++;
        return b > a ? m.substring(a, b) : null;
    }

    static int after(String m, String name) {
        int i = m.indexOf('"' + name + '"');
        if (i < 0) return -1;
        int a = i + name.length() + 2;
        while (a < m.length() && (m.charAt(a) == ' ' || m.charAt(a) == ':')) a++;
        return a;
    }

    static byte[] inflate(Inflater inf, byte[] z) throws IOException {
        byte[] in = new byte[z.length + 4];
        System.arraycopy(z, 0, in, 0, z.length);
        in[z.length] = 0; in[z.length + 1] = 0; in[z.length + 2] = (byte) 255; in[z.length + 3] = (byte) 255;
        inf.setInput(in);
        ByteArrayOutputStream o = new ByteArrayOutputStream(z.length * 4 + 64);
        byte[] buf = new byte[8192];
        try {
            while (true) {
                int n = inf.inflate(buf);
                if (n > 0) { o.write(buf, 0, n); continue; }
                if (inf.needsInput() || inf.finished() || inf.needsDictionary()) break;
            }
        } catch (DataFormatException e) {
            throw new IOException("bad compressed data");
        }
        return o.toByteArray();
    }

    private void send(OutputStream out, int op, byte[] p) throws IOException {
        ByteArrayOutputStream b = new ByteArrayOutputStream(p.length + 14);
        b.write(0x80 | op);
        if (p.length < 126) b.write(0x80 | p.length);
        else if (p.length < 65536) { b.write(0x80 | 126); b.write(p.length >> 8); b.write(p.length & 255); }
        else { b.write(0x80 | 127); for (int i = 7; i >= 0; i--) b.write((int) ((long) p.length >> (8 * i)) & 255); }
        byte[] mk = new byte[4];
        rnd.nextBytes(mk);
        b.write(mk, 0, 4);
        for (int i = 0; i < p.length; i++) b.write(p[i] ^ mk[i & 3]);
        out.write(b.toByteArray());
        out.flush();
    }

    static String readHead(InputStream in) throws IOException {
        StringBuilder b = new StringBuilder(256);
        int c, n = 0;
        while ((c = in.read()) >= 0) {
            b.append((char) c);
            if (++n > 16384) throw new IOException("handshake too long");
            if (n >= 4 && b.charAt(n - 1) == '\n' && b.charAt(n - 2) == '\r' && b.charAt(n - 3) == '\n' && b.charAt(n - 4) == '\r') return b.toString();
        }
        throw new EOFException("no handshake");
    }

    static int readByte(InputStream in) throws IOException {
        int c = in.read();
        if (c < 0) throw new EOFException("closed by the service");
        return c;
    }

    static void readFully(InputStream in, byte[] b, int n) throws IOException {
        int o = 0;
        while (o < n) {
            int r = in.read(b, o, n - o);
            if (r < 0) throw new EOFException("closed by the service");
            o += r;
        }
    }

    static String b64(byte[] d) {
        final String A = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        StringBuilder b = new StringBuilder((d.length + 2) / 3 * 4);
        for (int i = 0; i < d.length; i += 3) {
            int v = (d[i] & 255) << 16 | (i + 1 < d.length ? (d[i + 1] & 255) << 8 : 0) | (i + 2 < d.length ? d[i + 2] & 255 : 0);
            b.append(A.charAt(v >> 18 & 63)).append(A.charAt(v >> 12 & 63))
                .append(i + 1 < d.length ? A.charAt(v >> 6 & 63) : '=').append(i + 2 < d.length ? A.charAt(v & 63) : '=');
        }
        return b.toString();
    }
}
