package site.omnibeam.app;

import android.Manifest;
import android.app.Activity;
import android.app.KeyguardManager;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import androidx.core.app.NotificationCompat;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Find my lost phone (2026-12-13, 1.8.0). A paired device rang this phone (the page's lost.js):
 *  - ring(): a full-screen notification opens this screen, also over the lock screen, with the person's message
 *    ("This phone is lost. Please call 079…") and a loud alarm (the alarm sound, at the alarm volume) with vibration,
 *    for two minutes or until someone taps "Found it". Then the page tells the device that rang (lost-found).
 *  - where(): this phone's place from Android's own location (the last fix, or a fresh one within 20 seconds), only
 *    when the person allowed the location for OmniBeam. The page sends it only to paired devices, and only with
 *    "Let my paired devices find this phone" on.
 */
public class LostPhone extends Activity {
    static final String CH_LOST = "lost";
    private static final int NOTE_ID = 7301;
    private static final long RING_MS = 120000;
    private static MediaPlayer player;
    private static Vibrator vibrator;
    private static final Handler main = new Handler(Looper.getMainLooper());
    private static final Runnable autoStop = () -> stop(null);
    private static LostPhone shown;

    // ---- Ringing ----
    static void ring(Context app, String text, String from) {
        main.post(() -> {
            startSound(app);
            Intent open = new Intent(app, LostPhone.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP)
                    .putExtra("text", text).putExtra("from", from);
            int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
            PendingIntent pi = PendingIntent.getActivity(app, NOTE_ID, open, flags);
            NotificationManager nm = (NotificationManager) app.getSystemService(Context.NOTIFICATION_SERVICE);
            if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(CH_LOST) == null) {
                android.app.NotificationChannel ch = new android.app.NotificationChannel(CH_LOST, app.getString(R.string.lost_channel), NotificationManager.IMPORTANCE_HIGH);
                ch.setSound(null, null);
                nm.createNotificationChannel(ch);
            }
            NotificationCompat.Builder b = new NotificationCompat.Builder(app, CH_LOST)
                    .setSmallIcon(R.drawable.ic_notify)
                    .setContentTitle(app.getString(R.string.lost_title))
                    .setContentText(text.isEmpty() ? app.getString(R.string.lost_found) : text)
                    .setPriority(NotificationCompat.PRIORITY_MAX)
                    .setCategory(NotificationCompat.CATEGORY_ALARM)
                    .setOngoing(true)
                    .setContentIntent(pi)
                    .setFullScreenIntent(pi, true);
            try {
                nm.notify(NOTE_ID, b.build());
            } catch (SecurityException ignored) {
            }
            // The app is open: show it now (the full-screen notification does it with the screen off or locked)
            try {
                app.startActivity(open);
            } catch (Exception ignored) {
            }
            main.removeCallbacks(autoStop);
            main.postDelayed(autoStop, RING_MS);
        });
    }

    private static void startSound(Context app) {
        stopSound();
        try {
            AudioManager am = (AudioManager) app.getSystemService(Context.AUDIO_SERVICE);
            am.setStreamVolume(AudioManager.STREAM_ALARM, am.getStreamMaxVolume(AudioManager.STREAM_ALARM), 0);
            Uri tone = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM);
            if (tone == null) tone = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
            player = new MediaPlayer();
            player.setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
            player.setDataSource(app, tone);
            player.setLooping(true);
            player.prepare();
            player.start();
        } catch (Exception e) {
            player = null;
        }
        try {
            vibrator = (Vibrator) app.getSystemService(Context.VIBRATOR_SERVICE);
            long[] beat = {0, 800, 400};
            if (Build.VERSION.SDK_INT >= 26) vibrator.vibrate(VibrationEffect.createWaveform(beat, 0));
            else vibrator.vibrate(beat, 0);
        } catch (Exception ignored) {
        }
    }

    private static void stopSound() {
        if (player != null) {
            try {
                player.stop();
                player.release();
            } catch (Exception ignored) {
            }
            player = null;
        }
        if (vibrator != null) {
            try {
                vibrator.cancel();
            } catch (Exception ignored) {
            }
            vibrator = null;
        }
    }

    /** Stops the alarm. found: the person here tapped "Found it" (the page tells the device that rang). */
    static void stop(Context app) {
        main.post(() -> {
            main.removeCallbacks(autoStop);
            stopSound();
            Context c = app != null ? app : shown;
            if (c != null) ((NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE)).cancel(NOTE_ID);
            if (shown != null) shown.finish();
        });
    }

    // ---- The screen ----
    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        if (Build.VERSION.SDK_INT >= 27) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
        } else {
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
        }
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        shown = this;
        show(getIntent());
    }

    @Override
    protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        show(i);
    }

    private TextView big(String s, int sp, boolean bold) {
        TextView v = new TextView(this);
        v.setText(s);
        v.setTextColor(Color.WHITE);
        v.setTextSize(TypedValue.COMPLEX_UNIT_SP, sp);
        v.setGravity(Gravity.CENTER);
        if (bold) v.setTypeface(v.getTypeface(), android.graphics.Typeface.BOLD);
        v.setPadding(0, 0, 0, dp(22));
        return v;
    }

    private int dp(int v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }

    private void show(Intent i) {
        String text = i.getStringExtra("text");
        String from = i.getStringExtra("from");
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        box.setBackgroundColor(Color.rgb(0xb3, 0x26, 0x1e));
        box.setPadding(dp(24), dp(24), dp(24), dp(24));
        box.addView(big(getString(R.string.lost_title), 30, true));
        if (text != null && !text.isEmpty()) box.addView(big(text, 22, false));
        if (from != null && !from.isEmpty()) box.addView(big(getString(R.string.lost_from, from), 15, false));
        Button ok = new Button(this);
        ok.setText(getString(R.string.lost_found));
        ok.setTextSize(TypedValue.COMPLEX_UNIT_SP, 20);
        ok.setOnClickListener(v -> {
            stop(getApplicationContext());
            JSONObject o = new JSONObject();
            try {
                o.put("t", "lost-found");
            } catch (JSONException ignored) {
            }
            Bridge.deliver(o);
            KeyguardManager km = (KeyguardManager) getSystemService(Context.KEYGUARD_SERVICE);
            if (km == null || !km.isKeyguardLocked()) startActivity(new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        });
        box.addView(ok);
        setContentView(box);
    }

    @Override
    protected void onDestroy() {
        if (shown == this) shown = null;
        super.onDestroy();
    }

    @Override
    public void onBackPressed() {
        // Only "Found it" ends it (whoever found the phone should see the message)
    }

    // ---- Where this phone is ----
    interface Place {
        void got(Location l);
    }

    static void where(Context app, Place cb) {
        main.post(() -> {
            if (app.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED
                    && app.checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
                cb.got(null);
                return;
            }
            LocationManager lm = (LocationManager) app.getSystemService(Context.LOCATION_SERVICE);
            Location best = null;
            try {
                for (String p : lm.getProviders(true)) {
                    Location l = lm.getLastKnownLocation(p);
                    if (l != null && (best == null || l.getTime() > best.getTime())) best = l;
                }
            } catch (SecurityException ignored) {
            }
            // Fresh (1 minute) and exact (within 20 m): told now. Else it listens up to 20 seconds and tells the most
            // exact fix (2026-12-14: the first one is often a rough network one), at once when one is within 20 m;
            // with no new fix, the last one known.
            if (best != null && System.currentTimeMillis() - best.getTime() < 60000 && best.hasAccuracy() && best.getAccuracy() <= 20) {
                cb.got(best);
                return;
            }
            final Location last = best;
            final boolean[] done = {false};
            final Location[] got = {null};
            LocationListener ll = new LocationListener() {
                @Override
                public void onLocationChanged(Location l) {
                    if (done[0]) return;
                    if (got[0] == null || (l.hasAccuracy() && (!got[0].hasAccuracy() || l.getAccuracy() < got[0].getAccuracy()))) got[0] = l;
                    if (got[0].hasAccuracy() && got[0].getAccuracy() <= 20) {
                        done[0] = true;
                        lm.removeUpdates(this);
                        cb.got(got[0]);
                    }
                }

                @Override
                public void onStatusChanged(String p, int s, Bundle b) {
                }

                @Override
                public void onProviderEnabled(String p) {
                }

                @Override
                public void onProviderDisabled(String p) {
                }
            };
            try {
                for (String p : lm.getProviders(true)) {
                    if (LocationManager.PASSIVE_PROVIDER.equals(p)) continue;
                    lm.requestLocationUpdates(p, 0, 0, ll, Looper.getMainLooper());
                }
            } catch (SecurityException | IllegalArgumentException ignored) {
            }
            main.postDelayed(() -> {
                if (done[0]) return;
                done[0] = true;
                lm.removeUpdates(ll);
                cb.got(got[0] != null ? got[0] : last);
            }, 20000);
        });
    }
}
