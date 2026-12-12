package site.omnibeam.app;

import android.content.Context;
import android.net.wifi.WifiManager;
import android.util.Base64;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.DataInputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Iterator;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * No internet on this Wi-Fi (2026-12-12): the page meets the other devices through the OmniBeam app on a computer on
 * the same Wi-Fi (apps/windows/lan.js), the "hub", instead of omnibeam.site's server.
 *   lan-hubs   listen for hubs (UDP broadcasts on port 47291) for a few seconds -> {t:'lan-hubs', n}
 *   lan-open   connect to the hub with the smallest id -> {t:'lan-state', open: true | false}
 *   lan-send   {s}: a text message to the hub; lan-bin {b64}: a relayed piece of a file
 *   lan-close  disconnect (the internet is back)
 * From the hub: {t:'lan-msg', s} and {t:'lan-bin', b64}. A message on the TCP connection is
 * [1 byte: 1 text, 2 binary][4 bytes length][the message].
 */
final class LanLink {
    private static final int UDP_PORT = 47291;
    private static final String MAGIC = "OMNIBEAM-LAN1";
    private static final int MAX_FRAME = 2 * 1024 * 1024;
    private static final long HEARD_MS = 7000;

    private static final Map<String, Hub> heard = new HashMap<>();
    private static DatagramSocket udp;
    private static WifiManager.MulticastLock lock;
    private static Socket sock;
    private static OutputStream out;
    private static final ExecutorService writer = Executors.newSingleThreadExecutor();
    private static final ExecutorService worker = Executors.newSingleThreadExecutor();

    private static final class Hub {
        String ip;
        int port;
        long at;
    }

    private LanLink() {}

    static void handle(Context app, Bridge b, JSONObject m) {
        switch (m.optString("t")) {
            case "lan-hubs": worker.execute(() -> { listen(app); sleep(heardCount() > 0 ? 0 : 3000); reply(b, "lan-hubs", "n", heardCount()); }); break;
            case "lan-open": worker.execute(() -> open(app, b)); break;
            case "lan-send": write(1, m.optString("s").getBytes(StandardCharsets.UTF_8)); break;
            case "lan-bin": write(2, Base64.decode(m.optString("b64"), Base64.NO_WRAP)); break;
            case "lan-close": worker.execute(LanLink::stop); break;
            default: break;
        }
    }

    private static void sleep(long ms) {
        try {
            Thread.sleep(ms);
        } catch (InterruptedException ignored) {
        }
    }

    private static void reply(Bridge b, String t, String k, Object v) {
        JSONObject o = new JSONObject();
        try {
            o.put("t", t);
            o.put(k, v);
        } catch (JSONException e) {
            return;
        }
        b.send(o);
    }

    /** Hears the hubs' broadcasts (a multicast lock: many phones drop broadcasts on Wi-Fi without it). */
    private static synchronized void listen(Context app) {
        if (udp != null) return;
        try {
            WifiManager wm = (WifiManager) app.getApplicationContext().getSystemService(Context.WIFI_SERVICE);
            if (wm != null) {
                lock = wm.createMulticastLock("omnibeam-lan");
                lock.setReferenceCounted(false);
                lock.acquire();
            }
            DatagramSocket s = new DatagramSocket(null);
            s.setReuseAddress(true);
            s.setBroadcast(true);
            s.bind(new InetSocketAddress(UDP_PORT));
            udp = s;
        } catch (Exception e) {
            return;
        }
        final DatagramSocket s = udp;
        Thread t = new Thread(() -> {
            byte[] buf = new byte[512];
            while (!s.isClosed()) {
                try {
                    DatagramPacket p = new DatagramPacket(buf, buf.length);
                    s.receive(p);
                    JSONObject m = new JSONObject(new String(p.getData(), 0, p.getLength(), StandardCharsets.UTF_8));
                    String id = m.optString("id");
                    int port = m.optInt("port");
                    if (!MAGIC.equals(m.optString("m")) || !id.matches("[0-9a-f]{16}") || port <= 0 || port > 65535) continue;
                    Hub h = new Hub();
                    h.ip = p.getAddress().getHostAddress();
                    h.port = port;
                    h.at = System.currentTimeMillis();
                    synchronized (heard) {
                        heard.put(id, h);
                    }
                } catch (Exception e) {
                    if (s.isClosed()) return;
                }
            }
        }, "omnibeam-lan-udp");
        t.setDaemon(true);
        t.start();
    }

