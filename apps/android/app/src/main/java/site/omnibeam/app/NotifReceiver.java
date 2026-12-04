package site.omnibeam.app;

import android.app.NotificationManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;

import androidx.core.app.RemoteInput;

import org.json.JSONException;
import org.json.JSONObject;

/**
 * The buttons on a message's notification that work without opening the app (Bridge.addAction): Reply with the text
 * typed in the notification, Save the files that arrived, Stop ringing. The page (kept running by KeepOnlineService)
 * does it: app.js AppBridge.act.
 */
public class NotifReceiver extends BroadcastReceiver {
    static final String ACTION = "site.omnibeam.app.NOTIF_ACT";
    static final String KEY_TEXT = "text";

    static Intent intent(Context c, int id, String act, String data, String ntag, int nid) {
        return new Intent(c, NotifReceiver.class).setAction(ACTION)
                .putExtra("id", id).putExtra("act", act).putExtra("data", data)
                .putExtra("ntag", ntag).putExtra("nid", nid);
    }

    @Override
    public void onReceive(Context c, Intent i) {
        if (!ACTION.equals(i.getAction())) return;
        String text = "";
        Bundle typed = RemoteInput.getResultsFromIntent(i);
        if (typed != null && typed.getCharSequence(KEY_TEXT) != null) text = typed.getCharSequence(KEY_TEXT).toString().trim();
        // The notification goes (also ends the "sending" spinner Android shows after a typed reply)
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        String ntag = i.getStringExtra("ntag");
        nm.cancel(ntag == null ? "page" : ntag, i.getIntExtra("nid", 0));
        String act = i.getStringExtra("act");
        if ("reply".equals(act) && text.isEmpty()) return;
        // The page may have gone (OmniBeam was turned off): it starts, and gets this once it is ready
        if (Web.peek() == null) KeepOnlineService.start(c);
        try {
            Bridge.deliver(new JSONObject().put("t", "notif-act").put("id", i.getIntExtra("id", 0))
                    .put("act", act == null ? "" : act).put("text", text).put("data", i.getStringExtra("data") == null ? "" : i.getStringExtra("data")));
        } catch (JSONException ignored) {
        }
    }
}
