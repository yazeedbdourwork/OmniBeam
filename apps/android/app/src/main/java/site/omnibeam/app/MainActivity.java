package site.omnibeam.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Parcelable;
import android.os.PowerManager;
import android.provider.Settings;
import android.view.ViewGroup;
import android.webkit.GeolocationPermissions;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebView;
import android.widget.FrameLayout;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

/**
 * The screen: shows the page (Web), starts KeepOnlineService so the page keeps running after this screen closes,
 * and does what needs a screen: the file picker, camera/microphone/location prompts, files from the Share menu,
 * a tapped notification, asking to run in the background, and telling about a new version. Also what the tiles,
 * the widget and the app icon's shortcuts open (2026-12-04): picking files to send (to one device from the widget),
 * Scan a QR code, Ring a device; and asking for the photos permission for New screenshots.
 */
public class MainActivity extends Activity {
    static final String EXTRA_NOTIFICATION = "notification";
    static final String EXTRA_ACT = "act";
    static final String EXTRA_DATA = "data";
    static final String EXTRA_NTAG = "ntag";
    static final String EXTRA_NID = "nid";
    static final String EXTRA_TO = "to";
    static final String ACTION_SEND_PICK = "site.omnibeam.app.SEND_PICK";
    static final String ACTION_SEND_TO = "site.omnibeam.app.SEND_TO";
    static final String ACTION_QR = "site.omnibeam.app.QR";
    static final String ACTION_RING = "site.omnibeam.app.RING";
    private static final int REQ_PICK = 14;
    private static final int REQ_PHOTOS = 15;
    private static final int REQ_SCREEN = 16;
    private static final int REQ_TREE = 17;
    private static final int REQ_CALLS = 18;
    private static final int REQ_CALL_LOG = 41;
    private static final int REQ_MEDIA = 19;
    private static final int REQ_TRASH = 20;
    /** On screen now (ScreenCast asks Android's screen-share question here, else from a notification). */
    boolean visible;
    private String pickTo = "";
    private static final int REQ_FILES = 10;
    private static final int REQ_PERMS = 11;
    private static final int REQ_LOCATION = 12;
    private static final int REQ_START = 13;
    private static final String VERSION_URL = "https://omnibeam.site/download/version.json";

