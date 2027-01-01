package site.omnibeam.app;

import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.MimeTypeMap;
import android.webkit.WebView;

import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import androidx.core.app.RemoteInput;
import androidx.core.content.FileProvider;
import androidx.webkit.JavaScriptReplyProxy;
import androidx.webkit.WebMessageCompat;
import androidx.webkit.WebViewCompat;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;

/**
 * What the page asks of the app (window.OmniBeamNative.postMessage, from omnibeam-app.js), as JSON:
 *   notify / unnotify       a notification (the page's `new Notification(...)`), tapped -> back in the page
 *   save-start/chunk/end    a file made in the page (a received file) saved in Downloads/OmniBeam, in pieces
 *   battery                 ask Android to let OmniBeam run in the background
 *   share-get               the files and text shared to OmniBeam from another app's Share menu (or picked from the
 *                           quick-settings tile, the home-screen widget, or a new screenshot), with the device they go to
 *   ready                   app.js listens for notification buttons and icon shortcuts: what waited is handed over
 *   devices                 the paired devices and which are online, for the home-screen widget (DevicesWidget)
 *   shots                   new screenshots are sent (on/off) (ScreenshotWatcher)
 *   pnotifs                 this phone's notifications go to a computer (on/off, ask) (PhoneNotifs)
 *   phone                   a paired computer uses this phone: music, sound, calls, screen (PhoneCtl, answers phone-res)
 *   fs                      a folder kept the same as on a computer (SafFs, answers fs-res) (2026-12-12)
 *   lan-hubs/open/send/bin/close  no internet on the Wi-Fi: meet the others through a computer's app (LanLink)
 *   wol                     wake a sleeping paired computer: the Wake-on-LAN packet on this Wi-Fi (answers wol-res)
 *   lost                    find my phone: the alarm and the message over the lock screen, or stop (LostPhone, 2026-12-13)
 *   where                   this phone's place from Android's location, if allowed (LostPhone, answers where-res)
 *   media                   free up space: the camera's photos and videos with fingerprints, and moving chosen ones to
 *                           Android's trash after Android asks (FreeUp, answers media-res) (2026-12-13)
 * Only omnibeam.site can send these (Web adds the listener for that origin only).
 */
final class Bridge implements WebViewCompat.WebMessageListener {
    private final Context app;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService disk = Executors.newSingleThreadExecutor();
    private final ExecutorService sharer = Executors.newSingleThreadExecutor();
    // Pieces of shared files on their way to the page: at most a few at once (the page answers share-ack to each)
    private final Semaphore shareRoom = new Semaphore(4);
    private final Map<Integer, Save> saves = new HashMap<>();
    private JavaScriptReplyProxy reply;
    private int notifyBase = 1000;

    /** Files and text from another app's Share menu, waiting for the page to ask for them. */
    static final List<Uri> sharedFiles = new ArrayList<>();
    static String sharedText = "";
    /** Which device they go to: a paired device's id (the widget), "@shots" (a new screenshot), or "" (the next one tapped). */
    static String sharedTo = "";
    /** For the page once app.js listens (notification buttons, icon shortcuts): it may still be loading. */
    private static final List<JSONObject> waiting = new ArrayList<>();
    boolean ready;

    /** Files to send: the page gets them now if it is running, else as soon as it loads. */
    static void share(List<Uri> files, String text, String to) {
        synchronized (sharedFiles) {
            sharedFiles.clear();
            sharedFiles.addAll(files);
            sharedText = text == null ? "" : text;
            sharedTo = to == null ? "" : to;
        }
        Web.eval("window.__omnibeamShareReady && window.__omnibeamShareReady()");
    }

    /** A message for the page now, or never (the screen's pictures, ScreenCast): not kept for later. */
    static void post(JSONObject o) {
        Bridge b = Web.bridge;
        if (b != null) b.send(o);
    }

    /** A message for app.js (a notification button, an icon shortcut): now, or once it listens. */
    static void deliver(JSONObject o) {
        Bridge b = Web.bridge;
        if (b != null && b.ready) {
            b.send(o);
            return;
        }
        synchronized (waiting) {
            if (waiting.size() < 20) waiting.add(o);
        }
        Web.eval("window.__omnibeamPoke && window.__omnibeamPoke()");
    }

    Bridge(Context app) {
        this.app = app;
    }

    private static final class Save {
        String name;
        String mime;
        long lm;
        Uri uri;
        File file;
        OutputStream out;
        boolean failed;
    }

