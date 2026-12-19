import Foundation
import Capacitor

@objc(NaviVoteLaneCapturePlugin)
public class NaviVoteLaneCapturePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "NaviVoteLaneCapturePlugin"
    public let jsName = "NaviVoteLaneCapture"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "getCapabilities", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "startListening", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stopListening", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openAccessibilitySettings", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "readLatestIosObservation", returnType: CAPPluginReturnPromise)
    ]

    private let appGroupId = "group.com.navivote.app"
    private let storageKey = "navivote.ios.latestLaneObservation"
    private var pollTimer: Timer?
    private var lastPayloadJson: String?

    @objc func getCapabilities(_ call: CAPPluginCall) {
        let hasGroup = UserDefaults(suiteName: appGroupId) != nil
        call.resolve([
            "platform": "ios",
            "accessibilityCapture": false,
            "replayKitAppGroup": hasGroup
        ])
    }

    @objc func startListening(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.pollTimer?.invalidate()
            self.pollTimer = Timer.scheduledTimer(withTimeInterval: 1.5, repeats: true) { [weak self] _ in
                self?.emitIfChanged()
            }
            self.emitIfChanged()
            call.resolve(["listening": true])
        }
    }

    @objc func stopListening(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.pollTimer?.invalidate()
            self.pollTimer = nil
            call.resolve(["listening": false])
        }
    }

    @objc func openAccessibilitySettings(_ call: CAPPluginCall) {
        call.resolve(["opened": false])
    }

    @objc func readLatestIosObservation(_ call: CAPPluginCall) {
        let payload = UserDefaults(suiteName: appGroupId)?.string(forKey: storageKey)
        if let payload = payload {
            call.resolve(["payloadJson": payload])
        } else {
            call.resolve(["payloadJson": NSNull()])
        }
    }

    private func emitIfChanged() {
        guard let payload = UserDefaults(suiteName: appGroupId)?.string(forKey: storageKey),
              !payload.isEmpty,
              payload != lastPayloadJson else {
            return
        }
        lastPayloadJson = payload
        notifyListeners("laneObservation", data: ["payloadJson": payload])
    }

    deinit {
        pollTimer?.invalidate()
    }
}
