package site.omnibeam.app;

import android.Manifest;
import android.app.PendingIntent;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.Context;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.ParcelFileDescriptor;
import android.provider.MediaStore;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.FileInputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.List;

/**
 * Free up space (2026-12-13, public/super2.js FreeUp): the camera's photos and videos, each with the same short
 * fingerprint photo backup uses (SHA-256 of "size|", the first 64 KB and the last 64 KB; the first 16 bytes in hex),
 * so a paired computer can say which ones it already has. Then the ones the person chose go to Android's trash
 * (Android 11 and newer: Android asks first, and they can be brought back from the Photos app's trash for 30 days).
 * Nothing is deleted without Android's own confirmation; nothing leaves the phone here.
 */
final class FreeUp {
    private static final int SLICE = 65536;
    private static final int MAX = 3000;
    private static Bridge waiting; // the page waiting for Android's answer to the trash request
    private static int waitingId;
    private static int waitingN;

    private FreeUp() {}

    static String[] permissions() {
        if (Build.VERSION.SDK_INT >= 33) return new String[]{Manifest.permission.READ_MEDIA_IMAGES, Manifest.permission.READ_MEDIA_VIDEO};
        return new String[]{Manifest.permission.READ_EXTERNAL_STORAGE};
    }

    static boolean allowed(Context c) {
        if (Build.VERSION.SDK_INT < 23) return true;
        for (String p : permissions()) if (c.checkSelfPermission(p) != PackageManager.PERMISSION_GRANTED) return false;
        return true;
    }

    static void handle(Context app, Bridge b, JSONObject m) {
        int id = m.optInt("id");
        String a = m.optString("a");
        if ("list".equals(a)) {
            if (!allowed(app)) {
                if (Web.activity != null) Web.activity.askMedia();
                reply(b, id, fail("perm"));
                return;
            }
            long before = m.optLong("before", 0);
            new Thread(() -> reply(b, id, list(app, before)), "omnibeam-freeup").start();
        } else if ("trash".equals(a)) {
            trash(app, b, id, m.optJSONArray("uris"));
        } else {
            reply(b, id, fail("bad"));
        }
    }

    private static JSONObject list(Context app, long before) {
        JSONObject res = new JSONObject();
        JSONArray items = new JSONArray();
        ContentResolver cr = app.getContentResolver();
        Uri files = MediaStore.Files.getContentUri("external");
        String[] cols = {MediaStore.Files.FileColumns._ID, MediaStore.Files.FileColumns.DISPLAY_NAME, MediaStore.Files.FileColumns.SIZE,
                MediaStore.Files.FileColumns.DATE_MODIFIED, MediaStore.Files.FileColumns.MEDIA_TYPE};
        StringBuilder where = new StringBuilder("(" + MediaStore.Files.FileColumns.MEDIA_TYPE + "=? OR " + MediaStore.Files.FileColumns.MEDIA_TYPE + "=?)");
        List<String> args = new ArrayList<>();
        args.add(String.valueOf(MediaStore.Files.FileColumns.MEDIA_TYPE_IMAGE));
        args.add(String.valueOf(MediaStore.Files.FileColumns.MEDIA_TYPE_VIDEO));
        // The camera's own photos and videos (DCIM), not downloads, screenshots of chats or other apps' pictures
        if (Build.VERSION.SDK_INT >= 29) {
            where.append(" AND ").append(MediaStore.MediaColumns.RELATIVE_PATH).append(" LIKE ?");
            args.add("DCIM/%");
        } else {
            where.append(" AND ").append(MediaStore.MediaColumns.DATA).append(" LIKE ?");
            args.add("%/DCIM/%");
        }
        if (before > 0) {
            where.append(" AND ").append(MediaStore.Files.FileColumns.DATE_MODIFIED).append(" < ?");
            args.add(String.valueOf(before / 1000));
        }
        try (Cursor c = cr.query(files, cols, where.toString(), args.toArray(new String[0]), MediaStore.Files.FileColumns.DATE_MODIFIED + " ASC")) {
            if (c == null) return fail("none");
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            while (c.moveToNext() && items.length() < MAX) {
                long rowId = c.getLong(0);
                long size = c.getLong(2);
                if (size <= 0) continue;
                boolean video = c.getInt(4) == MediaStore.Files.FileColumns.MEDIA_TYPE_VIDEO;
                Uri u = ContentUris.withAppendedId(video ? MediaStore.Video.Media.EXTERNAL_CONTENT_URI : MediaStore.Images.Media.EXTERNAL_CONTENT_URI, rowId);
                String h = fingerprint(cr, u, size, md);
                if (h == null) continue;
                JSONObject it = new JSONObject();
                it.put("u", u.toString());
                it.put("n", c.getString(1) == null ? "" : c.getString(1));
                it.put("s", size);
                it.put("d", c.getLong(3) * 1000);
                it.put("h", h);
                items.put(it);
            }
            res.put("ok", true);
            res.put("items", items);
            res.put("more", items.length() >= MAX);
        } catch (Exception e) {
            return fail("read");
        }
        return res;
    }

