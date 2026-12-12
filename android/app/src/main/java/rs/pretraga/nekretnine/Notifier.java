package rs.pretraga.nekretnine;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.os.Build;

/** Obaveštenja o novim oglasima i pojeftinjenjima. */
final class Notifier {
    static final String CHANNEL = "oglasi";
    static final String PREFS = "atmos";
    private static int id = (int) (System.currentTimeMillis() % 100000);

    private Notifier() { }

    static void channel(Context c) {
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel ch = new NotificationChannel(CHANNEL, "Novi oglasi i pojeftinjenja", NotificationManager.IMPORTANCE_DEFAULT);
            ((NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE)).createNotificationChannel(ch);
        }
    }

    /** granted – obaveštenja stižu; default – još nije pitano; denied – isključena u podešavanjima telefona */
    static String state(Context c) {
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm.areNotificationsEnabled()) {
            if (Build.VERSION.SDK_INT >= 26) {
                NotificationChannel ch = nm.getNotificationChannel(CHANNEL);
                if (ch != null && ch.getImportance() == NotificationManager.IMPORTANCE_NONE) return "denied";
            }
            return "granted";
        }
        if (Build.VERSION.SDK_INT >= 33
                && c.checkSelfPermission("android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED
                && !c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean("notifAsked", false)) return "default";
        return "denied";
    }

    static void show(Context c, String title, String body) {
        channel(c);
        Intent i = new Intent(c, MainActivity.class);
        i.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        i.putExtra("tab", "oglasi");
        PendingIntent pi = PendingIntent.getActivity(c, 0, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(c, CHANNEL) : new Notification.Builder(c);
        b.setSmallIcon(R.drawable.ic_stat)
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(new Notification.BigTextStyle().bigText(body))
                .setColor(Color.parseColor("#8b5cf6"))
                .setAutoCancel(true)
                .setContentIntent(pi);
        try {
            ((NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE)).notify(id++, b.build());
        } catch (SecurityException ignored) { }
    }
}
