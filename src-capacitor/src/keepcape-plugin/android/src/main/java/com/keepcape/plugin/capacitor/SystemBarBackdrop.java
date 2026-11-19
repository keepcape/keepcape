package com.keepcape.plugin.capacitor;

import android.app.Activity;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.os.Build;
import android.view.View;
import android.view.Window;
import android.webkit.WebView;

import androidx.annotation.Nullable;

/**
 * Stock Android draws the status and navigation bars from the decor view and the
 * framework color views. Safe Area paints that decor white or black for the app theme.
 */
public final class SystemBarBackdrop {
    private SystemBarBackdrop() {
    }

    public static void clear(@Nullable Activity activity, @Nullable WebView webView) {
        if (activity == null) {
            return;
        }
        Window window = activity.getWindow();
        if (window == null) {
            return;
        }
        View decor = window.getDecorView();
        decor.setBackgroundColor(Color.TRANSPARENT);
        window.setBackgroundDrawable(new ColorDrawable(Color.TRANSPARENT));
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            window.setStatusBarContrastEnforced(false);
            window.setNavigationBarContrastEnforced(false);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            window.setNavigationBarDividerColor(Color.TRANSPARENT);
        }
        if (webView != null) {
            webView.setBackgroundColor(Color.TRANSPARENT);
        }
        clearBar(window, android.R.id.statusBarBackground);
        clearBar(window, android.R.id.navigationBarBackground);
    }

    private static void clearBar(Window window, int id) {
        View bar = window.getDecorView().findViewById(id);
        if (bar != null) {
            bar.setBackgroundColor(Color.TRANSPARENT);
        }
    }
}
