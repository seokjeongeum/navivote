import Foundation
import Capacitor
import NaviVoteActivityShared
#if canImport(ActivityKit)
import ActivityKit
#endif

@objc(NaviVoteLiveActivityPlugin)
public class NaviVoteLiveActivityPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "NaviVoteLiveActivityPlugin"
    public let jsName = "NaviVoteLiveActivity"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "isSupported", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "startActivity", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "updateActivity", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "endActivity", returnType: CAPPluginReturnPromise)
    ]

    #if canImport(ActivityKit)
    private var currentActivityBox: Any?
    #endif

    @objc func isSupported(_ call: CAPPluginCall) {
        #if canImport(ActivityKit)
        if #available(iOS 16.2, *) {
            call.resolve([
                "supported": ActivityAuthorizationInfo().areActivitiesEnabled,
                "platform": "ios"
            ])
            return
        }
        #endif
        call.resolve([
            "supported": false,
            "platform": "ios"
        ])
    }

    @objc func startActivity(_ call: CAPPluginCall) {
        #if canImport(ActivityKit)
        if #available(iOS 16.2, *) {
            guard ActivityAuthorizationInfo().areActivitiesEnabled else {
                call.resolve([
                    "started": false,
                    "activityId": NSNull()
                ])
                return
            }

            let destinationName = call.getString("destinationName") ?? "목적지"
            let stateDict = call.getObject("state") ?? [:]
            let attributes = NaviVoteActivityAttributes(destinationName: destinationName)
            let contentState = Self.parseState(stateDict)

            Task {
                // End any lingering previous NaviVote Live Activities so Lock Screen never stacks duplicates
                for existing in Activity<NaviVoteActivityAttributes>.activities {
                    await existing.end(nil, dismissalPolicy: .immediate)
                }
                do {
                    let content = ActivityContent(state: contentState, staleDate: nil)
                    let activity = try Activity<NaviVoteActivityAttributes>.request(
                        attributes: attributes,
                        content: content
                    )
                    self.currentActivityBox = activity
                    call.resolve([
                        "started": true,
                        "activityId": activity.id
                    ])
                } catch {
                    call.reject("LIVE_ACTIVITY_START_FAILED: \(error.localizedDescription)", nil, error)
                }
            }
            return
        }
        #endif
        call.resolve([
            "started": false,
            "activityId": NSNull()
        ])
    }

    #if canImport(ActivityKit)
    @available(iOS 16.2, *)
    private func resolveActiveActivity() -> Activity<NaviVoteActivityAttributes>? {
        if let box = currentActivityBox as? Activity<NaviVoteActivityAttributes>,
           box.activityState == .active || box.activityState == .stale {
            return box
        }
        if let existing = Activity<NaviVoteActivityAttributes>.activities.first(where: {
            $0.activityState == .active || $0.activityState == .stale
        }) {
            currentActivityBox = existing
            return existing
        }
        return nil
    }
    #endif

    @objc func updateActivity(_ call: CAPPluginCall) {
        #if canImport(ActivityKit)
        if #available(iOS 16.2, *),
           let activity = resolveActiveActivity() {
            let stateDict = call.getObject("state") ?? [:]
            let contentState = Self.parseState(stateDict)
            Task {
                await activity.update(ActivityContent(state: contentState, staleDate: nil))
                call.resolve(["updated": true])
            }
            return
        }
        #endif
        call.resolve(["updated": false])
    }

    @objc func endActivity(_ call: CAPPluginCall) {
        #if canImport(ActivityKit)
        if #available(iOS 16.2, *) {
            let targets = Activity<NaviVoteActivityAttributes>.activities
            guard !targets.isEmpty else {
                currentActivityBox = nil
                call.resolve(["ended": false])
                return
            }
            Task {
                for existing in targets {
                    await existing.end(nil, dismissalPolicy: .immediate)
                }
                self.currentActivityBox = nil
                call.resolve(["ended": true])
            }
            return
        }
        #endif
        call.resolve(["ended": false])
    }

    #if canImport(ActivityKit)
    @available(iOS 16.2, *)
    private static func parseState(_ dict: JSObject) -> NaviVoteActivityAttributes.ContentState {
        return NaviVoteActivityAttributes.ContentState(
            statusLabel: dict["statusLabel"] as? String ?? "다수결",
            primaryManeuver: dict["primaryManeuver"] as? String ?? "직진",
            primaryDistanceText: dict["primaryDistanceText"] as? String ?? "—",
            primaryRoadName: dict["primaryRoadName"] as? String ?? "",
            secondaryHint: dict["secondaryHint"] as? String ?? "",
            arrivalClockKo: dict["arrivalClockKo"] as? String ?? "",
            remainingDistanceText: dict["remainingDistanceText"] as? String ?? "",
            remainingMinutesText: dict["remainingMinutesText"] as? String ?? "",
            progressRatio: (dict["progressRatio"] as? NSNumber)?.doubleValue ?? 0.0,
            tmapSummary: dict["tmapSummary"] as? String ?? "-",
            naverSummary: dict["naverSummary"] as? String ?? "-",
            kakaoSummary: dict["kakaoSummary"] as? String ?? "-",
            maneuverCode: dict["maneuverCode"] as? String ?? "STRAIGHT",
            laneSummary: dict["laneSummary"] as? String ?? "",
            highwayHint: dict["highwayHint"] as? String ?? "",
            trafficBar: dict["trafficBar"] as? String ?? ""
        )
    }
    #endif
}
