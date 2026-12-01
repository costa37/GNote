import AppKit
import WebKit

// WebKit can paint two different carets for the same DOM Range. Measure pixels
// in a focused view and compare the empty caret with a real text insertion.
struct Failure: Error, CustomStringConvertible { let description: String }

@MainActor final class CaretTest: NSObject, WKNavigationDelegate {
    let web = WKWebView(frame: NSRect(x: 0, y: 0, width: 600, height: 320))
    let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 600, height: 320),
                          styleMask: [.titled], backing: .buffered, defer: false)

    func start() {
        NSApp.setActivationPolicy(.regular)
        NSApp.activate(ignoringOtherApps: true)
        window.contentView = web
        window.makeKeyAndOrderFront(nil)
        window.makeFirstResponder(web)
        web.navigationDelegate = self
        let url = URL(fileURLWithPath: CommandLine.arguments[1])
        web.loadFileURL(url, allowingReadAccessTo: url.deletingLastPathComponent())
    }

    func press(_ code: UInt16, _ character: String) async throws {
        for type in [NSEvent.EventType.keyDown, .keyUp] {
            let event = NSEvent.keyEvent(with: type, location: .zero, modifierFlags: [],
                timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
                context: nil, characters: character, charactersIgnoringModifiers: character,
                isARepeat: false, keyCode: code)!
            window.sendEvent(event)
        }
        try await Task.sleep(nanoseconds: 60_000_000)
    }

    func paintedCaret() async throws -> CGRect {
        // A backgrounded window never paints its insertion point. Regain window
        // focus if macOS switched apps, leaving the DOM selection untouched.
        let deadline = ProcessInfo.processInfo.systemUptime + 3
        while ProcessInfo.processInfo.systemUptime < deadline {
            if !NSApp.isActive || !window.isKeyWindow {
                NSApp.activate(ignoringOtherApps: true)
                window.makeKeyAndOrderFront(nil)
            }
            let image = try await web.takeSnapshot(configuration: nil)
            guard let data = image.tiffRepresentation, let pixels = NSBitmapImageRep(data: data) else {
                throw Failure(description: "WebKit snapshot unavailable")
            }
            let scale = CGFloat(pixels.pixelsWide) / image.size.width
            var bounds = CGRect.null
            for y in 0..<min(pixels.pixelsHigh, Int(140 * scale)) {
                for x in 0..<min(pixels.pixelsWide, Int(220 * scale)) {
                    guard let c = pixels.colorAt(x: x, y: y)?.usingColorSpace(.deviceRGB),
                          c.redComponent > 0.85, c.greenComponent < 0.25, c.blueComponent < 0.25 else { continue }
                    bounds = bounds.union(CGRect(x: CGFloat(x)/scale, y: CGFloat(y)/scale,
                                                 width: 1/scale, height: 1/scale))
                }
            }
            if !bounds.isNull { return bounds }
            try await Task.sleep(nanoseconds: 80_000_000)
        }
        throw Failure(description: "No painted caret in the focused test editor")
    }

    func checkCreation(_ method: String, size: Int) async throws {
        NSApp.activate(ignoringOtherApps: true)
        window.makeKeyAndOrderFront(nil)
        window.makeFirstResponder(web)
        _ = try await web.evaluateJavaScript("""
            editor.style.fontSize='\(size)px'; editor.style.caretColor='#ff0000';
            loadNote(''); selection().collapse(editor,0); true
            """)
        if method == "+ Space" {
            try await press(24, "+")
            try await press(49, " ")
        } else {
            _ = try await web.evaluateJavaScript("format('checklist'); true")
            if method == "Return" { try await press(36, "\r") }
        }
        var markerRight: CGFloat?
        for _ in 0..<20 {
            markerRight = try await web.evaluateJavaScript("rowMark(rowAtCaret())?.getBoundingClientRect().right") as? CGFloat
            if markerRight != nil { break }
            try await Task.sleep(nanoseconds: 50_000_000)
        }
        guard let right = markerRight else {
            throw Failure(description: "\(method) did not create a checkbox")
        }
        try await Task.sleep(nanoseconds: 120_000_000)
        let empty = try await paintedCaret()
        try await press(17, "t")
        let typed = try await paintedCaret()
        guard empty.minX > right, abs(empty.minY - typed.minY) <= 1,
              abs(empty.maxY - typed.maxY) <= 1 else {
            throw Failure(description: "\(method), \(size)px: checkbox right \(right), empty caret \(empty), typed caret \(typed)")
        }
        print("PASS painted caret: \(method), \(size)px")
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        Task { @MainActor in
            do {
                for size in [16, 24] {
                    for method in ["Lists menu command", "+ Space", "Return"] {
                        try await checkCreation(method, size: size)
                    }
                }
                exit(0)
            } catch {
                fputs("FAIL: \(error)\n", stderr)
                exit(1)
            }
        }
    }
}

let app = NSApplication.shared
let test = MainActor.assumeIsolated { CaretTest() }
MainActor.assumeIsolated { test.start() }
DispatchQueue.main.asyncAfter(deadline: .now() + 45) { fputs("Caret test timed out\n", stderr); exit(2) }
app.run()
