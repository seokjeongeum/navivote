import SwiftUI
#if canImport(AppIntents)
import AppIntents
#endif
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
            // Compact 4-row Lock Screen banner (~136pt total, safely inside iOS 160pt hard cap)
            VStack(alignment: .leading, spacing: 6) {
                // Row 1 (~40pt): Maneuver icon + primary distance/status/road + right stacked secondary/IC chips
                HStack(alignment: .center, spacing: 8) {
                    ZStack {
                        RoundedRectangle(cornerRadius: 9)
                            .fill(Color.cyan.opacity(0.22))
                            .frame(width: 36, height: 36)
                        Image(systemName: maneuverSymbolName(context.state.maneuverCode))
                            .font(.system(size: 18, weight: .bold))
                            .foregroundColor(.cyan)
                    }

                    VStack(alignment: .leading, spacing: 1) {
                        HStack(spacing: 5) {
                            Text(context.state.primaryDistanceText)
                                .font(.title3.bold())
                                .foregroundColor(.white)
                                .lineLimit(1)
                                .minimumScaleFactor(0.85)
                            Text(context.state.statusLabel)
                                .font(.caption2.bold())
                                .padding(.horizontal, 6)
                                .padding(.vertical, 2)
                                .background(Color.blue.opacity(0.4))
                                .foregroundColor(.white)
                                .clipShape(Capsule())
                                .lineLimit(1)
                                .fixedSize(horizontal: true, vertical: false)
                        }
                        HStack(spacing: 4) {
                            Text(primaryLineText(context.state))
                                .font(.caption.weight(.semibold))
                                .foregroundColor(.white.opacity(0.92))
                                .lineLimit(1)
                                .minimumScaleFactor(0.8)
                            if !context.state.highwayHint.isEmpty && !context.state.laneSummary.isEmpty {
                                Text("· \(context.state.laneSummary)")
                                    .font(.caption2.bold())
                                    .foregroundColor(.cyan)
                                    .lineLimit(1)
                                    .minimumScaleFactor(0.8)
                            }
                        }
                    }

                    Spacer(minLength: 4)

                    if !context.state.secondaryHint.isEmpty || !context.state.highwayHint.isEmpty || !context.state.laneSummary.isEmpty {
                        VStack(alignment: .trailing, spacing: 3) {
                            if !context.state.secondaryHint.isEmpty {
                                Text(context.state.secondaryHint)
                                    .font(.caption2.bold())
                                    .padding(.horizontal, 6)
                                    .padding(.vertical, 3)
                                    .background(Color.white.opacity(0.14))
                                    .foregroundColor(.white)
                                    .clipShape(RoundedRectangle(cornerRadius: 7))
                                    .lineLimit(1)
                                    .minimumScaleFactor(0.8)
                            }
                            if !context.state.highwayHint.isEmpty {
                                HStack(spacing: 3) {
                                    Image(systemName: "signpost.right.fill")
                                        .font(.system(size: 9))
                                    Text(context.state.highwayHint)
                                        .font(.caption2.bold())
                                        .lineLimit(1)
                                        .minimumScaleFactor(0.8)
                                }
                                .padding(.horizontal, 6)
                                .padding(.vertical, 2)
                                .background(Color.green.opacity(0.28))
                                .foregroundColor(Color(red: 0.65, green: 0.96, blue: 0.78))
                                .clipShape(Capsule())
                            } else if !context.state.laneSummary.isEmpty {
                                Text("차로 · \(context.state.laneSummary)")
                                    .font(.caption2.bold())
                                    .padding(.horizontal, 6)
                                    .padding(.vertical, 2)
                                    .background(Color.cyan.opacity(0.24))
                                    .foregroundColor(.cyan)
                                    .clipShape(Capsule())
                                    .lineLimit(1)
                                    .minimumScaleFactor(0.8)
                            }
                        }
                        .fixedSize(horizontal: true, vertical: false)
                    }
                }

                // Row 2 (10pt): Color-coded traffic progress bar + white pin (always visible at 0%)
                trafficProgressBar(
                    trafficBar: context.state.trafficBar,
                    progressRatio: context.state.progressRatio
                )

                // Row 3 (~20pt): 3-provider consensus chips
                HStack(spacing: 5) {
                    providerPill("티맵", context.state.tmapSummary, .blue)
                    providerPill("네이버", context.state.naverSummary, .green)
                    providerPill("카카오", context.state.kakaoSummary, .orange)
                }

                // Row 4 (~28pt): Destination + ETA left, deep-link quick actions right (never clipped)
                HStack(alignment: .center, spacing: 6) {
                    VStack(alignment: .leading, spacing: 1) {
                        Text(context.attributes.destinationName)
                            .font(.caption.bold())
                            .foregroundColor(.white.opacity(0.95))
                            .lineLimit(1)
                        Text("\(context.state.arrivalClockKo) · \(context.state.remainingMinutesText) · \(context.state.remainingDistanceText)")
                            .font(.caption2.monospacedDigit().weight(.medium))
                            .foregroundColor(.white.opacity(0.82))
                            .lineLimit(1)
                            .minimumScaleFactor(0.85)
                    }
                    Spacer(minLength: 4)
                    HStack(spacing: 5) {
                        if let revoteUrl = URL(string: "navivote://drive?action=revote") {
                            Link(destination: revoteUrl) {
                                Label("재투표", systemImage: "arrow.triangle.2.circlepath")
                                    .font(.caption2.bold())
                                    .padding(.horizontal, 8)
                                    .padding(.vertical, 5)
                                    .background(Color.blue.opacity(0.38))
                                    .foregroundColor(.white)
                                    .clipShape(Capsule())
                            }
                        }
                        if #available(iOS 17.0, *) {
                            #if canImport(AppIntents)
                            Button(intent: EndNavigationLiveActivityIntent()) {
                                Label("종료", systemImage: "xmark.circle.fill")
                                    .font(.caption2.bold())
                                    .padding(.horizontal, 8)
                                    .padding(.vertical, 5)
                                    .background(Color.red.opacity(0.38))
                                    .foregroundColor(.white)
                                    .clipShape(Capsule())
                            }
                            .buttonStyle(.plain)
                            #endif
                        } else if let endUrl = URL(string: "navivote://drive?action=end") {
                            Link(destination: endUrl) {
                                Label("종료", systemImage: "xmark.circle.fill")
                                    .font(.caption2.bold())
                                    .padding(.horizontal, 8)
                                    .padding(.vertical, 5)
                                    .background(Color.red.opacity(0.38))
                                    .foregroundColor(.white)
                                    .clipShape(Capsule())
                            }
                        }
                    }
                    .fixedSize(horizontal: true, vertical: false)
                }
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 10)
            .dynamicTypeSize(...DynamicTypeSize.large)
            .widgetURL(URL(string: "navivote://drive?action=open"))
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
                    VStack(alignment: .leading, spacing: 5) {
                        Text(primaryLineText(context.state))
                            .font(.caption.bold())
                            .lineLimit(1)
                        trafficProgressBar(
                            trafficBar: context.state.trafficBar,
                            progressRatio: context.state.progressRatio
                        )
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
                        HStack {
                            Text("\(context.state.arrivalClockKo) · \(context.state.remainingMinutesText) · \(context.state.remainingDistanceText)")
                                .font(.caption2.monospacedDigit())
                                .foregroundColor(.secondary)
                            Spacer()
                            if let revoteUrl = URL(string: "navivote://drive?action=revote") {
                                Link("재투표", destination: revoteUrl)
                                    .font(.caption2.bold())
                                    .foregroundColor(.cyan)
                            }
                        }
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
            .widgetURL(URL(string: "navivote://drive?action=open"))
        }
    }

    private struct TrafficBarSegment: Identifiable {
        let id: Int
        let color: Color
        let weight: CGFloat
    }

    private func primaryLineText(_ state: NaviVoteActivityAttributes.ContentState) -> String {
        let road = state.primaryRoadName.trimmingCharacters(in: .whitespacesAndNewlines)
        if road.isEmpty || road == "교차로" || road == "진행 방향" {
            return state.primaryManeuver
        }
        return "\(road) · \(state.primaryManeuver)"
    }

    private func parseTrafficSegments(_ raw: String) -> [TrafficBarSegment] {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else {
            return [TrafficBarSegment(id: 0, color: .green, weight: 100)]
        }
        var result: [TrafficBarSegment] = []
        for (idx, token) in trimmed.split(separator: "|").enumerated() {
            let parts = token.split(separator: ":")
            guard parts.count == 2, let pct = Double(parts[1]), pct > 0 else { continue }
            let color: Color
            switch parts[0] {
            case "S":
                color = Color(red: 0.13, green: 0.77, blue: 0.37) // #22c55e
            case "W":
                color = Color(red: 0.96, green: 0.62, blue: 0.04) // #f59e0b
            case "C":
                color = Color(red: 0.94, green: 0.27, blue: 0.27) // #ef4444
            default:
                color = Color(red: 0.39, green: 0.45, blue: 0.55) // #64748b
            }
            result.append(TrafficBarSegment(id: idx, color: color, weight: CGFloat(pct)))
        }
        return result.isEmpty ? [TrafficBarSegment(id: 0, color: .green, weight: 100)] : result
    }

    @ViewBuilder
    private func trafficProgressBar(trafficBar: String, progressRatio: Double) -> some View {
        let segments = parseTrafficSegments(trafficBar)
        let totalWeight = max(1.0, segments.reduce(CGFloat(0)) { $0 + $1.weight })
        let safeRatio = progressRatio.isFinite ? min(1.0, max(0.0, progressRatio)) : 0.0

        GeometryReader { geo in
            let totalW = max(1.0, geo.size.width)
            let dotX = min(totalW - 5.0, max(5.0, totalW * CGFloat(safeRatio)))

            ZStack(alignment: .leading) {
                HStack(spacing: 0) {
                    ForEach(segments) { seg in
                        Rectangle()
                            .fill(seg.color)
                            .frame(width: totalW * (seg.weight / totalWeight), height: 5)
                    }
                }
                .overlay(alignment: .leading) {
                    Rectangle()
                        .fill(Color.black.opacity(0.55))
                        .frame(width: totalW * CGFloat(safeRatio), height: 5)
                }
                .frame(width: totalW, height: 5)
                .clipShape(Capsule())

                Circle()
                    .fill(Color.white)
                    .frame(width: 10, height: 10)
                    .overlay(
                        Circle()
                            .stroke(Color(red: 0.06, green: 0.1, blue: 0.2), lineWidth: 1.5)
                    )
                    .position(x: dotX, y: geo.size.height / 2.0)
            }
            .frame(width: totalW, height: geo.size.height, alignment: .leading)
        }
        .frame(height: 10)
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
                .foregroundColor(.white.opacity(0.92))
                .lineLimit(1)
                .minimumScaleFactor(0.8)
        }
        .padding(.horizontal, 6)
        .padding(.vertical, 3)
        .background(Color.white.opacity(0.11))
        .clipShape(Capsule())
    }
}
#endif
