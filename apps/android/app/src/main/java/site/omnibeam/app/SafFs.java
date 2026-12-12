package site.omnibeam.app;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.provider.DocumentsContract.Document;
import android.util.Base64;
import android.webkit.MimeTypeMap;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.InputStream;
import java.io.OutputStream;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * A folder on this phone kept the same as on a paired computer (2026-12-12, public/sync.js): the page's
 * showDirectoryPicker (omnibeam-app.js) works on a folder the person picks in Android's own folder picker, through
 * the Storage Access Framework. OmniBeam only gets that one folder (and what is in it), and keeps the right to it
 * until the person stops syncing.
 * The page asks {t:'fs', id, cmd} and gets {t:'fs-res', id, res}:
 *   pick                          Android's folder picker -> { ok, tree, doc, name }
 *   ok {tree}                     whether OmniBeam may still use that folder
 *   list {tree, doc}              what is in a folder -> { items: [{ n, d, dir, s, m }] }
 *   read {tree, doc, off, len}    part of a file (base64) -> { b64, eof }
 *   dir {tree, doc, name}         a folder in it (made if missing) -> { doc }
 *   file {tree, doc, name}        a file in it (made if missing) -> { doc }
 *   write {tree, doc, b64, first} writes a part (first: from the start, else added at the end)
 *   stat {tree, doc}              -> { s, m }
 *   forget {tree}                 gives the folder back (stop syncing)
 */
final class SafFs {
    private static final ExecutorService disk = Executors.newSingleThreadExecutor();
    private static final int MAX_READ = 768 * 1024;
    static int pickId = -1;

    private SafFs() {}

    static void handle(Context app, Bridge b, int id, JSONObject cmd) {
        String a = cmd == null ? "" : cmd.optString("a");
        if ("pick".equals(a)) {
            MainActivity act = Web.activity;
            if (act == null) {
                answer(b, id, fail("app"));
                return;
            }
            pickId = id;
            act.runOnUiThread(act::pickFolder);
            return;
        }
        disk.execute(() -> {
            JSONObject res;
            try {
                res = run(app, a, cmd);
            } catch (Exception e) {
                res = fail("error");
            }
            answer(b, id, res);
        });
    }

