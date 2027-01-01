package si.cessna.sim;

import java.text.SimpleDateFormat;
import java.util.Locale;

/**
 * Which service to ask for the live aircraft, and when not to. Both give their data away and set a limit: adsb.lol answers
 * 500 requests a day per address and then 429, adsb.fi wants at most one request a second. The first one that may be asked is
 * asked; one that refuses or fails is left alone for a while, and when none may be asked MainActivity answers the page without
 * the network. Plain Java, no Android classes, so it can be tested on a desktop. Times are in ms of any clock that never goes back.
 */
final class Feeds {
    static final String[] URLS = {
        "https://api.adsb.lol/v2/point/%s/%s/%d",
        "https://opendata.adsb.fi/api/v3/lat/%s/lon/%s/dist/%d"
    };
    static final long GAP = 1000, OFFLINE = 60000, SHORTEST = 600000, LONGEST = 86400000;

    private final long[] next = new long[URLS.length];   // when each may be asked again
    private final boolean[] asked = new boolean[URLS.length];

    static String url(int f, double lat, double lon, int nm) {
        return String.format(Locale.ROOT, URLS[f], String.format(Locale.ROOT, "%.3f", lat), String.format(Locale.ROOT, "%.3f", lon), Math.max(1, Math.min(nm, 250)));
    }

    /** The first service from number `from` on that may be asked now, or -1. The caller asks it: it is taken for a second. */
    synchronized int pick(int from, long now) {
        for (int f = from; f < next.length; f++) if (!asked[f] || now >= next[f]) { asked[f] = true; next[f] = now + GAP; return f; }
        return -1;
    }

    /** It answered; with the last request of the day it is left alone until the day is over. */
    synchronized void ok(int f, String remaining, String reset, long now) {
        if (remaining != null && remaining.trim().equals("0")) block(f, seconds(reset, System.currentTimeMillis()), now);
    }

    /** It refused or failed (code 0: no answer). Its own word on when to come back counts, within limits. */
    synchronized void failed(int f, int code, String retryAfter, String reset, long now) {
        long wall = System.currentTimeMillis(), s = seconds(retryAfter, wall);
        if (code == 429) s = Math.max(s, seconds(reset, wall));   // the other answers carry the reset of the day too, which is not meant for them
        block(f, s, now);
    }

    /** The phone has no network, so the service was never reached: worth another try soon. */
    synchronized void offline(int f, long now) { next[f] = now + OFFLINE; }

    private void block(int f, long sec, long now) { next[f] = now + Math.max(SHORTEST, Math.min(sec * 1000, LONGEST)); }

    /** Seconds until one of them may be asked, at least 1. */
    synchronized long waitSec(long now) {
        long t = Long.MAX_VALUE;
        for (int f = 0; f < next.length; f++) t = Math.min(t, asked[f] ? next[f] - now : 0);
        return Math.max(1, (t + 999) / 1000);
    }

    /** A header that says how long to wait: seconds, a point in time in seconds since 1970, or a date. 0: nothing usable. */
    static long seconds(String v, long wall) {
        if (v == null) return 0;
        v = v.trim();
        double d;
        try {
            d = Double.parseDouble(v);
            if (d > 1e9) d -= wall / 1000;
        } catch (NumberFormatException e) {
            try { d = (new SimpleDateFormat("EEE, dd MMM yyyy HH:mm:ss zzz", Locale.US).parse(v).getTime() - wall) / 1000; } catch (Exception x) { return 0; }
        }
        return d > 0 ? (long) Math.ceil(Math.min(d, LONGEST / 1000)) : 0;   // also not for NaN
    }

    /** Whether the answer is a JSON object: a hotel's sign-in page comes with code 200 too. */
    static boolean json(byte[] b) {
        for (byte c : b) if (c > ' ') return c == '{';
        return false;
    }
}
