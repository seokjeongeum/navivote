package com.navivote.nativebridge;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Bundle;
import android.os.IBinder;
import android.os.Looper;

import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

/**
 * Android 14/15 (targetSdk 35) compliant location ForegroundService.
 * Keeps 1 Hz GPS tracking alive while screen is off or switching apps during active drives,
 * displaying live next-turn info from NaviVoteNavigationState and a Stop action button.
 */
public class NaviVoteLocationForegroundService extends Service {
    public interface LocationCallback {
        void onLocation(Location location);
    }

    public static final String EXTRA_MIN_INTERVAL_MS = "minIntervalMs";
    public static final String EXTRA_DISTANCE_FILTER_M = "distanceFilterM";
    public static final String ACTION_STOP_NAVIGATION = "com.navivote.nativebridge.ACTION_STOP_NAVIGATION";

    private static final String CHANNEL_ID = "navivote_nav_gps";
    private static final int NOTIFICATION_ID = 4107;
    private static volatile LocationCallback activeCallback = null;
    private static volatile boolean running = false;

    private LocationManager locationManager = null;
    private final NaviVoteNavigationState.Listener navStateListener = snapshot -> {
        if (running) {
            postNotification(this, snapshot);
        }
    };
    private final LocationListener locationListener = new LocationListener() {
        @Override
        public void onLocationChanged(Location location) {
            LocationCallback cb = activeCallback;
            if (cb != null && location != null) {
                cb.onLocation(location);
            }
        }

        @Override
        public void onStatusChanged(String provider, int status, Bundle extras) {
            // Deprecated on API 29+; kept as no-op for legacy compatibility
        }

        @Override
        public void onProviderEnabled(String provider) {}

        @Override
        public void onProviderDisabled(String provider) {}
    };

    public static void setCallback(LocationCallback callback) {
        activeCallback = callback;
    }

    public static void updateNotificationIfRunning(Context context) {
        if (!running || context == null) return;
        postNotification(context, NaviVoteNavigationState.get());
    }

    private static Notification buildNotification(
        Context context,
        NaviVoteNavigationState.Snapshot snap
    ) {
        String title = snap != null && snap.active && snap.primaryDistanceText != null && !snap.primaryDistanceText.isEmpty()
            ? snap.primaryDistanceText + " · " + (snap.primaryRoadName.isEmpty() ? snap.primaryManeuver : snap.primaryRoadName)
            : "NaviVote 주행 위치 추적 중";
        String body = snap != null && snap.active && snap.remainingDistanceText != null && !snap.remainingDistanceText.isEmpty()
            ? snap.arrivalClockKo + " 도착 · " + snap.remainingDistanceText + " 남음 · " + snap.statusLabel
            : "3사 다수결 경로 안내를 위해 백그라운드 GPS를 유지합니다.";

        Intent stopIntent = new Intent(context, NaviVoteLocationForegroundService.class);
        stopIntent.setAction(ACTION_STOP_NAVIGATION);
        int pendingFlags = PendingIntent.FLAG_UPDATE_CURRENT
            | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);
        PendingIntent stopPending = PendingIntent.getService(context, 4108, stopIntent, pendingFlags);

        return new NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_menu_mylocation)
            .setContentTitle(title)
            .setContentText(body)
            .setOngoing(true)
            .setSilent(true)
            .setOnlyAlertOnce(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setCategory(NotificationCompat.CATEGORY_NAVIGATION)
            .addAction(android.R.drawable.ic_menu_close_clear_cancel, "안내종료", stopPending)
            .build();
    }

    private static void postNotification(Context context, NaviVoteNavigationState.Snapshot snap) {
        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) {
            nm.notify(NOTIFICATION_ID, buildNotification(context, snap));
        }
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_STOP_NAVIGATION.equals(intent.getAction())) {
            NaviVoteNavigationState.clear();
            stopSelf();
            return START_NOT_STICKY;
        }
        if (!hasLocationPermission()) {
            stopSelf();
            return START_NOT_STICKY;
        }

        long minIntervalMs = intent != null
            ? Math.max(1000L, intent.getLongExtra(EXTRA_MIN_INTERVAL_MS, 1000L))
            : 1000L;
        float distanceFilterM = intent != null
            ? Math.max(1.0f, intent.getFloatExtra(EXTRA_DISTANCE_FILTER_M, 3.0f))
            : 3.0f;

        ensureNotificationChannel();
        Notification notification = buildNotification(this, NaviVoteNavigationState.get());

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(
                    NOTIFICATION_ID,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION
                );
            } else {
                startForeground(NOTIFICATION_ID, notification);
            }
        } catch (SecurityException | IllegalStateException e) {
            stopSelf();
            return START_NOT_STICKY;
        }

        running = true;
        NaviVoteNavigationState.addListener(navStateListener);
        startLocationUpdates(minIntervalMs, distanceFilterM);
        return START_NOT_STICKY;
    }

    @Override
    public void onDestroy() {
        running = false;
        NaviVoteNavigationState.removeListener(navStateListener);
        if (locationManager != null) {
            try {
                locationManager.removeUpdates(locationListener);
            } catch (SecurityException ignored) {
                // Ignore if permission revoked mid-drive
            }
            locationManager = null;
        }
        try {
            stopForeground(STOP_FOREGROUND_REMOVE);
        } catch (Exception ignored) {
            // Safe cleanup
        }
        super.onDestroy();
    }

    private boolean hasLocationPermission() {
        return ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION)
            == PackageManager.PERMISSION_GRANTED
            || ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_COARSE_LOCATION)
            == PackageManager.PERMISSION_GRANTED;
    }

    private void ensureNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            NotificationChannel existing = nm.getNotificationChannel(CHANNEL_ID);
            if (existing == null) {
                NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID,
                    "NaviVote 주행 위치 안내",
                    NotificationManager.IMPORTANCE_LOW
                );
                channel.setDescription("주행 중 백그라운드 GPS 위치 추적을 유지합니다.");
                channel.setSound(null, null);
                channel.enableVibration(false);
                nm.createNotificationChannel(channel);
            }
        }
    }

    private void startLocationUpdates(long minIntervalMs, float distanceFilterM) {
        locationManager = (LocationManager) getSystemService(Context.LOCATION_SERVICE);
        if (locationManager == null) return;

        try {
            locationManager.removeUpdates(locationListener);
            if (locationManager.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
                locationManager.requestLocationUpdates(
                    LocationManager.GPS_PROVIDER,
                    minIntervalMs,
                    distanceFilterM,
                    locationListener,
                    Looper.getMainLooper()
                );
            }
            if (locationManager.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) {
                locationManager.requestLocationUpdates(
                    LocationManager.NETWORK_PROVIDER,
                    Math.max(3000L, minIntervalMs * 2),
                    Math.max(10.0f, distanceFilterM * 3),
                    locationListener,
                    Looper.getMainLooper()
                );
            }
        } catch (SecurityException | IllegalArgumentException e) {
            stopSelf();
        }
    }
}
