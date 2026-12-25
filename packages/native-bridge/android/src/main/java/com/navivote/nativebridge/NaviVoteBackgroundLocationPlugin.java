package com.navivote.nativebridge;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Android stub matching the iOS NaviVoteBackgroundLocation plugin contract.
 * Reports supported=false so Android continues using @capacitor/geolocation cleanly.
 */
@CapacitorPlugin(name = "NaviVoteBackgroundLocation")
public class NaviVoteBackgroundLocationPlugin extends Plugin {
    @PluginMethod
    public void isSupported(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("supported", false);
        ret.put("backgroundCapable", false);
        ret.put("platform", "android");
        call.resolve(ret);
    }

    @PluginMethod
    public void startTracking(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("started", false);
        ret.put("backgroundCapable", false);
        ret.put("reason", "ANDROID_USES_CAP_GEOLOCATION");
        call.resolve(ret);
    }

    @PluginMethod
    public void stopTracking(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("stopped", true);
        call.resolve(ret);
    }
}
