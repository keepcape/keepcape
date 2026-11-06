// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "KeepcapePlugin",
    platforms: [.iOS(.v14)],
    products: [
        .library(
            name: "KeepcapePlugin",
            targets: ["KeepcapeCapacitorPlugin"])
    ],
    dependencies: [
        .package(url: "https://github.com/ionic-team/capacitor-swift-pm.git", from: "7.0.0")
    ],
    targets: [
        .target(
            name: "KeepcapeCapacitorPlugin",
            dependencies: [
                .product(name: "Capacitor", package: "capacitor-swift-pm"),
                .product(name: "Cordova", package: "capacitor-swift-pm")
            ],
            path: "ios/Plugin/KeepcapeCapacitorPlugin")
    ]
)