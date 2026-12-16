package com.keepcape.plugin.capacitor;

import android.app.Activity;
import android.content.ClipData;
import android.content.ClipDescription;
import android.content.ClipboardManager;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.UriPermission;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.content.res.AssetFileDescriptor;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.ParcelFileDescriptor;
import android.os.Parcelable;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.util.Log;
import android.webkit.MimeTypeMap;

import androidx.activity.result.ActivityResult;
import androidx.annotation.Nullable;
import androidx.core.content.FileProvider;
import androidx.media3.common.util.UnstableApi;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Logger;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.play.core.review.ReviewInfo;
import com.google.android.play.core.review.ReviewManager;
import com.google.android.play.core.review.ReviewManagerFactory;
import com.keepcape.plugin.capacitor.alipay.AlipayHandler;
import com.keepcape.plugin.capacitor.fileserver.HttpFileServer;
import com.keepcape.plugin.capacitor.fileserver.IHttpFileServer;
import com.keepcape.plugin.capacitor.tts.ITextToSpeech;
import com.keepcape.plugin.capacitor.tts.TextToSpeech;

import org.json.JSONException;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.UUID;

@UnstableApi
@CapacitorPlugin(name = "KeepcapeCapacitor")
public class KeepcapeCapacitorPlugin extends Plugin implements INotifyListeners {
    private static final String GALLERY_ALBUM = "Keepcape";
    private static final String TAG = "KeepcapeOpenFile";
    private static final String XIAOMI_MARKET = "com.xiaomi.market";
    private static final String HEYTAP_MARKET = "com.heytap.market";
    private static final String OPPO_MARKET = "com.oppo.market";
    private static final String VIVO_MARKET = "com.bbk.appstore";
    private static final String HONOR_MARKET = "com.hihonor.appmarket";
    private static final long OPPO_MIN_VERSION = 84000L;
    private static final long VIVO_MIN_VERSION = 5020L;
    private static final int CN_STORE_REVIEW_REQUEST = 100;

    private KeepcapeCapacitor implementation;
    private IHttpFileServer httpFileServer;
    private ITextToSpeech iTextToSpeech;

    @Override
    public void load() {
        implementation = new KeepcapeCapacitor(getActivity());
        httpFileServer = new HttpFileServer(getActivity());
        iTextToSpeech = TextToSpeech.getInstance(this.getContext().getApplicationContext());
        iTextToSpeech.setNotifyListeners(this);
        iTextToSpeech.setAppInForeground(true);
    }

    @Override
    protected void handleOnPause() {
        super.handleOnPause();
        if (iTextToSpeech != null) {
            iTextToSpeech.setAppInForeground(false);
        }
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        if (iTextToSpeech != null) {
            iTextToSpeech.setAppInForeground(true);
        }
    }

    @Override
    protected void handleOnDestroy() {
        if (iTextToSpeech != null) {
            iTextToSpeech.shutdown();
        }
        super.handleOnDestroy();
    }

    @PluginMethod
    public void aliPay(PluginCall call) {
        getBridge().saveCall(call);
        AlipayHandler.getAliPayHandler(getBridge()).execute(call);
    }

    @PluginMethod
    public void weChatPay(PluginCall call) {
        String lastWeChatPayCallBackId = call.getCallbackId();
        getBridge().saveCall(call);
        WeChatHandler.initPayHandler(getBridge(), lastWeChatPayCallBackId);
        implementation.weChatPay(call);
    }

    @PluginMethod
    public void loginWeChat(PluginCall call) {
        String lastWeChatLoginCallBackId = call.getCallbackId();
        getBridge().saveCall(call);
        WeChatHandler.initLoginHandler(getBridge(), lastWeChatLoginCallBackId);
        implementation.loginWeChat(call);
    }

    @PluginMethod
    public void isWXAppInstalled(PluginCall call) {
        implementation.isWXAppInstalled(call);
    }

    @PluginMethod
    public void devicePixelRatio(PluginCall call) {
        getBridge().saveCall(call);
        implementation.devicePixelRatio(call);
    }

    @PluginMethod
    public void setSystemMenuDisabled(PluginCall call) {
        // Android 端暂不需要实现，直接返回成功
        // 如果将来需要在 Android 上实现类似功能，可以在这里添加实现
        call.resolve();
    }