    @Override
    public void onPostMessage(@NonNull WebView view, @NonNull WebMessageCompat message, @NonNull Uri sourceOrigin, boolean isMainFrame, @NonNull JavaScriptReplyProxy replyProxy) {
        if (!isMainFrame) return;
        reply = replyProxy;
        JSONObject m;
        try {
            m = new JSONObject(message.getData());
        } catch (JSONException | NullPointerException e) {
            return;
        }
        switch (m.optString("t")) {
            case "notify": notify(m); break;
            case "unnotify": unnotify(m.optInt("id")); break;
            case "save-start": saveStart(m); break;
            case "save-chunk": saveChunk(m); break;
            case "save-end": saveEnd(m); break;
            case "battery": if (Web.activity != null) Web.activity.askBattery(true); break;
            case "share-get": sendShared(); break;
            case "share-ack": shareRoom.release(); break;
            case "screen": if (Web.activity != null) Web.activity.keepScreenOn(m.optBoolean("on")); break;
            case "ready": flush(); break;
            case "devices": DevicesWidget.save(app, m.optJSONArray("list")); break;
            case "shots": shots(m.optBoolean("on"), m.optBoolean("ask")); break;
            case "pnotifs": phoneNotifs(m.optBoolean("on"), m.optBoolean("ask")); break;
            case "phone": PhoneCtl.handle(app, this, m.optInt("id"), m.optJSONObject("cmd")); break;
            case "fs": SafFs.handle(app, this, m.optInt("id"), m.optJSONObject("cmd")); break;
            case "lan-hubs":
            case "lan-open":
            case "lan-send":
            case "lan-bin":
            case "lan-close": LanLink.handle(app, this, m); break;
            case "wol": wol(m.optInt("id"), m.optJSONArray("cards")); break;
            case "lost":
                if (m.optBoolean("stop")) LostPhone.stop(app);
                else LostPhone.ring(app, m.optString("text"), m.optString("from"));
                break;
            case "where": where(m.optInt("id")); break;
            case "media": FreeUp.handle(app, this, m); break;
            default: break;
        }
    }

    private void flush() {
        ready = true;
        List<JSONObject> now;
        synchronized (waiting) {
            now = new ArrayList<>(waiting);
            waiting.clear();
        }
        for (JSONObject o : now) send(o);
    }

    private void shots(boolean on, boolean ask) {
        ScreenshotWatcher.setWanted(app, on);
        if (on && ask && Web.activity != null) Web.activity.askPhotos();
        KeepOnlineService.shotsChanged();
    }

    /** Show this phone's notifications on a computer (PhoneNotifs): on/off; ask = open Notification access if needed. */
    private void phoneNotifs(boolean on, boolean ask) {
        PhoneNotifs.setWanted(app, on);
        boolean granted = PhoneNotifs.granted(app);
        if (on && ask && !granted) {
            try {
                Intent i = new Intent("android.settings.ACTION_NOTIFICATION_LISTENER_SETTINGS");
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                app.startActivity(i);
            } catch (Exception e) {
                // (some phones have no such screen)
            }
        }
        JSONObject o = new JSONObject();
        try {
            o.put("t", "pnotifs-state");
            o.put("granted", granted);
        } catch (JSONException e) {
            return;
        }
        send(o);
    }

    /** Wake-on-LAN (2026-12-12): the "magic packet" (6 x FF, then the card's address 16 times), as a broadcast on
     *  this Wi-Fi and to the computer's own network's broadcast address, on ports 9 and 7. */
    private void wol(int id, JSONArray cards) {
        new Thread(() -> {
            boolean ok = false;
            try (java.net.DatagramSocket s = new java.net.DatagramSocket()) {
                s.setBroadcast(true);
                for (int i = 0; cards != null && i < cards.length() && i < 4; i++) {
                    JSONObject c = cards.optJSONObject(i);
                    if (c == null) continue;
                    String mac = c.optString("mac").toLowerCase();
                    if (!mac.matches("[0-9a-f]{2}(:[0-9a-f]{2}){5}")) continue;
                    byte[] pkt = new byte[102];
                    for (int k = 0; k < 6; k++) pkt[k] = (byte) 0xff;
                    String[] hex = mac.split(":");
                    for (int r = 0; r < 16; r++) for (int k = 0; k < 6; k++) pkt[6 + r * 6 + k] = (byte) Integer.parseInt(hex[k], 16);
                    List<String> to = new ArrayList<>();
                    to.add("255.255.255.255");
                    String[] ip = c.optString("ip").split("\\.");
                    String[] mask = c.optString("mask").split("\\.");
                    if (ip.length == 4 && mask.length == 4) {
                        try {
                            StringBuilder sb = new StringBuilder();
                            for (int k = 0; k < 4; k++) sb.append(k > 0 ? "." : "").append((Integer.parseInt(ip[k]) | (~Integer.parseInt(mask[k]) & 255)) & 255);
                            to.add(sb.toString());
                        } catch (NumberFormatException ignored) {
                        }
                    }
                    for (String addr : to) {
                        for (int port : new int[]{9, 7}) {
                            s.send(new java.net.DatagramPacket(pkt, pkt.length, java.net.InetAddress.getByName(addr), port));
                            ok = true;
                        }
                    }
                }
            } catch (Exception ignored) {
            }
            JSONObject o = new JSONObject();
            try {
                o.put("t", "wol-res");
                o.put("id", id);
                o.put("ok", ok);
            } catch (JSONException e) {
                return;
            }
            send(o);
        }, "omnibeam-wol").start();
    }

