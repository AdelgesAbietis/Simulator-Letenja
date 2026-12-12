// Plain-Java test for AisLink, the app's link to aisstream.io (no JUnit, no Android): H4 a TLS handshake that never ends,
// H5 the two parts of a static data report, H6 the pause before reconnecting after a connection that worked. It starts
// small services on 127.0.0.1 and takes about 8 s. From the repository root, with JDK 8 or later:
//   mkdir -p build/aistest
//   javac -source 8 -target 8 -d build/aistest app/src/si/cessna/sim/AisLink.java tests/java/AisLinkTest.java
//   java -cp build/aistest si.cessna.sim.AisLinkTest
// It prints one line per check and exits with status 1 if a check failed.
package si.cessna.sim;

import java.io.ByteArrayOutputStream;
import java.io.Closeable;
import java.io.EOFException;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.lang.reflect.Field;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public class AisLinkTest {
    static int failed;

    public static void main(String[] args) throws Exception {
        tlsHandshakeThatNeverEnds();
        bothPartsOfAStaticDataReport();
        shortPauseAfterAWorkingConnection();
        System.out.println(failed == 0 ? "all checks passed" : failed + " checks failed");
        System.exit(failed == 0 ? 0 : 1);
    }

    static void check(boolean ok, String what, Object detail) {
        System.out.println((ok ? "ok    " : "FAIL  ") + what + (ok || detail == null ? "" : "\n      " + detail));
        if (!ok) failed++;
    }

    // H4: a service that takes the connection but never answers the TLS handshake (a captive portal, a stalled link).
    // The handshake must give up after a read timeout, and stop() or a new area must be able to break it off.
    static void tlsHandshakeThatNeverEnds() throws Exception {
        Silent srv = new Silent();
        AisLink l = link(srv.ss.getLocalPort(), true);
        l.poll("k", 45.6, 13.7, 45);
        check(srv.waitHellos(1, 5000), "H4: the link connects and starts the TLS handshake", null);
        Socket s;
        synchronized (l) { s = (Socket) field("sock").get(l); }
        int timeout = -1;
        if (s != null) try { timeout = s.getSoTimeout(); } catch (IOException e) { }
        check(s != null, "H4: during the TLS handshake stop() and a new area can close the link's socket", "the link has no socket to close");
        check(timeout > 0, "H4: the TLS handshake has a read timeout, so it cannot wait forever", s == null ? "no socket to ask" : "SO_TIMEOUT " + timeout);
        l.poll("k", 46.5, 15.6, 45);   // the player flew on: a new area
        check(srv.waitHellos(2, 3000), "H4: a new area breaks off a TLS handshake that never ends and connects again at once", srv.hellos + " handshakes started");
        l.stop();
        srv.close();
    }

    // H5: AIS message 24 (StaticDataReport) comes in two parts with the same MessageType: part A has the name, part B the
    // ship type and size. Class B units send them one after the other, so both often come between two polls.
    static final String PART_A = "{\"Message\":{\"StaticDataReport\":{\"MessageID\":24,\"PartNumber\":false,\"ReportA\":{\"Name\":\"LUNA\",\"Valid\":true},"
        + "\"ReportB\":{\"CallSign\":\"\",\"Dimension\":{\"A\":0,\"B\":0,\"C\":0,\"D\":0},\"ShipType\":0,\"Valid\":false},\"UserID\":247123456,\"Valid\":true}},"
        + "\"MessageType\":\"StaticDataReport\",\"MetaData\":{\"MMSI\":247123456,\"ShipName\":\"\",\"latitude\":45.5,\"longitude\":13.6}}";
    static final String PART_B = "{\"Message\":{\"StaticDataReport\":{\"MessageID\":24,\"PartNumber\":true,\"ReportA\":{\"Name\":\"\",\"Valid\":false},"
        + "\"ReportB\":{\"CallSign\":\"S5A1\",\"Dimension\":{\"A\":9,\"B\":3,\"C\":2,\"D\":2},\"ShipType\":36,\"Valid\":true},\"UserID\":247123456,\"Valid\":true}},"
        + "\"MessageType\":\"StaticDataReport\",\"MetaData\":{\"MMSI\":247123456,\"ShipName\":\"\",\"latitude\":45.5,\"longitude\":13.6}}";

    static void bothPartsOfAStaticDataReport() throws Exception {
        AisLink l = link(closedPort(), false);   // no service: the messages go straight into take()
        l.take("k", PART_A);
        l.take("k", PART_B);
        String r = l.poll("k", 45.6, 13.7, 45);
        check(r.contains("\"PartNumber\":false") && r.contains("\"PartNumber\":true"), "H5: both parts of a static data report reach the page", r);
        l.take("k", PART_A);
        l.take("k", PART_B);
        l.take("k", PART_A.replace("\"LUNA\"", "\"LUNA 2\""));
        r = l.poll("k", 45.6, 13.7, 45);
        check(count(r, "\"MessageType\":\"StaticDataReport\"") == 2 && r.contains("LUNA 2") && !r.contains("\"LUNA\""), "H5: a newer part A still replaces the older one", r);
        l.stop();
    }

    // H6: every connection works (a position report comes), then the service closes it, as aisstream.io or a network drop
    // does now and then. The pause before reconnecting grows only while connections keep failing: here it stays 3 s.
    static final String POSITION = "{\"Message\":{\"PositionReport\":{\"Cog\":90,\"Latitude\":45.55,\"Longitude\":13.65,\"NavigationalStatus\":0,\"Sog\":10,"
        + "\"TrueHeading\":90,\"UserID\":247000001}},\"MessageType\":\"PositionReport\",\"MetaData\":{\"MMSI\":247000001,\"ShipName\":\"TEST\",\"latitude\":45.55,\"longitude\":13.65}}";

    static void shortPauseAfterAWorkingConnection() throws Exception {
        Ws srv = new Ws(POSITION);
        AisLink l = link(srv.ss.getLocalPort(), false);
        l.poll("k", 45.6, 13.7, 45);
        long end = System.currentTimeMillis() + 8000;   // with 3 s pauses the third connection comes after about 6 s
        while (srv.at.size() < 3 && System.currentTimeMillis() < end) Thread.sleep(20);
        String r = l.poll("k", 45.6, 13.7, 45);
        check(total(r) >= 2, "H6: the first two connections brought a message each", r);
        long gap = srv.at.size() < 3 ? -1 : (srv.at.get(2) - srv.at.get(1)) / 1000000;
        check(gap > 0 && gap < 4500, "H6: after a connection that worked the link reconnects after 3 s, also the second time",
            gap < 0 ? "only " + srv.at.size() + " connections in 8 s" : "pause " + gap + " ms");
        l.stop();
        srv.close();
    }

    // ---- helpers
    static AisLink link(int port, boolean tls) {
        AisLink l = new AisLink();
        l.host = "127.0.0.1";
        l.port = port;
        l.tls = tls;
        return l;
    }

    static int closedPort() throws IOException {
        ServerSocket s = new ServerSocket(0, 1, InetAddress.getByName("127.0.0.1"));
        int p = s.getLocalPort();
        s.close();
        return p;
    }

    static Field field(String name) throws NoSuchFieldException {
        Field f = AisLink.class.getDeclaredField(name);
        f.setAccessible(true);
        return f;
    }

    static int count(String s, String part) {
        int n = 0;
        for (int i = s.indexOf(part); i >= 0; i = s.indexOf(part, i + 1)) n++;
        return n;
    }

    /** The "n" of a poll: messages taken since the link was made. */
    static long total(String r) {
        Matcher m = Pattern.compile("\"n\":(\\d+)").matcher(r);
        return m.find() ? Long.parseLong(m.group(1)) : -1;
    }

    static void quiet(Closeable c) { try { if (c != null) c.close(); } catch (IOException e) { } }

    static void daemon(Runnable r, String name) {
        Thread t = new Thread(r, name);
        t.setDaemon(true);
        t.start();
    }

    /** Takes connections and never answers: a TLS handshake with it never ends. */
    static final class Silent implements Runnable {
        final ServerSocket ss;
        final List<Socket> conns = Collections.synchronizedList(new ArrayList<Socket>());
        volatile int hellos;   // connections whose first TLS record (the ClientHello) came

        Silent() throws IOException {
            ss = new ServerSocket(0, 10, InetAddress.getByName("127.0.0.1"));
            daemon(this, "silent");
        }

        public void run() {
            while (true) {
                try {
                    Socket c = ss.accept();
                    conns.add(c);
                    c.setSoTimeout(5000);
                    if (c.getInputStream().read() == 0x16) hellos++;
                } catch (IOException e) {
                    if (ss.isClosed()) return;
                }
            }
        }

        boolean waitHellos(int n, long ms) throws InterruptedException {
            long end = System.currentTimeMillis() + ms;
            while (hellos < n && System.currentTimeMillis() < end) Thread.sleep(20);
            return hellos >= n;
        }

        void close() {
            quiet(ss);
            synchronized (conns) { for (Socket c : conns) quiet(c); }
        }
    }

    /** A WebSocket service without TLS: each connection gets the handshake and the messages, then the service closes it. */
    static final class Ws implements Runnable {
        final ServerSocket ss;
        final String[] msgs;
        final List<Long> at = Collections.synchronizedList(new ArrayList<Long>());   // System.nanoTime() of each connection

        Ws(String... msgs) throws IOException {
            ss = new ServerSocket(0, 10, InetAddress.getByName("127.0.0.1"));
            this.msgs = msgs;
            daemon(this, "ws");
        }

        public void run() {
            while (true) {
                Socket c;
                try { c = ss.accept(); } catch (IOException e) { return; }
                at.add(System.nanoTime());
                try {
                    c.setSoTimeout(5000);
                    InputStream in = c.getInputStream();
                    OutputStream out = c.getOutputStream();
                    StringBuilder head = new StringBuilder();
                    while (!head.toString().endsWith("\r\n\r\n")) {
                        int ch = in.read();
                        if (ch < 0) throw new EOFException("no request");
                        head.append((char) ch);
                    }
                    out.write("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n".getBytes("UTF-8"));
                    for (String m : msgs) out.write(frame(m));
                    out.flush();
                    c.shutdownOutput();               // the service closes the connection
                    while (in.read() >= 0) { }        // the link's subscription, until the link closes its end
                } catch (IOException e) {
                    // the link went away first
                } finally {
                    quiet(c);
                }
            }
        }

        void close() { quiet(ss); }
    }

    /** A text frame from the service (not masked). */
    static byte[] frame(String text) throws IOException {
        byte[] p = text.getBytes("UTF-8");
        ByteArrayOutputStream b = new ByteArrayOutputStream(p.length + 4);
        b.write(0x81);
        if (p.length < 126) b.write(p.length);
        else { b.write(126); b.write(p.length >> 8); b.write(p.length & 255); }
        b.write(p, 0, p.length);
        return b.toByteArray();
    }
}
