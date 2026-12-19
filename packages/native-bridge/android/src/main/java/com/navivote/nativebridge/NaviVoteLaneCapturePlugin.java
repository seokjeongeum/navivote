package com.navivote.nativebridge;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.provider.Settings;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "NaviVoteLaneCapture")
public class NaviVoteLaneCapturePlugin extends Plugin {
    private BroadcastReceiver receiver;

    @PluginMethod
    public void getCapabilities(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("platform", "android");
        ret.put("accessibilityCapture", true);
        ret.put("replayKitAppGroup", false);
        call.resolve(ret);
    }

    @PluginMethod
    public void startListening(PluginCall call) {
        if (receiver == null && getContext() != null) {
            receiver = new BroadcastReceiver() {
                @Override
                public void onReceive(Context context, Intent intent) {
                    if (intent == null) {
                        return;
                    }
                    String payloadJson = intent.getStringExtra(
                        NaviVoteLaneAccessibilityService.EXTRA_PAYLOAD_JSON
                    );
                    if (payloadJson != null && !payloadJson.isEmpty()) {
                        JSObject data = new JSObject();
                        data.put("payloadJson", payloadJson);
                        notifyListeners("laneObservation", data);
                    }
                }
            };
            IntentFilter filter = new IntentFilter(
                NaviVoteLaneAccessibilityService.ACTION_LANE_OBSERVATION
            );
            ContextCompat.registerReceiver(
                getContext(),
                receiver,
                filter,
                ContextCompat.RECEIVER_NOT_EXPORTED
            );
        }

        JSObject ret = new JSObject();
        ret.put("listening", receiver != null);
        call.resolve(ret);
    }

    @PluginMethod
    public void stopListening(PluginCall call) {
        unregisterReceiverSafely();
        JSObject ret = new JSObject();
        ret.put("listening", false);
        call.resolve(ret);
    }

    @PluginMethod
    public void openAccessibilitySettings(PluginCall call) {
        boolean opened = false;
        if (getContext() != null) {
            try {
                Intent intent = new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS);
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(intent);
                opened = true;
            } catch (Exception ignored) {
                opened = false;
            }
        }
        JSObject ret = new JSObject();
        ret.put("opened", opened);
        call.resolve(ret);
    }

    @PluginMethod
    public void readLatestIosObservation(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("payloadJson", JSObject.NULL);
        call.resolve(ret);
    }

    @Override
    protected void handleOnDestroy() {
        unregisterReceiverSafely();
        super.handleOnDestroy();
    }

    private void unregisterReceiverSafely() {
        if (receiver != null && getContext() != null) {
            try {
                getContext().unregisterReceiver(receiver);
            } catch (IllegalArgumentException ignored) {
                // Already unregistered.
            }
            receiver = null;
        }
    }
}