    @PluginMethod
    public void clearSystemBarBackdrop(PluginCall call) {
        getBridge().executeOnMainThread(() -> {
            SystemBarBackdrop.clear(getActivity(), getBridge().getWebView());
            call.resolve();
        });
    }

    @PluginMethod
    public void copyImageToClipboard(PluginCall call) {
        String data = call.getString("data");
        String mimeType = call.getString("mimeType", "image/png");
        if (data == null || data.isEmpty()) {
            call.reject("Missing 'data' parameter");
            return;
        }
        if (mimeType == null || mimeType.isEmpty()) {
            mimeType = "image/png";
        }
        try {
            byte[] bytes = Base64.decode(data, Base64.DEFAULT);
            File cacheDir = new File(getContext().getCacheDir(), "clipboard");
            if (!cacheDir.exists() && !cacheDir.mkdirs()) {
                call.reject("Unable to create clipboard cache");
                return;
            }
            String extension = mimeType.contains("jpeg") || mimeType.contains("jpg") ? "jpg" : "png";
            File file = new File(cacheDir, "keepcape-clipboard." + extension);
            try (FileOutputStream out = new FileOutputStream(file)) {
                out.write(bytes);
            }
            String authority = getContext().getPackageName() + ".fileprovider";
            Uri uri = FileProvider.getUriForFile(getContext(), authority, file);
            ClipboardManager clipboard = (ClipboardManager) getContext().getSystemService(Context.CLIPBOARD_SERVICE);
            if (clipboard == null) {
                call.reject("Clipboard is unavailable");
                return;
            }
            ClipData clip = new ClipData(
                    new ClipDescription("image", new String[]{mimeType}),
                    new ClipData.Item(uri)
            );
            clipboard.setPrimaryClip(clip);
            call.resolve();
        } catch (Exception ex) {
            call.reject(ex.getMessage());
        }
    }

    @PluginMethod
    public void statUri(PluginCall call) {
        try {
            String url = call.getString("url");
            if (url == null || url.isEmpty()) {
                call.reject("Missing 'url' parameter");
                return;
            }
            Uri uri = Uri.parse(url);
            JSObject jsObject = new JSObject();
            jsObject.put("size", queryUriSize(uri));
            jsObject.put("name", getFileName(uri));
            call.resolve(jsObject);
        } catch (Exception ex) {
            call.reject(ex.getMessage());
        }
    }

    @PluginMethod
    public void copyFile(PluginCall call) {
        String url = call.getString("url");
        if (url == null || url.isEmpty()) {
            call.reject("Missing 'url' parameter");
            return;
        }
        try {
            String uri = copyFileToAppCache(url, call.getString("fileName"));
            JSObject result = new JSObject();
            result.put("uri", uri);
            call.resolve(result);
        } catch (Exception ex) {
            call.reject(ex.getMessage() != null ? ex.getMessage() : "Unable to copy the file");
        }
    }

    private String copyFileToAppCache(String url, String preferredName) throws IOException {
        Uri source = Uri.parse(url);
        String name = safeCopyFileName(
                preferredName != null && !preferredName.isEmpty() ? preferredName : getFileName(source)
        );
        File folder = new File(
                new File(new File(getContext().getFilesDir(), "keepcape"), "books"),
                UUID.randomUUID().toString()
        );
        if (!folder.mkdirs() && !folder.isDirectory()) {
            throw new IOException("Unable to create cache directory");
        }
        File target = new File(folder, name);
        try (InputStream input = openCopySource(source);
             OutputStream output = new FileOutputStream(target)) {
            if (input == null) {
                throw new IOException("Unable to open the file");
            }
            byte[] buffer = new byte[1024 * 1024];
            int read;
            while ((read = input.read(buffer)) != -1) {
                output.write(buffer, 0, read);
            }
        }
        return Uri.fromFile(target).toString();
    }

    @PluginMethod
    public void appendFile(PluginCall call) {
        String sourceUrl = call.getString("source");
        String destinationUrl = call.getString("destination");
        if (sourceUrl == null || sourceUrl.isEmpty() || destinationUrl == null || destinationUrl.isEmpty()) {
            call.reject("Missing file path");
            return;
        }
        try {
            long bytes = appendFile(Uri.parse(sourceUrl), Uri.parse(destinationUrl));
            JSObject result = new JSObject();
            result.put("bytes", bytes);
            call.resolve(result);
        } catch (Exception ex) {
            call.reject(ex.getMessage() != null ? ex.getMessage() : "Unable to append the file");
        }
    }

