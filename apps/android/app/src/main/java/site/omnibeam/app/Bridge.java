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
import androidx.core.content.FileProvider;
import androidx.webkit.JavaScriptReplyProxy;
import androidx.webkit.WebMessageCompat;
import androidx.webkit.WebViewCompat;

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
 *   share-get               the files and text shared to OmniBeam from another app's Share menu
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

    Bridge(Context app) {
        this.app = app;
    }

    private static final class Save {
        String name;
        String mime;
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
            case "unnotify": nm().cancel("page", notifyBase + m.optInt("id")); break;
            case "save-start": saveStart(m); break;
            case "save-chunk": saveChunk(m); break;
            case "save-end": saveEnd(m); break;
            case "battery": if (Web.activity != null) Web.activity.askBattery(true); break;
            case "share-get": sendShared(); break;
            case "share-ack": shareRoom.release(); break;
            case "screen": if (Web.activity != null) Web.activity.keepScreenOn(m.optBoolean("on")); break;
            default: break;
        }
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
    private void notify(JSONObject m) {
        int id = m.optInt("id");
        Intent open = new Intent(app, MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP)
                .putExtra(MainActivity.EXTRA_NOTIFICATION, id);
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
        try {
            nm().notify("page", notifyBase + id, b.build());
        } catch (SecurityException e) {
            // Notifications not allowed
        }
    }

    // ---------- Saving received files ----------
    private void saveStart(JSONObject m) {
        int id = m.optInt("id");
        Save s = new Save();
        s.name = cleanName(m.optString("name"));
        s.mime = m.optString("mime");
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
        synchronized (sharedFiles) {
            files = new ArrayList<>(sharedFiles);
            text = sharedText;
            sharedFiles.clear();
            sharedText = "";
        }
        if (files.isEmpty() && text.isEmpty()) return;
        sharer.execute(() -> {
            ContentResolver cr = app.getContentResolver();
            shareRoom.drainPermits();
            shareRoom.release(4);
            try {
                send(new JSONObject().put("t", "share-begin").put("n", files.size()).put("text", text));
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
