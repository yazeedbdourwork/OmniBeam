package site.omnibeam.app;

import android.app.Notification;
import android.content.ComponentName;
import android.content.Context;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.os.Bundle;
import android.provider.Settings;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;

import org.json.JSONException;
import org.json.JSONObject;

import java.util.HashMap;
import java.util.Map;

/**
 * This phone's notifications, shown on a computer (2026-12-11): turned on in Settings, Apps, "Show this phone's
 * notifications on" (app.js PhoneNotifs). Android only lets an app read notifications after the person turns on
 * "Notification access" for it in the phone's settings (opened from there). Each new notification of another app
 * (not ongoing ones such as music or a download, not OmniBeam's own) goes to the page as {t:'pnotif', app, title,
 * text}; the page sends it to the chosen paired device over the encrypted connection. Nothing is kept here.
 */
public class PhoneNotifs extends NotificationListenerService {
    private static final String PREFS = "omnibeam";
    private static final String KEY_ON = "pnotifs";
    // 2026-12-11 (second list, public/phone.js): calls told to the page (a paired computer shows them), and Do Not
    // Disturb changed from a computer. Both through this same Notification access.
    private static final String KEY_CALLS = "pcalls";
    private static PhoneNotifs live;
    private final Map<String, String> calls = new HashMap<>(); // notification key -> ring | talk
    private String lastKey = "";
    private long lastAt;

    static boolean wanted(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean(KEY_ON, false);
    }

    static void setWanted(Context c, boolean on) {
        c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean(KEY_ON, on).apply();
    }

    /** Whether the person turned on Notification access for OmniBeam. */
    static boolean granted(Context c) {
        String list = Settings.Secure.getString(c.getContentResolver(), "enabled_notification_listeners");
        ComponentName me = new ComponentName(c, PhoneNotifs.class);
        return list != null && list.contains(me.flattenToString());
    }

    static void setCalls(Context c, boolean on) {
        c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean(KEY_CALLS, on).apply();
    }

    private static boolean callsWanted(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean(KEY_CALLS, false);
    }

    /** Do Not Disturb on (priority only) or off. Through Notification access, else Do Not Disturb access. */
    static boolean setDnd(Context c, boolean on) {
        int filter = on ? INTERRUPTION_FILTER_PRIORITY : INTERRUPTION_FILTER_ALL;
        PhoneNotifs me = live;
        if (me != null) {
            try {
                me.requestInterruptionFilter(filter);
                return true;
            } catch (RuntimeException e) {
                // below
            }
        }
        android.app.NotificationManager nm = (android.app.NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null && nm.isNotificationPolicyAccessGranted()) {
            nm.setInterruptionFilter(on ? android.app.NotificationManager.INTERRUPTION_FILTER_PRIORITY : android.app.NotificationManager.INTERRUPTION_FILTER_ALL);
            return true;
        }
        PhoneCtl.open(c, Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS);
        return false;
    }

    @Override
    public void onListenerConnected() {
        live = this;
    }

    @Override
    public void onListenerDisconnected() {
        if (live == this) live = null;
    }

    // A call: the phone app's call notification (its title is who calls, from the contacts). Ringing while it is an
    // incoming call (or has a full-screen screen), talking once it is answered, ended when it goes away.
    private void call(StatusBarNotification sbn, Notification n) {
        Bundle x = n.extras;
        CharSequence title = x == null ? null : x.getCharSequence(Notification.EXTRA_TITLE);
        int type = x == null ? 0 : x.getInt("android.callType", 0);
        String state = type == 1 || (type == 0 && n.fullScreenIntent != null) ? "ring" : "talk";
        String key = sbn.getKey();
        if (state.equals(calls.get(key))) return;
        calls.put(key, state);
        tellCall(title == null ? "" : cut(title, 80), state);
    }

    private static void tellCall(String who, String state) {
        JSONObject o = new JSONObject();
        try {
            o.put("t", "pcall");
            o.put("who", who);
            o.put("state", state);
        } catch (JSONException e) {
            return;
        }
        Bridge.deliver(o);
    }

    @Override
    public void onNotificationRemoved(StatusBarNotification sbn) {
        if (sbn == null) return;
        if (calls.remove(sbn.getKey()) != null && callsWanted(this)) tellCall("", "end");
    }

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        if (sbn == null) return;
        Notification n0 = sbn.getNotification();
        if (n0 != null && Notification.CATEGORY_CALL.equals(n0.category) && !getPackageName().equals(sbn.getPackageName())) {
            if (callsWanted(this)) call(sbn, n0);
            return;
        }
        if (!wanted(this)) return;
        if (getPackageName().equals(sbn.getPackageName())) return;
        Notification n = sbn.getNotification();
        if (n == null) return;
        if ((n.flags & Notification.FLAG_ONGOING_EVENT) != 0 || (n.flags & Notification.FLAG_GROUP_SUMMARY) != 0) return;
        Bundle x = n.extras;
        if (x == null) return;
        CharSequence title = x.getCharSequence(Notification.EXTRA_TITLE);
        CharSequence text = x.getCharSequence(Notification.EXTRA_BIG_TEXT);
        if (text == null) text = x.getCharSequence(Notification.EXTRA_TEXT);
        if ((title == null || title.length() == 0) && (text == null || text.length() == 0)) return;
        // The same notification updated again at once (some apps post it twice)
        String key = sbn.getKey() + "|" + text;
        long now = System.currentTimeMillis();
        if (key.equals(lastKey) && now - lastAt < 3000) return;
        lastKey = key;
        lastAt = now;
        JSONObject o = new JSONObject();
        try {
            o.put("t", "pnotif");
            o.put("app", appName(sbn.getPackageName()));
            o.put("title", cut(title, 120));
            o.put("text", cut(text, 600));
        } catch (JSONException e) {
            return;
        }
        Bridge.deliver(o);
    }

    private String appName(String pkg) {
        try {
            PackageManager pm = getPackageManager();
            ApplicationInfo ai = pm.getApplicationInfo(pkg, 0);
            return String.valueOf(pm.getApplicationLabel(ai));
        } catch (PackageManager.NameNotFoundException e) {
            return pkg;
        }
    }

    private static String cut(CharSequence s, int max) {
        if (s == null) return "";
        String v = s.toString();
        return v.length() > max ? v.substring(0, max) : v;
    }
}