    private long appendFile(Uri source, Uri destination) throws IOException {
        File target = fileFromUri(destination);
        File parent = target.getParentFile();
        if (parent != null && !parent.exists() && !parent.mkdirs() && !parent.isDirectory()) {
            throw new IOException("Unable to create cache directory");
        }
        try (InputStream input = openCopySource(source);
             OutputStream output = new FileOutputStream(target, true)) {
            if (input == null) {
                throw new IOException("Unable to open the file");
            }
            byte[] buffer = new byte[1024 * 1024];
            long total = 0;
            int read;
            while ((read = input.read(buffer)) != -1) {
                output.write(buffer, 0, read);
                total += read;
            }
            return total;
        }
    }

    private File fileFromUri(Uri uri) throws IOException {
        String scheme = uri.getScheme();
        if (scheme == null || "file".equalsIgnoreCase(scheme)) {
            String path = uri.getPath();
            if (path == null || path.isEmpty()) {
                throw new IOException("Missing path");
            }
            return new File(path);
        }
        throw new IOException("Unable to open the file");
    }

    private InputStream openCopySource(Uri source) throws IOException {
        String scheme = source.getScheme();
        if (scheme == null || "file".equalsIgnoreCase(scheme)) {
            String path = source.getPath();
            if (path == null || path.isEmpty()) {
                throw new IOException("Missing path");
            }
            return new FileInputStream(path);
        }
        InputStream input = getContext().getContentResolver().openInputStream(source);
        if (input == null) {
            throw new IOException("Unable to open the file");
        }
        return input;
    }

    private String safeCopyFileName(String name) {
        if (name == null || name.isEmpty() || "unknown".equals(name)) {
            return "book";
        }
        String base = name.replace('\\', '/');
        int slash = base.lastIndexOf('/');
        if (slash >= 0 && slash < base.length() - 1) {
            base = base.substring(slash + 1);
        }
        base = base.replaceAll("[\\\\/:*?\"<>|]", "_").trim();
        return base.isEmpty() ? "book" : base;
    }

    @PluginMethod
    public void openFile(PluginCall call) {
        try {
            String url = call.getString("url");
            if (url == null || url.isEmpty()) {
                call.reject("Missing 'url' parameter");
                return;
            }
            OpenFileResult result = processOpenFileUri(Uri.parse(url), null);
            if (result == null) {
                call.reject("openFile failed to access source uri");
                return;
            }
            JSObject jsObject = new JSObject();
            jsObject.put("uri", result.filePath);
            jsObject.put("name", result.fileName);
            jsObject.put("mimeType", result.mimeType);
            call.resolve(jsObject);
        } catch (Exception ex) {
            call.reject(ex.getMessage());
        }
    }

    public boolean handleOpenFileIntent(Intent intent) {
        if (intent == null || intent.getData() == null) {
            return false;
        }
        OpenFileResult result = processOpenFileUri(intent.getData(), intent);
        if (result == null) {
            return false;
        }
        intent.setData(result.sourceUri);
        getActivity().setIntent(intent);
        JSObject jsObject = new JSObject();
        jsObject.put("uri", result.filePath);
        jsObject.put("name", result.fileName);
        jsObject.put("mimeType", result.mimeType);
        notifyListeners("openFile", jsObject);
        return true;
    }

    private OpenFileResult processOpenFileUri(Uri sourceUri, Intent intent) {
        if (sourceUri == null) {
            return null;
        }
        Log.i(TAG, "processOpenFileUri sourceUri=" + sourceUri + ", scheme=" + sourceUri.getScheme());
        ensureUriReadPermission(intent, sourceUri);
        String mimeType = getActivity().getContentResolver().getType(sourceUri);
        String fileName = getFileName(sourceUri);
        if (!(isEbookMimeType(mimeType) || isEbookExtension(fileName))) {
            return null;
        }
        String resolvedMimeType = mimeType;
        if (resolvedMimeType == null || resolvedMimeType.isEmpty()) {
            resolvedMimeType = resolveMimeType(sourceUri);
        }
        return new OpenFileResult(sourceUri, sourceUri.toString(), fileName, resolvedMimeType);
    }

    private static class OpenFileResult {
        private final Uri sourceUri;
        private final String filePath;
        private final String fileName;
        private final String mimeType;

