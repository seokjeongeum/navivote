package com.navivote.nativebridge;

import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.os.BatteryManager;
import android.os.Build;
import android.os.PowerManager;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "NaviVoteDevicePower")
public class NaviVoteDevicePowerPlugin extends Plugin {
    @PluginMethod
    public void getPowerSnapshot(PluginCall call) {
        Context ctx = getContext();
        JSObject ret = new JSObject();
        ret.put("platform", "android");
        ret.put("sampledAt", System.currentTimeMillis());

        if (ctx == null) {
            ret.put("supported", false);
            ret.put("batteryLevelPct", JSObject.NULL);
            ret.put("batteryState", "unknown");
            ret.put("lowPowerMode", false);
            ret.put("thermalState", "unknown");
            call.resolve(ret);
            return;
        }
        ret.put("supported", true);

        Intent batteryIntent = ctx.registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
        if (batteryIntent != null) {
            int level = batteryIntent.getIntExtra(BatteryManager.EXTRA_LEVEL, -1);
            int scale = batteryIntent.getIntExtra(BatteryManager.EXTRA_SCALE, -1);
            if (level >= 0 && scale > 0) {
                ret.put("batteryLevelPct", Math.round((level * 100.0f) / scale));
            } else {
                ret.put("batteryLevelPct", JSObject.NULL);
            }

            int status = batteryIntent.getIntExtra(BatteryManager.EXTRA_STATUS, BatteryManager.BATTERY_STATUS_UNKNOWN);
            String batteryState;
            if (status == BatteryManager.BATTERY_STATUS_CHARGING) {
                batteryState = "charging";
            } else if (status == BatteryManager.BATTERY_STATUS_FULL) {
                batteryState = "full";
            } else if (status == BatteryManager.BATTERY_STATUS_DISCHARGING || status == BatteryManager.BATTERY_STATUS_NOT_CHARGING) {
                batteryState = "unplugged";
            } else {
                batteryState = "unknown";
            }
            ret.put("batteryState", batteryState);
        } else {
            ret.put("batteryLevelPct", JSObject.NULL);
            ret.put("batteryState", "unknown");
        }

        PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
        boolean lowPowerMode = pm != null && pm.isPowerSaveMode();
        ret.put("lowPowerMode", lowPowerMode);

        String thermalState = "unknown";
        if (pm != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            int thermal = pm.getCurrentThermalStatus();
            if (thermal <= PowerManager.THERMAL_STATUS_NONE) {
                thermalState = "nominal";
            } else if (thermal <= PowerManager.THERMAL_STATUS_LIGHT) {
                thermalState = "fair";
            } else if (thermal <= PowerManager.THERMAL_STATUS_MODERATE) {
                thermalState = "serious";
            } else {
                thermalState = "critical";
            }
        }
        ret.put("thermalState", thermalState);
        call.resolve(ret);
    }
}
