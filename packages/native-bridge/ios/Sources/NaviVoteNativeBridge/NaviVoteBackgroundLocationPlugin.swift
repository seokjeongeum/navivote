import Foundation
import Capacitor
#if canImport(CoreLocation)
import CoreLocation
#endif
#if canImport(UserNotifications)
import UserNotifications
#endif

#if canImport(CoreLocation)
private final class BackgroundLocationDelegate: NSObject, CLLocationManagerDelegate {
    var onLocations: (([CLLocation]) -> Void)?
    var onAuthChanged: ((CLAuthorizationStatus) -> Void)?
    var onError: ((Error) -> Void)?

    func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        onLocations?(locations)
    }

    func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        onAuthChanged?(manager.authorizationStatus)
    }

    func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        onError?(error)
    }
}
#endif

@objc(NaviVoteBackgroundLocationPlugin)
public class NaviVoteBackgroundLocationPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "NaviVoteBackgroundLocationPlugin"
    public let jsName = "NaviVoteBackgroundLocation"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "isSupported", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "startTracking", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stopTracking", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "scheduleResignReminder", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "cancelResignReminder", returnType: CAPPluginReturnPromise)
    ]

    #if canImport(CoreLocation)
    private var locationManager: CLLocationManager?
    private let locationDelegate = BackgroundLocationDelegate()
    private var isTracking = false
    private var minIntervalMs: Double = 1000.0
    private var lastEmitMs: Double = 0.0
    #endif

    private func hasBackgroundLocationMode() -> Bool {
        guard let modes = Bundle.main.object(forInfoDictionaryKey: "UIBackgroundModes") as? [String] else {
            return false
        }
        return modes.contains("location")
    }

    @objc func isSupported(_ call: CAPPluginCall) {
        #if canImport(CoreLocation)
        call.resolve([
            "supported": true,
            "backgroundCapable": hasBackgroundLocationMode(),
            "platform": "ios"
        ])
        #else
        call.resolve([
            "supported": false,
            "backgroundCapable": false,
            "platform": "ios"
        ])
        #endif
    }

    @objc func startTracking(_ call: CAPPluginCall) {
        #if canImport(CoreLocation)
        let requestedMinInterval = Double(call.getInt("minIntervalMs") ?? 1000)
        let requestedDistanceFilter = call.getDouble("distanceFilterM") ?? 3.0

        DispatchQueue.main.async {
            self.minIntervalMs = max(1000.0, requestedMinInterval)
            self.lastEmitMs = 0.0

            let manager: CLLocationManager
            if let existing = self.locationManager {
                manager = existing
            } else {
                let created = CLLocationManager()
                created.delegate = self.locationDelegate
                self.locationManager = created
                manager = created
            }

            manager.activityType = .automotiveNavigation
            manager.desiredAccuracy = kCLLocationAccuracyBestForNavigation
            manager.distanceFilter = max(1.0, requestedDistanceFilter)
            manager.pausesLocationUpdatesAutomatically = false

            let bgCapable = self.hasBackgroundLocationMode()
            if bgCapable {
                manager.allowsBackgroundLocationUpdates = true
                manager.showsBackgroundLocationIndicator = true
            }

            self.locationDelegate.onLocations = { [weak self] locations in
                guard let self = self, self.isTracking, let latest = locations.last else { return }
                guard latest.horizontalAccuracy >= 0 else { return }
                let nowMs = Date().timeIntervalSince1970 * 1000.0
                if nowMs - self.lastEmitMs < self.minIntervalMs {
                    return
                }
                self.lastEmitMs = nowMs

                self.notifyListeners("locationUpdate", data: [
                    "lat": latest.coordinate.latitude,
                    "lng": latest.coordinate.longitude,
                    "accuracy": latest.horizontalAccuracy,
                    "speedMps": latest.speed >= 0 ? latest.speed : NSNull(),
                    "headingDeg": latest.course >= 0 ? latest.course : NSNull(),
                    "timestamp": Int(latest.timestamp.timeIntervalSince1970 * 1000.0)
                ])
            }

            self.locationDelegate.onAuthChanged = { [weak self] status in
                guard let self = self, self.isTracking else { return }
                if status == .authorizedAlways || status == .authorizedWhenInUse {
                    self.locationManager?.startUpdatingLocation()
                }
            }

            self.locationDelegate.onError = { _ in
                // Transient CoreLocation errors (e.g. tunnel kCLErrorLocationUnknown) are ignored safely
            }

            let status = manager.authorizationStatus
            if status == .denied || status == .restricted {
                self.isTracking = false
                call.resolve([
                    "started": false,
                    "backgroundCapable": bgCapable,
                    "reason": "PERMISSION_DENIED"
                ])
                return
            }

            self.isTracking = true
            if status == .notDetermined {
                manager.requestWhenInUseAuthorization()
            } else {
                manager.startUpdatingLocation()
            }

            call.resolve([
                "started": true,
                "backgroundCapable": bgCapable
            ])
        }
        #else
        call.resolve([
            "started": false,
            "backgroundCapable": false,
            "reason": "UNSUPPORTED"
        ])
        #endif
    }

    @objc func stopTracking(_ call: CAPPluginCall) {
        #if canImport(CoreLocation)
        DispatchQueue.main.async {
            self.isTracking = false
            self.locationManager?.stopUpdatingLocation()
            if self.hasBackgroundLocationMode() {
                self.locationManager?.allowsBackgroundLocationUpdates = false
            }
            call.resolve(["stopped": true])
        }
        #else
        call.resolve(["stopped": false])
        #endif
    }

    @objc func scheduleResignReminder(_ call: CAPPluginCall) {
        #if canImport(UserNotifications)
        let delaySec = max(60.0, call.getDouble("delaySeconds") ?? (6.0 * 86400.0))
        let title = call.getString("title") ?? "NaviVote 재서명 안내 (D+6)"
        let body = call.getString("body") ?? "무료 Apple ID 서명이 내일 만료됩니다. SideStore 또는 Sideloadly에서 재서명해 주세요."
        let center = UNUserNotificationCenter.current()
        center.requestAuthorization(options: [.alert, .sound]) { granted, _ in
            guard granted else {
                call.resolve(["scheduled": false, "reason": "PERMISSION_DENIED"])
                return
            }
            let identifier = "navivote.resign.reminder"
            center.removePendingNotificationRequests(withIdentifiers: [identifier])
            let content = UNMutableNotificationContent()
            content.title = title
            content.body = body
            content.sound = .default
            let trigger = UNTimeIntervalNotificationTrigger(timeInterval: delaySec, repeats: false)
            let req = UNNotificationRequest(identifier: identifier, content: content, trigger: trigger)
            center.add(req) { error in
                if let error = error {
                    call.resolve(["scheduled": false, "reason": error.localizedDescription])
                } else {
                    call.resolve(["scheduled": true, "delaySeconds": delaySec])
                }
            }
        }
        #else
        call.resolve(["scheduled": false, "reason": "UNSUPPORTED"])
        #endif
    }

    @objc func cancelResignReminder(_ call: CAPPluginCall) {
        #if canImport(UserNotifications)
        UNUserNotificationCenter.current().removePendingNotificationRequests(
            withIdentifiers: ["navivote.resign.reminder"]
        )
        call.resolve(["cancelled": true])
        #else
        call.resolve(["cancelled": false])
        #endif
    }

    deinit {
        #if canImport(CoreLocation)
        locationManager?.stopUpdatingLocation()
        #endif
    }
}