        private OpenFileResult(Uri sourceUri, String filePath, String fileName, String mimeType) {
            this.sourceUri = sourceUri;
            this.filePath = filePath;
            this.fileName = fileName;
            this.mimeType = mimeType;
        }
    }

    @PluginMethod
    public void showFileInNativeApp(PluginCall call) {
        try {
            String url = call.getString("url");
            if (url == null || url.isEmpty()) {
                call.reject("Missing 'url' parameter");
                return;
            }
            Uri uri = toOpenableUri(url);
            String mimeType = resolveMimeType(uri);
            Intent intent = new Intent(Intent.ACTION_VIEW);
            intent.setDataAndType(uri, mimeType);
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            if ("content".equalsIgnoreCase(uri.getScheme())) {
                List<ResolveInfo> resolveInfos = getActivity()
                        .getPackageManager()
                        .queryIntentActivities(intent, 0);
                for (ResolveInfo resolveInfo : resolveInfos) {
                    getActivity().grantUriPermission(
                            resolveInfo.activityInfo.packageName,
                            uri,
                            Intent.FLAG_GRANT_READ_URI_PERMISSION
                    );
                }
            }
            if (intent.resolveActivity(getActivity().getPackageManager()) == null) {
                call.reject("No app found to open this file");
                return;
            }
            getActivity().startActivity(intent);
            call.resolve();
        } catch (Exception ex) {
            call.reject(ex.getMessage());
        }
    }

    private Uri toOpenableUri(String url) {
        Uri parsedUri = Uri.parse(url);
        String scheme = parsedUri.getScheme();
        if (scheme != null && scheme.equalsIgnoreCase("file")) {
            String rawPath = parsedUri.getPath();
            if (rawPath == null || rawPath.isEmpty()) {
                return parsedUri;
            }
            String decodedPath = Uri.decode(rawPath);
            File file = new File(decodedPath);
            if (!file.exists()) {
                file = new File(rawPath);
            }
            if (file.exists()) {
                String authority = getContext().getPackageName() + ".fileprovider";
                return FileProvider.getUriForFile(getContext(), authority, file);
            }
        }
        return parsedUri;
    }

