package app.chamak;

import android.app.Activity;
import android.os.Build;
import android.webkit.JavascriptInterface;

public class HirrimNative {
    private final Activity activity;

    HirrimNative(Activity activity) {
        this.activity = activity;
    }

    @JavascriptInterface
    public void requestNotifications() {
        activity.runOnUiThread(() -> {
            if (Build.VERSION.SDK_INT >= 33) {
                activity.requestPermissions(
                        new String[] { android.Manifest.permission.POST_NOTIFICATIONS },
                        11
                );
            }
        });
    }

    @JavascriptInterface
    public void syncJobs(String json) {
        JobNotifier.sync(activity.getApplicationContext(), json);
    }

    @JavascriptInterface
    public void showNow(String title) {
        JobNotifier.show(activity.getApplicationContext(), "now-" + System.currentTimeMillis(), title);
    }
}
