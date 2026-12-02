package site.omnibeam.app;

import android.app.Application;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.os.Build;

/** Makes the notification channels once: the quiet "online" one, files and messages, saved files. */
public class OmniApp extends Application {
    static final String CH_ONLINE = "online";
    static final String CH_MESSAGES = "messages";
    static final String CH_SAVED = "saved";

    @Override
    public void onCreate() {
        super.onCreate();
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = getSystemService(NotificationManager.class);
        NotificationChannel online = new NotificationChannel(CH_ONLINE, getString(R.string.online_channel), NotificationManager.IMPORTANCE_MIN);
        online.setShowBadge(false);
        nm.createNotificationChannel(online);
        nm.createNotificationChannel(new NotificationChannel(CH_MESSAGES, getString(R.string.messages_channel), NotificationManager.IMPORTANCE_HIGH));
        NotificationChannel saved = new NotificationChannel(CH_SAVED, getString(R.string.saved_channel), NotificationManager.IMPORTANCE_LOW);
        nm.createNotificationChannel(saved);
    }
}
