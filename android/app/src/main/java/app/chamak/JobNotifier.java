package app.chamak;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Build;

import org.json.JSONArray;
import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.Locale;
import java.util.TimeZone;

final class JobNotifier {
    static final String CHANNEL_ID = "hirrim-jobs";
    static final String EXTRA_ID = "job-id";
    static final String EXTRA_TITLE = "job-title";

    private JobNotifier() {}

    static void ensureChannel(Context context) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager == null) return;
        NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                "hirrim işleri",
                NotificationManager.IMPORTANCE_HIGH
        );
        channel.setDescription("Zamanı gelen iş uyarıları");
        manager.createNotificationChannel(channel);
    }

    static void show(Context context, String id, String title) {
        ensureChannel(context);
        Intent open = new Intent(context, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent content = PendingIntent.getActivity(
                context,
                requestCode(id),
                open,
                pendingFlags()
        );
        Notification.Builder builder = Build.VERSION.SDK_INT >= 26
                ? new Notification.Builder(context, CHANNEL_ID)
                : new Notification.Builder(context);
        builder.setSmallIcon(android.R.drawable.ic_popup_reminder)
                .setContentTitle("hirrim")
                .setContentText(title == null || title.isEmpty() ? "İş zamanı" : title)
                .setAutoCancel(true)
                .setContentIntent(content);
        if (Build.VERSION.SDK_INT < 26) {
            builder.setPriority(Notification.PRIORITY_HIGH);
        }
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager != null) {
            manager.notify(requestCode(id), builder.build());
        }
    }

    static void sync(Context context, String json) {
        cancelAll(context);
        JobStore.save(context, json);
        JSONArray jobs = JobStore.loadArray(context);
        for (int i = 0; i < jobs.length(); i++) {
            JSONObject job = jobs.optJSONObject(i);
            if (job == null || job.optBoolean("fired")) continue;
            schedule(context, job.optString("id"), job.optString("title"), parseTime(job.optString("at")));
        }
    }

    static void rescheduleSaved(Context context) {
        JSONArray jobs = JobStore.loadArray(context);
        for (int i = 0; i < jobs.length(); i++) {
            JSONObject job = jobs.optJSONObject(i);
            if (job == null || job.optBoolean("fired")) continue;
            schedule(context, job.optString("id"), job.optString("title"), parseTime(job.optString("at")));
        }
    }

    static void schedule(Context context, String id, String title, long atMs) {
        if (id == null || id.isEmpty() || atMs <= 0) return;
        AlarmManager alarms = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarms == null) return;
        PendingIntent pending = alarmIntent(context, id, title);
        long trigger = Math.max(atMs, System.currentTimeMillis() + 1000);
        try {
            if (Build.VERSION.SDK_INT >= 31 && !alarms.canScheduleExactAlarms()) {
                alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, trigger, pending);
            } else if (Build.VERSION.SDK_INT >= 23) {
                alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, trigger, pending);
            } else {
                alarms.setExact(AlarmManager.RTC_WAKEUP, trigger, pending);
            }
        } catch (SecurityException error) {
            alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, trigger, pending);
        }
    }

    static void cancelAll(Context context) {
        AlarmManager alarms = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarms == null) return;
        JSONArray jobs = JobStore.loadArray(context);
        for (int i = 0; i < jobs.length(); i++) {
            JSONObject job = jobs.optJSONObject(i);
            if (job == null) continue;
            alarms.cancel(alarmIntent(context, job.optString("id"), job.optString("title")));
        }
    }

    private static PendingIntent alarmIntent(Context context, String id, String title) {
        Intent intent = new Intent(context, JobAlarmReceiver.class);
        intent.putExtra(EXTRA_ID, id);
        intent.putExtra(EXTRA_TITLE, title);
        return PendingIntent.getBroadcast(context, requestCode(id), intent, pendingFlags());
    }

    private static int pendingFlags() {
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= 23) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        return flags;
    }

    private static int requestCode(String id) {
        return id == null ? 1 : Math.abs(id.hashCode());
    }

    private static long parseTime(String value) {
        if (value == null || value.isEmpty()) return 0;
        if (Build.VERSION.SDK_INT >= 26) {
            try {
                return java.time.Instant.parse(value).toEpochMilli();
            } catch (Exception ignored) {
            }
        }
        String[] patterns = {
                "yyyy-MM-dd'T'HH:mm:ss.SSS'Z'",
                "yyyy-MM-dd'T'HH:mm:ss'Z'"
        };
        for (String pattern : patterns) {
            try {
                SimpleDateFormat format = new SimpleDateFormat(pattern, Locale.US);
                format.setTimeZone(TimeZone.getTimeZone("UTC"));
                java.util.Date date = format.parse(value);
                if (date != null) return date.getTime();
            } catch (Exception ignored) {
            }
        }
        return 0;
    }
}
