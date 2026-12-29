package app.chamak;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

public class JobAlarmReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        String id = intent.getStringExtra(JobNotifier.EXTRA_ID);
        String title = intent.getStringExtra(JobNotifier.EXTRA_TITLE);
        JobNotifier.show(context, id == null ? "job" : id, title);
    }
}
