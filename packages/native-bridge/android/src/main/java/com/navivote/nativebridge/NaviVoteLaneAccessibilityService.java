package com.navivote.nativebridge;

import android.accessibilityservice.AccessibilityService;
import android.content.Intent;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Sanctioned Android AccessibilityService (explicit user opt-in in Android Settings).
 * Observes foreground navigation UI nodes from TMAP, Naver Map, and KakaoNavi to extract
 * lane-bar hints without calling external REST APIs, broadcasting structured JSON
 * (matching @navivote/consensus ProviderLaneObservation) to NaviVoteLaneCapturePlugin.
 */
public class NaviVoteLaneAccessibilityService extends AccessibilityService {
    public static final String ACTION_LANE_OBSERVATION = "com.navivote.app.ACTION_LANE_OBSERVATION";
    public static final String EXTRA_PAYLOAD_JSON = "payloadJson";

    private static final Map<String, String> PROVIDER_BY_PACKAGE = new HashMap<>();

    static {
        PROVIDER_BY_PACKAGE.put("com.skt.tmap.ku", "tmap");
        PROVIDER_BY_PACKAGE.put("com.nhn.android.nmap", "naver");
        PROVIDER_BY_PACKAGE.put("com.locnall.kimcontrol", "kakao");
    }

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {
        if (event == null || event.getPackageName() == null) {
            return;
        }
        String pkg = event.getPackageName().toString();
        String provider = PROVIDER_BY_PACKAGE.get(pkg);
        if (provider == null) {
            return;
        }
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) {
            return;
        }

        try {
            List<String> extractedTexts = new ArrayList<>();
            collectRelevantDescriptions(root, extractedTexts, 0);
            if (extractedTexts.isEmpty()) {
                return;
            }

            JSONArray lanesJson = parseLaneSlotsFromDescriptions(extractedTexts);
            if (lanesJson.length() == 0) {
                return;
            }

            JSONObject payload = new JSONObject();
            payload.put("provider", provider);
            payload.put("observedAt", System.currentTimeMillis());
            payload.put("source", "ANDROID_ACCESSIBILITY");
            payload.put("lanes", lanesJson);

            Intent broadcast = new Intent(ACTION_LANE_OBSERVATION);
            broadcast.setPackage(getPackageName());
            broadcast.putExtra(EXTRA_PAYLOAD_JSON, payload.toString());
            sendBroadcast(broadcast);
        } catch (JSONException ignored) {
            // Ignore malformed node strings.
        } finally {
            root.recycle();
        }
    }

    @Override
    public void onInterrupt() {
        // No persistent resources held.
    }

    private void collectRelevantDescriptions(
        AccessibilityNodeInfo node,
        List<String> out,
        int depth
    ) {
        if (node == null || depth > 12 || out.size() >= 40) {
            return;
        }
        CharSequence descSeq = node.getContentDescription();
        CharSequence textSeq = node.getText();
        String desc = descSeq != null ? descSeq.toString().trim() : null;
        String text = textSeq != null ? textSeq.toString().trim() : null;

        if (
            desc != null &&
            !desc.isEmpty() &&
            (desc.contains("차로") || desc.contains("차선") || desc.contains("회전") || desc.contains("직진"))
        ) {
            out.add(desc);
        } else if (text != null && !text.isEmpty() && (text.contains("차로") || text.contains("차선"))) {
            out.add(text);
        }

        int childCount = node.getChildCount();
        for (int i = 0; i < childCount; i++) {
            AccessibilityNodeInfo child = node.getChild(i);
            collectRelevantDescriptions(child, out, depth + 1);
            if (child != null) {
                child.recycle();
            }
        }
    }

    private JSONArray parseLaneSlotsFromDescriptions(List<String> items) throws JSONException {
        JSONArray arr = new JSONArray();
        for (String item : items) {
            JSONArray arrows = new JSONArray();
            if (item.contains("버스")) arrows.put("BUS");
            if (item.contains("유턴")) arrows.put("UTURN");
            if (item.contains("좌회전")) arrows.put("LEFT");
            if (item.contains("직진")) arrows.put("STRAIGHT");
            if (item.contains("우회전")) arrows.put("RIGHT");
            if (arrows.length() == 0) {
                continue;
            }

            boolean recommended =
                item.contains("추천") ||
                item.contains("주행") ||
                item.contains("진입") ||
                item.contains("선택");

            JSONObject slot = new JSONObject();
            slot.put("arrows", arrows);
            slot.put("recommended", recommended);
            slot.put("isBusOnly", item.contains("버스"));
            arr.put(slot);
        }
        return arr;
    }
}
