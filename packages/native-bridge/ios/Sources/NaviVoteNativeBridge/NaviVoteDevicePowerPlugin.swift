import Foundation
import Capacitor
#if canImport(UIKit)
import UIKit
#endif

@objc(NaviVoteDevicePowerPlugin)
public class NaviVoteDevicePowerPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "NaviVoteDevicePowerPlugin"
    public let jsName = "NaviVoteDevicePower"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "getPowerSnapshot", returnType: CAPPluginReturnPromise)
    ]

    public override func load() {
        super.load()
        #if canImport(UIKit)
        DispatchQueue.main.async {
            if !UIDevice.current.isBatteryMonitoringEnabled {
                UIDevice.current.isBatteryMonitoringEnabled = true
            }
        }
        let nc = NotificationCenter.default
        nc.addObserver(
            self,
            selector: #selector(handlePowerStateChange),
            name: UIDevice.batteryLevelDidChangeNotification,
            object: nil
        )
        nc.addObserver(
            self,
            selector: #selector(handlePowerStateChange),
            name: UIDevice.batteryStateDidChangeNotification,
            object: nil
        )
        nc.addObserver(
            self,
            selector: #selector(handlePowerStateChange),
            name: ProcessInfo.thermalStateDidChangeNotification,
            object: nil
        )
        nc.addObserver(
            self,
            selector: #selector(handlePowerStateChange),
            name: Notification.Name.NSProcessInfoPowerStateDidChange,
            object: nil
        )
        #endif
    }

    deinit {
        NotificationCenter.default.removeObserver(self)
    }

    @objc private func handlePowerStateChange() {
        #if canImport(UIKit)
        DispatchQueue.main.async {
            self.notifyListeners("powerStateChanged", data: self.buildSnapshotOnMain())
        }
        #endif
    }

    private func buildSnapshotOnMain() -> [String: Any] {
        let lowPowerMode = ProcessInfo.processInfo.isLowPowerModeEnabled
        let thermalState: String
        switch ProcessInfo.processInfo.thermalState {
        case .nominal:
            thermalState = "nominal"
        case .fair:
            thermalState = "fair"
        case .serious:
            thermalState = "serious"
        case .critical:
            thermalState = "critical"
        @unknown default:
            thermalState = "unknown"
        }

        let sampledAt = Int(Date().timeIntervalSince1970 * 1000)

        #if canImport(UIKit)
        let device = UIDevice.current
        if !device.isBatteryMonitoringEnabled {
            device.isBatteryMonitoringEnabled = true
        }
        let rawLevel = device.batteryLevel
        let batteryLevelPct: Any = rawLevel >= 0 ? Int(round(Double(rawLevel) * 100.0)) : NSNull()

        let batteryState: String
        switch device.batteryState {
        case .unplugged:
            batteryState = "unplugged"
        case .charging:
            batteryState = "charging"
        case .full:
            batteryState = "full"
        case .unknown:
            batteryState = "unknown"
        @unknown default:
            batteryState = "unknown"
        }

        return [
            "supported": true,
            "platform": "ios",
            "batteryLevelPct": batteryLevelPct,
            "batteryState": batteryState,
            "lowPowerMode": lowPowerMode,
            "thermalState": thermalState,
            "sampledAt": sampledAt
        ]
        #else
        return [
            "supported": false,
            "platform": "ios",
            "batteryLevelPct": NSNull(),
            "batteryState": "unknown",
            "lowPowerMode": lowPowerMode,
            "thermalState": thermalState,
            "sampledAt": sampledAt
        ]
        #endif
    }

    @objc func getPowerSnapshot(_ call: CAPPluginCall) {
        #if canImport(UIKit)
        DispatchQueue.main.async {
            call.resolve(self.buildSnapshotOnMain())
        }
        #else
        call.resolve(self.buildSnapshotOnMain())
        #endif
    }
}
