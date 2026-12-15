package com.fromzach.tv;

import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;

/**
 * Full-screen WebView that shows the From Zach TV page and lets it open
 * streaming apps. All of the app's look and logic lives in the web page,
 * so it can be updated without reinstalling this app.
 */
public class MainActivity extends Activity {

    private static final int RETRY_MS = 15000;
    private static final Map<String, String[]> APPS = new LinkedHashMap<>();
    static {
        APPS.put("netflix", new String[]{"com.netflix.ninja", "com.netflix.mediaclient"});
        APPS.put("hulu", new String[]{"com.hulu.plus", "com.hulu.livingroomplus"});
        APPS.put("disney", new String[]{"com.disney.disneyplus"});
        APPS.put("apple tv", new String[]{"com.apple.atve.amazon.appletv", "com.apple.atve.androidtv.appletv"});
        APPS.put("prime video", new String[]{"com.amazon.avod", "com.amazon.avod.thirdpartyclient"});
        APPS.put("max", new String[]{"com.wbd.stream", "com.hbo.hbonow"});
        APPS.put("peacock", new String[]{"com.peacocktv.peacockandroid"});
        APPS.put("paramount", new String[]{"com.cbs.ott", "com.cbs.app"});
        APPS.put("youtube", new String[]{"com.amazon.firetv.youtube", "com.google.android.youtube.tv"});
        APPS.put("crunchyroll", new String[]{"com.crunchyroll.crunchyroid"});
        APPS.put("tubi", new String[]{"com.tubitv"});
    }

    private WebView web;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private boolean showingOffline = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);

        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#EEF0F7"));
        web.setFocusable(true);
        web.setFocusableInTouchMode(true);
        web.setSystemUiVisibility(View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setTextZoom(100);            // ignore the TV's text-size setting so the layout fits
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(true);

        web.addJavascriptInterface(new Bridge(), "FromZachTV");
        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                // Keep our own pages inside the app; anything else is ignored on a TV.
                Uri u = request.getUrl();
                Uri home = Uri.parse(BuildConfig.TV_URL);
                return u.getHost() == null || !u.getHost().equalsIgnoreCase(home.getHost());
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP && request.isForMainFrame()) {
                    showOffline();
                }
            }

            @Override
            @SuppressWarnings("deprecation")
            public void onReceivedError(WebView view, int errorCode, String description, String failingUrl) {
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) showOffline();
            }
        });

        setContentView(web);
        loadHome();
        web.requestFocus();
    }

    private String homeUrl() {
        String base = BuildConfig.TV_URL;
        String key = BuildConfig.TV_KEY;
        return key.isEmpty() ? base : base + (base.contains("?") ? "&" : "?") + "k=" + Uri.encode(key);
    }

    private void loadHome() {
        showingOffline = false;
        web.loadUrl(homeUrl());
    }

    private void showOffline() {
        if (showingOffline) return;
        showingOffline = true;
        String html = "<html><body style=\"margin:0;height:100vh;display:flex;flex-direction:column;align-items:center;"
                + "justify-content:center;background:#EEF0F7;color:#25233A;font-family:sans-serif;text-align:center\">"
                + "<h1 style=\"font-size:44px;margin:0 0 12px\">Can't reach Zach's picks</h1>"
                + "<p style=\"font-size:20px;color:#5E5B75;margin:0\">Check the TV's internet. Trying again in a few seconds.</p>"
                + "</body></html>";
        web.loadDataWithBaseURL(null, html, "text/html", "utf-8", null);
        handler.postDelayed(this::loadHome, RETRY_MS);
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (showingOffline) { finish(); return; }
        web.evaluateJavascript("window.fzHandleBack ? window.fzHandleBack() : false", value -> {
            if (!"true".equals(value)) finish();
        });
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
    }

    @Override
    protected void onPause() {
        web.onPause();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        handler.removeCallbacksAndMessages(null);
        web.destroy();
        super.onDestroy();
    }

    /** Called from the page as window.FromZachTV.openApp("Hulu"). */
    private class Bridge {
        @JavascriptInterface
        public boolean openApp(String provider) {
            if (provider == null) return false;
            String p = provider.toLowerCase(Locale.US);
            PackageManager pm = getPackageManager();
            for (Map.Entry<String, String[]> e : APPS.entrySet()) {
                if (!p.contains(e.getKey())) continue;
                for (String pkg : e.getValue()) {
                    Intent i = null;
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                        i = pm.getLeanbackLaunchIntentForPackage(pkg);
                    }
                    if (i == null) i = pm.getLaunchIntentForPackage(pkg);
                    if (i != null) {
                        final Intent launch = i;
                        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        handler.post(() -> startActivity(launch));
                        return true;
                    }
                }
            }
            return false;
        }
    }
}
