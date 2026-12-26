package com.navivote.nativebridge;

import android.content.Intent;

import androidx.annotation.NonNull;
import androidx.car.app.CarAppService;
import androidx.car.app.Screen;
import androidx.car.app.Session;
import androidx.car.app.validation.HostValidator;

/**
 * Android Auto navigation template service (free developer-mode sideload supported).
 * Mirrors live consensus turns from NaviVoteNavigationState onto the car head unit.
 */
public class NaviVoteCarAppService extends CarAppService {
    @NonNull
    @Override
    public HostValidator createHostValidator() {
        // Personal/dev-mode sideload compatibility; tighten with allowlist before Play Store distribution.
        return HostValidator.ALLOW_ALL_HOSTS_VALIDATOR;
    }

    @NonNull
    @Override
    public Session onCreateSession() {
        return new Session() {
            @NonNull
            @Override
            public Screen onCreateScreen(@NonNull Intent intent) {
                return new NaviVoteCarNavigationScreen(getCarContext());
            }
        };
    }
}
