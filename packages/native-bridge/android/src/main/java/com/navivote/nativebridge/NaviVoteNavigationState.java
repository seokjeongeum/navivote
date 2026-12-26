package com.navivote.nativebridge;

import java.util.concurrent.CopyOnWriteArraySet;

/**
 * Shared thread-safe navigation snapshot read by both the Android 15 location
 * ForegroundService notification and the Android Auto CarAppService screen.
 */
public final class NaviVoteNavigationState {
    public interface Listener {
        void onStateChanged(Snapshot snapshot);
    }

    public static final class Snapshot {
        public final boolean active;
        public final String destinationName;
        public final String primaryDistanceText;
        public final double primaryDistanceM;
        public final String primaryRoadName;
        public final String primaryManeuver;
        public final String maneuverCode;
        public final String statusLabel;
        public final String remainingDistanceText;
        public final String arrivalClockKo;

        public Snapshot(
            boolean active,
            String destinationName,
            String primaryDistanceText,
            double primaryDistanceM,
            String primaryRoadName,
            String primaryManeuver,
            String maneuverCode,
            String statusLabel,
            String remainingDistanceText,
            String arrivalClockKo
        ) {
            this.active = active;
            this.destinationName = destinationName;
            this.primaryDistanceText = primaryDistanceText;
            this.primaryDistanceM = primaryDistanceM;
            this.primaryRoadName = primaryRoadName;
            this.primaryManeuver = primaryManeuver;
            this.maneuverCode = maneuverCode;
            this.statusLabel = statusLabel;
            this.remainingDistanceText = remainingDistanceText;
            this.arrivalClockKo = arrivalClockKo;
        }
    }

    private static volatile Snapshot current = new Snapshot(
        false,
        "",
        "",
        0,
        "",
        "",
        "STRAIGHT",
        "",
        "",
        ""
    );
    private static final CopyOnWriteArraySet<Listener> LISTENERS = new CopyOnWriteArraySet<>();

    private NaviVoteNavigationState() {}

    public static Snapshot get() {
        return current;
    }

    public static void update(Snapshot next) {
        current = next;
        for (Listener listener : LISTENERS) {
            listener.onStateChanged(next);
        }
    }

    public static void clear() {
        update(new Snapshot(false, "", "", 0, "", "", "STRAIGHT", "", "", ""));
    }

    public static void addListener(Listener listener) {
        LISTENERS.add(listener);
    }

    public static void removeListener(Listener listener) {
        LISTENERS.remove(listener);
    }
}
