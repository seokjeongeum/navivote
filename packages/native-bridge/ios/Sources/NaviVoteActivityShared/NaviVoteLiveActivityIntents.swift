import Foundation
#if canImport(AppIntents) && canImport(ActivityKit)
import ActivityKit
import AppIntents

public extension Notification.Name {
    static let naviVoteEndDriveRequested = Notification.Name("com.navivote.app.endDriveFromLiveActivity")
}

public enum NaviVoteLiveActivityPendingAction {
    public static let endKey = "navivote.pendingEndFromLiveActivity"
}

@available(iOS 17.0, *)
public struct EndNavigationLiveActivityIntent: LiveActivityIntent {
    public static var title: LocalizedStringResource = "안내 종료"
    public static var description = IntentDescription("진행 중인 NaviVote 경로 안내와 라이브 액티비티를 종료합니다.")
    public static var openAppWhenRun: Bool = false

    public init() {}

    public func perform() async throws -> some IntentResult {
        for activity in Activity<NaviVoteActivityAttributes>.activities {
            await activity.end(nil, dismissalPolicy: .immediate)
        }
        UserDefaults.standard.set(true, forKey: NaviVoteLiveActivityPendingAction.endKey)
        NotificationCenter.default.post(name: .naviVoteEndDriveRequested, object: nil)
        return .result()
    }
}
#endif
