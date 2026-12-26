import Foundation
#if canImport(ActivityKit)
import ActivityKit

@available(iOS 16.2, *)
public struct NaviVoteActivityAttributes: ActivityAttributes {
    public struct ContentState: Codable, Hashable {
        public var statusLabel: String
        public var primaryManeuver: String
        public var primaryDistanceText: String
        public var primaryRoadName: String
        public var secondaryHint: String
        public var arrivalClockKo: String
        public var remainingDistanceText: String
        public var remainingMinutesText: String
        public var progressRatio: Double
        public var tmapSummary: String
        public var naverSummary: String
        public var kakaoSummary: String
        public var maneuverCode: String
        public var laneSummary: String
        public var highwayHint: String
        public var trafficBar: String

        public init(
            statusLabel: String,
            primaryManeuver: String,
            primaryDistanceText: String,
            primaryRoadName: String,
            secondaryHint: String,
            arrivalClockKo: String,
            remainingDistanceText: String,
            remainingMinutesText: String,
            progressRatio: Double,
            tmapSummary: String,
            naverSummary: String,
            kakaoSummary: String,
            maneuverCode: String = "STRAIGHT",
            laneSummary: String = "",
            highwayHint: String = "",
            trafficBar: String = ""
        ) {
            self.statusLabel = statusLabel
            self.primaryManeuver = primaryManeuver
            self.primaryDistanceText = primaryDistanceText
            self.primaryRoadName = primaryRoadName
            self.secondaryHint = secondaryHint
            self.arrivalClockKo = arrivalClockKo
            self.remainingDistanceText = remainingDistanceText
            self.remainingMinutesText = remainingMinutesText
            self.progressRatio = progressRatio
            self.tmapSummary = tmapSummary
            self.naverSummary = naverSummary
            self.kakaoSummary = kakaoSummary
            self.maneuverCode = maneuverCode
            self.laneSummary = laneSummary
            self.highwayHint = highwayHint
            self.trafficBar = trafficBar
        }
    }

    public var destinationName: String

    public init(destinationName: String) {
        self.destinationName = destinationName
    }
}
#endif