    private void ensureUriReadPermission(Intent intent, Uri uri) {
        if (intent == null || uri == null) {
            return;
        }
        int flags = intent.getFlags();
        if ((flags & Intent.FLAG_GRANT_READ_URI_PERMISSION) != 0) {
            try {
                getActivity().grantUriPermission(getContext().getPackageName(), uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
            } catch (Exception ignored) {
            }
        }
    }

    private boolean isEbookMimeType(String mimeType) {
        if (mimeType == null) {
            return false;
        }
        return mimeType.startsWith("application/epub") ||
                mimeType.startsWith("application/pdf") ||
                mimeType.startsWith("application/x-mobipocket") ||
                mimeType.startsWith("application/x-mobi8") ||
                mimeType.startsWith("application/vnd.amazon") ||
                mimeType.startsWith("application/x-azw3") ||
                mimeType.startsWith("application/azw3") ||
                mimeType.startsWith("application/fb2") ||
                mimeType.startsWith("text/xml") ||
                mimeType.startsWith("application/x-fictionbook") ||
                mimeType.startsWith("text/plain");
    }

    private boolean isEbookExtension(String fileName) {
        if (fileName == null) {
            return false;
        }
        String normalized = fileName.toLowerCase(Locale.US);
        return normalized.endsWith(".epub") ||
                normalized.endsWith(".pdf") ||
                normalized.endsWith(".mobi") ||
                normalized.endsWith(".azw3") ||
                normalized.endsWith(".fb2") ||
                normalized.endsWith(".txt");
    }

    private long queryUriSize(Uri uri) {
        if (uri == null) {
            return 0;
        }
        ContentResolver contentResolver = getContext().getContentResolver();
        Cursor cursor = null;
        try {
            cursor = contentResolver.query(uri, new String[]{OpenableColumns.SIZE}, null, null, null);
            if (cursor != null && cursor.moveToFirst()) {
                int index = cursor.getColumnIndex(OpenableColumns.SIZE);
                if (index >= 0) {
                    long size = cursor.getLong(index);
                    if (size > 0) {
                        return size;
                    }
                }
            }
        } catch (Exception ignored) {
        } finally {
            if (cursor != null) {
                cursor.close();
            }
        }
        try (AssetFileDescriptor descriptor = contentResolver.openAssetFileDescriptor(uri, "r")) {
            if (descriptor != null) {
                long size = descriptor.getLength();
                if (size > 0) {
                    return size;
                }
            }
        } catch (Exception ignored) {
        }
        try (ParcelFileDescriptor descriptor = contentResolver.openFileDescriptor(uri, "r")) {
            if (descriptor != null) {
                long size = descriptor.getStatSize();
                if (size > 0) {
                    return size;
                }
            }
        } catch (Exception ignored) {
        }
        return 0;
    }

    private String getFileName(Uri uri) {
        String fileName = "unknown";
        if (uri == null) {
            return fileName;
        }
        ContentResolver contentResolver = getContext().getContentResolver();
        Cursor cursor = contentResolver.query(uri, null, null, null, null);
        if (cursor != null) {
            try {
                if (cursor.moveToFirst()) {
                    int index = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                    if (index >= 0) {
                        fileName = cursor.getString(index);
                    }
                }
            } finally {
                cursor.close();
            }
        }
        if ("unknown".equals(fileName)) {
            String lastPathSegment = uri.getLastPathSegment();
            if (lastPathSegment != null && !lastPathSegment.isEmpty()) {
                fileName = lastPathSegment;
            } else {
                fileName = uri.toString();
            }
        }
        return fileName;
    }

    private String resolveMimeType(Uri uri) {
        String mimeType = getActivity().getContentResolver().getType(uri);
        if (mimeType != null && !mimeType.isEmpty()) {
            return mimeType;
        }
        String extension = null;
        String lastSegment = uri.getLastPathSegment();
        if (lastSegment != null) {
            int lastDotIndex = lastSegment.lastIndexOf('.');
            if (lastDotIndex >= 0 && lastDotIndex < lastSegment.length() - 1) {
                extension = lastSegment.substring(lastDotIndex + 1);
            }
        }
        if (extension == null || extension.isEmpty()) {
            extension = MimeTypeMap.getFileExtensionFromUrl(uri.toString());
        }
        if (extension != null && !extension.isEmpty()) {
            String guessedMimeType = MimeTypeMap.getSingleton()
                    .getMimeTypeFromExtension(extension.toLowerCase(Locale.US));
            if (guessedMimeType != null && !guessedMimeType.isEmpty()) {
                return guessedMimeType;
            }
        }
        return "*/*";
    }

    @PluginMethod
    public void pickFiles(PluginCall call) {
        try {
            int limit = call.getInt("limit", 0);
            JSArray types = call.getArray("types", null);
            String[] parsedTypes = parseTypesOption(types);

            Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
            intent.setType("*/*");
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, limit == 0);
            if (parsedTypes != null && parsedTypes.length > 0) {
                intent.putExtra(Intent.EXTRA_MIME_TYPES, parsedTypes);
            }

            startActivityForResult(call, intent, "pickFilesResult");
        } catch (Exception ex) {
            String message = ex.getMessage();
//            Log.e(TAG, message);
            call.reject(message);
        }
    }

    @Nullable
    private String[] parseTypesOption(@Nullable JSArray types) {
        if (types == null) {
            return null;
        }
        try {
            List<String> typesList = types.toList();
            if (typesList.contains("text/csv")) {
                typesList.add("text/comma-separated-values");
            }
            return typesList.toArray(new String[0]);
        } catch (JSONException exception) {
            Logger.error("parseTypesOption failed.", exception);
            return null;
        }
    }

    @ActivityCallback
    private void pickFilesResult(PluginCall call, ActivityResult result) {
        try {
            if (call == null) {
                return;
            }
            boolean readData = call.getBoolean("readData", false);
            int resultCode = result.getResultCode();
            switch (resultCode) {
                case Activity.RESULT_OK:
                    JSObject callResult = createPickFilesResult(result.getData(), readData);
                    call.resolve(callResult);
                    break;
                case Activity.RESULT_CANCELED:
                    call.reject("ERROR_PICK_FILE_CANCELED");
                    break;
                default:
                    call.reject("ERROR_PICK_FILE_FAILED");
            }
        } catch (Exception ex) {
            String message = ex.getMessage();
//            Log.e(TAG, message);
            call.reject(message);
        }
    }

