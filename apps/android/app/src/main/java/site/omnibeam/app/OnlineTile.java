package site.omnibeam.app;

import android.annotation.SuppressLint;
import android.app.PendingIntent;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.service.quicksettings.Tile;
import android.service.quicksettings.TileService;

/**
 * Quick settings tile "OmniBeam online" (swipe down from the top): on = this phone stays online and receives files,
 * off = like "Turn off" on the notification. Lit while KeepOnlineService runs.
 */
public class OnlineTile extends TileService {
    static void refresh(Context c) {
        try {
            requestListeningState(c, new ComponentName(c, OnlineTile.class));
        } catch (RuntimeException ignored) {
        }
    }

    @Override
    public void onStartListening() {
        Tile t = getQsTile();
        if (t == null) return;
        t.setState(KeepOnlineService.running ? Tile.STATE_ACTIVE : Tile.STATE_INACTIVE);
        t.updateTile();
    }

    @SuppressLint("StartActivityAndCollapseDeprecated")
    private void openApp() {
        Intent i = new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            if (Build.VERSION.SDK_INT >= 34) startActivityAndCollapse(PendingIntent.getActivity(this, 7101, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
            else startActivityAndCollapse(i);
        } catch (RuntimeException ignored) {
        }
    }

    @Override
    public void onClick() {
        if (KeepOnlineService.running) {
            startService(new Intent(this, KeepOnlineService.class).setAction(KeepOnlineService.ACTION_STOP));
        } else {
            KeepOnlineService.setWanted(this, true);
            KeepOnlineService.start(this);
            // Android may not let it start from here: then OmniBeam opens, which starts it
            new Handler(Looper.getMainLooper()).postDelayed(() -> {
                if (!KeepOnlineService.running) openApp();
            }, 1500);
        }
        Tile t = getQsTile();
        if (t != null) {
            t.setState(KeepOnlineService.running ? Tile.STATE_INACTIVE : Tile.STATE_ACTIVE);
            t.updateTile();
        }
    }
}
