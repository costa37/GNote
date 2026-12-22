import AppKit
import WebKit

// Compiled only into the disposable test bundle. Exercise the real menus,
// window controllers and WKWebView on AppKit's main thread.
@MainActor
private struct AppRegression {
    let directory = Bundle.main.bundleURL.deletingLastPathComponent()
    var notes: URL { directory.appendingPathComponent("Notes") }
    var controller: NSDocumentController { .shared }

    struct Failure: Error, CustomStringConvertible { let description: String }
    func require(_ condition: Bool, _ message: String) throws {
        if !condition { throw Failure(description: message) }
    }
    func until(_ description: String, _ predicate: () async throws -> Bool) async throws {
        for _ in 0..<150 {
            if try await predicate() { return }
            try await Task.sleep(nanoseconds: 100_000_000)
        }
        throw Failure(description: description)
    }
    func descendants(_ view: NSView) -> [NSView] {
        [view] + view.subviews.flatMap(descendants)
    }
    func webView(_ window: NSWindow) throws -> WKWebView {
        guard let content = window.contentView, let web = descendants(content).compactMap({ $0 as? WKWebView }).first
        else { throw Failure(description: "Missing editor web view") }
        return web
    }
    func window(for document: NSDocument) throws -> NSWindow {
        guard let window = document.windowControllers.first?.window else { throw Failure(description: "Missing document window") }
        return window
    }
    func menu(_ item: String) throws {
        guard let submenu = NSApp.mainMenu?.items.compactMap(\.submenu).first(where: { $0.item(withTitle: item) != nil }),
              let index = submenu.items.firstIndex(where: { $0.title == item }) else {
            throw Failure(description: "Missing menu command \(item)")
        }
        submenu.performActionForItem(at: index)
    }
    func editorReady(_ web: WKWebView) async throws {
        try await until("Editor did not load") {
            (try? await web.evaluateJavaScript("typeof loaded !== 'undefined' && loaded") as? Bool) == true
        }
    }
    func insert(_ value: String, in web: WKWebView) async throws {
        let result: Any? = try await web.callAsyncJavaScript("editor.focus(); return document.execCommand('insertText',false,text)",
                                                       arguments: ["text": value], in: nil, contentWorld: .page)
        try require(result as? Bool == true, "Insert text failed")
    }
    func names(_ window: NSWindow) -> [String] {
        (window.tabbedWindows ?? [window]).compactMap { ($0.windowController?.document as? NSDocument)?.fileURL?.lastPathComponent }
    }
    var frontDocumentWindow: NSWindow? {
        let front = NSApp.orderedWindows.first { $0.isVisible && $0.windowController?.document is NSDocument }
        return front?.tabGroup?.selectedWindow ?? front
    }
    func state() throws -> [String: [String]] {
        guard let window = frontDocumentWindow, let active = (window.windowController?.document as? NSDocument)?.fileURL else {
            throw Failure(description: "No active saved document")
        }
        return ["tabs": names(window), "selected": [active.lastPathComponent]]
    }
    func command(_ key: String, code: UInt16, shift: Bool = false, in window: NSWindow) throws {
        let characters = key
        guard let event = NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: shift ? [.command, .shift] : .command,
                                           timestamp: 0, windowNumber: window.windowNumber, context: nil,
                                           characters: characters, charactersIgnoringModifiers: characters, isARepeat: false, keyCode: code)
        else { throw Failure(description: "Could not construct shortcut") }
        // The disposable test app may be in the background. Route the menu
        // to the same responder that the active document window would use.
        let item = NSApp.mainMenu?.item(withTitle: "Edit")?.submenu?.items.first {
            $0.keyEquivalent == key && $0.keyEquivalentModifierMask.contains(.shift) == shift
        }
        let original = item?.target
        item?.target = window.windowController
        defer { item?.target = original }
        try require(NSApp.mainMenu?.performKeyEquivalent(with: event) == true, "Ignored shortcut shift=\(shift) Command-\(characters)")
    }
    func checkUI(_ window: NSWindow, web: WKWebView) async throws {
        guard let toolbar = window.toolbar else { throw Failure(description: "Missing document toolbar") }
        try require(toolbar.isVisible && window.toolbarStyle == .unified && toolbar.displayMode == .iconOnly,
                    "Expected a visible unified icon toolbar")
        let items = (toolbar.visibleItems ?? []).filter { $0.itemIdentifier != .flexibleSpace }
        try require(items.map(\.label) == ["Show in Finder","Lists","Find","Save","Move to Trash"], "Unexpected visible toolbar actions")
        try require(items.allSatisfy { $0.image != nil || ($0.view as? NSButton)?.image != nil }, "Missing toolbar icon")
        try require(window.title.contains("Bravo"), "Active note name missing from title bar")
        try require(window.subtitle.hasPrefix("Saved ") && window.tabGroup?.isTabBarVisible == true,
                    "Missing saved subtitle or tab strip")
        let frame = web.convert(web.bounds, to: nil)
        let layout = window.contentLayoutRect
        try require(frame.height > 0 && abs(frame.width - layout.width) <= 1 &&
                    abs(frame.maxY - layout.maxY) <= 1, "Editor no longer fills the area below the header")

        _ = try await web.evaluateJavaScript("selection().collapse(editor, 0)")
        try command("f", code: 3, in: window)
        try await until("Find did not focus the search field") {
            try await web.evaluateJavaScript("document.activeElement === query") as? Bool == true
        }
        _ = try await web.evaluateJavaScript("document.execCommand('insertText', false, 'bravo')")
        let firstCount = try await web.evaluateJavaScript("matchCount.textContent") as? String
        try require(firstCount == "1 of 2", "Unexpected initial result: \(firstCount ?? "nil")")
        try command("g", code: 5, in: window)
        try await until("Find Next did not navigate") {
            try await web.evaluateJavaScript("matchCount.textContent") as? String == "2 of 2"
        }
        try command("g", code: 5, shift: true, in: window)
        try await until("Find Previous did not navigate") {
            try await web.evaluateJavaScript("matchCount.textContent") as? String == "1 of 2"
        }
        _ = try await web.evaluateJavaScript("closeFind()")
        try await Task.sleep(nanoseconds: 250_000_000)
        guard let document = window.windowController?.document as? NSDocument else { throw Failure(description: "Missing document") }
        let bytes = try document.data(ofType: "GNote Document")
        try require(String(decoding: bytes, as: UTF8.self) == "<p>Bravo Bravo</p>", "Search changed the note text")
        try require(!document.isDocumentEdited, "Search marked the document edited")

        // Use the actual native menu action and confirm the editor receives
        // the preference change through the app's WebKit bridge.
        try menu("Auto-sort Checkboxes")
        try await until("Checklist sorting preference did not reach the editor") {
            try await web.evaluateJavaScript("autoSortCheckboxes") as? Bool == false
        }
        guard let trash = items.last, let action = trash.action else { throw Failure(description: "Missing trash action") }
        try require(NSApp.sendAction(action, to: trash.target, from: trash), "Toolbar trash action was ignored")
        try await until("Toolbar did not show trash confirmation") { window.attachedSheet != nil }
        guard let sheet = window.attachedSheet, let content = sheet.contentView,
              let cancel = descendants(content).compactMap({ $0 as? NSButton }).first(where: { $0.title == "Cancel" })
        else { throw Failure(description: "Missing trash confirmation") }
        cancel.performClick(nil)
        try await until("Cancel did not dismiss trash confirmation") { window.attachedSheet == nil }
        try require(FileManager.default.fileExists(atPath: notes.appendingPathComponent("Bravo.gnote").path),
                    "Cancel moved the note to Trash")

        try menu("Settings…")
        guard let panel = NSApp.windows.first(where: { $0.isVisible && $0.title == "Settings" }), let view = panel.contentView else {
            throw Failure(description: "Settings did not open")
        }
        let pickers = descendants(view).compactMap { $0 as? NSPopUpButton }
        guard let theme = pickers.first(where: { $0.itemTitles.contains("Dark") }),
              let font = pickers.first(where: { $0.itemTitles.contains("24 pt") }) else {
            throw Failure(description: "Missing Settings controls")
        }
        try require(panel.firstResponder === theme && theme.nextKeyView === font, "Settings keyboard focus order")
        theme.selectItem(withTitle: "Dark")
        _ = theme.sendAction(theme.action, to: theme.target)
        try require(NSApp.appearance?.name == .darkAqua, "Theme did not apply")
        font.selectItem(withTag: 24)
        _ = font.sendAction(font.action, to: font.target)
        try await until("Font did not update in the open editor") {
            try await web.evaluateJavaScript("getComputedStyle(editor).fontSize") as? String == "24px"
        }
        panel.cancelOperation(nil)
        try require(!panel.isVisible, "Settings did not dismiss")
        try menu("Keyboard Shortcuts…")
        guard let guide = NSApp.windows.first(where: { $0.isVisible && $0.title == "Keyboard Shortcuts" }), let mainMenu = NSApp.mainMenu else {
            throw Failure(description: "Keyboard Shortcuts did not open")
        }
        let catalog = ShortcutEntry.catalog(menu: mainMenu)
        try require(catalog.contains { $0.action == "Select last tab" && $0.matches("ctrl 9") },
                    "Shortcut search did not resolve the Control alias")
        guide.cancelOperation(nil)
        try require(!guide.isVisible, "Shortcut guide did not dismiss")
        window.makeKeyAndOrderFront(nil)
    }
    func setup() async throws {
        guard let fresh = controller.documents.first, fresh.fileURL == nil else { throw Failure(description: "Expected a new note") }
        let first = try window(for: fresh)
        let web = try webView(first)
        try await editorReady(web)
        try await insert("first", in: web)
        try await until("First edit did not create a note in the configured folder") {
            fresh.fileURL?.deletingLastPathComponent().resolvingSymlinksInPath().path == notes.resolvingSymlinksInPath().path
        }
        let firstURL = try fileURL(fresh)
        try await insert(" second", in: web)
        try await until("Later edit did not autosave in place") {
            (try? String(contentsOf: firstURL, encoding: .utf8))?.contains("second") == true
        }
        // Explicit Save clears the edited status left by autosave. Only the
        // middle document should need review when the updater requests quit.
        fresh.save(nil)
        try await until("Explicit Save did not clear the edited state") { !fresh.isDocumentEdited }
        var opened = [fresh]
        for name in ["Bravo","Charlie","Closed"] {
            let url = notes.appendingPathComponent(name + ".gnote")
            try "<p>\(name) \(name)</p>".write(to: url, atomically: true, encoding: .utf8)
            let (doc, _) = try await controller.openDocument(withContentsOf: url, display: true)
            opened.append(doc)
        }
        try window(for: opened[3]).performClose(nil)
        try await until("Closed document remained open") { controller.documents.count == 3 }
        let middle = try window(for: opened[1])
        let last = try window(for: opened[2])
        last.makeKeyAndOrderFront(nil)
        guard let shortcut = NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: .control,
                                              timestamp: 0, windowNumber: last.windowNumber, context: nil,
                                              characters: "2", charactersIgnoringModifiers: "2", isARepeat: false, keyCode: 19)
        else { throw Failure(description: "Could not construct Control-2") }
        try require(last.performKeyEquivalent(with: shortcut), "Tab selection shortcut was ignored")
        try await until("Could not select the middle tab") { frontDocumentWindow === middle }
        let expected = try state()
        try require(expected["tabs"] == [firstURL.lastPathComponent,"Bravo.gnote","Charlie.gnote"] &&
                    expected["selected"] == ["Bravo.gnote"], "Unexpected initial tab order: \(expected)")
        try JSONEncoder().encode(expected).write(to: directory.appendingPathComponent("expected.json"))
        let activeWeb = try webView(middle)
        try await editorReady(activeWeb)
        middle.makeKeyAndOrderFront(nil)
        middle.makeFirstResponder(activeWeb)
        try await checkUI(middle, web: activeWeb)
        middle.makeFirstResponder(activeWeb)
        // Leave a real pending edit for the update's Save prompt. The first
        // document has already exercised the normal autosave interval.
        controller.autosavingDelay = 60
        try await insert("edited", in: activeWeb)
        try await until("Edited text did not reach the document") {
            let bytes = try opened[1].data(ofType: "GNote Document")
            return opened[1].isDocumentEdited && String(decoding: bytes, as: UTF8.self).contains("edited")
        }
        try await until("Missing Undo history") { activeWeb.undoManager?.canUndo == true }
        try require(activeWeb.undoManager === middle.undoManager, "Window and WebKit have separate undo managers")
        let history = activeWeb.undoManager
        func searchAndClose() async throws {
            try command("f", code: 3, in: middle)
            try await until("Find did not isolate its undo history") { activeWeb.undoManager !== history }
            _ = try await activeWeb.evaluateJavaScript("document.execCommand('insertText', false, 'new query')")
            _ = try await activeWeb.evaluateJavaScript("closeFind()")
            try await until("Find did not restore note history") { activeWeb.undoManager === history }
        }
        try await searchAndClose()
        activeWeb.undoManager?.undo()
        try await until("Undo after Find did not restore note text") {
            try await activeWeb.evaluateJavaScript("editor.textContent") as? String == "Bravo Bravo"
        }
        try await searchAndClose()
        try require(activeWeb.undoManager?.canRedo == true, "Search discarded pending Redo")
        activeWeb.undoManager?.redo()
        try await until("Redo after Find did not reach the document") {
            let bytes = try opened[1].data(ofType: "GNote Document")
            return String(decoding: bytes, as: UTF8.self).contains("edited")
        }
        let activeURL = try fileURL(opened[1])
        try require(!String(contentsOf: activeURL, encoding: .utf8).contains("edited"), "Expected a pending edit")
    }
    func fileURL(_ document: NSDocument) throws -> URL {
        guard let url = document.fileURL else { throw Failure(description: "Document has no file URL") }
        return url
    }
    func restored(missing: Bool) async throws {
        var expected = try JSONDecoder().decode([String: [String]].self, from: Data(contentsOf: directory.appendingPathComponent("expected.json")))
        if missing { expected["tabs"]?.removeAll { $0 == "Charlie.gnote" } }
        let actual = try state()
        try require(actual == expected && controller.documents.count == expected["tabs"]?.count,
                    "Restored \(actual), expected \(expected)")
        guard let window = frontDocumentWindow else { throw Failure(description: "No selected window") }
        let web = try webView(window)
        try await editorReady(web)
        let body = try await web.evaluateJavaScript("editor.textContent") as? String
        try require(body?.contains("edited") == true, "Save-on-quit edit was lost")
        try await until("Checklist sorting preference did not survive restart") {
            try await web.evaluateJavaScript("autoSortCheckboxes") as? Bool == false
        }
        try require(NSApp.appearance?.name == .darkAqua, "Theme did not survive restart")
        try await until("Saved font did not apply after launch") {
            try await web.evaluateJavaScript("getComputedStyle(editor).fontSize") as? String == "24px"
        }
    }
    func run() async {
        let result = directory.appendingPathComponent("result")
        do {
            let phase = try String(contentsOf: directory.appendingPathComponent("phase"), encoding: .utf8)
            if phase == "setup" {
                try await setup()
                // A modal save review runs its own AppKit run loop.
                let timer = Timer(timeInterval: 0.1, repeats: true) { timer in
                    MainActor.assumeIsolated {
                        let sheets = NSApp.windows.compactMap(\.attachedSheet)
                        for sheet in sheets {
                            let cancelled = directory.appendingPathComponent("cancelled")
                            let request = directory.appendingPathComponent("review-action")
                            guard let title = try? String(contentsOf: request, encoding: .utf8) else { continue }
                            let cancel = title == "Cancel"
                            guard let content = sheet.contentView,
                                  let button = descendants(content).compactMap({ $0 as? NSButton }).first(where: { $0.title == title })
                            else { continue }
                            try? FileManager.default.removeItem(at: request)
                            if !cancel { timer.invalidate() }
                            let marker = cancel ? cancelled : directory.appendingPathComponent("reviewed")
                            FileManager.default.createFile(atPath: marker.path, contents: nil)
                            button.performClick(nil)
                            return
                        }
                    }
                }
                RunLoop.main.add(timer, forMode: .common)
                RunLoop.main.add(timer, forMode: .modalPanel)
            } else if phase == "legacy" {
                let expected = ["Legacy-1.gnote": ["Legacy-0.gnote","Legacy-1.gnote"],
                                "Legacy-2.gnote": ["Legacy-2.gnote","Legacy-3.gnote"]]
                var actual: [String: [String]] = [:]
                for doc in controller.documents {
                    let tab = try window(for: doc)
                    if tab.tabGroup?.selectedWindow === tab { actual[try fileURL(doc).lastPathComponent] = names(tab) }
                }
                try require(controller.documents.count == 4 && actual == expected, "Legacy groups: \(actual)")
            } else {
                try await restored(missing: phase == "missing")
            }
            try "PASS".write(to: result, atomically: true, encoding: .utf8)
        } catch {
            try? String(describing: error).write(to: result, atomically: true, encoding: .utf8)
        }
    }
}

func startRegressionTests() {
    _ = NotificationCenter.default.addObserver(forName: NSApplication.didFinishLaunchingNotification, object: nil, queue: .main) { _ in
        Task { @MainActor in await AppRegression().run() }
    }
}
