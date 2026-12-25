import SwiftUI
#if canImport(WidgetKit) && canImport(ActivityKit)
import WidgetKit

@available(iOS 16.2, *)
@main
struct NaviVoteLiveActivityBundle: WidgetBundle {
    var body: some Widget {
        NaviVoteLiveActivityWidget()
    }
}
#endif
