// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "NavivoteNativeBridge",
    platforms: [.iOS(.v16)],
    products: [
        .library(
            name: "NavivoteNativeBridge",
            targets: ["NaviVoteNativeBridge"])
    ],
    dependencies: [
        .package(url: "https://github.com/ionic-team/capacitor.git", from: "9.0.0")
    ],
    targets: [
        .target(
            name: "NaviVoteNativeBridge",
            dependencies: [
                .product(name: "Capacitor", package: "capacitor")
            ],
            path: "ios/Sources/NaviVoteNativeBridge")
    ]
)
