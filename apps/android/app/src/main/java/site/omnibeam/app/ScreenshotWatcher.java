package site.omnibeam.app;

import android.Manifest;
import android.content.ContentUris;
import android.content.Context;
import android.content.pm.PackageManager;
import android.database.ContentObserver;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.MediaStore;

import java.util.ArrayList;
import java.util.List;

/**
 * Sends every new screenshot to the device chosen in Settings, Apps, New screenshots (app.js AppBridge.shotsUi).
 * Runs in KeepOnlineService, so also with the app closed: Android tells it when a picture is added; a picture in a
 * Screenshots folder that is finished being written goes to the page as files to send to "@shots" (the chosen device).
 * Only pictures added after it was turned on; needs the photos permission (asked when it is turned on).
 */
final class ScreenshotWatcher {
    private static final String PREFS = "omnibeam";
    private static final String KEY_ON = "shots";
    private static final String KEY_LAST = "shots-last";
    private final Context c;
    private final Handler main = new Handler(Looper.getMainLooper());
    private ContentObserver observer;
    private final Runnable scan = this::scan;

    ScreenshotWatcher(Context c) {
        this.c = c.getApplicationContext();
    }

    static boolean wanted(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean(KEY_ON, false);
    }

    static void setWanted(Context c, boolean on) {
        if (on == wanted(c)) return;
        // Turned on now: only screenshots from now on (not the ones already on the phone)
        c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean(KEY_ON, on).putLong(KEY_LAST, on ? newest(c) : 0).apply();
    }

    static String permission() {
        return Build.VERSION.SDK_INT >= 33 ? Manifest.permission.READ_MEDIA_IMAGES : Manifest.permission.READ_EXTERNAL_STORAGE;
    }

    static boolean allowed(Context c) {
        return Build.VERSION.SDK_INT < 23 || c.checkSelfPermission(permission()) == PackageManager.PERMISSION_GRANTED;
    }

    /** Starts or stops watching, as Settings say now. */
    void update() {
        boolean on = wanted(c) && allowed(c);
        if (on && observer == null) {
            if (c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getLong(KEY_LAST, 0) == 0) {
                c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putLong(KEY_LAST, newest(c)).apply();
            }
            observer = new ContentObserver(main) {
                @Override
                public void onChange(boolean selfChange) {
                    // A screenshot is written in steps: look once it settles
                    main.removeCallbacks(scan);
                    main.postDelayed(scan, 1500);
                }
            };
            try {
                c.getContentResolver().registerContentObserver(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, true, observer);
            } catch (RuntimeException e) {
                observer = null;
            }
        } else if (!on && observer != null) {
            stop();
        }
    }

    void stop() {
        main.removeCallbacks(scan);
        if (observer != null) {
            try {
                c.getContentResolver().unregisterContentObserver(observer);
            } catch (RuntimeException ignored) {
            }
            observer = null;
        }
    }

    private static long newest(Context c) {
        try (Cursor q = c.getContentResolver().query(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, new String[]{MediaStore.Images.Media._ID},
                null, null, MediaStore.Images.Media._ID + " DESC")) {
            if (q != null && q.moveToFirst()) return q.getLong(0);
        } catch (RuntimeException ignored) {
        }
        return 0;
    }

    private void scan() {
        if (!wanted(c) || !allowed(c)) return;
        long last = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getLong(KEY_LAST, 0);
        boolean q = Build.VERSION.SDK_INT >= 29;
        String[] cols = q
                ? new String[]{MediaStore.Images.Media._ID, MediaStore.Images.Media.RELATIVE_PATH, MediaStore.Images.Media.IS_PENDING}
                : new String[]{MediaStore.Images.Media._ID, MediaStore.Images.Media.DATA};
        List<Uri> found = new ArrayList<>();
        long upTo = last;
        try (Cursor cur = c.getContentResolver().query(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, cols,
                MediaStore.Images.Media._ID + " > ?", new String[]{String.valueOf(last)}, MediaStore.Images.Media._ID + " ASC")) {
            while (cur != null && cur.moveToNext()) {
                // Still being written: look again when it is done (Android says so with another change)
                if (q && cur.getInt(2) != 0) break;
                long id = cur.getLong(0);
                upTo = id;
                String where = cur.getString(1);
                if (where != null && where.toLowerCase(java.util.Locale.ROOT).contains("screenshot")) {
                    found.add(ContentUris.withAppendedId(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, id));
                }
            }
        } catch (RuntimeException e) {
            return;
        }
        if (upTo != last) c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putLong(KEY_LAST, upTo).apply();
        if (found.isEmpty()) return;
        Bridge.share(found, "", "@shots");
    }
}
