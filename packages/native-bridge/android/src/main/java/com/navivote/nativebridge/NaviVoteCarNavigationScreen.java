package com.navivote.nativebridge;

import androidx.annotation.NonNull;
import androidx.car.app.CarContext;
import androidx.car.app.Screen;
import androidx.car.app.model.Action;
import androidx.car.app.model.ActionStrip;
import androidx.car.app.model.CarColor;
import androidx.car.app.model.Distance;
import androidx.car.app.model.MessageTemplate;
import androidx.car.app.model.Template;
import androidx.car.app.navigation.model.Maneuver;
import androidx.car.app.navigation.model.NavigationTemplate;
import androidx.car.app.navigation.model.RoutingInfo;
import androidx.car.app.navigation.model.Step;
import androidx.lifecycle.DefaultLifecycleObserver;
import androidx.lifecycle.LifecycleOwner;

/**
 * Renders live NaviVote 3-provider consensus guidance inside Android Auto NavigationTemplate.
 */
public class NaviVoteCarNavigationScreen extends Screen implements DefaultLifecycleObserver {
    private final NaviVoteNavigationState.Listener stateListener = snapshot -> invalidate();

    public NaviVoteCarNavigationScreen(@NonNull CarContext carContext) {
        super(carContext);
        getLifecycle().addObserver(this);
    }

    @Override
    public void onStart(@NonNull LifecycleOwner owner) {
        NaviVoteNavigationState.addListener(stateListener);
    }

    @Override
    public void onStop(@NonNull LifecycleOwner owner) {
        NaviVoteNavigationState.removeListener(stateListener);
    }

    @NonNull
    @Override
    public Template onGetTemplate() {
        NaviVoteNavigationState.Snapshot snap = NaviVoteNavigationState.get();
        ActionStrip actionStrip = new ActionStrip.Builder()
            .addAction(
                new Action.Builder()
                    .setTitle("새로고침")
                    .setOnClickListener(this::invalidate)
                    .build()
            )
            .addAction(
                new Action.Builder()
                    .setTitle(snap.active ? "종료" : "닫기")
                    .setOnClickListener(() -> {
                        if (snap.active) {
                            NaviVoteNavigationState.clear();
                        }
                        getCarContext().finishCarApp();
                    })
                    .build()
            )
            .build();

        if (!snap.active) {
            return new MessageTemplate.Builder(
                "휴대폰에서 NaviVote 목적지를 선택하면 실시간 3사 다수결 회전 안내가 표시됩니다."
            )
                .setTitle("NaviVote 대기 중")
                .setHeaderAction(Action.APP_ICON)
                .setActionStrip(actionStrip)
                .build();
        }

        String cue = (snap.primaryRoadName == null || snap.primaryRoadName.isEmpty())
            ? snap.primaryManeuver
            : snap.primaryRoadName + " · " + snap.primaryManeuver;
        if (cue == null || cue.isEmpty()) {
            cue = snap.destinationName.isEmpty() ? "경로 안내 중" : snap.destinationName;
        }

        Step step = new Step.Builder(cue)
            .setManeuver(new Maneuver.Builder(mapManeuverType(snap.maneuverCode)).build())
            .build();

        Distance stepDistance = snap.primaryDistanceM >= 1000
            ? Distance.create(snap.primaryDistanceM / 1000.0, Distance.UNIT_KILOMETERS)
            : Distance.create(Math.max(0, snap.primaryDistanceM), Distance.UNIT_METERS);

        RoutingInfo routingInfo = new RoutingInfo.Builder()
            .setCurrentStep(step, stepDistance)
            .build();

        return new NavigationTemplate.Builder()
            .setNavigationInfo(routingInfo)
            .setActionStrip(actionStrip)
            .setBackgroundColor(CarColor.createCustom(0xFF090E1A, 0xFF090E1A))
            .build();
    }

    private int mapManeuverType(String code) {
        if (code == null) return Maneuver.TYPE_STRAIGHT;
        switch (code) {
            case "LEFT":
                return Maneuver.TYPE_TURN_NORMAL_LEFT;
            case "RIGHT":
                return Maneuver.TYPE_TURN_NORMAL_RIGHT;
            case "SLIGHT_LEFT":
                return Maneuver.TYPE_TURN_SLIGHT_LEFT;
            case "SLIGHT_RIGHT":
                return Maneuver.TYPE_TURN_SLIGHT_RIGHT;
            case "UTURN":
                return Maneuver.TYPE_U_TURN_LEFT;
            case "ROUNDABOUT":
                return Maneuver.TYPE_ROUNDABOUT_ENTER_AND_EXIT_CCW;
            case "HIGHWAY_EXIT":
                return Maneuver.TYPE_OFF_RAMP_NORMAL_RIGHT;
            case "HIGHWAY_ENTER":
                return Maneuver.TYPE_ON_RAMP_NORMAL_RIGHT;
            case "ARRIVE":
                return Maneuver.TYPE_DESTINATION;
            default:
                return Maneuver.TYPE_STRAIGHT;
        }
    }
}
