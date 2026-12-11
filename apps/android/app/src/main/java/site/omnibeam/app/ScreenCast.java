package site.omnibeam.app;

import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.PixelFormat;
import android.graphics.Point;
import android.hardware.display.DisplayManager;
import android.hardware.display.VirtualDisplay;
import android.media.Image;
import android.media.ImageReader;
import android.media.projection.MediaProjection;
import android.media.projection.MediaProjectionManager;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.os.SystemClock;
import android.util.Base64;
import android.util.DisplayMetrics;
import android.view.Display;
import android.view.WindowManager;

import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;

/**
 * This phone's screen shown on a paired computer (2026-12-11, public/phone.js). The computer asks; Android then asks
 * the person ("Start recording or casting?") every time, from the app's screen (MainActivity), or from a notification
 * when the app isn't open. While it runs: a notification with Stop, and the screen goes to the page as small JPEG
 * pictures (at most about 8 a second, longest side 960 px), which the page sends on over the encrypted connection.
 * Nothing is recorded or kept.
 */
public class ScreenCast extends Service {
    static final String ACTION_ASK = "site.omnibeam.app.SCREEN";
    static final String ACTION_STOP = "site.omnibeam.app.SCREEN_STOP";
    static final String EXTRA_CODE = "code";
    static final String EXTRA_DATA = "data";
    static final String EXTRA_WHO = "who";
    private static final int ID = 7;
    private static final int ASK_ID = 8;
    private static final int MAX_SIDE = 960;
    private static final long EVERY_MS = 120;
    static volatile boolean running;
    static String who = "";

    private MediaProjection projection;
    private VirtualDisplay display;
    private ImageReader reader;
    private HandlerThread thread;
    private long last;

    /** The computer asked: Android's own question, on the open screen or from a notification. */
    static void ask(Context app, String name) {
        who = name == null ? "" : name;
        MainActivity a = Web.activity;
        if (a != null && a.visible) {
            a.runOnUiThread(a::askScreen);
            return;
        }
        Intent open = new Intent(app, MainActivity.class).setAction(ACTION_ASK).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pi = PendingIntent.getActivity(app, ASK_ID, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification n = new NotificationCompat.Builder(app, OmniApp.CH_MESSAGES)
                .setSmallIcon(R.drawable.ic_notify)
                .setContentTitle(app.getString(R.string.screen_ask_title, who))
                .setContentText(app.getString(R.string.screen_ask_text))
                .setContentIntent(pi)
                .setAutoCancel(true)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .build();
        NotificationManager nm = (NotificationManager) app.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) nm.notify(ASK_ID, n);
    }

