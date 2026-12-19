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
        call.resolve(ret);
    }

    @PluginMethod
    public void startActivity(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("started", false);
        ret.put("activityId", JSObject.NULL);
        call.resolve(ret);
    }

    @PluginMethod
    public void updateActivity(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("updated", false);
        call.resolve(ret);
    }

    @PluginMethod
    public void endActivity(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("ended", false);
        call.resolve(ret);
    }
}
