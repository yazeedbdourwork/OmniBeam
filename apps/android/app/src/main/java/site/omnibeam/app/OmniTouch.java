package site.omnibeam.app;

import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.GestureDescription;
import android.content.Context;
import android.content.Intent;
import android.graphics.Path;
import android.graphics.Point;
import android.os.Build;
import android.view.Display;
import android.view.WindowManager;
import android.view.accessibility.AccessibilityEvent;

/**
 * "OmniBeam control" (2026-12-11): taps and swipes made on this phone's screen shown on a paired computer
 * (public/phone.js, PhoneCtl). Android only lets an app touch the screen through an Accessibility service that the
 * person turns on in the phone's Accessibility settings. It reads nothing on the screen (no window content, no
 * events used); it only makes the gestures and Back / Home / Recent apps, and only while the screen is shown.
 */
public class OmniTouch extends AccessibilityService {
    private static OmniTouch live;

    @Override
    protected void onServiceConnected() {
        live = this;
    }

    @Override
    public boolean onUnbind(Intent intent) {
        live = null;
        return super.onUnbind(intent);
    }

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {
    }

    @Override
    public void onInterrupt() {
    }

    static boolean on() {
        return live != null;
    }

    /** Only while this screen is shown to a computer. */
    private static boolean usable() {
        return live != null && ScreenCast.running;
    }

    private static Point size(Context c) {
        WindowManager wm = (WindowManager) c.getSystemService(Context.WINDOW_SERVICE);
        Point p = new Point();
        if (Build.VERSION.SDK_INT >= 30) {
            android.graphics.Rect r = wm.getCurrentWindowMetrics().getBounds();
            p.set(r.width(), r.height());
        } else {
            Display d = wm.getDefaultDisplay();
            d.getRealSize(p);
        }
        return p;
    }

    static boolean tap(Context c, double x, double y, boolean hold) {
        if (!usable()) return false;
        Point p = size(c);
        Path path = new Path();
        path.moveTo((float) (clamp(x) * (p.x - 1)), (float) (clamp(y) * (p.y - 1)));
        GestureDescription g = new GestureDescription.Builder().addStroke(new GestureDescription.StrokeDescription(path, 0, hold ? 800 : 60)).build();
        return live.dispatchGesture(g, null, null);
    }

    static boolean swipe(Context c, double x1, double y1, double x2, double y2, int ms) {
        if (!usable()) return false;
        Point p = size(c);
        Path path = new Path();
        path.moveTo((float) (clamp(x1) * (p.x - 1)), (float) (clamp(y1) * (p.y - 1)));
        path.lineTo((float) (clamp(x2) * (p.x - 1)), (float) (clamp(y2) * (p.y - 1)));
        long d = Math.max(80, Math.min(2000, ms));
        GestureDescription g = new GestureDescription.Builder().addStroke(new GestureDescription.StrokeDescription(path, 0, d)).build();
        return live.dispatchGesture(g, null, null);
    }

    static boolean key(String k) {
        if (!usable()) return false;
        switch (k) {
            case "back": return live.performGlobalAction(GLOBAL_ACTION_BACK);
            case "home": return live.performGlobalAction(GLOBAL_ACTION_HOME);
            case "recents": return live.performGlobalAction(GLOBAL_ACTION_RECENTS);
            default: return false;
        }
    }

    private static double clamp(double v) {
        return Double.isNaN(v) ? 0 : Math.max(0, Math.min(1, v));
    }
}