    /** Find my phone: this phone's place for the page (only sent on by lost.js to paired devices, if turned on). */
    private void where(int id) {
        LostPhone.where(app, (l) -> {
            JSONObject o = new JSONObject();
            JSONObject res = new JSONObject();
            try {
                res.put("ok", l != null);
                if (l != null) {
                    res.put("lat", l.getLatitude());
                    res.put("lon", l.getLongitude());
                    res.put("acc", l.hasAccuracy() ? l.getAccuracy() : 0);
                    res.put("at", l.getTime());
                }
                o.put("t", "where-res");
                o.put("id", id);
                o.put("res", res);
            } catch (JSONException e) {
                return;
            }
            send(o);
        });
    }

    void send(JSONObject o) {
        main.post(() -> {
            if (reply != null) reply.postMessage(o.toString());
        });
    }

    private NotificationManager nm() {
        return (NotificationManager) app.getSystemService(Context.NOTIFICATION_SERVICE);
    }

    private int flags() {
        return PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
    }

    // ---------- Notifications ----------
    // A message's notification (app.js notify) has its buttons here too: Reply (typed right in the notification),
    // Save and Stop work without opening the app (NotifReceiver); Open chat and Open link open it. Notifications of
    // one chat replace each other, as on the website.
    private void notify(JSONObject m) {
        int id = m.optInt("id");
        String tag = m.optString("tag");
        String ntag = tag.isEmpty() ? "page" : "chat:" + tag;
        int nid = tag.isEmpty() ? notifyBase + id : 0;
        boolean own = m.has("actions");
        String data = m.optString("data");
        Intent open = new Intent(app, MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP)
                .putExtra(MainActivity.EXTRA_NOTIFICATION, id);
        if (own) open.putExtra(MainActivity.EXTRA_ACT, "").putExtra(MainActivity.EXTRA_DATA, data);
        PendingIntent pi = PendingIntent.getActivity(app, notifyBase + id, open, flags());
        NotificationCompat.Builder b = new NotificationCompat.Builder(app, OmniApp.CH_MESSAGES)
                .setSmallIcon(R.drawable.ic_notify)
                .setContentTitle(m.optString("title", "OmniBeam"))
                .setContentText(m.optString("body"))
                .setStyle(new NotificationCompat.BigTextStyle().bigText(m.optString("body")))
                .setContentIntent(pi)
                .setAutoCancel(true)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setCategory(NotificationCompat.CATEGORY_MESSAGE)
                .setColor(0xff4f46e5);
        if (m.optBoolean("silent")) b.setSilent(true);
        else b.setDefaults(NotificationCompat.DEFAULT_ALL);
        if (m.optBoolean("sticky")) b.setOngoing(false).setTimeoutAfter(60000).setCategory(NotificationCompat.CATEGORY_CALL);
        JSONArray acts = m.optJSONArray("actions");
        for (int i = 0; acts != null && i < acts.length() && i < 3; i++) {
            JSONObject a = acts.optJSONObject(i);
            if (a != null) addAction(b, a, id, i, ntag, nid, data);
        }
        tags.put(id, new Object[]{ntag, nid});
        try {
            nm().notify(ntag, nid, b.build());
        } catch (SecurityException e) {
            // Notifications not allowed
        }
    }

    private final Map<Integer, Object[]> tags = new HashMap<>();

    private void unnotify(int id) {
        Object[] t = tags.remove(id);
        if (t != null) nm().cancel((String) t[0], (Integer) t[1]);
        else nm().cancel("page", notifyBase + id);
    }