    /** Android's answer (MainActivity.onActivityResult). */
    static void answered(Context c, int code, Intent data) {
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) nm.cancel(ASK_ID);
        if (data == null || code != android.app.Activity.RESULT_OK) {
            state(false, "denied");
            return;
        }
        Intent i = new Intent(c, ScreenCast.class).putExtra(EXTRA_CODE, code).putExtra(EXTRA_DATA, data);
        try {
            ContextCompat.startForegroundService(c, i);
        } catch (RuntimeException e) {
            state(false, "denied");
        }
    }

    static void stop(Context c) {
        if (!running) return;
        c.startService(new Intent(c, ScreenCast.class).setAction(ACTION_STOP));
    }

    private static void state(boolean on, String why) {
        JSONObject o = new JSONObject();
        try {
            o.put("t", "scr-state");
            o.put("on", on);
            o.put("why", why);
        } catch (JSONException e) {
            return;
        }
        Bridge.post(o);
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null || ACTION_STOP.equals(intent.getAction())) {
            end();
            return START_NOT_STICKY;
        }
        Intent stopIt = new Intent(this, ScreenCast.class).setAction(ACTION_STOP);
        PendingIntent stopPi = PendingIntent.getService(this, 1, stopIt, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification n = new NotificationCompat.Builder(this, OmniApp.CH_ONLINE)
                .setSmallIcon(R.drawable.ic_notify)
                .setContentTitle(getString(R.string.screen_on_title, who))
                .setOngoing(true)
                .addAction(0, getString(R.string.screen_stop), stopPi)
                .build();
        if (Build.VERSION.SDK_INT >= 29) startForeground(ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION);
        else startForeground(ID, n);
        if (projection != null) return START_NOT_STICKY;
        MediaProjectionManager mpm = (MediaProjectionManager) getSystemService(MEDIA_PROJECTION_SERVICE);
        Intent data = intent.getParcelableExtra(EXTRA_DATA);
        try {
            projection = mpm.getMediaProjection(intent.getIntExtra(EXTRA_CODE, 0), data);
        } catch (RuntimeException e) {
            projection = null;
        }
        if (projection == null) {
            end();
            return START_NOT_STICKY;
        }
        thread = new HandlerThread("omnibeam-screen");
        thread.start();
        Handler h = new Handler(thread.getLooper());
        // Android 14: the callback before the virtual display; it also tells when the person stops it from Android
        projection.registerCallback(new MediaProjection.Callback() {
            @Override
            public void onStop() {
                end();
            }
        }, h);
        WindowManager wm = (WindowManager) getSystemService(WINDOW_SERVICE);
        Point real = new Point();
        Display d = wm.getDefaultDisplay();
        d.getRealSize(real);
        DisplayMetrics dm = new DisplayMetrics();
        d.getRealMetrics(dm);
        float k = Math.min(1f, (float) MAX_SIDE / Math.max(real.x, real.y));
        int w = Math.max(2, Math.round(real.x * k) & ~1);
        int hgt = Math.max(2, Math.round(real.y * k) & ~1);
        reader = ImageReader.newInstance(w, hgt, PixelFormat.RGBA_8888, 2);
        reader.setOnImageAvailableListener(this::frame, h);
        display = projection.createVirtualDisplay("OmniBeam", w, hgt, Math.max(1, Math.round(dm.densityDpi * k)), DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR, reader.getSurface(), null, h);
        running = true;
        state(true, "");
        return START_NOT_STICKY;
    }

    private void frame(ImageReader r) {
        Image img;
        try {
            img = r.acquireLatestImage();
        } catch (RuntimeException e) {
            return;
        }
        if (img == null) return;
        try {
            long now = SystemClock.uptimeMillis();
            if (now - last < EVERY_MS) return;
            last = now;
            Image.Plane p = img.getPlanes()[0];
            ByteBuffer buf = p.getBuffer();
            int pixel = p.getPixelStride();
            int row = p.getRowStride();
            int w = img.getWidth(), h = img.getHeight();
            Bitmap full = Bitmap.createBitmap(row / pixel, h, Bitmap.Config.ARGB_8888);
            full.copyPixelsFromBuffer(buf);
            Bitmap bmp = full.getWidth() == w ? full : Bitmap.createBitmap(full, 0, 0, w, h);
            ByteArrayOutputStream out = new ByteArrayOutputStream(64 * 1024);
            bmp.compress(Bitmap.CompressFormat.JPEG, 60, out);
            if (bmp != full) bmp.recycle();
            full.recycle();
            JSONObject o = new JSONObject();
            o.put("t", "scr-frame");
            o.put("w", w);
            o.put("h", h);
            o.put("b64", Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP));
            Bridge.post(o);
        } catch (Exception e) {
            // one picture less
        } finally {
            img.close();
        }
    }

    private void end() {
        boolean was = running;
        running = false;
        try {
            if (display != null) display.release();
        } catch (RuntimeException ignored) {
        }
        display = null;
        try {
            if (reader != null) reader.close();
        } catch (RuntimeException ignored) {
        }
        reader = null;
        MediaProjection mp = projection;
        projection = null;
        try {
            if (mp != null) mp.stop();
        } catch (RuntimeException ignored) {
        }
        if (thread != null) thread.quitSafely();
        thread = null;
        if (was) state(false, "");
        stopForeground(true);
        stopSelf();
    }

    @Override
    public void onDestroy() {
        if (running || projection != null) end();
        super.onDestroy();
    }
}
