package site.omnibeam.app;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.view.View;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * The home-screen widget: your paired devices, a green dot on those online now. Tapping one picks files and sends
 * them to it (MainActivity ACTION_SEND_TO); tapping the title opens OmniBeam. The page tells the list whenever it
 * changes (Bridge "devices", from app.js AppBridge.devices); it is kept, so the widget shows it after a restart too.
 */
public class DevicesWidget extends AppWidgetProvider {
    private static final String PREFS = "omnibeam";
    private static final String KEY = "devices";
    private static final int[] ROWS = {R.id.w_row0, R.id.w_row1, R.id.w_row2, R.id.w_row3};
    private static final int[] DOTS = {R.id.w_dot0, R.id.w_dot1, R.id.w_dot2, R.id.w_dot3};
    private static final int[] NAMES = {R.id.w_name0, R.id.w_name1, R.id.w_name2, R.id.w_name3};

    static void save(Context c, JSONArray list) {
        String now = list == null ? "[]" : list.toString();
        if (now.equals(c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, ""))) return;
        c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY, now).apply();
        updateAll(c);
    }

    static void updateAll(Context c) {
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        if (m == null) return;
        int[] ids = m.getAppWidgetIds(new ComponentName(c, DevicesWidget.class));
        if (ids.length > 0) for (int id : ids) m.updateAppWidget(id, views(c));
    }

    @Override
    public void onUpdate(Context c, AppWidgetManager m, int[] ids) {
        for (int id : ids) m.updateAppWidget(id, views(c));
    }

    private static int flags() {
        return PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
    }

    private static RemoteViews views(Context c) {
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_devices);
        Intent open = new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        v.setOnClickPendingIntent(R.id.w_head, PendingIntent.getActivity(c, 7000, open, flags()));
        JSONArray list;
        try {
            list = new JSONArray(c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, "[]"));
        } catch (Exception e) {
            list = new JSONArray();
        }
        boolean on = KeepOnlineService.running || KeepOnlineService.wanted(c);
        int shown = 0;
        for (int i = 0; i < ROWS.length; i++) {
            JSONObject d = list.optJSONObject(i);
            if (d == null || d.optString("id").isEmpty()) {
                v.setViewVisibility(ROWS[i], View.GONE);
                continue;
            }
            shown++;
            v.setViewVisibility(ROWS[i], View.VISIBLE);
            v.setTextViewText(NAMES[i], d.optString("name", "?"));
            v.setTextColor(DOTS[i], on && d.optBoolean("online") ? 0xff22c55e : 0xff9ca3af);
            Intent send = new Intent(c, MainActivity.class).setAction(MainActivity.ACTION_SEND_TO)
                    .putExtra(MainActivity.EXTRA_TO, d.optString("id"))
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            v.setOnClickPendingIntent(ROWS[i], PendingIntent.getActivity(c, 7001 + i, send, flags()));
        }
        v.setTextViewText(R.id.w_hint, c.getString(!on ? R.string.widget_off : shown == 0 ? R.string.widget_empty : R.string.widget_hint));
        return v;
    }
}
