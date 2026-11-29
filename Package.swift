// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "GNote",
    platforms: [.macOS(.v13)],
    products: [.executable(name: "GNote", targets: ["GNote"])],
    dependencies: [.package(url: "https://github.com/sparkle-project/Sparkle", exact: "2.10.1")],
    targets: [.executableTarget(
        name: "GNote",
        dependencies: [.product(name: "Sparkle", package: "Sparkle")],
        linkerSettings: [.unsafeFlags(["-Xlinker", "-rpath", "-Xlinker", "@executable_path/../Frameworks"])]
    )]
)
