package site.omnibeam.app;

import android.annotation.SuppressLint;
import android.app.DownloadManager;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.MutableContextWrapper;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.Message;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.GeolocationPermissions;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.Set;

/**
 * The one WebView with omnibeam.site in it. It lives as long as the app's process, not as long as the screen:
 * MainActivity shows it while open, and KeepOnlineService keeps the process (and so the page and its connection)
 * running when the screen is closed. A MutableContextWrapper lets it switch between the open screen (for dialogs,
 * the file picker and permission prompts) and the application.
 */
final class Web {
    static final String HOST = "omnibeam.site";
    static final String ORIGIN = "https://omnibeam.site";
    static final String START = ORIGIN + "/";
    private static final Set<String> ORIGINS = Collections.singleton(ORIGIN);

    private static WebView view;
    private static MutableContextWrapper ctx;
    private static Context app;
    private static boolean startScript;
    private static String shim;
    static Bridge bridge;
    static MainActivity activity; // the open screen, or null

    private Web() {}

    static WebView peek() {
        return view;
    }

    static WebView get(Context c) {
        if (view != null) return view;
        app = c.getApplicationContext();
        ctx = new MutableContextWrapper(activity != null ? activity : app);
        view = new WebView(ctx);
        setup();
        view.loadUrl(START);
        return view;
    }

    static void attach(MainActivity a) {
        activity = a;
        if (ctx != null) ctx.setBaseContext(a);
    }

    static void detach(MainActivity a) {
        if (activity != a) return;
        activity = null;
        if (view == null) return;
        ViewGroup parent = (ViewGroup) view.getParent();
        if (parent != null) parent.removeView(view);
        ctx.setBaseContext(app);
        // Nobody keeps it online ("Turn off" was tapped): the page goes away with the screen
        if (!KeepOnlineService.running) shutDown();
    }

    /** Offline: the page and its connection go away (the next open loads it again). */
    static void shutDown() {
        if (view == null || activity != null) return;
        view.destroy();
        view = null;
        bridge = null;
    }

    static void eval(String js) {
        if (view != null) view.evaluateJavascript(js, null);
    }