    private JSObject createPickFilesResult(@Nullable Intent data, boolean readData) {
        JSObject callResult = new JSObject();
        List<JSObject> filesResultList = new ArrayList<>();
        if (data == null) {
            callResult.put("files", JSArray.from(filesResultList));
            return callResult;
        }
        List<Uri> uris = new ArrayList<>();
        if (data.getClipData() == null && data.getData() == null && data.getExtras() != null) {
            Bundle bundle = data.getExtras();
            if (bundle.containsKey("selectedItems")) {
                ArrayList<Parcelable> selectedItems = bundle.getParcelableArrayList("selectedItems");
                if (selectedItems != null) {
                    for (Parcelable selectedItem : selectedItems) {
                        if (selectedItem instanceof Uri) {
                            uris.add((Uri) selectedItem);
                        }
                    }
                }
            }
        } else if (data.getClipData() == null) {
            Uri uri = data.getData();
            uris.add(uri);
        } else {
            for (int i = 0; i < data.getClipData().getItemCount(); i++) {
                Uri uri = data.getClipData().getItemAt(i).getUri();
                uris.add(uri);
            }
        }
        for (int i = 0; i < uris.size(); i++) {
            Uri uri = uris.get(i);
            if (uri == null) {
                continue;
            }
            JSObject fileResult = new JSObject();
//            if (readData) {
//                fileResult.put("data", implementation.getDataFromUri(uri));
//            }
//            Long duration = implementation.getDurationFromUri(uri);
//            if (duration != null) {
//                fileResult.put("duration", duration);
//            }
//            FileResolution resolution = implementation.getHeightAndWidthFromUri(uri);
//            if (resolution != null) {
//                fileResult.put("height", resolution.height);
//                fileResult.put("width", resolution.width);
//            }
//            fileResult.put("mimeType", implementation.getMimeTypeFromUri(uri));
//            Long modifiedAt = implementation.getModifiedAtFromUri(uri);
//            if (modifiedAt != null) {
//                fileResult.put("modifiedAt", modifiedAt);
//            }
//            fileResult.put("name", implementation.getNameFromUri(uri));
            fileResult.put("path", uri.toString());
            fileResult.put("name", getFileName(uri));
//            fileResult.put("size", implementation.getSizeFromUri(uri));
            filesResultList.add(fileResult);
        }
        takePersistableUriPermission(uris);
        callResult.put("files", JSArray.from(filesResultList.toArray()));
        return callResult;
    }

    private void takePersistableUriPermission(List<Uri> uris) {
        try {
            List<UriPermission> uriPermissions = getActivity().getContentResolver().getPersistedUriPermissions();
            List<String> uriStrings = new ArrayList<>();
            for (UriPermission uriPermission : uriPermissions) {
                uriStrings.add(uriPermission.getUri().toString());
            }
            for (Uri uri : uris) {
                if (!uriStrings.contains(uri.toString())) {
                    getActivity().getContentResolver().takePersistableUriPermission(
                            uri,
                            Intent.FLAG_GRANT_READ_URI_PERMISSION
                    );
                }
            }
        } catch (Exception ex) {
//            Log.i("mainException", ex.getMessage() != null ? ex.getMessage() : "");
        }
    }


    /// 文件访问 重写 capacitor-file-chunk 的实现 /////////
    @PluginMethod
    public void startServer(PluginCall call) {
        httpFileServer.startServer(call);
    }

    @PluginMethod
    public void stopServer(PluginCall call) {
        httpFileServer.stopServer(call);
    }

    @PluginMethod
    public void readFileChunk(PluginCall call) {
        httpFileServer.readFileChunk(call);
    }

    @PluginMethod
    public void isServerRunning(PluginCall call) {
        httpFileServer.isServerRunning(call);
    }

    // MARK: - TTS Player Methods

    @PluginMethod
    public void ttsProviderInitialize(PluginCall call) {
        iTextToSpeech.ttsProviderInitialize(call);
    }

    @PluginMethod
    public void ttsGetVoices(PluginCall call) {
        iTextToSpeech.ttsGetVoices(call);
    }

    @PluginMethod
    public void ttsSetSettings(PluginCall call) {
        iTextToSpeech.ttsSetSettings(call);
    }

    @PluginMethod
    public void ttsChangeProviderOptions(PluginCall call) {
        iTextToSpeech.ttsChangeProviderOptions(call);
    }

