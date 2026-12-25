// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "NavivoteNativeBridge",
    platforms: [.iOS(.v16)],
    products: [
        .library(
            name: "NavivoteNativeBridge",
            targets: ["NaviVoteNativeBridge"]),
        .library(
            name: "NaviVoteActivityShared",
            targets: ["NaviVoteActivityShared"])
    ],
    dependencies: [
        .package(url: "https://github.com/ionic-team/capacitor.git", from: "9.0.0")
    ],
    targets: [
        .target(
            name: "NaviVoteActivityShared",
            dependencies: [],
            path: "ios/Sources/NaviVoteActivityShared"),
        .target(
            name: "NaviVoteNativeBridge",
            dependencies: [
                "NaviVoteActivityShared",
                .product(name: "Capacitor", package: "capacitor")
            ],
            path: "ios/Sources/NaviVoteNativeBridge")
    ]
)
