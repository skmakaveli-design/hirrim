package app.chamak;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.TextView;

public class MainActivity extends Activity {
    private static final String SERVER_URL = "https://hirrim.onrender.com";
    private static final int FILE_CHOOSER_REQUEST = 21;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable retryRunnable = this::loadServer;

    private WebView webView;
    private View loadingOverlay;
    private TextView statusText;
    private Button retryButton;
    private ValueCallback<Uri[]> filePathCallback;
    private boolean hadError = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_main);
        setTitle("hirrim");

        webView = findViewById(R.id.webview);
        loadingOverlay = findViewById(R.id.loading_overlay);
        statusText = findViewById(R.id.status_text);
        retryButton = findViewById(R.id.retry_button);

        retryButton.setOnClickListener(v -> loadServer());

        setupWebView();
        JobNotifier.ensureChannel(this);
        requestStartupPermissions();
        loadServer();
    }

    @Override
    protected void onDestroy() {
        handler.removeCallbacks(retryRunnable);
        super.onDestroy();
    }

    private void requestStartupPermissions() {
        java.util.ArrayList<String> needed = new java.util.ArrayList<>();
        needed.add(android.Manifest.permission.RECORD_AUDIO);
        needed.add(android.Manifest.permission.CAMERA);
        if (android.os.Build.VERSION.SDK_INT >= 33) {
            needed.add(android.Manifest.permission.POST_NOTIFICATIONS);
        }
        requestPermissions(needed.toArray(new String[0]), 7);
    }

    private void loadServer() {
        handler.removeCallbacks(retryRunnable);
        hadError = false;
        statusText.setText(R.string.connecting_text);
        retryButton.setVisibility(View.GONE);
        loadingOverlay.setVisibility(View.VISIBLE);
        webView.loadUrl(SERVER_URL);
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void setupWebView() {
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(true);
        webView.addJavascriptInterface(new HirrimNative(this), "HirrimNative");
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(PermissionRequest request) {
                request.grant(request.getResources());
            }

            @Override
            public boolean onShowFileChooser(
                    WebView view,
                    ValueCallback<Uri[]> callback,
                    FileChooserParams fileChooserParams
            ) {
                if (filePathCallback != null) {
                    filePathCallback.onReceiveValue(null);
                }
                filePathCallback = callback;
                Intent intent = fileChooserParams.createIntent();
                try {
                    startActivityForResult(intent, FILE_CHOOSER_REQUEST);
                } catch (ActivityNotFoundException error) {
                    filePathCallback = null;
                    return false;
                }
                return true;
            }
        });
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView view, String url) {
                if (!hadError && url != null && url.startsWith(SERVER_URL)) {
                    handler.removeCallbacks(retryRunnable);
                    loadingOverlay.setVisibility(View.GONE);
                }
            }

            @Override
            public void onReceivedError(WebView view, int errorCode, String description, String failingUrl) {
                hadError = true;
                statusText.setText(R.string.waking_text);
                retryButton.setVisibility(View.VISIBLE);
                loadingOverlay.setVisibility(View.VISIBLE);
                handler.removeCallbacks(retryRunnable);
                handler.postDelayed(retryRunnable, 4000);
            }
        });
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == FILE_CHOOSER_REQUEST) {
            Uri[] results = null;
            if (resultCode == RESULT_OK) {
                results = WebChromeClient.FileChooserParams.parseResult(resultCode, data);
            }
            if (filePathCallback != null) {
                filePathCallback.onReceiveValue(results);
                filePathCallback = null;
            }
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    @Override
    public void onBackPressed() {
        if (webView.canGoBack()) {
            webView.goBack();
            return;
        }
        super.onBackPressed();
    }
}
