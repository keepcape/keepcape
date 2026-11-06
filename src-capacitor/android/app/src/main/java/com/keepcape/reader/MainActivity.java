package com.keepcape.reader;

import android.annotation.SuppressLint;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.util.Log;

import androidx.activity.EdgeToEdge;

import com.getcapacitor.BridgeActivity;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginHandle;
import com.keepcape.plugin.capacitor.KeepcapeCapacitorPlugin;

import ee.forgr.capacitor.social.login.GoogleProvider;
import ee.forgr.capacitor.social.login.ModifiedMainActivityForSocialLoginPlugin;
import ee.forgr.capacitor.social.login.SocialLoginPlugin;

public class MainActivity extends BridgeActivity implements ModifiedMainActivityForSocialLoginPlugin {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
//        WebView.setWebContentsDebuggingEnabled(true);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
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
}