    private void addAction(NotificationCompat.Builder b, JSONObject a, int id, int i, String ntag, int nid, String data) {
        String act = a.optString("action");
        String label = a.optString("title", act);
        int code = 100000 + id * 4 + i;
        if ("reply".equals(act) && a.optBoolean("reply") && Build.VERSION.SDK_INT >= 24) {
            // Typed right in the notification; the page sends it without opening (on older Android: opens the chat)
            RemoteInput input = new RemoteInput.Builder(NotifReceiver.KEY_TEXT).setLabel(a.optString("placeholder", label)).build();
            PendingIntent pi = PendingIntent.getBroadcast(app, code, NotifReceiver.intent(app, id, act, data, ntag, nid),
                    PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0));
            b.addAction(new NotificationCompat.Action.Builder(0, label, pi).addRemoteInput(input)
                    .setSemanticAction(NotificationCompat.Action.SEMANTIC_ACTION_REPLY).setShowsUserInterface(false).build());
        } else if ("stop".equals(act) || "save".equals(act)) {
            PendingIntent pi = PendingIntent.getBroadcast(app, code, NotifReceiver.intent(app, id, act, data, ntag, nid), flags());
            b.addAction(0, label, pi);
        } else {
            Intent open = new Intent(app, MainActivity.class)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP)
                    .putExtra(MainActivity.EXTRA_NOTIFICATION, id)
                    .putExtra(MainActivity.EXTRA_ACT, act)
                    .putExtra(MainActivity.EXTRA_DATA, data)
                    .putExtra(MainActivity.EXTRA_NTAG, ntag)
                    .putExtra(MainActivity.EXTRA_NID, nid);
            b.addAction(0, label, PendingIntent.getActivity(app, code, open, flags()));
        }
    }

    // ---------- Saving received files ----------
    private void saveStart(JSONObject m) {
        int id = m.optInt("id");
        Save s = new Save();
        s.name = cleanName(m.optString("name"));
        s.mime = m.optString("mime");
        s.lm = m.optLong("lm", 0);
        if (s.mime.isEmpty()) {
            String ext = MimeTypeMap.getFileExtensionFromUrl(Uri.encode(s.name));
            String guess = ext == null ? null : MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext.toLowerCase());
            s.mime = guess != null ? guess : "application/octet-stream";
        }
        saves.put(id, s);
        disk.execute(() -> {
            try {
                if (Build.VERSION.SDK_INT >= 29) {
                    ContentValues v = new ContentValues();
                    v.put(MediaStore.Downloads.DISPLAY_NAME, s.name);
                    v.put(MediaStore.Downloads.MIME_TYPE, s.mime);
                    v.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/OmniBeam");
                    v.put(MediaStore.Downloads.IS_PENDING, 1);
                    // The photo's own date (2027-01-02): galleries sort it by the day it was taken, not the day it came
                    if (s.lm > 0) v.put(MediaStore.MediaColumns.DATE_TAKEN, s.lm);
                    s.uri = app.getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
                    s.out = app.getContentResolver().openOutputStream(s.uri);
                } else {
                    File dir = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), "OmniBeam");
                    if (!dir.isDirectory() && !dir.mkdirs()) throw new java.io.IOException("no folder");
                    s.file = unique(dir, s.name);
                    s.out = new FileOutputStream(s.file);
                }
            } catch (Exception e) {
                s.failed = true;
            }
        });
    }

    private void saveChunk(JSONObject m) {
        int id = m.optInt("id");
        Save s = saves.get(id);
        String b64 = m.optString("b64");
        disk.execute(() -> {
            if (s != null && !s.failed && s.out != null) {
                try {
                    s.out.write(Base64.decode(b64, Base64.DEFAULT));
                } catch (Exception e) {
                    s.failed = true;
                }
            }
            // The page sends the next piece when this one is written, so a big file never piles up in memory
            ack(id, s != null && !s.failed);
        });
    }

    private void saveEnd(JSONObject m) {
        int id = m.optInt("id");
        Save s = saves.remove(id);
        if (s == null) return;
        disk.execute(() -> {
            boolean ok = !s.failed && s.out != null;
            try {
                if (s.out != null) s.out.close();
            } catch (Exception e) {
                ok = false;
            }
            ContentResolver cr = app.getContentResolver();
            if (Build.VERSION.SDK_INT >= 29 && s.uri != null) {
                if (ok) {
                    ContentValues v = new ContentValues();
                    v.put(MediaStore.Downloads.IS_PENDING, 0);
                    cr.update(s.uri, v, null, null);
                } else {
                    cr.delete(s.uri, null, null);
                }
            } else if (!ok && s.file != null) {
                //noinspection ResultOfMethodCallIgnored
                s.file.delete();
            }
            if (ok && s.file != null && s.lm > 0) {
                //noinspection ResultOfMethodCallIgnored
                s.file.setLastModified(s.lm);
            }
            if (ok && s.file != null) {
                android.media.MediaScannerConnection.scanFile(app, new String[]{s.file.getAbsolutePath()}, new String[]{s.mime}, null);
            }
            savedNote(id, s, ok);
            JSONObject o = new JSONObject();
            try {
                o.put("t", "saved").put("id", id).put("ok", ok);
            } catch (JSONException ignored) {
            }
            send(o);
        });
    }

    private void ack(int id, boolean ok) {
        JSONObject o = new JSONObject();
        try {
            o.put("t", "ack").put("id", id).put("ok", ok);
        } catch (JSONException ignored) {
        }
        send(o);
    }

    private void savedNote(int id, Save s, boolean ok) {
        NotificationCompat.Builder b = new NotificationCompat.Builder(app, OmniApp.CH_SAVED)
                .setSmallIcon(R.drawable.ic_notify)
                .setAutoCancel(true)
                .setColor(0xff4f46e5);
        if (ok) {
            Uri uri = s.uri != null ? s.uri : FileProvider.getUriForFile(app, "site.omnibeam.app.files", s.file);
            Intent view = new Intent(Intent.ACTION_VIEW).setDataAndType(uri, s.mime)
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            b.setContentTitle(app.getString(R.string.saved_title)).setContentText(s.name)
                    .setContentIntent(PendingIntent.getActivity(app, 5000 + id, Intent.createChooser(view, s.name).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), flags()));
        } else {
            b.setContentTitle(app.getString(R.string.save_failed, s.name));
        }
        try {
            nm().notify("saved", id, b.build());
        } catch (SecurityException ignored) {
        }
    }

    private static String cleanName(String n) {
        n = n.replaceAll("[\\\\/:*?\"<>|\\x00-\\x1f]", "_").trim();
        if (n.isEmpty() || n.equals(".") || n.equals("..")) n = "file";
        return n.length() > 150 ? n.substring(n.length() - 150) : n;
    }

    private static File unique(File dir, String name) {
        File f = new File(dir, name);
        int dot = name.lastIndexOf('.');
        String base = dot > 0 ? name.substring(0, dot) : name;
        String ext = dot > 0 ? name.substring(dot) : "";
        for (int i = 1; f.exists(); i++) f = new File(dir, base + " (" + i + ")" + ext);
        return f;
    }

    // ---------- Share menu ----------
    private void sendShared() {
        final List<Uri> files;
        final String text;
        final String to;
        synchronized (sharedFiles) {
            files = new ArrayList<>(sharedFiles);
            text = sharedText;
            to = sharedTo;
            sharedFiles.clear();
            sharedText = "";
            sharedTo = "";
        }
        if (files.isEmpty() && text.isEmpty()) return;
        sharer.execute(() -> {
            ContentResolver cr = app.getContentResolver();
            shareRoom.drainPermits();
            shareRoom.release(4);
            try {
                send(new JSONObject().put("t", "share-begin").put("n", files.size()).put("text", text).put("to", to));
                for (int i = 0; i < files.size(); i++) {
                    Uri u = files.get(i);
                    String name = displayName(cr, u);
                    String mime = cr.getType(u);
                    send(new JSONObject().put("t", "share-file").put("i", i).put("name", name).put("mime", mime == null ? "" : mime));
                    try (InputStream in = cr.openInputStream(u)) {
                        byte[] buf = new byte[512 * 1024];
                        int n;
                        while (in != null && (n = readFull(in, buf)) > 0) {
                            // The page stopped answering (closed or reloaded): give up on the rest
                            if (!shareRoom.tryAcquire(60, TimeUnit.SECONDS)) throw new java.io.IOException("page gone");
                            send(new JSONObject().put("t", "share-chunk").put("i", i).put("b64", Base64.encodeToString(buf, 0, n, Base64.NO_WRAP)));
                        }
                    } catch (Exception e) {
                        // That file can't be read: the others still go
                    }
                }
                send(new JSONObject().put("t", "share-end"));
            } catch (JSONException ignored) {
            }
        });
    }

    private static int readFull(InputStream in, byte[] buf) throws java.io.IOException {
        int got = 0;
        while (got < buf.length) {
            int n = in.read(buf, got, buf.length - got);
            if (n < 0) break;
            got += n;
        }
        return got;
    }

    private static String displayName(ContentResolver cr, Uri u) {
        try (android.database.Cursor c = cr.query(u, new String[]{android.provider.OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (c != null && c.moveToFirst()) {
                String n = c.getString(0);
                if (n != null && !n.isEmpty()) return n;
            }
        } catch (Exception ignored) {
        }
        String last = u.getLastPathSegment();
        return last != null ? last : "file";
    }
}
