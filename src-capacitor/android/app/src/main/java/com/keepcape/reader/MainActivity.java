package com.keepcape.reader;

import android.annotation.SuppressLint;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.net.Uri;
import android.os.Bundle;
import android.util.Log;
import android.view.View;
import android.webkit.WebView;

import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;

import com.getcapacitor.BridgeActivity;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginHandle;
import com.keepcape.plugin.capacitor.KeepcapeCapacitorPlugin;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

import ee.forgr.capacitor.social.login.GoogleProvider;
import ee.forgr.capacitor.social.login.ModifiedMainActivityForSocialLoginPlugin;
import ee.forgr.capacitor.social.login.SocialLoginPlugin;

public class MainActivity extends BridgeActivity implements ModifiedMainActivityForSocialLoginPlugin {
    // https://issues.chromium.org/issues/40699457
    private static final int WEBVIEW_VERSION_WITH_SAFE_AREA_CORE_FIX = 140;
    // https://issues.chromium.org/issues/457682720
    private static final int WEBVIEW_VERSION_WITH_SAFE_AREA_KEYBOARD_FIX = 144;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
//        WebView.setWebContentsDebuggingEnabled(true);
        super.onCreate(savedInstanceState);
        installStableStatusBarInsets();
        handleIntent(getIntent());
//        try {
//            PackageInfo info = getPackageManager().getPackageInfo("com.keepcape.reader", PackageManager.GET_SIGNATURES);
//            for (android.content.pm.Signature signature : info.signatures) {
//                MessageDigest md = MessageDigest.getInstance("SHA");
//                md.update(signature.toByteArray());
//                String sign = Base64.encodeToString(md.digest(), Base64.DEFAULT);
//                Log.e("MY KEY HASH:", sign);
////                  Toast.makeText(getApplicationContext(),sign,     Toast.LENGTH_LONG).show();
//            }
//        } catch (Exception e) {
//        }

//        this.getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
//            @Override
//            public void handleOnBackPressed() {
//                if (getBridge().getWebView().canGoBack()) {
//                    getBridge().getWebView().goBack();
//                }
//            }
//        });
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        handleIntent(intent);
    }

    @SuppressLint("UnsafeOptInUsageError")
    private void handleIntent(Intent intent) {
        Uri data = intent.getData();
        if (data != null && data.getHost() != null && "applelogin".equalsIgnoreCase(data.getHost())) {
            PluginHandle pluginHandle = getBridge().getPlugin("SocialLogin");
            if (pluginHandle == null) {
                Log.i("Apple Login Intent", "SocialLogin login handle is null");
                return;
            }
            Plugin plugin = pluginHandle.getInstance();
            if (!(plugin instanceof SocialLoginPlugin)) {
                Log.i("Apple Login Intent", "SocialLogin plugin instance is not SocialLoginPlugin");
                return;
            }
            ((SocialLoginPlugin) plugin).handleAppleLoginIntent(intent);
            return;
        }

        PluginHandle pluginHandle = getBridge().getPlugin("KeepcapeCapacitor");
        if (pluginHandle == null) {
            return;
        }
        Plugin plugin = pluginHandle.getInstance();
        if (plugin instanceof KeepcapeCapacitorPlugin) {
            ((KeepcapeCapacitorPlugin) plugin).handleOpenFileIntent(intent);
        }
    }

    @Override
    public void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode >= GoogleProvider.REQUEST_AUTHORIZE_GOOGLE_MIN && requestCode < GoogleProvider.REQUEST_AUTHORIZE_GOOGLE_MAX) {
            // Google often returns the authorization in the intent when resultCode is not RESULT_OK.
            // Read it before Capacitor or Cordova touches the extras.
            deliverGoogleAuthorizationResult(requestCode, data);
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    private void deliverGoogleAuthorizationResult(int requestCode, Intent data) {
        if (getBridge() == null) {
            return;
        }
        PluginHandle pluginHandle = getBridge().getPlugin("SocialLogin");
        if (pluginHandle == null) {
            Log.i("Google Activity Result", "SocialLogin login handle is null");
            return;
        }
        Plugin plugin = pluginHandle.getInstance();
        if (!(plugin instanceof SocialLoginPlugin)) {
            Log.i("Google Activity Result", "SocialLogin plugin instance is not SocialLoginPlugin");
            return;
        }
        ((SocialLoginPlugin) plugin).handleGoogleLoginIntent(requestCode, data);
    }

    @Override
    public void IHaveModifiedTheMainActivityForTheUseWithSocialLoginPlugin() {

    }

    /**
     * Safe Area forwards the visible system insets. Hiding the status bar then drops that edge,
     * and landscape reading reflows. Keep the status-bar slot with the inset that ignores
     * visibility. Navigation bar, cutout, and the keyboard still follow what is actually visible.
     * Installed after plugin load so it replaces the Safe Area listener.
     */
    private void installStableStatusBarInsets() {
        View decor = getWindow().getDecorView();
        int webViewMajorVersion = readWebViewMajorVersion();
        ViewCompat.setOnApplyWindowInsetsListener(decor, (view, windowInsets) -> {
            Insets bars = stableSystemInsets(windowInsets);
            Insets imeInsets = windowInsets.getInsets(WindowInsetsCompat.Type.ime());
            boolean keyboardVisible = windowInsets.isVisible(WindowInsetsCompat.Type.ime());
            int bottom = statusBarStableBottom(bars, keyboardVisible, webViewMajorVersion);
            boolean passThrough = webViewMajorVersion >= WEBVIEW_VERSION_WITH_SAFE_AREA_CORE_FIX;

            if (passThrough) {
                view.setPadding(0, 0, 0, keyboardVisible ? imeInsets.bottom : 0);
                return new WindowInsetsCompat.Builder(windowInsets)
                    .setInsets(
                        WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout(),
                        Insets.of(bars.left, bars.top, bars.right, bottom)
                    )
                    .build();
            }

            view.setPadding(bars.left, bars.top, bars.right, keyboardVisible ? imeInsets.bottom : bars.bottom);
            return new WindowInsetsCompat.Builder(windowInsets)
                .setInsets(
                    WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout(),
                    Insets.of(0, 0, 0, 0)
                )
                .build();
        });
        ViewCompat.requestApplyInsets(decor);
    }

    private static Insets stableSystemInsets(WindowInsetsCompat windowInsets) {
        Insets statusBars = windowInsets.getInsetsIgnoringVisibility(WindowInsetsCompat.Type.statusBars());
        Insets navigationBars = windowInsets.getInsets(WindowInsetsCompat.Type.navigationBars());
        Insets cutout = windowInsets.getInsets(WindowInsetsCompat.Type.displayCutout());
        return Insets.of(
            maxInset(statusBars.left, navigationBars.left, cutout.left),
            maxInset(statusBars.top, navigationBars.top, cutout.top),
            maxInset(statusBars.right, navigationBars.right, cutout.right),
            maxInset(statusBars.bottom, navigationBars.bottom, cutout.bottom)
        );
    }

    private static int statusBarStableBottom(Insets bars, boolean keyboardVisible, int webViewMajorVersion) {
        if (webViewMajorVersion < WEBVIEW_VERSION_WITH_SAFE_AREA_KEYBOARD_FIX && keyboardVisible) {
            return 0;
        }
        return bars.bottom;
    }

    private static int maxInset(int first, int second, int third) {
        return Math.max(first, Math.max(second, third));
    }

    private int readWebViewMajorVersion() {
        PackageInfo info = WebView.getCurrentWebViewPackage();
        if (info == null || info.versionName == null) {
            return 0;
        }
        Matcher matcher = Pattern.compile("(\\d+)").matcher(info.versionName);
        if (!matcher.find()) {
            return 0;
        }
        return Integer.parseInt(matcher.group());
    }
}
