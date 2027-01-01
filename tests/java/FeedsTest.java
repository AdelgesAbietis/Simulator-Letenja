// Plain-Java test for Feeds, the choice of the service for the live aircraft and its back-off (no JUnit, no Android, no
// network). From the repository root, with JDK 8 or later:
//   mkdir -p build/feedstest
//   javac -source 8 -target 8 -d build/feedstest app/src/si/cessna/sim/Feeds.java tests/java/FeedsTest.java
//   java -cp build/feedstest si.cessna.sim.FeedsTest
// It prints one line per check and exits with status 1 if a check failed.
package si.cessna.sim;

import java.util.Locale;

public class FeedsTest {
    static final int LOL = 0, FI = 1;
    static final long MIN = 60000, DAY = 86400000;
    static int failed;

    static void check(String what, Object got, Object want) {
        boolean ok = want.equals(got);
        System.out.println((ok ? "ok    " : "FAIL  ") + what + (ok ? "" : "\n      " + got + " instead of " + want));
        if (!ok) failed++;
    }

    /** The minutes a service is left alone after an answer with these headers. */
    static long rest(int code, String retryAfter, String reset) {
        Feeds f = new Feeds();
        f.pick(LOL, 0);
        f.failed(LOL, code, retryAfter, reset, 0);
        long t = 0;
        while (f.pick(LOL, t) != LOL) t += 1000;
        return t / 1000;
    }

    public static void main(String[] args) {
        // the addresses: a point, not a comma, in every language of the phone, and whole miles
        Locale.setDefault(new Locale("sl", "SI"));
        check("the address of adsb.lol", Feeds.url(LOL, 46.12, 14.82, 150), "https://api.adsb.lol/v2/point/46.120/14.820/150");
        check("the address of adsb.fi, version 3", Feeds.url(FI, 46.12, -4.8204, 999), "https://opendata.adsb.fi/api/v3/lat/46.120/lon/-4.820/dist/250");

        // two hours of play with a question every 15 s go to adsb.lol alone
        Feeds f = new Feeds();
        int lol = 0;
        for (long t = 0; t < 120 * MIN; t += 15000) { if (f.pick(0, t) == LOL) lol++; f.ok(LOL, "123", "3600", t); }
        check("while adsb.lol answers it alone is asked", lol, 480);

        // 429: not asked before its Retry-After, adsb.fi meanwhile, adsb.lol again afterwards
        f = new Feeds();
        check("adsb.lol is first", f.pick(0, 5), LOL);
        f.failed(LOL, 429, "7200", null, 5);
        check("then adsb.fi, for the same question", f.pick(LOL + 1, 5), FI);
        f.ok(FI, null, null, 5);
        check("no third one", f.pick(FI + 1, 5), -1);
        check("adsb.fi not twice in a second", f.pick(0, 900), -1);
        check("adsb.fi after a second", f.pick(0, 1005), FI);
        check("adsb.fi until the time is up", f.pick(0, 7199 * 1000), FI);
        check("then adsb.lol again", f.pick(0, 7200 * 1000 + 5), LOL);

        check("429 with a Retry-After of 2 hours", rest(429, "7200", null), 7200L);
        check("429 with x-ratelimit-reset alone", rest(429, null, "5400.4"), 5401L);
        check("429 with both: the later one", rest(429, "30", "5400"), 5400L);
        check("429 without a word: 10 minutes", rest(429, null, null), 600L);
        check("429 with a few seconds: 10 minutes all the same", rest(429, "3", "3"), 600L);
        check("429 with a year: a day", rest(429, "31536000", null), 86400L);
        check("429 with nonsense: 10 minutes", rest(429, "soon", "NaN"), 600L);
        check("403: 10 minutes, whatever the reset of the day", rest(403, null, "80000"), 600L);
        check("503 with a Retry-After of an hour", rest(503, "3600", null), 3600L);
        check("no answer: 10 minutes", rest(0, null, null), 600L);

        // the last request of the day is known from the answer itself
        f = new Feeds();
        f.pick(0, 0);
        f.ok(LOL, "0", "36000", 0);
        check("nothing left of the day: adsb.fi next", f.pick(0, 15000), FI);
        check("adsb.lol when the day is over", f.pick(0, 36000 * 1000), LOL);

        // none may be asked: at once -1, and how long
        f = new Feeds();
        check("nothing asked yet: no waiting", f.waitSec(12345), 1L);
        f.pick(0, 0); f.failed(LOL, 429, "80000", null, 0);
        f.pick(1, 0); f.failed(FI, 0, null, null, 0);
        check("both blocked", f.pick(0, 10 * MIN - 1), -1);
        check("wait for the first of them", f.waitSec(4 * MIN), 360L);
        check("which is adsb.fi", f.pick(0, 10 * MIN), FI);
        check("a day later adsb.lol", f.pick(0, DAY), LOL);

        // no network on the phone: a minute, not ten
        f = new Feeds();
        f.pick(0, 0); f.offline(LOL, 0);
        f.pick(1, 0); f.offline(FI, 0);
        check("without a network the next try is after a minute", f.waitSec(0), 60L);
        check("and starts with adsb.lol", f.pick(0, MIN), LOL);

        // headers and answers
        long wall = 1798761600000L;   // 1 January 2027, 00:00 UTC
        check("a date", Feeds.seconds("Fri, 01 Jan 2027 01:00:00 GMT", wall), 3600L);
        check("a point in time", Feeds.seconds("1798765200", wall), 3600L);
        check("a time gone by", Feeds.seconds("Thu, 31 Dec 2026 23:00:00 GMT", wall), 0L);
        check("a JSON answer", Feeds.json(" \n{\"ac\":[]}".getBytes()), true);
        check("a sign-in page", Feeds.json("<html>".getBytes()), false);
        check("an empty answer", Feeds.json(new byte[0]), false);

        System.out.println(failed == 0 ? "all checks passed" : failed + " checks failed");
        System.exit(failed == 0 ? 0 : 1);
    }
}