    @SuppressLint("SetJavaScriptEnabled")
    private static void setup() {
        WebSettings s = view.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setSupportMultipleWindows(true);
        s.setJavaScriptCanOpenWindowsAutomatically(true);
        // The site knows it runs in the app (app.js IN_APP): it stays online when hidden and saves files through it
        s.setUserAgentString(s.getUserAgentString() + " OmniBeamApp/" + BuildConfig.VERSION_NAME);
        CookieManager.getInstance().setAcceptCookie(true);
        // Hidden is fine: don't let Android pause or kill the page's process before others
        if (Build.VERSION.SDK_INT >= 26) view.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
        view.setBackgroundColor(0xffe6e9f0);

        shim = asset("omnibeam-app.js");
        // The page talks to the app only from omnibeam.site itself (not from frames of other sites)
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            bridge = new Bridge(app);
            WebViewCompat.addWebMessageListener(view, "OmniBeamNative", ORIGINS, bridge);
        }
        startScript = WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT);
        if (startScript) WebViewCompat.addDocumentStartJavaScript(view, shim, ORIGINS);

        view.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                return r.isForMainFrame() && openOutside(r.getUrl());
            }

            @Override
            public void onPageStarted(WebView v, String url, Bitmap favicon) {
                // A new page: app.js says again when it listens (Bridge.deliver keeps messages until then)
                if (bridge != null) bridge.ready = false;
                // Older WebViews with no start scripts: as early as we can
                if (!startScript && url != null && url.startsWith(START)) v.evaluateJavascript(shim, null);
            }

            @Override
            public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail detail) {
                // The page's process crashed or was killed: start a new page rather than take the app down
                ViewGroup parent = (ViewGroup) v.getParent();
                if (parent != null) parent.removeView(v);
                v.destroy();
                if (view == v) {
                    view = null;
                    bridge = null;
                }
                if (activity != null) activity.showWeb();
                else if (KeepOnlineService.running) get(app);
                return true;
            }
        });

        view.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams params) {
                if (activity == null) return false;
                return activity.chooseFiles(cb, params);
            }

            @Override
            public void onPermissionRequest(PermissionRequest request) {
                if (activity == null || !ORIGIN.equals(stripSlash(request.getOrigin().toString()))) {
                    request.deny();
                    return;
                }
                activity.askPermissions(request);
            }

            @Override
            public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback cb) {
                if (activity == null || !ORIGIN.equals(stripSlash(origin))) cb.invoke(origin, false, false);
                else activity.askLocation(origin, cb);
            }

            // window.open / target=_blank: open the address in the browser (or here, for omnibeam.site pages)
            @Override
            public boolean onCreateWindow(WebView v, boolean dialog, boolean userGesture, Message resultMsg) {
                WebView probe = new WebView(v.getContext());
                probe.setWebViewClient(new WebViewClient() {
                    @Override
                    public boolean shouldOverrideUrlLoading(WebView p, WebResourceRequest r) {
                        Uri u = r.getUrl();
                        if (!openOutside(u)) view.loadUrl(u.toString());
                        p.destroy();
                        return true;
                    }
                });
                WebView.WebViewTransport t = (WebView.WebViewTransport) resultMsg.obj;
                t.setWebView(probe);
                resultMsg.sendToTarget();
                return true;
            }
        });

        // Ordinary downloads (share links, files on the site): Android's download manager, into Downloads/OmniBeam.
        // Files made in the page (blob:) are saved by the page through the Bridge instead (omnibeam-app.js).
        view.setDownloadListener((url, userAgent, disposition, mime, length) -> {
            if (url == null || !(url.startsWith("https://") || url.startsWith("http://"))) return;
            try {
                String name = URLUtil.guessFileName(url, disposition, mime);
                DownloadManager.Request r = new DownloadManager.Request(Uri.parse(url));
                r.setMimeType(mime);
                r.addRequestHeader("User-Agent", userAgent);
                String cookies = CookieManager.getInstance().getCookie(url);
                if (cookies != null) r.addRequestHeader("Cookie", cookies);
                r.setTitle(name);
                r.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                r.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, "OmniBeam/" + name);
                ((DownloadManager) app.getSystemService(Context.DOWNLOAD_SERVICE)).enqueue(r);
                Toast.makeText(app, name, Toast.LENGTH_SHORT).show();
            } catch (RuntimeException e) {
                openOutside(Uri.parse(url));
            }
        });
    }

    private static String stripSlash(String s) {
        return s != null && s.endsWith("/") ? s.substring(0, s.length() - 1) : s;
    }

    /** True when the address was handed to another app (the browser, mail, maps…), false to load it here. */
    static boolean openOutside(Uri u) {
        String scheme = u.getScheme();
        if (scheme == null) return false;
        if ("https".equals(scheme) && HOST.equals(u.getHost())) {
            String path = u.getPath();
            // The app's own download (an update): the browser downloads it and Android installs it
            if (path == null || !path.startsWith("/download/")) return false;
        }
        if ("blob".equals(scheme) || "data".equals(scheme) || "about".equals(scheme) || "javascript".equals(scheme)) return false;
        try {
            Intent i = "intent".equals(scheme) ? Intent.parseUri(u.toString(), Intent.URI_INTENT_SCHEME) : new Intent(Intent.ACTION_VIEW, u);
            i.addCategory(Intent.CATEGORY_BROWSABLE);
            i.setComponent(null);
            i.setSelector(null);
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            (activity != null ? activity : app).startActivity(i);
        } catch (ActivityNotFoundException | java.net.URISyntaxException e) {
            Toast.makeText(app, R.string.no_app, Toast.LENGTH_SHORT).show();
        }
        return true;
    }

    private static String asset(String name) {
        try (InputStream in = app.getAssets().open(name)) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            return out.toString(StandardCharsets.UTF_8.name());
        } catch (Exception e) {
            return "";
        }
    }
}