    /** The same fingerprint as pbackup.js: SHA-256("size|" + first 64 KB + last 64 KB (if larger)), 16 bytes in hex */
    private static String fingerprint(ContentResolver cr, Uri u, long size, MessageDigest md) {
        try (ParcelFileDescriptor pfd = cr.openFileDescriptor(u, "r")) {
            if (pfd == null) return null;
            md.reset();
            md.update((size + "|").getBytes(StandardCharsets.UTF_8));
            try (FileInputStream in = new FileInputStream(pfd.getFileDescriptor()); FileChannel ch = in.getChannel()) {
                md.update(read(ch, 0, (int) Math.min(SLICE, size)));
                if (size > SLICE) {
                    long from = Math.max(SLICE, size - SLICE);
                    md.update(read(ch, from, (int) (size - from)));
                }
            }
            byte[] d = md.digest();
            StringBuilder sb = new StringBuilder();
            for (int i = 0; i < 16; i++) sb.append(String.format("%02x", d[i] & 0xff));
            return sb.toString();
        } catch (IOException | SecurityException e) {
            return null;
        }
    }

    private static byte[] read(FileChannel ch, long at, int n) throws IOException {
        ByteBuffer buf = ByteBuffer.allocate(n);
        while (buf.hasRemaining()) {
            int got = ch.read(buf, at + buf.position());
            if (got < 0) break;
        }
        byte[] out = new byte[buf.position()];
        buf.flip();
        buf.get(out);
        return out;
    }

    private static void trash(Context app, Bridge b, int id, JSONArray list) {
        if (Build.VERSION.SDK_INT < 30) { reply(b, id, fail("old")); return; }
        if (list == null || list.length() == 0) { reply(b, id, fail("none")); return; }
        if (Web.activity == null) { reply(b, id, fail("closed")); return; }
        List<Uri> uris = new ArrayList<>();
        for (int i = 0; i < list.length() && i < MAX; i++) {
            String s = list.optString(i);
            // Only the camera's media items this class listed (content://media/...)
            if (s.startsWith("content://media/")) uris.add(Uri.parse(s));
        }
        if (uris.isEmpty()) { reply(b, id, fail("none")); return; }
        try {
            PendingIntent pi = MediaStore.createTrashRequest(app.getContentResolver(), uris, true);
            waiting = b;
            waitingId = id;
            waitingN = uris.size();
            Web.activity.askTrash(pi);
        } catch (Exception e) {
            reply(b, id, fail("trash"));
        }
    }

    /** MainActivity: Android's answer to the trash request */
    static void answered(boolean ok) {
        Bridge b = waiting;
        waiting = null;
        if (b == null) return;
        JSONObject res = new JSONObject();
        try {
            res.put("ok", ok);
            res.put("n", ok ? waitingN : 0);
            if (!ok) res.put("why", "cancelled");
        } catch (JSONException ignored) {}
        reply(b, waitingId, res);
    }

    private static JSONObject fail(String why) {
        JSONObject o = new JSONObject();
        try {
            o.put("ok", false);
            o.put("why", why);
        } catch (JSONException ignored) {}
        return o;
    }

    private static void reply(Bridge b, int id, JSONObject res) {
        JSONObject o = new JSONObject();
        try {
            o.put("t", "media-res");
            o.put("id", id);
            o.put("res", res);
        } catch (JSONException e) {
            return;
        }
        b.send(o);
    }
}
