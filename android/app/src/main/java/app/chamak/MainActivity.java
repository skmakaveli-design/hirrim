package app.chamak;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.AdapterView;
import android.widget.ArrayAdapter;
import android.widget.Button;
import android.widget.EditText;
import android.widget.Spinner;
import android.widget.TextView;

public class MainActivity extends Activity {
    private static final String PREFS = "chamak";
    private static final String KEY_SERVER = "server";
    private static final String KEY_SUBTITLE = "subtitle";
    private static final String DEFAULT_SUBTITLE = "Kartal";
    private static final String[] SUBTITLES = {
            "Kartal", "Kürşad Efe", "Aize", "Şerife Mina"
    };

    private static final int FILE_CHOOSER_REQUEST = 21;

    private SharedPreferences prefs;
    private View setupView;
    private View chatShell;
    private Spinner subtitleSpinner;
    private TextView subtitlePreview;
    private TextView chatSubtitle;
    private TextView errorText;
    private EditText serverInput;
    private WebView webView;
    private ValueCallback<Uri[]> filePathCallback;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_main);

        prefs = getSharedPreferences(PREFS, MODE_PRIVATE);
        setupView = findViewById(R.id.setup_view);
        chatShell = findViewById(R.id.chat_shell);
        subtitleSpinner = findViewById(R.id.subtitle_spinner);
        subtitlePreview = findViewById(R.id.subtitle_preview);
        chatSubtitle = findViewById(R.id.chat_subtitle);
        errorText = findViewById(R.id.error_text);
        serverInput = findViewById(R.id.server_input);
        webView = findViewById(R.id.webview);
        Button connectButton = findViewById(R.id.connect_button);
        Button serverButton = findViewById(R.id.server_button);

        ArrayAdapter<String> adapter = new ArrayAdapter<>(
                this,
                android.R.layout.simple_spinner_dropdown_item,
                SUBTITLES
        );
        subtitleSpinner.setAdapter(adapter);

        String savedSubtitle = prefs.getString(KEY_SUBTITLE, DEFAULT_SUBTITLE);
        applySubtitle(savedSubtitle, false);
        serverInput.setText(prefs.getString(KEY_SERVER, "http://192.168.1.20:3000"));

        subtitleSpinner.setOnItemSelectedListener(new AdapterView.OnItemSelectedListener() {
            @Override
            public void onItemSelected(AdapterView<?> parent, View view, int position, long id) {
                applySubtitle(SUBTITLES[position], true);
            }

            @Override
            public void onNothingSelected(AdapterView<?> parent) {
            }
        });

        connectButton.setOnClickListener(v -> connect());
        serverButton.setOnClickListener(v -> showSetup());
        setupWebView();
        JobNotifier.ensureChannel(this);
        requestStartupPermissions();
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

    private void applySubtitle(String subtitle, boolean persist) {
        String next = DEFAULT_SUBTITLE;
        int index = 0;
        for (int i = 0; i < SUBTITLES.length; i++) {
            if (SUBTITLES[i].equals(subtitle)) {
                next = SUBTITLES[i];
                index = i;
                break;
            }
        }
        subtitleSpinner.setSelection(index);
        subtitlePreview.setText(next);
        chatSubtitle.setText(next);
        setTitle("hirrim");
        if (persist) {
            prefs.edit().putString(KEY_SUBTITLE, next).apply();
        }
    }

    private String normalizeServer(String raw) {
        String next = raw == null ? "" : raw.trim();
        if (next.isEmpty()) {
            next = "http://127.0.0.1:3000";
        }
        if (!next.startsWith("http://") && !next.startsWith("https://")) {
            next = "http://" + next;
        }
        while (next.endsWith("/")) {
            next = next.substring(0, next.length() - 1);
        }
        return next;
    }

    private void connect() {
        String server = normalizeServer(serverInput.getText().toString());
        String subtitle = prefs.getString(KEY_SUBTITLE, DEFAULT_SUBTITLE);
        prefs.edit().putString(KEY_SERVER, server).putString(KEY_SUBTITLE, subtitle).apply();
        errorText.setVisibility(View.GONE);
        setupView.setVisibility(View.GONE);
        chatShell.setVisibility(View.VISIBLE);
        String url = server + "/?subtitle=" + android.net.Uri.encode(subtitle)
                + "&server=" + android.net.Uri.encode(server)
                + "&embed=1";
        webView.loadUrl(url);
    }

    private void showSetup() {
        chatShell.setVisibility(View.GONE);
        setupView.setVisibility(View.VISIBLE);
        webView.loadUrl("about:blank");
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
            public void onReceivedError(WebView view, int errorCode, String description, String failingUrl) {
                showSetup();
                errorText.setText("Sunucuya bağlanılamadı. Adresi kontrol edin.");
                errorText.setVisibility(View.VISIBLE);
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
        if (chatShell.getVisibility() == View.VISIBLE) {
            if (webView.canGoBack()) {
                webView.goBack();
            } else {
                showSetup();
            }
            return;
        }
        super.onBackPressed();
    }
}
