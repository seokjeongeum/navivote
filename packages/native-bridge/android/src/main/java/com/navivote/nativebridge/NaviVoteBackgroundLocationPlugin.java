package com.navivote.nativebridge;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.location.Location;

import androidx.core.content.ContextCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Android 15 (targetSdk 35) ForegroundService-backed background GPS plugin.
 * Verifies runtime location permission before launching the location ForegroundService;
 * falls back cleanly to @capacitor/geolocation if permission is not yet granted.
 */
@CapacitorPlugin(name = "NaviVoteBackgroundLocation")
public class NaviVoteBackgroundLocationPlugin extends Plugin {
    private volatile boolean isTracking = false;
    private volatile long minIntervalMs = 1000L;
    private volatile long lastEmitMs = 0L;

    @PluginMethod
    public void isSupported(PluginCall call) {
        JSObject ret = new JSObject();
        boolean hasContext = getContext() != null;
        ret.put("supported", hasContext);
        ret.put("backgroundCapable", hasContext);
        ret.put("platform", "android");
        call.resolve(ret);
    }

    @PluginMethod
    public void startTracking(PluginCall call) {
        Context ctx = getContext();
        JSObject ret = new JSObject();
        if (ctx == null) {
            ret.put("started", false);
            ret.put("backgroundCapable", false);
            ret.put("reason", "NO_CONTEXT");
            call.resolve(ret);
            return;
        }

        boolean hasFine = ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_FINE_LOCATION)
            == PackageManager.PERMISSION_GRANTED;
        boolean hasCoarse = ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_COARSE_LOCATION)
            == PackageManager.PERMISSION_GRANTED;
        if (!hasFine && !hasCoarse) {
            ret.put("started", false);
            ret.put("backgroundCapable", false);
            ret.put("reason", "PERMISSION_DENIED");
            call.resolve(ret);
            return;
        }

        int reqMinInterval = call.getInt("minIntervalMs", 1000);
        Double reqDist = call.getDouble("distanceFilterM", 3.0);
        minIntervalMs = Math.max(1000L, reqMinInterval);
        float distanceFilterM = reqDist != null ? Math.max(1.0f, reqDist.floatValue()) : 3.0f;
        lastEmitMs = 0L;
        isTracking = true;

        NaviVoteLocationForegroundService.setCallback(this::emitLocation);

        Intent serviceIntent = new Intent(ctx, NaviVoteLocationForegroundService.class);
        serviceIntent.putExtra(NaviVoteLocationForegroundService.EXTRA_MIN_INTERVAL_MS, minIntervalMs);
        serviceIntent.putExtra(NaviVoteLocationForegroundService.EXTRA_DISTANCE_FILTER_M, distanceFilterM);

        try {
            ContextCompat.startForegroundService(ctx, serviceIntent);
            ret.put("started", true);
            ret.put("backgroundCapable", true);
            call.resolve(ret);
        } catch (RuntimeException e) {
            isTracking = false;
            NaviVoteLocationForegroundService.setCallback(null);
            ret.put("started", false);
            ret.put("backgroundCapable", false);
            ret.put("reason", "FGS_START_BLOCKED");
            call.resolve(ret);
        }
    }

    @PluginMethod
    public void stopTracking(PluginCall call) {
        stopServiceInternal();
        JSObject ret = new JSObject();
        ret.put("stopped", true);
        call.resolve(ret);
    }

    @Override
    protected void handleOnDestroy() {
        stopServiceInternal();
        super.handleOnDestroy();
    }

    private void stopServiceInternal() {
        isTracking = false;
        NaviVoteLocationForegroundService.setCallback(null);
        Context ctx = getContext();
        if (ctx != null) {
            try {
                ctx.stopService(new Intent(ctx, NaviVoteLocationForegroundService.class));
            } catch (Exception ignored) {
                // Non-fatal cleanup
            }
        }
    }

    private void emitLocation(Location loc) {
        if (!isTracking || loc == null) return;
        long nowMs = System.currentTimeMillis();
        if (nowMs - lastEmitMs < minIntervalMs) {
            return;
        }
        lastEmitMs = nowMs;

        JSObject data = new JSObject();
        data.put("lat", loc.getLatitude());
        data.put("lng", loc.getLongitude());
        data.put("accuracy", loc.hasAccuracy() ? loc.getAccuracy() : 20.0f);
        data.put("speedMps", loc.hasSpeed() ? loc.getSpeed() : JSObject.NULL);
        data.put("headingDeg", loc.hasBearing() ? loc.getBearing() : JSObject.NULL);
        data.put("timestamp", loc.getTime() > 0 ? loc.getTime() : nowMs);
        notifyListeners("locationUpdate", data);
    }
}