    /** Android's folder picker answered (MainActivity). */
    static void picked(Activity act, int result, Intent data) {
        int id = pickId;
        pickId = -1;
        Bridge b = Web.bridge;
        if (b == null || id < 0) return;
        Uri tree = result == Activity.RESULT_OK && data != null ? data.getData() : null;
        if (tree == null) {
            answer(b, id, fail("cancel"));
            return;
        }
        JSONObject res = new JSONObject();
        try {
            act.getContentResolver().takePersistableUriPermission(tree, Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            String doc = DocumentsContract.getTreeDocumentId(tree);
            res.put("ok", true);
            res.put("tree", tree.toString());
            res.put("doc", doc);
            res.put("name", name(act, tree, doc));
        } catch (Exception e) {
            res = fail("error");
        }
        answer(b, id, res);
    }

    private static JSONObject run(Context app, String a, JSONObject cmd) throws Exception {
        ContentResolver cr = app.getContentResolver();
        Uri tree = Uri.parse(cmd.optString("tree"));
        if (!allowed(app, tree)) return fail("perm");
        String doc = cmd.optString("doc");
        JSONObject res = new JSONObject();
        switch (a) {
            case "ok":
                break;
            case "list": {
                JSONArray items = new JSONArray();
                Uri kids = DocumentsContract.buildChildDocumentsUriUsingTree(tree, doc);
                try (Cursor c = cr.query(kids, new String[]{Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME, Document.COLUMN_MIME_TYPE, Document.COLUMN_SIZE, Document.COLUMN_LAST_MODIFIED}, null, null, null)) {
                    while (c != null && c.moveToNext() && items.length() < 20000) {
                        JSONObject it = new JSONObject();
                        it.put("d", c.getString(0));
                        it.put("n", c.getString(1));
                        it.put("dir", Document.MIME_TYPE_DIR.equals(c.getString(2)));
                        it.put("s", c.isNull(3) ? 0 : c.getLong(3));
                        it.put("m", c.isNull(4) ? 0 : c.getLong(4));
                        items.put(it);
                    }
                }
                res.put("items", items);
                break;
            }
            case "read": {
                long off = Math.max(0, cmd.optLong("off"));
                int len = Math.max(1, Math.min(MAX_READ, cmd.optInt("len", MAX_READ)));
                Uri u = DocumentsContract.buildDocumentUriUsingTree(tree, doc);
                byte[] buf = new byte[len];
                int got = 0;
                try (InputStream in = cr.openInputStream(u)) {
                    if (in == null) return fail("read");
                    long skip = off;
                    while (skip > 0) {
                        long n = in.skip(skip);
                        if (n <= 0) break;
                        skip -= n;
                    }
                    while (got < len) {
                        int n = in.read(buf, got, len - got);
                        if (n < 0) break;
                        got += n;
                    }
                }
                res.put("b64", Base64.encodeToString(buf, 0, got, Base64.NO_WRAP));
                res.put("eof", got < len);
                break;
            }
            case "dir":
            case "file": {
                String name = cmd.optString("name");
                if (name.isEmpty() || name.contains("/") || name.equals(".") || name.equals("..")) return fail("name");
                boolean dir = "dir".equals(a);
                String found = child(cr, tree, doc, name, dir);
                if (found == null) {
                    if (!cmd.optBoolean("create", true)) return fail("missing");
                    String mime = dir ? Document.MIME_TYPE_DIR : mimeOf(name);
                    Uri made = DocumentsContract.createDocument(cr, DocumentsContract.buildDocumentUriUsingTree(tree, doc), mime, name);
                    if (made == null) return fail("make");
                    found = DocumentsContract.getDocumentId(made);
                }
                res.put("doc", found);
                break;
            }
            case "write": {
                byte[] data = Base64.decode(cmd.optString("b64"), Base64.NO_WRAP);
                Uri u = DocumentsContract.buildDocumentUriUsingTree(tree, doc);
                try (OutputStream out = cr.openOutputStream(u, cmd.optBoolean("first") ? "wt" : "wa")) {
                    if (out == null) return fail("write");
                    out.write(data);
                }
                break;
            }
            case "stat": {
                Uri u = DocumentsContract.buildDocumentUriUsingTree(tree, doc);
                try (Cursor c = cr.query(u, new String[]{Document.COLUMN_SIZE, Document.COLUMN_LAST_MODIFIED}, null, null, null)) {
                    if (c == null || !c.moveToFirst()) return fail("missing");
                    res.put("s", c.isNull(0) ? 0 : c.getLong(0));
                    res.put("m", c.isNull(1) ? 0 : c.getLong(1));
                }
                break;
            }
            case "forget":
                cr.releasePersistableUriPermission(tree, android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION | android.content.Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
                break;
            default:
                return fail("what");
        }
        res.put("ok", true);
        return res;
    }

    private static boolean allowed(Context app, Uri tree) {
        for (android.content.UriPermission p : app.getContentResolver().getPersistedUriPermissions()) {
            if (p.getUri().equals(tree) && p.isReadPermission() && p.isWritePermission()) return true;
        }
        return false;
    }

    private static String child(ContentResolver cr, Uri tree, String doc, String name, boolean dir) {
        Uri kids = DocumentsContract.buildChildDocumentsUriUsingTree(tree, doc);
        try (Cursor c = cr.query(kids, new String[]{Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME, Document.COLUMN_MIME_TYPE}, null, null, null)) {
            while (c != null && c.moveToNext()) {
                if (name.equals(c.getString(1)) && dir == Document.MIME_TYPE_DIR.equals(c.getString(2))) return c.getString(0);
            }
        }
        return null;
    }

    private static String name(Context app, Uri tree, String doc) {
        try (Cursor c = app.getContentResolver().query(DocumentsContract.buildDocumentUriUsingTree(tree, doc), new String[]{Document.COLUMN_DISPLAY_NAME}, null, null, null)) {
            if (c != null && c.moveToFirst()) return c.getString(0);
        } catch (Exception ignored) {
        }
        return "Folder";
    }

    private static String mimeOf(String name) {
        int dot = name.lastIndexOf('.');
        String type = dot > 0 ? MimeTypeMap.getSingleton().getMimeTypeFromExtension(name.substring(dot + 1).toLowerCase()) : null;
        // Saved under its own name: Android adds no extension for this type
        return type != null ? type : "application/octet-stream";
    }

    private static JSONObject fail(String why) {
        JSONObject o = new JSONObject();
        try {
            o.put("ok", false);
            o.put("why", why);
        } catch (JSONException ignored) {
        }
        return o;
    }

    static void answer(Bridge b, int id, JSONObject res) {
        JSONObject o = new JSONObject();
        try {
            o.put("t", "fs-res");
            o.put("id", id);
            o.put("res", res);
        } catch (JSONException e) {
            return;
        }
        b.send(o);
    }
}
