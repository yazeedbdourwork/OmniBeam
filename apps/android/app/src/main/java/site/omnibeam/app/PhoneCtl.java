package site.omnibeam.app;

import android.app.NotificationManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.media.AudioManager;
import android.media.MediaMetadata;
import android.media.session.MediaController;
import android.media.session.MediaSessionManager;
import android.media.session.PlaybackState;
import android.provider.Settings;
import android.view.KeyEvent;

import org.json.JSONException;
import org.json.JSONObject;

import java.util.List;

/**
 * A paired computer uses this phone (2026-12-11, public/phone.js): the page asks with {t:'phone', id, cmd} and gets
 * {t:'phone-res', id, res}. The page only asks after the person on this phone allowed that computer.
 *   state         what is playing, Do Not Disturb, ring mode, media volume, and which permissions are on
 *   media {k}     play / pause / toggle / next / prev of what is playing (its media session, else a media key)
 *   dnd {on}      Do Not Disturb (through Notification access, PhoneNotifs)
 *   ring {k}      normal / vibrate / silent (silent needs Do Not Disturb access on Android 7+)
 *   vol {d}       media volume one step up (1) or down (-1)
 *   access        opens Notification access (music, Do Not Disturb, calls need it)
 *   touch         opens Accessibility settings (taps on the screen need OmniTouch)
 *   calls {on}    calls on this phone are told to the page (PhoneNotifs)
 *   screen-start / screen-stop   this screen shown on the computer (ScreenCast, Android asks first)
 *   tap {x, y, long} / swipe {x1, y1, x2, y2, ms} / key {k: back | home | recents}   (OmniTouch)
 *   dial {n}      calls that number (2026-12-12): Android asks once to allow phone calls (why: 'perm' until then)
 *   log           the last 30 calls (2027-01-02): { calls: [{ n, name, type: in | out | missed | no, at, s }] }; Android
 *                 asks once to allow the call log (why: 'perm' until then)
 */
final class PhoneCtl {
    private PhoneCtl() {}

    static void handle(Context app, Bridge b, int id, JSONObject cmd) {
        JSONObject res = new JSONObject();
        try {
            String a = cmd == null ? "" : cmd.optString("a");
            boolean ok = true;
            switch (a) {
                case "state": state(app, res); break;
                case "media": ok = media(app, cmd.optString("k")); break;
                case "dnd": ok = PhoneNotifs.setDnd(app, cmd.optBoolean("on")); break;
                case "ring": ok = ring(app, cmd.optString("k"), res); break;
                case "vol": vol(app, cmd.optInt("d")); break;
                case "access": open(app, "android.settings.ACTION_NOTIFICATION_LISTENER_SETTINGS"); break;
                case "touch": open(app, Settings.ACTION_ACCESSIBILITY_SETTINGS); break;
                case "calls": PhoneNotifs.setCalls(app, cmd.optBoolean("on")); break;
                case "screen-start": ScreenCast.ask(app, cmd.optString("who")); break;
                case "screen-stop": ScreenCast.stop(app); break;
                case "tap": ok = OmniTouch.tap(app, cmd.optDouble("x"), cmd.optDouble("y"), cmd.optBoolean("long")); break;
                case "swipe": ok = OmniTouch.swipe(app, cmd.optDouble("x1"), cmd.optDouble("y1"), cmd.optDouble("x2"), cmd.optDouble("y2"), cmd.optInt("ms", 300)); break;
                case "key": ok = OmniTouch.key(cmd.optString("k")); break;
                case "dial": ok = dial(app, cmd.optString("n"), res); break;
                case "log": ok = log(app, res); break;
                default: ok = false; break;
            }
            res.put("ok", ok);
        } catch (Exception e) {
            try {
                res.put("ok", false);
            } catch (JSONException ignored) {
            }
        }
        JSONObject o = new JSONObject();
        try {
            o.put("t", "phone-res");
            o.put("id", id);
            o.put("res", res);
        } catch (JSONException e) {
            return;
        }
        b.send(o);
    }

