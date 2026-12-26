package com.navivote.nativebridge;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "NaviVoteLiveActivity")
public class NaviVoteLiveActivityPlugin extends Plugin {
    @PluginMethod
    public void isSupported(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("supported", false);
        ret.put("platform", "android");
        ret.put("androidAutoMirror", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void startActivity(PluginCall call) {
        applyStateFromCall(call, true);
        JSObject ret = new JSObject();
        ret.put("started", true);
        ret.put("activityId", "android-nav-state");
        call.resolve(ret);
    }

    @PluginMethod
    public void updateActivity(PluginCall call) {
        applyStateFromCall(call, true);
        JSObject ret = new JSObject();
        ret.put("updated", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void endActivity(PluginCall call) {
        NaviVoteNavigationState.clear();
        NaviVoteLocationForegroundService.updateNotificationIfRunning(getContext());
        JSObject ret = new JSObject();
        ret.put("ended", true);
        call.resolve(ret);
    }

    private void applyStateFromCall(PluginCall call, boolean active) {
        String dest = call.getString("destinationName", "");
        String distText = call.getString("primaryDistanceText", "");
        double distM = parseMeters(distText);
        String road = call.getString("primaryRoadName", "");
        String maneuver = call.getString("primaryManeuver", "");
        String maneuverCode = call.getString("maneuverCode", "STRAIGHT");
        String status = call.getString("statusLabel", "");
        String remDist = call.getString("remainingDistanceText", "");
        String clock = call.getString("arrivalClockKo", "");

        NaviVoteNavigationState.update(
            new NaviVoteNavigationState.Snapshot(
                active,
                dest,
                distText,
                distM,
                road,
                maneuver,
                maneuverCode,
                status,
                remDist,
                clock
            )
        );
        NaviVoteLocationForegroundService.updateNotificationIfRunning(getContext());
    }

    private double parseMeters(String text) {
        if (text == null || text.isEmpty()) return 0;
        String cleaned = text.replaceAll("[^0-9.]", "");
        if (cleaned.isEmpty()) return 0;
        try {
            double val = Double.parseDouble(cleaned);
            return text.contains("km") ? val * 1000.0 : val;
        } catch (NumberFormatException ignored) {
            return 0;
        }
    }
}
