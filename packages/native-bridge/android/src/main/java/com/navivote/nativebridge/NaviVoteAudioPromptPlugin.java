package com.navivote.nativebridge;

import android.content.Context;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.os.Build;
import android.os.Bundle;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.Locale;
import java.util.UUID;

@CapacitorPlugin(name = "NaviVoteAudioPrompt")
public class NaviVoteAudioPromptPlugin extends Plugin {
    private TextToSpeech tts;
    private volatile boolean ttsReady = false;
    private volatile String pendingText = null;
    private volatile float pendingRate = 1.05f;
    private volatile boolean pendingDuck = true;
    private AudioFocusRequest activeFocusRequest = null;

    @Override
    public void load() {
        super.load();
        Context ctx = getContext();
        if (ctx == null) return;
        tts = new TextToSpeech(ctx.getApplicationContext(), status -> {
            if (status == TextToSpeech.SUCCESS && tts != null) {
                tts.setLanguage(Locale.KOREA);
                tts.setAudioAttributes(
                    new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                        .build()
                );
                tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                    @Override
                    public void onStart(String utteranceId) {
                        // Audio focus already requested before speak()
                    }

                    @Override
                    public void onDone(String utteranceId) {
                        abandonAudioFocus();
                    }

                    @Override
                    public void onError(String utteranceId) {
                        abandonAudioFocus();
                    }

                    @Override
                    public void onStop(String utteranceId, boolean interrupted) {
                        if (!interrupted) {
                            abandonAudioFocus();
                        }
                    }
                });
                ttsReady = true;
                String queued = pendingText;
                if (queued != null) {
                    pendingText = null;
                    speakInternal(queued, pendingRate, pendingDuck);
                }
            }
        });
    }

    @Override
    protected void handleOnDestroy() {
        abandonAudioFocus();
        if (tts != null) {
            tts.stop();
            tts.shutdown();
            tts = null;
            ttsReady = false;
        }
        super.handleOnDestroy();
    }

    @PluginMethod
    public void isSupported(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("supported", getContext() != null);
        ret.put("platform", "android");
        ret.put("supportsDucking", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void speak(PluginCall call) {
        String raw = call.getString("text", "");
        String text = raw == null ? "" : raw.trim();
        JSObject ret = new JSObject();
        if (text.isEmpty() || getContext() == null) {
            ret.put("spoken", false);
            ret.put("ducked", false);
            call.resolve(ret);
            return;
        }
        float rate = call.getFloat("rate", 1.05f);
        boolean duckOthers = Boolean.TRUE.equals(call.getBoolean("duckOthers", true));

        if (!ttsReady || tts == null) {
            pendingText = text;
            pendingRate = rate;
            pendingDuck = duckOthers;
            ret.put("spoken", true);
            ret.put("ducked", duckOthers);
            call.resolve(ret);
            return;
        }

        speakInternal(text, rate, duckOthers);
        ret.put("spoken", true);
        ret.put("ducked", duckOthers);
        call.resolve(ret);
    }

    @PluginMethod
    public void stop(PluginCall call) {
        pendingText = null;
        if (tts != null) {
            tts.stop();
        }
        abandonAudioFocus();
        JSObject ret = new JSObject();
        ret.put("stopped", true);
        call.resolve(ret);
    }

    private void speakInternal(String text, float rate, boolean duckOthers) {
        if (tts == null) return;
        if (duckOthers) {
            requestDuckingFocus();
        }
        tts.setSpeechRate(Math.max(0.5f, Math.min(2.0f, rate)));
        Bundle params = new Bundle();
        params.putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, 1.0f);
        String utteranceId = "nv-" + UUID.randomUUID().toString();
        tts.speak(text, TextToSpeech.QUEUE_FLUSH, params, utteranceId);
    }

    private void requestDuckingFocus() {
        Context ctx = getContext();
        if (ctx == null) return;
        AudioManager am = (AudioManager) ctx.getSystemService(Context.AUDIO_SERVICE);
        if (am == null) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            AudioAttributes attrs = new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                .build();
            AudioFocusRequest req = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
                .setAudioAttributes(attrs)
                .setAcceptsDelayedFocusGain(false)
                .setOnAudioFocusChangeListener(focusChange -> { })
                .build();
            activeFocusRequest = req;
            am.requestAudioFocus(req);
        }
    }

    private void abandonAudioFocus() {
        Context ctx = getContext();
        if (ctx == null) return;
        AudioManager am = (AudioManager) ctx.getSystemService(Context.AUDIO_SERVICE);
        if (am == null) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && activeFocusRequest != null) {
            am.abandonAudioFocusRequest(activeFocusRequest);
            activeFocusRequest = null;
        }
    }
}