    private FrameLayout root;
    private ValueCallback<Uri[]> fileCb;
    private PermissionRequest pendingRequest;
    private String locOrigin;
    private GeolocationPermissions.Callback locCb;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        root = new FrameLayout(this);
        setContentView(root);
        // While OmniBeam is on the screen, the screen stays on (Yazeed, 2026-12-03: it turned off after 20 seconds).
        // Android drops this by itself when the app is left or the power button is pressed; with the screen off the
        // app still receives (KeepOnlineService).
        getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        KeepOnlineService.setWanted(this, true);
        KeepOnlineService.start(this);
        showWeb();
        handle(getIntent());
        askStartPermissions();
        checkUpdate();
    }

    /** Puts the page on this screen (it may have been running in the background all along). */
    void showWeb() {
        Web.attach(this);
        WebView v = Web.get(this);
        ViewGroup parent = (ViewGroup) v.getParent();
        if (parent != null && parent != root) parent.removeView(v);
        if (v.getParent() == null) root.addView(v, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        if (Web.peek() == null) showWeb();
        handle(intent);
    }

    @Override
    protected void onResume() {
        super.onResume();
        visible = true;
        // "Turn off" was tapped earlier: opening the app goes online again
        if (!KeepOnlineService.running) KeepOnlineService.start(this);
    }

    @Override
    protected void onPause() {
        visible = false;
        super.onPause();
    }

    /** A paired computer wants to see this screen (ScreenCast): Android asks the person. */
    void askScreen() {
        try {
            android.media.projection.MediaProjectionManager mpm = (android.media.projection.MediaProjectionManager) getSystemService(MEDIA_PROJECTION_SERVICE);
            startActivityForResult(mpm.createScreenCaptureIntent(), REQ_SCREEN);
        } catch (RuntimeException e) {
            ScreenCast.answered(this, RESULT_CANCELED, null);
        }
    }

    private void handle(Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();
        if (ScreenCast.ACTION_ASK.equals(action)) {
            intent.setAction(null);
            askScreen();
            return;
        }
        if (intent.hasExtra(EXTRA_NOTIFICATION) && intent.hasExtra(EXTRA_ACT)) {
            // A message's notification or its Open chat / Open link button: app.js AppBridge.act
            int id = intent.getIntExtra(EXTRA_NOTIFICATION, 0);
            if (intent.hasExtra(EXTRA_NTAG)) {
                ((android.app.NotificationManager) getSystemService(NOTIFICATION_SERVICE)).cancel(intent.getStringExtra(EXTRA_NTAG), intent.getIntExtra(EXTRA_NID, 0));
            }
            String act = intent.getStringExtra(EXTRA_ACT);
            String data = intent.getStringExtra(EXTRA_DATA);
            try {
                Bridge.deliver(new JSONObject().put("t", "notif-act").put("id", id).put("act", act == null ? "" : act).put("text", "").put("data", data == null ? "" : data));
            } catch (org.json.JSONException ignored) {
            }
            intent.removeExtra(EXTRA_NOTIFICATION);
        } else if (intent.hasExtra(EXTRA_NOTIFICATION)) {
            int id = intent.getIntExtra(EXTRA_NOTIFICATION, 0);
            Web.eval("window.__omnibeamNotifClick && window.__omnibeamNotifClick(" + id + ")");
        } else if (ACTION_SEND_PICK.equals(action) || ACTION_SEND_TO.equals(action)) {
            // The Send tile, the Send files shortcut, or a device on the widget
            String to = intent.getStringExtra(EXTRA_TO);
            pickToSend(to == null ? "" : to);
            intent.setAction(null);
        } else if (ACTION_QR.equals(action) || ACTION_RING.equals(action)) {
            try {
                Bridge.deliver(new JSONObject().put("t", "action").put("name", ACTION_QR.equals(action) ? "qr" : "ring"));
            } catch (org.json.JSONException ignored) {
            }
            intent.setAction(null);
        } else if (Intent.ACTION_VIEW.equals(action) && intent.getData() != null) {
            Uri u = intent.getData();
            if ("https".equals(u.getScheme()) && Web.HOST.equals(u.getHost()) && Web.peek() != null) Web.peek().loadUrl(u.toString());
        } else if (Intent.ACTION_SEND.equals(action) || Intent.ACTION_SEND_MULTIPLE.equals(action)) {
            List<Uri> files = new ArrayList<>();
            if (Intent.ACTION_SEND.equals(action)) {
                Uri one = intent.getParcelableExtra(Intent.EXTRA_STREAM);
                if (one != null) files.add(one);
            } else {
                ArrayList<Parcelable> many = intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
                if (many != null) for (Parcelable p : many) if (p instanceof Uri) files.add((Uri) p);
            }
            CharSequence text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
            // Read them now, while this app may (Android lets the receiving screen read them)
            Bridge.share(files, text == null ? "" : text.toString(), "");
        }
    }

    @Override
    public void onBackPressed() {
        WebView v = Web.peek();
        if (v != null && v.canGoBack()) {
            v.goBack();
            return;
        }
        // Like the Home button: the page stays online behind
        moveTaskToBack(true);
    }

    @Override
    protected void onDestroy() {
        Web.detach(this);
        super.onDestroy();
    }

    /** The page's screen wake lock (navigator.wakeLock in omnibeam-app.js). */
    void keepScreenOn(boolean on) {
        // Already on for as long as the app is open (onCreate): nothing to switch off after a transfer
        if (on) getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    }

    // ---------- Permissions at start: notifications, saving on old phones ----------
    private void askStartPermissions() {
        List<String> want = new ArrayList<>();
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            want.add(Manifest.permission.POST_NOTIFICATIONS);
        }
        if (Build.VERSION.SDK_INT >= 23 && Build.VERSION.SDK_INT <= 28 && checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
            want.add(Manifest.permission.WRITE_EXTERNAL_STORAGE);
        }
        if (!want.isEmpty()) requestPermissions(want.toArray(new String[0]), REQ_START);
        else askBattery(false);
    }

    /** Asks Android to let OmniBeam run in the background (battery optimisation off): once, or when the page asks. */
    void askBattery(boolean again) {
        if (Build.VERSION.SDK_INT < 23) return;
        PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
        if (pm.isIgnoringBatteryOptimizations(getPackageName())) return;
        SharedPreferences prefs = getSharedPreferences("omnibeam", MODE_PRIVATE);
        // Without it Android puts the app to sleep when the screen is off: asked again every 3 days until allowed
        long asked = prefs.getLong("battery-asked-at", 0);
        if (!again && System.currentTimeMillis() - asked < 3 * 86400000L) return;
        prefs.edit().putLong("battery-asked-at", System.currentTimeMillis()).apply();
        String text = getString(R.string.battery_text);
        if ("samsung".equalsIgnoreCase(Build.MANUFACTURER)) text += "\n\n" + getString(R.string.battery_samsung);
        new AlertDialog.Builder(this)
                .setTitle(R.string.battery_title)
                .setMessage(text)
                .setPositiveButton(R.string.battery_yes, (d, w) -> {
                    try {
                        @SuppressLint("BatteryLife")
                        Intent i = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getPackageName()));
                        startActivity(i);
                    } catch (ActivityNotFoundException e) {
                        startActivity(new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS));
                    }
                })
                .setNegativeButton(R.string.not_now, null)
                .show();
    }

    // ---------- File picker ----------
    boolean chooseFiles(ValueCallback<Uri[]> cb, WebChromeClient.FileChooserParams params) {
        if (fileCb != null) fileCb.onReceiveValue(null);
        fileCb = cb;
        Intent i = params.createIntent();
        if (params.getMode() == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE) i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        try {
            startActivityForResult(i, REQ_FILES);
            return true;
        } catch (ActivityNotFoundException e) {
            fileCb = null;
            return false;
        }
    }

    // Files to send, picked here (the page can't open its own picker without a tap in it)
    private void pickToSend(String to) {
        pickTo = to;
        Intent i = new Intent(Intent.ACTION_GET_CONTENT).setType("*/*").addCategory(Intent.CATEGORY_OPENABLE)
                .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        try {
            startActivityForResult(Intent.createChooser(i, null), REQ_PICK);
        } catch (ActivityNotFoundException ignored) {
        }
    }

    /** A folder kept the same as on a computer (2026-12-12, SafFs): Android's own folder picker. */
    void pickFolder() {
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        try {
            startActivityForResult(i, REQ_TREE);
        } catch (ActivityNotFoundException e) {
            SafFs.picked(this, RESULT_CANCELED, null);
        }
    }

    /** Calls from a paired computer (2026-12-12, PhoneCtl dial): Android asks once to allow phone calls. */
    void askCalls() {
        if (checkSelfPermission(Manifest.permission.CALL_PHONE) != PackageManager.PERMISSION_GRANTED) requestPermissions(new String[]{Manifest.permission.CALL_PHONE}, REQ_CALLS);
    }

    /** Recent calls on a paired computer (2027-01-02, PhoneCtl log): reading the call log needs this once. */
    void askCallLog() {
        if (checkSelfPermission(Manifest.permission.READ_CALL_LOG) != PackageManager.PERMISSION_GRANTED) requestPermissions(new String[]{Manifest.permission.READ_CALL_LOG}, REQ_CALL_LOG);
    }

    /** Free up space (2026-12-13, FreeUp): reading the camera's photos and videos needs this once. */
    void askMedia() {
        runOnUiThread(() -> requestPermissions(FreeUp.permissions(), REQ_MEDIA));
    }

    /** Free up space: Android's own "Move to trash?" for the chosen photos and videos. */
    void askTrash(android.app.PendingIntent pi) {
        runOnUiThread(() -> {
            try {
                startIntentSenderForResult(pi.getIntentSender(), REQ_TRASH, null, 0, 0, 0);
            } catch (Exception e) {
                FreeUp.answered(false);
            }
        });
    }

    /** New screenshots were turned on in Settings, Apps: they need the photos permission. */
    void askPhotos() {
        if (ScreenshotWatcher.allowed(this)) {
            KeepOnlineService.shotsChanged();
            return;
        }
        requestPermissions(new String[]{ScreenshotWatcher.permission()}, REQ_PHOTOS);
    }

    private static Uri[] picked(int result, Intent data) {
        if (result != RESULT_OK || data == null) return null;
        if (data.getClipData() != null) {
            int n = data.getClipData().getItemCount();
            Uri[] all = new Uri[n];
            for (int k = 0; k < n; k++) all[k] = data.getClipData().getItemAt(k).getUri();
            return all;
        }
        return data.getData() != null ? new Uri[]{data.getData()} : null;
    }

    @Override
    protected void onActivityResult(int req, int result, Intent data) {
        super.onActivityResult(req, result, data);
        if (req == REQ_SCREEN) {
            ScreenCast.answered(this, result, data);
            return;
        }
        if (req == REQ_TREE) {
            SafFs.picked(this, result, data);
            return;
        }
        if (req == REQ_TRASH) {
            FreeUp.answered(result == RESULT_OK);
            return;
        }
        if (req == REQ_PICK) {
            Uri[] got = picked(result, data);
            if (got != null && got.length > 0) Bridge.share(java.util.Arrays.asList(got), "", pickTo);
            pickTo = "";
            return;
        }
        if (req != REQ_FILES || fileCb == null) return;
        fileCb.onReceiveValue(picked(result, data));
        fileCb = null;
    }

    // ---------- Camera, microphone, location ----------
    void askPermissions(PermissionRequest request) {
        List<String> want = new ArrayList<>();
        for (String r : request.getResources()) {
            if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r)) want.add(Manifest.permission.CAMERA);
            if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r)) want.add(Manifest.permission.RECORD_AUDIO);
        }
        List<String> missing = new ArrayList<>();
        for (String p : want) if (checkSelfPermission(p) != PackageManager.PERMISSION_GRANTED) missing.add(p);
        if (missing.isEmpty()) {
            request.grant(request.getResources());
            return;
        }
        if (pendingRequest != null) pendingRequest.deny();
        pendingRequest = request;
        requestPermissions(missing.toArray(new String[0]), REQ_PERMS);
    }

    void askLocation(String origin, GeolocationPermissions.Callback cb) {
        if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED) {
            cb.invoke(origin, true, false);
            return;
        }
        locOrigin = origin;
        locCb = cb;
        requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}, REQ_LOCATION);
    }

    @Override
    public void onRequestPermissionsResult(int req, String[] perms, int[] results) {
        super.onRequestPermissionsResult(req, perms, results);
        boolean all = results.length > 0;
        for (int r : results) all &= r == PackageManager.PERMISSION_GRANTED;
        if (req == REQ_PERMS && pendingRequest != null) {
            if (all) pendingRequest.grant(pendingRequest.getResources());
            else pendingRequest.deny();
            pendingRequest = null;
        } else if (req == REQ_LOCATION && locCb != null) {
            boolean any = false;
            for (int r : results) any |= r == PackageManager.PERMISSION_GRANTED;
            locCb.invoke(locOrigin, any, false);
            locCb = null;
        } else if (req == REQ_START) {
            askBattery(false);
        } else if (req == REQ_PHOTOS) {
            KeepOnlineService.shotsChanged();
        }
    }

    // ---------- New version ----------
    // At most once a day: omnibeam.site/download/version.json says which version is out. A newer one is offered;
    // the browser downloads it and Android installs it over this one (same signing key, everything stays).
    private void checkUpdate() {
        SharedPreferences prefs = getSharedPreferences("omnibeam", MODE_PRIVATE);
        long last = prefs.getLong("update-checked", 0);
        if (System.currentTimeMillis() - last < 86400000L) return;
        prefs.edit().putLong("update-checked", System.currentTimeMillis()).apply();
        new Thread(() -> {
            try {
                HttpURLConnection c = (HttpURLConnection) new URL(VERSION_URL).openConnection();
                c.setConnectTimeout(15000);
                c.setReadTimeout(15000);
                c.setInstanceFollowRedirects(true);
                if (c.getResponseCode() != 200) return;
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                try (InputStream in = c.getInputStream()) {
                    byte[] buf = new byte[4096];
                    int n;
                    while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                }
                JSONObject v = new JSONObject(out.toString(StandardCharsets.UTF_8.name()));
                int code = v.optInt("androidVersionCode");
                String name = v.optString("version");
                if (code > BuildConfig.VERSION_CODE) runOnUiThread(() -> offerUpdate(name));
            } catch (Exception ignored) {
                // No internet or no file yet: next time
            }
        }).start();
    }

    private void offerUpdate(String version) {
        if (isFinishing()) return;
        new AlertDialog.Builder(this)
                .setTitle(R.string.update_title)
                .setMessage(getString(R.string.update_text, version))
                .setPositiveButton(R.string.update_yes, (d, w) -> Web.openOutside(Uri.parse("https://omnibeam.site/download/android")))
                .setNegativeButton(R.string.not_now, null)
                .show();
    }
}