    private static void state(Context app, JSONObject res) throws JSONException {
        boolean access = PhoneNotifs.granted(app);
        res.put("access", access);
        res.put("touch", OmniTouch.on());
        res.put("screen", true);
        NotificationManager nm = (NotificationManager) app.getSystemService(Context.NOTIFICATION_SERVICE);
        res.put("dnd", nm != null && nm.getCurrentInterruptionFilter() > NotificationManager.INTERRUPTION_FILTER_ALL);
        AudioManager am = (AudioManager) app.getSystemService(Context.AUDIO_SERVICE);
        if (am != null) {
            int mode = am.getRingerMode();
            res.put("ring", mode == AudioManager.RINGER_MODE_SILENT ? "silent" : mode == AudioManager.RINGER_MODE_VIBRATE ? "vibrate" : "normal");
            int max = Math.max(1, am.getStreamMaxVolume(AudioManager.STREAM_MUSIC));
            res.put("vol", Math.round(100f * am.getStreamVolume(AudioManager.STREAM_MUSIC) / max));
        }
        MediaController c = access ? controller(app) : null;
        if (c != null) {
            JSONObject m = new JSONObject();
            MediaMetadata md = c.getMetadata();
            if (md != null) {
                m.put("title", cut(md.getString(MediaMetadata.METADATA_KEY_TITLE), 120));
                m.put("artist", cut(md.getString(MediaMetadata.METADATA_KEY_ARTIST), 120));
            }
            m.put("app", appName(app, c.getPackageName()));
            m.put("playing", playing(c));
            res.put("music", m);
        }
    }

    /** What is playing (or was last): a playing session first. Needs Notification access. */
    private static MediaController controller(Context app) {
        try {
            MediaSessionManager msm = (MediaSessionManager) app.getSystemService(Context.MEDIA_SESSION_SERVICE);
            if (msm == null) return null;
            List<MediaController> list = msm.getActiveSessions(new ComponentName(app, PhoneNotifs.class));
            if (list == null || list.isEmpty()) return null;
            for (MediaController c : list) if (playing(c)) return c;
            return list.get(0);
        } catch (SecurityException e) {
            return null;
        }
    }

    private static boolean playing(MediaController c) {
        PlaybackState s = c.getPlaybackState();
        return s != null && s.getState() == PlaybackState.STATE_PLAYING;
    }

    private static boolean media(Context app, String k) {
        MediaController c = PhoneNotifs.granted(app) ? controller(app) : null;
        if (c != null) {
            MediaController.TransportControls tc = c.getTransportControls();
            switch (k) {
                case "play": tc.play(); return true;
                case "pause": tc.pause(); return true;
                case "toggle": if (playing(c)) tc.pause(); else tc.play(); return true;
                case "next": tc.skipToNext(); return true;
                case "prev": tc.skipToPrevious(); return true;
                default: return false;
            }
        }
        // No session to talk to: a media key, as a headset button would
        int code;
        switch (k) {
            case "play": code = KeyEvent.KEYCODE_MEDIA_PLAY; break;
            case "pause": code = KeyEvent.KEYCODE_MEDIA_PAUSE; break;
            case "toggle": code = KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE; break;
            case "next": code = KeyEvent.KEYCODE_MEDIA_NEXT; break;
            case "prev": code = KeyEvent.KEYCODE_MEDIA_PREVIOUS; break;
            default: return false;
        }
        AudioManager am = (AudioManager) app.getSystemService(Context.AUDIO_SERVICE);
        if (am == null) return false;
        am.dispatchMediaKeyEvent(new KeyEvent(KeyEvent.ACTION_DOWN, code));
        am.dispatchMediaKeyEvent(new KeyEvent(KeyEvent.ACTION_UP, code));
        return true;
    }

    private static boolean ring(Context app, String k, JSONObject res) throws JSONException {
        AudioManager am = (AudioManager) app.getSystemService(Context.AUDIO_SERVICE);
        if (am == null) return false;
        int mode = "silent".equals(k) ? AudioManager.RINGER_MODE_SILENT : "vibrate".equals(k) ? AudioManager.RINGER_MODE_VIBRATE : AudioManager.RINGER_MODE_NORMAL;
        try {
            am.setRingerMode(mode);
            return true;
        } catch (SecurityException e) {
            // Android 7+: going to or from silent needs Do Not Disturb access
            res.put("why", "policy");
            open(app, Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS);
            return false;
        }
    }

