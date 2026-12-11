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

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        if (sbn == null || !wanted(this)) return;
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
