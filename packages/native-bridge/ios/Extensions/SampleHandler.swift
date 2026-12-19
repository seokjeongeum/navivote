import Foundation
#if canImport(ReplayKit) && canImport(CoreImage)
import CoreImage
import ReplayKit

/**
 * Apple-sanctioned ReplayKit Broadcast Upload Extension scaffold.
 * IMPORTANT iOS SANDBOX CONSTRAINT:
 * - Captures ONLY frames from a user-started System Screen Broadcast (foreground screen).
 * - Cannot read background apps silently on iOS.
 * - Writes lane-bar ROI summaries to shared App Group UserDefaults for NaviVote to vote on.
 */
@available(iOS 15.0, *)
open class SampleHandler: RPBroadcastSampleHandler {
    private let appGroupId = "group.com.navivote.app"
    private let storageKey = "navivote.ios.latestLaneObservation"
    private var lastProcessedAt: TimeInterval = 0

    open override func broadcastStarted(withSetupInfo setupInfo: [String: NSObject]?) {
        lastProcessedAt = 0
    }

    open override func processSampleBuffer(
        _ sampleBuffer: CMSampleBuffer,
        with sampleBufferType: RPSampleBufferType
    ) {
        guard sampleBufferType == .video else { return }
        let now = Date().timeIntervalSince1970
        // Throttle to ~1 Hz to protect battery and thermal headroom during driving
        guard now - lastProcessedAt >= 1.0 else { return }
        lastProcessedAt = now

        guard let pixelBuffer = CMSampleBufferGetImageBuffer(sampleBuffer) else { return }
        let ciImage = CIImage(cvPixelBuffer: pixelBuffer)
        let extent = ciImage.extent
        guard extent.width > 0, extent.height > 0 else { return }

        // Lower lane-guidance ROI (y = 78%..88% from top in UIKit coords -> 12%..22% from bottom in CoreImage)
        let roi = CGRect(
            x: extent.width * 0.16,
            y: extent.height * 0.12,
            width: extent.width * 0.68,
            height: extent.height * 0.10
        )

        let payload: [String: Any] = [
            "observedAt": Int(now * 1000),
            "source": "IOS_REPLAYKIT",
            "roiWidth": Int(roi.width),
            "roiHeight": Int(roi.height)
        ]

        if let defaults = UserDefaults(suiteName: appGroupId),
           let data = try? JSONSerialization.data(withJSONObject: payload),
           let json = String(data: data, encoding: .utf8) {
            defaults.set(json, forKey: storageKey)
        }
    }
}
#endif