    private static int heardCount() {
        long now = System.currentTimeMillis();
        synchronized (heard) {
            Iterator<Map.Entry<String, Hub>> it = heard.entrySet().iterator();
            while (it.hasNext()) if (now - it.next().getValue().at > HEARD_MS) it.remove();
            return heard.size();
        }
    }

    private static void open(Context app, Bridge b) {
        listen(app);
        if (heardCount() == 0) sleep(3000);
        String best = null;
        Hub hub = null;
        heardCount();
        synchronized (heard) {
            for (Map.Entry<String, Hub> e : heard.entrySet()) {
                if (best == null || e.getKey().compareTo(best) < 0) {
                    best = e.getKey();
                    hub = e.getValue();
                }
            }
        }
        close();
        if (hub == null) {
            reply(b, "lan-state", "open", false);
            return;
        }
        final Socket s = new Socket();
        try {
            s.setTcpNoDelay(true);
            s.connect(new InetSocketAddress(hub.ip, hub.port), 5000);
            synchronized (LanLink.class) {
                sock = s;
                out = new BufferedOutputStream(s.getOutputStream(), 64 * 1024);
            }
        } catch (IOException e) {
            try {
                s.close();
            } catch (IOException ignored) {
            }
            reply(b, "lan-state", "open", false);
            return;
        }
        reply(b, "lan-state", "open", true);
        Thread t = new Thread(() -> {
            try {
                DataInputStream in = new DataInputStream(new BufferedInputStream(s.getInputStream(), 64 * 1024));
                while (true) {
                    int kind = in.readUnsignedByte();
                    int len = in.readInt();
                    if (len < 0 || len > MAX_FRAME) break;
                    byte[] data = new byte[len];
                    in.readFully(data);
                    JSONObject o = new JSONObject();
                    if (kind == 1) {
                        o.put("t", "lan-msg");
                        o.put("s", new String(data, StandardCharsets.UTF_8));
                    } else {
                        o.put("t", "lan-bin");
                        o.put("b64", Base64.encodeToString(data, Base64.NO_WRAP));
                    }
                    b.send(o);
                }
            } catch (Exception ignored) {
            }
            boolean mine;
            synchronized (LanLink.class) {
                mine = sock == s;
                if (mine) {
                    sock = null;
                    out = null;
                }
            }
            try {
                s.close();
            } catch (IOException ignored) {
            }
            if (mine) reply(b, "lan-state", "open", false);
        }, "omnibeam-lan-read");
        t.setDaemon(true);
        t.start();
    }

    private static void write(int kind, byte[] data) {
        if (data == null || data.length > MAX_FRAME) return;
        writer.execute(() -> {
            OutputStream o;
            synchronized (LanLink.class) {
                o = out;
            }
            if (o == null) return;
            try {
                byte[] head = new byte[5];
                head[0] = (byte) kind;
                head[1] = (byte) (data.length >>> 24);
                head[2] = (byte) (data.length >>> 16);
                head[3] = (byte) (data.length >>> 8);
                head[4] = (byte) data.length;
                o.write(head);
                o.write(data);
                o.flush();
            } catch (IOException e) {
                synchronized (LanLink.class) {
                    try {
                        if (sock != null) sock.close();
                    } catch (IOException ignored) {
                    }
                }
            }
        });
    }

    /** Disconnects, and stops listening (the internet is back). */
    static synchronized void close() {
        try {
            if (sock != null) sock.close();
        } catch (IOException ignored) {
        }
        sock = null;
        out = null;
    }

    static synchronized void stop() {
        close();
        if (udp != null) udp.close();
        udp = null;
        if (lock != null && lock.isHeld()) lock.release();
        lock = null;
        synchronized (heard) {
            heard.clear();
        }
    }
}