    private static void vol(Context app, int d) {
        AudioManager am = (AudioManager) app.getSystemService(Context.AUDIO_SERVICE);
        if (am != null) am.adjustStreamVolume(AudioManager.STREAM_MUSIC, d > 0 ? AudioManager.ADJUST_RAISE : AudioManager.ADJUST_LOWER, 0);
    }

    /** Calls a number (the computer typed it, or a phone number link was clicked there). */
    private static boolean dial(Context app, String n, JSONObject res) throws JSONException {
        String num = n == null ? "" : n.replaceAll("[^0-9+*#,;]", "");
        if (num.isEmpty() || num.length() > 40) return false;
        if (app.checkSelfPermission(android.Manifest.permission.CALL_PHONE) != PackageManager.PERMISSION_GRANTED) {
            res.put("why", "perm");
            MainActivity act = Web.activity;
            if (act != null) act.runOnUiThread(act::askCalls);
            return false;
        }
        android.telecom.TelecomManager tm = (android.telecom.TelecomManager) app.getSystemService(Context.TELECOM_SERVICE);
        if (tm == null) return false;
        try {
            tm.placeCall(android.net.Uri.fromParts("tel", num, null), new android.os.Bundle());
            return true;
        } catch (SecurityException e) {
            res.put("why", "perm");
            return false;
        }
    }

    /** The phone's recent calls, newest first: number, the contact's name when it has one, kind, when and how long. */
    private static boolean log(Context app, JSONObject res) throws JSONException {
        if (app.checkSelfPermission(android.Manifest.permission.READ_CALL_LOG) != PackageManager.PERMISSION_GRANTED) {
            res.put("why", "perm");
            MainActivity act = Web.activity;
            if (act != null) act.runOnUiThread(act::askCallLog);
            return false;
        }
        org.json.JSONArray list = new org.json.JSONArray();
        String[] cols = {android.provider.CallLog.Calls.NUMBER, android.provider.CallLog.Calls.CACHED_NAME, android.provider.CallLog.Calls.TYPE,
                android.provider.CallLog.Calls.DATE, android.provider.CallLog.Calls.DURATION};
        try (android.database.Cursor c = app.getContentResolver().query(android.provider.CallLog.Calls.CONTENT_URI, cols, null, null,
                android.provider.CallLog.Calls.DATE + " DESC")) {
            while (c != null && c.moveToNext() && list.length() < 30) {
                JSONObject o = new JSONObject();
                o.put("n", cut(c.getString(0), 40));
                o.put("name", cut(c.getString(1), 80));
                int type = c.getInt(2);
                o.put("type", type == android.provider.CallLog.Calls.OUTGOING_TYPE ? "out"
                        : type == android.provider.CallLog.Calls.MISSED_TYPE ? "missed"
                        : type == android.provider.CallLog.Calls.REJECTED_TYPE || type == android.provider.CallLog.Calls.BLOCKED_TYPE ? "no" : "in");
                o.put("at", c.getLong(3));
                o.put("s", c.getLong(4));
                list.put(o);
            }
        } catch (SecurityException e) {
            res.put("why", "perm");
            return false;
        }
        res.put("calls", list);
        return true;
    }

    static void open(Context app, String action) {
        try {
            Intent i = new Intent(action);
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            app.startActivity(i);
        } catch (Exception e) {
            // (some phones have no such screen)
        }
    }

    static String appName(Context c, String pkg) {
        try {
            PackageManager pm = c.getPackageManager();
            ApplicationInfo ai = pm.getApplicationInfo(pkg, 0);
            return String.valueOf(pm.getApplicationLabel(ai));
        } catch (PackageManager.NameNotFoundException e) {
            return pkg;
        }
    }

    private static String cut(String s, int max) {
        if (s == null) return "";
        return s.length() > max ? s.substring(0, max) : s;
    }
}