    @PluginMethod
    public void ttsPlayerSetMetaData(PluginCall call) {
        iTextToSpeech.ttsPlayerSetMetaData(call);
    }

    @PluginMethod
    public void ttsPlayerStartPlay(PluginCall call) {
        iTextToSpeech.ttsPlayerStartPlay(call);
    }

    @PluginMethod
    public void ttsPlayerAction(PluginCall call) {
        iTextToSpeech.ttsPlayerAction(call);
    }

    @PluginMethod
    public void ttsPlayerGetState(PluginCall call) {
        iTextToSpeech.ttsPlayerGetState(call);
    }

    @PluginMethod
    public void ttsSynthesizeClip(PluginCall call) {
        iTextToSpeech.ttsSynthesizeClip(call);
    }

    @PluginMethod
    public void ttsProviderDispose(PluginCall call) {
        call.resolve();
    }

    @PluginMethod
    public void resetTextAudios(PluginCall call) {
        iTextToSpeech.resetTextAudios(call);
    }

    @PluginMethod
    public void ttsPlayerDispose(PluginCall call) {
        call.resolve();
    }

    @PluginMethod
    public void ttsDispose(PluginCall call) {
        iTextToSpeech.ttsDispose(call);
    }

    @PluginMethod
    public void saveImageToGallery(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            call.reject("Saving images to the gallery is not supported on this Android version");
            return;
        }
        writeImageToPublicGallery(call);
    }

    private void writeImageToPublicGallery(PluginCall call) {
        String data = call.getString("data");
        String mimeType = call.getString("mimeType", "image/png");
        String fileName = call.getString("fileName", "Keepcape");
        if (data == null || data.isEmpty()) {
            call.reject("Missing 'data' parameter");
            return;
        }
        if (mimeType == null || mimeType.isEmpty()) {
            mimeType = "image/png";
        }
        int comma = data.indexOf(',');
        if (data.startsWith("data:") && comma >= 0) {
            data = data.substring(comma + 1);
        }
        String displayName = galleryDisplayName(fileName, mimeType);
        try {
            byte[] bytes = Base64.decode(data, Base64.DEFAULT);
            Uri uri = insertGalleryImage(bytes, displayName, mimeType);
            JSObject result = new JSObject();
            result.put("uri", uri.toString());
            call.resolve(result);
        } catch (Exception ex) {
            call.reject("Unable to save image to gallery: " + ex.getMessage());
        }
    }

    private Uri insertGalleryImage(byte[] bytes, String displayName, String mimeType) throws IOException {
        ContentResolver resolver = getContext().getContentResolver();
        ContentValues values = new ContentValues();
        values.put(MediaStore.Images.Media.DISPLAY_NAME, displayName);
        values.put(MediaStore.Images.Media.MIME_TYPE, mimeType);
        values.put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/" + GALLERY_ALBUM);
        values.put(MediaStore.Images.Media.IS_PENDING, 1);
        Uri uri = resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values);
        if (uri == null) {
            throw new IOException("MediaStore insert returned no uri");
        }
        try (OutputStream out = resolver.openOutputStream(uri)) {
            if (out == null) {
                resolver.delete(uri, null, null);
                throw new IOException("Unable to open gallery image");
            }
            out.write(bytes);
        } catch (Exception ex) {
            resolver.delete(uri, null, null);
            if (ex instanceof IOException) {
                throw (IOException) ex;
            }
            throw new IOException(ex.getMessage(), ex);
        }
        values.clear();
        values.put(MediaStore.Images.Media.IS_PENDING, 0);
        resolver.update(uri, values, null, null);
        return uri;
    }

    private String galleryDisplayName(String fileName, String mimeType) {
        String safeName = fileName == null ? "" : fileName.replace('\\', '_').replace('/', '_').trim();
        if (safeName.isEmpty() || ".".equals(safeName) || "..".equals(safeName)) {
            safeName = GALLERY_ALBUM;
        }
        String extension = imageExtension(mimeType);
        if (!safeName.toLowerCase(Locale.US).endsWith("." + extension)) {
            safeName = safeName + "." + extension;
        }
        return safeName;
    }

    private String imageExtension(String mimeType) {
        String normalized = mimeType.toLowerCase(Locale.US);
        if (normalized.contains("jpeg") || normalized.contains("jpg")) {
            return "jpg";
        }
        if (normalized.contains("gif")) {
            return "gif";
        }
        if (normalized.contains("webp")) {
            return "webp";
        }
        if (normalized.contains("bmp")) {
            return "bmp";
        }
        return "png";
    }

    @PluginMethod
    public void openCnStoreReview(PluginCall call) {
        Activity activity = getActivity();
        if (activity == null) {
            call.reject("Activity is not available");
            return;
        }
        String brand = deviceBrand();
        String packageName = activity.getPackageName();
        try {
            if (matchesBrand(brand, "xiaomi", "redmi", "poco")) {
                openStore(activity, Uri.parse("market://comments?id=" + packageName), XIAOMI_MARKET, false);
            } else if (matchesBrand(brand, "oppo", "oneplus", "realme")) {
                openOppoStore(activity, packageName);
            } else if (matchesBrand(brand, "vivo", "iqoo")) {
                if (storeVersionCode(activity, VIVO_MARKET) < VIVO_MIN_VERSION) {
                    call.reject("Store review is not available");
                    return;
                }
                openStore(
                        activity,
                        Uri.parse("market://details?id=" + packageName + "&th_name=need_comment"),
                        VIVO_MARKET,
                        false
                );
            } else if (matchesBrand(brand, "honor", "honour")) {
                openStore(activity, Uri.parse("honormarket://details?id=" + packageName), HONOR_MARKET, false);
            } else {
                call.reject("Store review is not available");
                return;
            }
            call.resolve();
        } catch (ActivityNotFoundException error) {
            call.reject("Store review is not available");
        }
    }

    private String deviceBrand() {
        String manufacturer = Build.MANUFACTURER == null ? "" : Build.MANUFACTURER.toLowerCase(Locale.US);
        String brand = Build.BRAND == null ? "" : Build.BRAND.toLowerCase(Locale.US);
        return manufacturer + " " + brand;
    }

    private boolean matchesBrand(String value, String... keys) {
        for (String key : keys) {
            if (value.contains(key)) {
                return true;
            }
        }
        return false;
    }

    private long storeVersionCode(Context context, String packageName) {
        try {
            PackageInfo info = context.getPackageManager().getPackageInfo(packageName, 0);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                return info.getLongVersionCode();
            }
            return info.versionCode;
        } catch (PackageManager.NameNotFoundException error) {
            return -1;
        }
    }

    private void openOppoStore(Activity activity, String packageName) {
        Uri uri = Uri.parse("oaps://mk/developer/comment?pkg=" + packageName);
        if (storeVersionCode(activity, HEYTAP_MARKET) >= OPPO_MIN_VERSION) {
            openStore(activity, uri, HEYTAP_MARKET, true);
            return;
        }
        if (storeVersionCode(activity, OPPO_MARKET) >= OPPO_MIN_VERSION) {
            openStore(activity, uri, OPPO_MARKET, true);
            return;
        }
        throw new ActivityNotFoundException("Store review is not available");
    }

    private void openStore(Activity activity, Uri uri, String storePackage, boolean forResult) {
        Intent intent = new Intent(Intent.ACTION_VIEW, uri);
        intent.setPackage(storePackage);
        intent.addCategory(Intent.CATEGORY_DEFAULT);
        if (forResult) {
            activity.startActivityForResult(intent, CN_STORE_REVIEW_REQUEST);
            return;
        }
        intent.addCategory(Intent.CATEGORY_BROWSABLE);
        activity.startActivity(intent);
    }

    @PluginMethod
    public void requestReview(PluginCall call) {
        Activity activity = getActivity();
        if (activity == null) {
            call.reject("Activity is not available");
            return;
        }
        ReviewManager manager = ReviewManagerFactory.create(getContext());
        manager.requestReviewFlow().addOnCompleteListener(requestTask -> {
            if (!requestTask.isSuccessful()) {
                Exception error = requestTask.getException();
                call.reject(error != null ? error.getMessage() : "Review request failed");
                return;
            }
            ReviewInfo reviewInfo = requestTask.getResult();
            manager.launchReviewFlow(activity, reviewInfo).addOnCompleteListener(flowTask -> {
                call.resolve();
            });
        });
    }

    public void notifyListeners(String eventName, JSObject data) {
        super.notifyListeners(eventName, data);
    }

    public boolean hasListeners(String eventName) {
        return super.hasListeners(eventName);
    }
}
