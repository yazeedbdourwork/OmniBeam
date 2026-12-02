package site.omnibeam.app;

import android.annotation.SuppressLint;
import android.app.Notification;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;

import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

/**
 * Keeps OmniBeam online while the app is closed: a foreground service (the "OmniBeam is online" notification) that
 * holds the WebView (see Web), plus a wake lock and a Wi-Fi lock so the connection to the server isn't frozen while
 * the screen is off. "Turn off" on the notification stops it until the app is opened again.
 */
public class KeepOnlineService extends Service {
    static final String ACTION_STOP = "site.omnibeam.app.STOP";
    private static final String PREFS = "omnibeam";
    private static final String KEY_ON = "online";
    private static final int ID = 1;
    static volatile boolean running;

    private PowerManager.WakeLock wake;
    private WifiManager.WifiLock wifi;

    static boolean wanted(Context c) {
        return c.getSharedPreferences(PREFS, MODE_PRIVATE).getBoolean(KEY_ON, true);
    }

    static void setWanted(Context c, boolean on) {
        c.getSharedPreferences(PREFS, MODE_PRIVATE).edit().putBoolean(KEY_ON, on).apply();
    }

    static void start(Context c) {
        try {
            ContextCompat.startForegroundService(c, new Intent(c, KeepOnlineService.class));
        } catch (RuntimeException e) {
            // Android 12+ refuses a start from the background in a few cases: it starts when the app is opened
        }
    }

    @Override
    public void onCreate() {
        super.onCreate();
        running = true;
        Notification n = notification();
        if (Build.VERSION.SDK_INT >= 34) startForeground(ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        else startForeground(ID, n);
        // The page runs here, also with no screen open (after a restart, or when the app was swiped away)
        Web.get(this);
        lock();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_STOP.equals(intent.getAction())) {
            setWanted(this, false);
            stopForeground(true);
            stopSelf();
            Web.shutDown();
            return START_NOT_STICKY;
        }
        setWanted(this, true);
        return START_STICKY;
    }

    @SuppressLint("WakelockTimeout")
    private void lock() {
        PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
        wake = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "OmniBeam:online");
        wake.setReferenceCounted(false);
        wake.acquire();
        WifiManager wm = (WifiManager) getApplicationContext().getSystemService(WIFI_SERVICE);
        if (wm != null) {
            int mode = Build.VERSION.SDK_INT >= 29 ? WifiManager.WIFI_MODE_FULL_LOW_LATENCY : WifiManager.WIFI_MODE_FULL_HIGH_PERF;
            wifi = wm.createWifiLock(mode, "OmniBeam:online");
            wifi.setReferenceCounted(false);
            wifi.acquire();
        }
    }

    private Notification notification() {
        int immutable = Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0;
        Intent open = new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        PendingIntent openPi = PendingIntent.getActivity(this, 0, open, immutable | PendingIntent.FLAG_UPDATE_CURRENT);
        Intent stop = new Intent(this, KeepOnlineService.class).setAction(ACTION_STOP);
        PendingIntent stopPi = PendingIntent.getService(this, 1, stop, immutable | PendingIntent.FLAG_UPDATE_CURRENT);
        return new NotificationCompat.Builder(this, OmniApp.CH_ONLINE)
                .setSmallIcon(R.drawable.ic_notify)
                .setContentTitle(getString(R.string.online_title))
                .setContentText(getString(R.string.online_text))
                .setContentIntent(openPi)
                .addAction(0, getString(R.string.turn_off), stopPi)
                .setOngoing(true)
                .setShowWhen(false)
                .setPriority(NotificationCompat.PRIORITY_MIN)
                .setCategory(NotificationCompat.CATEGORY_SERVICE)
                .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
                .build();
    }

    @Override
    public void onDestroy() {
        running = false;
        if (wake != null && wake.isHeld()) wake.release();
        if (wifi != null && wifi.isHeld()) wifi.release();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
