package app.chamak;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONObject;

final class JobStore {
    private static final String PREFS = "hirrim-jobs";
    private static final String KEY_JOBS = "jobs";

    private JobStore() {}

    static void save(Context context, String json) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                .edit()
                .putString(KEY_JOBS, json == null ? "[]" : json)
                .apply();
    }

    static String load(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                .getString(KEY_JOBS, "[]");
    }

    static JSONArray loadArray(Context context) {
        try {
            return new JSONArray(load(context));
        } catch (Exception error) {
            return new JSONArray();
        }
    }

    static JSONObject find(Context context, String id) {
        JSONArray jobs = loadArray(context);
        for (int i = 0; i < jobs.length(); i++) {
            JSONObject job = jobs.optJSONObject(i);
            if (job != null && id.equals(job.optString("id"))) {
                return job;
            }
        }
        return null;
    }
}
