import SwiftUI
#if canImport(NaviVoteActivityShared)
import NaviVoteActivityShared
#elseif canImport(NaviVoteWidgetDeps)
import NaviVoteWidgetDeps
#endif
#if canImport(WidgetKit) && canImport(ActivityKit)
import ActivityKit
import WidgetKit

@available(iOS 16.2, *)
public struct NaviVoteLiveActivityWidget: Widget {
    public init() {}

    public var body: some WidgetConfiguration {
        ActivityConfiguration(for: NaviVoteActivityAttributes.self) { context in
            // Lock Screen Live Activity Banner (3-app majority-vote summary card)
            VStack(alignment: .leading, spacing: 8) {
                HStack(alignment: .center, spacing: 10) {
                    ZStack {
                        RoundedRectangle(cornerRadius: 10)
                            .fill(Color.cyan.opacity(0.22))
                            .frame(width: 40, height: 40)
                        Image(systemName: maneuverSymbolName(context.state.maneuverCode))
                            .font(.system(size: 20, weight: .bold))
                            .foregroundColor(.cyan)
                    }
                    VStack(alignment: .leading, spacing: 2) {
                        HStack(spacing: 6) {
                            Text(context.state.primaryDistanceText)
                                .font(.title2.bold())
                                .foregroundColor(.white)
                            Text(context.state.statusLabel)
                                .font(.caption2.bold())
                                .padding(.horizontal, 8)
                                .padding(.vertical, 3)
                                .background(Color.blue.opacity(0.35))
                                .foregroundColor(.white)
                                .clipShape(Capsule())
                        }
                        Text("\(context.state.primaryRoadName) · \(context.state.primaryManeuver)")
                            .font(.subheadline.weight(.semibold))
                            .foregroundColor(.white.opacity(0.92))
                            .lineLimit(1)
                    }
                    Spacer()
                    if !context.state.secondaryHint.isEmpty {
                        Text(context.state.secondaryHint)
                            .font(.caption.bold())
                            .padding(.horizontal, 8)
                            .padding(.vertical, 6)
                            .background(Color.white.opacity(0.14))
                            .foregroundColor(.white)
                            .clipShape(RoundedRectangle(cornerRadius: 10))
                    }
                }

                if !context.state.laneSummary.isEmpty || !context.state.highwayHint.isEmpty {
                    HStack(spacing: 6) {
                        if !context.state.laneSummary.isEmpty {
                            Text("차로 · \(context.state.laneSummary)")
                                .font(.caption2.bold())
                                .padding(.horizontal, 7)
                                .padding(.vertical, 3)
                                .background(Color.cyan.opacity(0.22))
                                .foregroundColor(.cyan)
                                .clipShape(Capsule())
                                .lineLimit(1)
                        }
                        if !context.state.highwayHint.isEmpty {
                            HStack(spacing: 3) {
                                Image(systemName: "signpost.right.fill")
                                    .font(.caption2)
                                Text(context.state.highwayHint)
                                    .font(.caption2.bold())
                                    .lineLimit(1)
                            }
                            .padding(.horizontal, 7)
                            .padding(.vertical, 3)
                            .background(Color.green.opacity(0.24))
                            .foregroundColor(Color(red: 0.65, green: 0.96, blue: 0.78))
                            .clipShape(Capsule())
                        }
                    }
                }

                ProgressView(value: min(1.0, max(0.0, context.state.progressRatio)))
                    .tint(.green)

                HStack(spacing: 6) {
                    providerPill("티맵", context.state.tmapSummary, .blue)
                    providerPill("네이버", context.state.naverSummary, .green)
                    providerPill("카카오", context.state.kakaoSummary, .orange)
                }

                HStack {
                    Text(context.attributes.destinationName)
                        .font(.caption.bold())
                        .foregroundColor(.white.opacity(0.9))
                        .lineLimit(1)
                    Spacer()
                    Text("\(context.state.arrivalClockKo) · \(context.state.remainingMinutesText) · \(context.state.remainingDistanceText)")
                        .font(.caption.monospacedDigit().bold())
                        .foregroundColor(.white)
                }
            }
            .padding(14)
            .activityBackgroundTint(Color(red: 0.06, green: 0.1, blue: 0.2))
            .activitySystemActionForegroundColor(.white)
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    HStack(spacing: 4) {
                        Image(systemName: maneuverSymbolName(context.state.maneuverCode))
                            .font(.subheadline.bold())
                            .foregroundColor(.cyan)
                        Text(context.state.primaryDistanceText)
                            .font(.headline.bold())
                    }
                }
                DynamicIslandExpandedRegion(.trailing) {
                    Text(context.state.statusLabel)
                        .font(.caption2.bold())
                        .foregroundColor(.cyan)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    VStack(alignment: .leading, spacing: 4) {
                        Text("\(context.state.primaryRoadName) · \(context.state.primaryManeuver)")
                            .font(.caption.bold())
                            .lineLimit(1)
                        if !context.state.highwayHint.isEmpty {
                            Text(context.state.highwayHint)
                                .font(.caption2.weight(.semibold))
                                .foregroundColor(.green)
                                .lineLimit(1)
                        } else if !context.state.laneSummary.isEmpty {
                            Text("차로 · \(context.state.laneSummary)")
                                .font(.caption2.weight(.semibold))
                                .foregroundColor(.cyan)
                                .lineLimit(1)
                        }
                        Text("\(context.state.arrivalClockKo) · \(context.state.remainingDistanceText)")
                            .font(.caption2)
                            .foregroundColor(.secondary)
                    }
                }
            } compactLeading: {
                HStack(spacing: 3) {
                    Image(systemName: maneuverSymbolName(context.state.maneuverCode))
                        .font(.caption2.bold())
                        .foregroundColor(.cyan)
                    Text(context.state.primaryDistanceText)
                        .font(.caption2.bold())
                }
            } compactTrailing: {
                Text(context.state.statusLabel)
                    .font(.caption2)
                    .foregroundColor(.cyan)
            } minimal: {
                Image(systemName: maneuverSymbolName(context.state.maneuverCode))
                    .foregroundColor(.cyan)
            }
        }
    }

    private func maneuverSymbolName(_ code: String) -> String {
        switch code {
        case "LEFT":
            return "arrow.turn.up.left"
        case "RIGHT":
            return "arrow.turn.up.right"
        case "SLIGHT_LEFT":
            return "arrow.up.left"
        case "SLIGHT_RIGHT":
            return "arrow.up.right"
        case "UTURN":
            return "arrow.uturn.left"
        case "ROUNDABOUT":
            return "arrow.triangle.2.circlepath"
        case "HIGHWAY_EXIT", "HIGHWAY_ENTER":
            return "arrow.up.right.square"
        case "ARRIVE":
            return "flag.checkered"
        default:
            return "arrow.up"
        }
    }

    @ViewBuilder
    private func providerPill(_ name: String, _ summary: String, _ color: Color) -> some View {
        HStack(spacing: 3) {
            Circle().fill(color).frame(width: 6, height: 6)
            Text("\(name) \(summary)")
                .font(.caption2.weight(.semibold))
                .foregroundColor(.white.opacity(0.9))
                .lineLimit(1)
        }
        .padding(.horizontal, 6)
        .padding(.vertical, 3)
        .background(Color.white.opacity(0.1))
        .clipShape(Capsule())
    }
}
#endif
