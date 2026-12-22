import Cocoa
import SwiftUI
import WebKit
import Sparkle

private let saveIcon: NSImage? = {
    guard let url = Bundle.main.url(forResource: "SaveTemplate", withExtension: "svg"),
          let image = NSImage(contentsOf: url) else { return nil }
    image.isTemplate = true
    image.accessibilityDescription = "Save"
    return image
}()

private enum NotesFolder {
    static var url: URL {
        if let path = UserDefaults.standard.string(forKey: "notesFolder") {
            return URL(fileURLWithPath: path, isDirectory: true)
        }
        return FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("GNote", isDirectory: true)
    }

    static func createNote(contents: Data) throws -> URL {
        let folder = url
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let date = ISO8601DateFormatter().string(from: Date()).replacingOccurrences(of: ":", with: "-")
        let name = "Note " + date
        var index = 1
        while true {
            let suffix = index == 1 ? "" : " (\(index))"
            let file = folder.appendingPathComponent(name + suffix).appendingPathExtension("gnote")
            do {
                try contents.write(to: file, options: .withoutOverwriting)
                return file
            } catch let error as CocoaError where error.code == .fileWriteFileExists {
                index += 1
            }
        }
    }
}

@objc(GNoteDocument)
final class Note: NSDocument {
    private var html = ""
    private var controller: Editor?
    override class var autosavesInPlace: Bool { true }
    override func prepareSavePanel(_ savePanel: NSSavePanel) -> Bool {
        guard super.prepareSavePanel(savePanel) else { return false }
        if fileURL == nil {
            let folder = NotesFolder.url
            do {
                try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
                savePanel.directoryURL = folder
            } catch {
                presentError(error)
                return false
            }
        } else if let url = fileURL {
            savePanel.directoryURL = url.deletingLastPathComponent()
        }
        return true
    }
    override func makeWindowControllers() {
        let editor = Editor(note: self)
        controller = editor
        addWindowController(editor)
    }
    override func showWindows() {
        if fileURL != nil, let next = controller?.window, !next.isVisible,
           let current = NSApp.orderedWindows.first(where: {
               $0 !== next && $0.isVisible && $0.windowController is Editor
           }), !((current.tabbedWindows ?? []).contains(next)) {
            current.addTabbedWindow(next, ordered: .above)
        }
        super.showWindows()
    }
    private var failedFolder: URL?
    private var saveRetry: Timer?
    override func close() {
        // A quit Apple event with an explicit save option closes each document
        // directly, before AppKit calls terminate(_:) and without a save review.
        if NSAppleEventManager.shared().currentAppleEvent?.eventID == kAEQuitApplication {
            (NSApp as? NoteApplication)?.captureSessionBeforeClosing()
        }
        saveRetry?.invalidate()
        super.close()
    }
    func update(_ content: String) {
        guard html != content else { return }
        html = content
        updateChangeCount(.changeDone)
        if saveRetry == nil || failedFolder != NotesFolder.url { saveNewNote() }
    }
    private func saveNewNote() {
        saveRetry?.invalidate()
        saveRetry = nil
        guard fileURL == nil else { return }
        do {
            let url = try NotesFolder.createNote(contents: Data(html.utf8))
            fileURL = url
            fileModificationDate = try url.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate
            updateChangeCount(.changeCleared)
        } catch {
            let report = failedFolder != NotesFolder.url
            failedFolder = NotesFolder.url
            saveRetry = Timer.scheduledTimer(withTimeInterval: 5, repeats: false) { [weak self] _ in
                self?.saveNewNote()
            }
            if report { presentError(error) }
        }
    }
    func loadEditor() { controller?.load(html) }
    override func data(ofType typeName: String) throws -> Data { Data(html.utf8) }
    override func read(from data: Data, ofType typeName: String) throws {
        guard let decoded = String(data: data, encoding: .utf8) else { throw CocoaError(.fileReadInapplicableStringEncoding) }
        html = decoded
        loadEditor()
    }
}

final class NoteWindow: NSWindow {
    // WebKit registers typing from both fields with the window. Keep searches
    // out of the note's undo/redo stack and NSDocument change tracking.
    private let editingHistory = UndoManager()
    private let searchHistory = UndoManager()
    var searching = false
    override var undoManager: UndoManager? { searching ? searchHistory : editingHistory }

    override var representedURL: URL? {
        didSet {
            guard representedURL?.pathExtension.lowercased() == "gnote",
                  let url = Bundle.main.url(forResource: "DockIcon", withExtension: "png"),
                  let icon = NSImage(contentsOf: url) else { return }
            icon.size = NSSize(width: 16, height: 16)
            standardWindowButton(.documentIconButton)?.image = icon
        }
    }

    override func becomeKey() {
        super.becomeKey()
        DispatchQueue.main.async { [weak self] in
            guard let self, self.isKeyWindow, self.tabGroup?.isTabBarVisible == false else { return }
            self.toggleTabBar(nil)
        }
    }

    override func newWindowForTab(_ sender: Any?) {
        do {
            let document = try NSDocumentController.shared.openUntitledDocumentAndDisplay(false)
            document.makeWindowControllers()
            guard let next = document.windowControllers.first?.window else { return }
            addTabbedWindow(next, ordered: .above)
            next.makeKeyAndOrderFront(nil)
        } catch { NSApp.presentError(error) }
    }

    override func performKeyEquivalent(with event: NSEvent) -> Bool {
        let flags = event.modifierFlags.intersection([.control, .shift, .option, .command])
        if flags == .control || flags == [.control, .shift],
           let group = tabGroup, !group.windows.isEmpty {
            let tabs = group.windows
            var index: Int?
            if event.keyCode == 48, let current = tabs.firstIndex(of: self) {
                index = (current + (flags.contains(.shift) ? -1 : 1) + tabs.count) % tabs.count
            } else if flags == .control, let key = event.charactersIgnoringModifiers,
                      let digit = Int(key), (1...9).contains(digit) {
                index = digit == 9 ? tabs.count - 1 : digit - 1
            }
            if let index, tabs.indices.contains(index) {
                group.selectedWindow = tabs[index]
                return true
            }
        }
        return super.performKeyEquivalent(with: event)
    }
}

private let listStyles = [("Bullets", "ul", "8"), ("Numbering", "ol", "7"), ("Checkbox", "checklist", "")]

private enum ChecklistSorting {
    static let key = "autoSortCheckboxes"
    static var enabled: Bool { UserDefaults.standard.bool(forKey: key) }
    static func addItem(to menu: NSMenu, target: App) {
        menu.addItem(.separator())
        let entry = menu.addItem(withTitle: "Auto-sort Checkboxes", action: #selector(App.toggleCheckboxSorting(_:)), keyEquivalent: "s")
        entry.keyEquivalentModifierMask = [.command, .option, .shift]
        entry.target = target
        entry.state = enabled ? .on : .off
    }
}

final class Editor: NSWindowController, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler, NSToolbarDelegate, NSToolbarItemValidation {
    weak var note: Note?
    private var saveObservation: NSKeyValueObservation?
    let web: WKWebView
    init(note: Note) {
        self.note = note
        let window = NoteWindow(contentRect: NSRect(x: 0, y: 0, width: 790, height: 540),
                              styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        web = WKWebView(frame: .zero)
        super.init(window: window)
        window.tabbingIdentifier = "GNote Documents"
        window.tabbingMode = .preferred
        window.minSize = NSSize(width: 360, height: 240)
        let footer = NSView()
        let brand = NSTextField(labelWithString: "GNote")
        brand.font = .systemFont(ofSize: 11, weight: .semibold)
        let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? ""
        let badge = NSTextField(labelWithString: "v" + version)
        badge.font = .monospacedDigitSystemFont(ofSize: 10, weight: .regular)
        badge.textColor = .secondaryLabelColor
        let divider = NSBox()
        divider.boxType = .separator
        let content = window.contentView!
        // The note area follows the window. Its intrinsic web content size must
        // never determine the size of the window itself.
        let bounds = content.bounds
        let footerHeight: CGFloat = 27
        web.frame = NSRect(x: 0, y: footerHeight + 1, width: bounds.width,
                           height: bounds.height - footerHeight - 1)
        web.autoresizingMask = [.width, .height]
        footer.frame = NSRect(x: 0, y: 0, width: bounds.width, height: footerHeight)
        footer.autoresizingMask = [.width, .maxYMargin]
        divider.frame = NSRect(x: 0, y: footerHeight, width: bounds.width, height: 1)
        divider.autoresizingMask = [.width, .maxYMargin]
        for view in [web, footer, divider] { content.addSubview(view) }
        brand.sizeToFit()
        badge.sizeToFit()
        brand.setFrameOrigin(NSPoint(x: 14, y: (footerHeight - brand.frame.height) / 2))
        badge.setFrameOrigin(NSPoint(x: brand.frame.maxX + 6, y: (footerHeight - badge.frame.height) / 2))
        footer.addSubview(brand)
        footer.addSubview(badge)
        let toolbar = NSToolbar(identifier: "GNote Document")
        toolbar.delegate = self
        toolbar.displayMode = .iconOnly
        window.toolbarStyle = .unified
        window.toolbar = toolbar
        saveObservation = note.observe(\.fileModificationDate, options: [.initial, .new]) { [weak self] _, _ in
            DispatchQueue.main.async { self?.refreshSaveStatus() }
        }
        NotificationCenter.default.addObserver(self, selector: #selector(applyCheckboxSorting), name: .checkboxSortingChanged, object: nil)
        NotificationCenter.default.addObserver(self, selector: #selector(applyFontSize),
                                               name: .noteFontChanged, object: nil)
        window.contentMinSize = NSSize(width: 360, height: 240)
        window.center()
        window.setFrameAutosaveName("GNote Writing Window")
        Self.repairFrame(of: window)
        web.configuration.userContentController.add(self, name: "note")
        web.configuration.userContentController.add(self, name: "openLink")
        web.configuration.userContentController.add(self, name: "renameNote")
        web.configuration.userContentController.add(self, name: "listStyle")
        web.configuration.userContentController.add(self, name: "findFocus")
        web.uiDelegate = self
        web.navigationDelegate = self
        let url = Bundle.main.url(forResource: "editor", withExtension: "html")!
        web.loadFileURL(url, allowingReadAccessTo: url.deletingLastPathComponent())
    }
    private var caretStyle = "none"
    @objc func validateMenuItem(_ entry: NSMenuItem) -> Bool {
        if let command = entry.representedObject as? String, listStyles.contains(where: { $0.1 == command }) {
            entry.state = command == caretStyle ? .on : .off
        }
        return true
    }
    @objc private func showLists(_ button: NSButton) {
        let menu = NSMenu(title: "Lists")
        for (title, command, _) in listStyles {
            let entry = menu.addItem(withTitle: title, action: #selector(changeFormat(_:)), keyEquivalent: "")
            entry.target = self
            entry.representedObject = command
            entry.state = command == caretStyle ? .on : .off
        }
        if let app = NSApp.delegate as? App { ChecklistSorting.addItem(to: menu, target: app) }
        menu.popUp(positioning: nil, at: NSPoint(x: 0, y: button.isFlipped ? button.bounds.maxY : button.bounds.minY), in: button)
    }
    private let actions = ["reveal", "lists", "find", "save", "trash"].map(NSToolbarItem.Identifier.init(rawValue:))
    func toolbarDefaultItemIdentifiers(_ toolbar: NSToolbar) -> [NSToolbarItem.Identifier] {
        [.flexibleSpace] + actions
    }
    func toolbarAllowedItemIdentifiers(_ toolbar: NSToolbar) -> [NSToolbarItem.Identifier] {
        toolbarDefaultItemIdentifiers(toolbar)
    }
    func toolbar(_ toolbar: NSToolbar, itemForItemIdentifier id: NSToolbarItem.Identifier,
                 willBeInsertedIntoToolbar flag: Bool) -> NSToolbarItem? {
        let item: NSToolbarItem
        switch id.rawValue {
        case "lists":
            item = NSToolbarItem(itemIdentifier: id)
            item.label = "Lists"
            let image = NSImage(systemSymbolName: "list.bullet", accessibilityDescription: "Lists")!
            let button = NSButton(image: image, target: self, action: #selector(showLists(_:)))
            button.bezelStyle = .texturedRounded
            button.setAccessibilityLabel("Lists")
            item.view = button
        case "find":
            item = NSToolbarItem(itemIdentifier: id)
            item.label = "Find"
            item.target = self
            item.action = #selector(findInNote(_:))
            item.image = NSImage(systemSymbolName: "magnifyingglass", accessibilityDescription: item.label)
        case "save":
            item = NSToolbarItem(itemIdentifier: id)
            item.label = "Save"
            item.target = note
            item.action = #selector(NSDocument.save(_:))
            item.image = saveIcon
        case "reveal":
            item = NSToolbarItem(itemIdentifier: id)
            item.label = "Show in Finder"
            item.target = self
            item.action = #selector(showInFinder(_:))
            item.image = NSImage(systemSymbolName: "folder", accessibilityDescription: item.label)
        case "trash":
            item = NSToolbarItem(itemIdentifier: id)
            item.label = "Move to Trash"
            item.target = self
            item.action = #selector(trashNote(_:))
            item.image = NSImage(systemSymbolName: "trash", accessibilityDescription: item.label)
        default: return nil
        }
        item.toolTip = item.label
        return item
    }
    func validateToolbarItem(_ item: NSToolbarItem) -> Bool {
        if ["reveal", "trash"].contains(item.itemIdentifier.rawValue) { return note?.fileURL != nil }
        return true
    }
    @objc func showInFinder(_ sender: Any?) {
        guard let url = note?.fileURL else { return }
        NSWorkspace.shared.activateFileViewerSelecting([url])
    }
    @objc func trashNote(_ sender: Any?) {
        guard let note, let window, let url = note.fileURL else { return }
        let alert = NSAlert()
        alert.messageText = "Move “" + url.lastPathComponent + "” to the Trash?"
        alert.addButton(withTitle: "Move to Trash")
        alert.addButton(withTitle: "Cancel").keyEquivalent = "\u{1b}"
        alert.beginSheetModal(for: window) { response in
            guard response == .alertFirstButtonReturn, note.fileURL == url else { return }
            note.save(to: url, ofType: note.fileType ?? "GNote Document", for: .saveOperation) { error in
                if let error { note.presentError(error); return }
                do {
                    try FileManager.default.trashItem(at: url, resultingItemURL: nil)
                    note.close()
                } catch { note.presentError(error) }
            }
        }
    }
    private func refreshSaveStatus() {
        if let date = note?.fileModificationDate {
            window?.subtitle = "Saved " + DateFormatter.localizedString(from: date, dateStyle: .short, timeStyle: .medium)
        } else {
            window?.subtitle = "Not saved yet"
        }
        window?.toolbar?.validateVisibleItems()
    }
    @objc private func applyCheckboxSorting() {
        web.callAsyncJavaScript("autoSortCheckboxes = enabled", arguments: ["enabled": ChecklistSorting.enabled],
                                in: nil, in: .page, completionHandler: nil)
    }
    @objc private func applyFontSize() {
        web.callAsyncJavaScript("editor.style.fontSize = size + 'px'; editor.style.setProperty('--document-font-size', editor.style.fontSize); layout()",
                                arguments: ["size": UserDefaults.standard.integer(forKey: "editorFontSize")],
                                in: nil, in: .page, completionHandler: nil)
    }
    static func repairFrame(of window: NSWindow) {
        guard let screen = window.screen ?? NSScreen.main else { return }
        let bounds = screen.visibleFrame
        let frame = window.frame
        if frame.width < 360 || frame.height < 240 || frame.intersection(bounds).width < 100 {
            let size = NSSize(width: min(790, bounds.width), height: min(568, bounds.height))
            window.setFrame(NSRect(x: bounds.midX - size.width / 2, y: bounds.midY - size.height / 2,
                                   width: size.width, height: size.height), display: true)
            window.saveFrame(usingName: "GNote Writing Window")
        }
    }
    override func windowDidLoad() {
        super.windowDidLoad()
        if let window { Self.repairFrame(of: window) }
    }
    required init?(coder: NSCoder) { fatalError() }
    func load(_ html: String) {
        web.callAsyncJavaScript("loadNote(html)", arguments: ["html":html], in: nil, in: .page, completionHandler: nil)
    }
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        window?.makeFirstResponder(web)
        applyCheckboxSorting()
        applyFontSize()
        note?.loadEditor()
    }
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy)->Void) {
        let allowed = action.request.url?.standardizedFileURL == Bundle.main.url(forResource: "editor", withExtension: "html")?.standardizedFileURL
        if !allowed, action.sourceFrame.isMainFrame {
            openExternalLink(action.request.url)
        }
        decisionHandler(allowed ? .allow : .cancel)
    }
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if navigationAction.targetFrame == nil {
            openExternalLink(navigationAction.request.url)
        }
        return nil
    }
    private func openExternalLink(_ url: URL?) {
        guard let url, let scheme = url.scheme?.lowercased(),
              ["https", "http", "mailto", "tel"].contains(scheme) else { return }
        NSWorkspace.shared.open(url)
    }
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, let value = message.body as? String else { return }
        if message.name == "findFocus" {
            (window as? NoteWindow)?.searching = value == "in"
            return
        }
        if message.name == "listStyle" { caretStyle = value; return }
        if message.name == "renameNote" {
            if note?.fileURL == nil { note?.save(nil) } else { note?.rename(nil) }
        } else if message.name == "note" {
            note?.update(value)
        } else if message.name == "openLink" {
            openExternalLink(URL(string: value))
        }
    }
    override func close() {
        web.configuration.userContentController.removeScriptMessageHandler(forName: "note")
        web.configuration.userContentController.removeScriptMessageHandler(forName: "openLink")
        web.configuration.userContentController.removeScriptMessageHandler(forName: "renameNote")
        web.configuration.userContentController.removeScriptMessageHandler(forName: "listStyle")
        web.configuration.userContentController.removeScriptMessageHandler(forName: "findFocus")
        super.close()
    }
    @objc func findInNote(_ sender: Any?) {
        let step = (sender as? NSMenuItem)?.tag ?? 0
        window?.makeFirstResponder(web)
        web.callAsyncJavaScript("findInNote(step)", arguments: ["step": step], in: nil, in: .page, completionHandler: nil)
    }
    @objc func changeFormat(_ sender: NSMenuItem) {
        guard let command = sender.representedObject as? String else {return}
        web.callAsyncJavaScript("format(command)", arguments: ["command":command], in: nil, in: .page, completionHandler: nil)
    }
}

private extension Notification.Name {
    static let checkboxSortingChanged = Notification.Name("GNoteCheckboxSortingChanged")
    static let noteFontChanged = Notification.Name("GNoteFontChanged")
}

private final class SettingsPanel: NSPanel {
    override func cancelOperation(_ sender: Any?) { performClose(sender) }
}

private final class SettingsPicker: NSPopUpButton {
    override var acceptsFirstResponder: Bool { true }
}

private final class SettingsButton: NSButton {
    override var acceptsFirstResponder: Bool { true }
}

private final class FolderPathLabel: NSTextField {
    override var acceptsFirstResponder: Bool { true }
}

private struct DocumentSession: Codable, Equatable {
    struct Group: Codable, Equatable {
        var paths: [String?]
        var selected: Int
    }
    var groups: [Group]
    static let key = "openDocumentSession"

    static var saved: Self? {
        guard let data = UserDefaults.standard.data(forKey: key) else { return nil }
        return try? JSONDecoder().decode(Self.self, from: data)
    }

    static func capture() -> Self {
        var groups: [Group] = []
        var seen = Set<NSWindow>()
        // orderedWindows puts the frontmost group first. Include hidden and minimized tabs too.
        let windows = NSApp.orderedWindows + NSDocumentController.shared.documents.flatMap {
            $0.windowControllers.compactMap(\.window)
        }
        for window in windows where window is NoteWindow && !seen.contains(window) {
            let tabs = (window.tabbedWindows ?? [window]).filter { $0.windowController?.document is Note }
            guard !tabs.isEmpty else { continue }
            seen.formUnion(tabs)
            let selected = window.tabGroup?.selectedWindow ?? window
            groups.append(Group(paths: tabs.map { ($0.windowController?.document as? Note)?.fileURL?.path },
                                selected: tabs.firstIndex(of: selected) ?? 0))
        }
        return Self(groups: groups)
    }

    func save() {
        if let data = try? JSONEncoder().encode(self) {
            UserDefaults.standard.set(data, forKey: Self.key)
        }
    }

    func restore() {
        let controller = NSDocumentController.shared
        let launchWindow = controller.currentDocument?.windowControllers.first?.window
        var untitled = controller.documents.filter { $0.fileURL == nil }
        for group in groups.reversed() {
            var last: NSWindow?
            var selected: NSWindow?
            for (index, path) in group.paths.enumerated() {
                let document: NSDocument
                do {
                    if let path {
                        let url = URL(fileURLWithPath: path)
                        if let existing = controller.document(for: url) {
                            document = existing
                        } else {
                            let type = try controller.typeForContents(of: url)
                            document = try controller.makeDocument(withContentsOf: url, ofType: type)
                            controller.addDocument(document)
                        }
                    } else if let existing = untitled.popLast() {
                        document = existing
                    } else {
                        document = try controller.openUntitledDocumentAndDisplay(false)
                    }
                } catch {
                    continue // A missing or unreadable note must not block the remaining tabs.
                }
                if document.windowControllers.isEmpty { document.makeWindowControllers() }
                guard let window = document.windowControllers.first?.window else { continue }
                if let last {
                    last.addTabbedWindow(window, ordered: .above)
                } else {
                    window.tabbingMode = .disallowed
                    window.makeKeyAndOrderFront(nil)
                    window.tabbingMode = .preferred
                }
                last = window
                if index == group.selected { selected = window }
            }
            (selected ?? last)?.makeKeyAndOrderFront(nil)
        }
        // A document opened explicitly from Finder takes focus on launch.
        launchWindow?.makeKeyAndOrderFront(nil)
    }
}

private final class SessionDocumentController: NSDocumentController {
    // AppKit's external quit path reviews and closes edited documents before
    // it calls NSApplication.terminate(_:). Capture the tabs at review entry.
    private(set) var sessionBeforeReview: DocumentSession?

    override func reviewUnsavedDocuments(withAlertTitle title: String?, cancellable: Bool,
                                         delegate: Any?, didReviewAllSelector selector: Selector?,
                                         contextInfo: UnsafeMutableRawPointer?) {
        sessionBeforeReview = DocumentSession.capture()
        let completion = ReviewCompletion(delegate: delegate as? NSObject, selector: selector, context: contextInfo)
        super.reviewUnsavedDocuments(withAlertTitle: title, cancellable: cancellable,
                                     delegate: self, didReviewAllSelector: #selector(reviewFinished),
                                     contextInfo: Unmanaged.passRetained(completion).toOpaque())
    }

    private final class ReviewCompletion {
        let delegate: NSObject?
        let selector: Selector?
        let context: UnsafeMutableRawPointer?
        init(delegate: NSObject?, selector: Selector?, context: UnsafeMutableRawPointer?) {
            self.delegate = delegate
            self.selector = selector
            self.context = context
        }
    }

    @objc private func reviewFinished(_ controller: NSDocumentController, didReviewAll approved: Bool,
                                      context: UnsafeMutableRawPointer) {
        let completion = Unmanaged<ReviewCompletion>.fromOpaque(context).takeRetainedValue()
        if !approved {
            sessionBeforeReview = nil
            (NSApp as? NoteApplication)?.sessionAtQuit = nil
        }
        guard let delegate = completion.delegate, let selector = completion.selector else { return }
        // NSDocumentController specifies this Objective-C callback signature.
        typealias Callback = @convention(c) (AnyObject, Selector, NSDocumentController, ObjCBool, UnsafeMutableRawPointer?) -> Void
        let callback = unsafeBitCast(delegate.method(for: selector), to: Callback.self)
        callback(delegate, selector, controller, ObjCBool(approved), completion.context)
    }
}

private final class NoteApplication: NSApplication {
    fileprivate var sessionAtQuit: DocumentSession?
    fileprivate func captureSessionBeforeClosing() {
        if sessionAtQuit == nil { sessionAtQuit = documentController.sessionBeforeReview ?? DocumentSession.capture() }
    }
    override func terminate(_ sender: Any?) {
        captureSessionBeforeClosing()
        super.terminate(sender)
    }
}

final class App: NSObject, NSApplicationDelegate {
    @objc func toggleCheckboxSorting(_ sender: Any?) {
        UserDefaults.standard.set(!ChecklistSorting.enabled, forKey: ChecklistSorting.key)
        NotificationCenter.default.post(name: .checkboxSortingChanged, object: nil)
    }
    @objc func validateMenuItem(_ entry: NSMenuItem) -> Bool {
        if entry.action == #selector(toggleCheckboxSorting(_:)) {
            entry.state = ChecklistSorting.enabled ? .on : .off
        }
        return true
    }
    var updater: SPUStandardUpdaterController?
    let preview = Bundle.main.object(forInfoDictionaryKey:"GNotePreview") as? Bool == true
    @objc func previewUpdates(_ sender: Any?) {
        let alert = NSAlert()
        alert.messageText = "You’re using the GNote preview"
        alert.informativeText = "Update checks will be available in the published release."
        alert.runModal()
    }
    private let folderPath = FolderPathLabel(labelWithString: "")
    @objc private func chooseFolder(_ sender: Any?) {
        let panel = NSOpenPanel()
        panel.canChooseDirectories = true
        panel.canChooseFiles = false
        panel.canCreateDirectories = true
        panel.prompt = "Use Folder"
        panel.directoryURL = NotesFolder.url.deletingLastPathComponent()
        panel.beginSheetModal(for: settings) { result in
            guard result == .OK, let url = panel.url else { return }
            UserDefaults.standard.set(url.path, forKey: "notesFolder")
            self.folderPath.stringValue = url.path
            self.folderPath.toolTip = url.path
        }
    }
    private let fontPicker = SettingsPicker()
    @objc private func setFontSize(_ sender: NSPopUpButton) {
        guard let size = sender.selectedItem?.tag else { return }
        UserDefaults.standard.set(size, forKey: "editorFontSize")
        NotificationCenter.default.post(name: .noteFontChanged, object: nil)
    }
    private let themePicker = SettingsPicker()
    private lazy var settings: NSPanel = {
        let panel = SettingsPanel(contentRect: NSRect(x: 0, y: 0, width: 560, height: 224),
                                  styleMask: [.titled, .closable], backing: .buffered, defer: false)
        panel.title = "Settings"
        panel.isReleasedWhenClosed = false
        let label = NSTextField(labelWithString: "Theme")
        themePicker.addItems(withTitles: ["System", "Light", "Dark"])
        themePicker.setAccessibilityLabel("Theme")
        themePicker.target = self
        themePicker.action = #selector(setTheme(_:))
        let row = NSStackView(views: [label, themePicker])
        row.spacing = 16
        let choose = SettingsButton(title: "Choose…", target: self, action: #selector(chooseFolder(_:)))
        choose.keyEquivalent = "o"
        choose.keyEquivalentModifierMask = [.command, .shift]
        for size in [10, 12, 14, 16, 18, 20, 24, 28, 32, 40, 48] {
            fontPicker.addItem(withTitle: "\(size) pt")
            fontPicker.lastItem?.tag = size
        }
        fontPicker.target = self
        fontPicker.action = #selector(setFontSize(_:))
        fontPicker.setAccessibilityLabel("Document font size")
        let fontRow = NSStackView(views: [NSTextField(labelWithString: "Document font size"), fontPicker])
        folderPath.isSelectable = true
        folderPath.maximumNumberOfLines = 3
        folderPath.cell?.wraps = true
        folderPath.lineBreakMode = .byCharWrapping
        let folderRow = NSStackView(views: [NSTextField(labelWithString: "New notes folder"), choose])
        let stack = NSStackView(views: [row, fontRow, folderRow, folderPath])
        stack.orientation = .vertical
        stack.alignment = .leading
        stack.spacing = 16
        stack.translatesAutoresizingMaskIntoConstraints = false
        let content = panel.contentView!
        content.addSubview(stack)
        NSLayoutConstraint.activate([
            folderPath.widthAnchor.constraint(equalTo: stack.widthAnchor),
            stack.centerYAnchor.constraint(equalTo: content.centerYAnchor),
            stack.leadingAnchor.constraint(equalTo: content.leadingAnchor, constant: 24),
            stack.trailingAnchor.constraint(equalTo: content.trailingAnchor, constant: -24)
        ])
        panel.autorecalculatesKeyViewLoop = false
        themePicker.nextKeyView = fontPicker
        fontPicker.nextKeyView = choose
        choose.nextKeyView = folderPath
        folderPath.nextKeyView = themePicker
        panel.initialFirstResponder = themePicker
        panel.center()
        return panel
    }()
    @objc func showSettings(_ sender: Any?) {
        let panel = settings
        fontPicker.selectItem(withTag: UserDefaults.standard.integer(forKey: "editorFontSize"))
        folderPath.stringValue = NotesFolder.url.path
        folderPath.toolTip = NotesFolder.url.path
        themePicker.selectItem(withTitle: UserDefaults.standard.string(forKey: "theme") ?? "System")
        panel.makeKeyAndOrderFront(sender)
        panel.makeFirstResponder(themePicker)
    }
    private var shortcutsPanel: NSPanel?
    @objc func showShortcuts(_ sender: Any?) {
        guard let menu = NSApp.mainMenu else { return }
        let panel = shortcutsPanel ?? SettingsPanel(contentRect: NSRect(x: 0, y: 0, width: 540, height: 530),
                                                   styleMask: [.titled, .closable, .resizable], backing: .buffered, defer: false)
        panel.title = "Keyboard Shortcuts"
        panel.minSize = NSSize(width: 380, height: 260)
        panel.isReleasedWhenClosed = false
        let guide = ShortcutGuide(entries: ShortcutEntry.catalog(menu: menu), close: { [weak panel] in panel?.close() }, filter: ShortcutFilter())
        panel.contentView = NSHostingView(rootView: guide)
        if shortcutsPanel == nil { panel.center(); shortcutsPanel = panel }
        panel.makeKeyAndOrderFront(sender)
    }
    func applicationWillFinishLaunching(_ notification: Notification) {
        UserDefaults.standard.register(defaults: [ChecklistSorting.key:true, "editorFontSize":16, "WebContinuousSpellCheckingEnabled":true, "WebKitContinuousSpellCheckingEnabled":true])
        applyTheme()
        let menu = NSMenu()
        NSApp.mainMenu = menu
        func group(_ title: String) -> NSMenu {
            let item = NSMenuItem(); menu.addItem(item)
            let sub = NSMenu(title:title);item.submenu = sub;return sub
        }
        @discardableResult func item(_ menu:NSMenu,_ title:String,_ action:String,_ key:String,_ target:AnyObject? = nil,_ modifiers:NSEvent.ModifierFlags = [.command]) -> NSMenuItem {
            let result = menu.addItem(withTitle:title,action:NSSelectorFromString(action),keyEquivalent:key)
            result.target = target;result.keyEquivalentModifierMask = modifiers;return result
        }
        let app = group("GNote")
        if !preview { updater = SPUStandardUpdaterController(startingUpdater: false, updaterDelegate: nil, userDriverDelegate: nil) }
        item(app,"About GNote","orderFrontStandardAboutPanel:","a",NSApp,[.command,.option])
        item(app,"Settings…","showSettings:",",",self)
        item(app,"Check for Updates…",preview ? "previewUpdates:" : "checkForUpdates:","u",preview ? self as AnyObject : updater,[.command,.option])
        app.addItem(.separator());item(app,"Hide GNote","hide:","h",NSApp);item(app,"Quit GNote","terminate:","q",NSApp)
        NSDocumentController.shared.autosavingDelay = 2
        let file = group("File")
        item(file,"New","newDocument:","n",NSDocumentController.shared)
        item(file,"New Tab","newWindowForTab:","t")
        item(file,"Open…","openDocument:","o",NSDocumentController.shared)
        item(file,"Save","saveDocument:","s").image = saveIcon
        item(file,"Save As…","saveDocumentAs:","s",nil,[.command,.shift])
        item(file,"Rename…","renameDocument:","r",nil,[.command,.shift])
        item(file,"Show in Finder","showInFinder:","r",nil,[.command,.option])
        item(file,"Move to Trash…","trashNote:",String(UnicodeScalar(0x08)!),nil,[.command])
        item(file,"Close","performClose:","w")
        let edit = group("Edit")
        for (title,selector,key) in [("Undo","undo:","z"),("Redo","redo:","Z"),("Cut","cut:","x"),("Copy","copy:","c"),("Paste","paste:","v"),("Select All","selectAll:","a")] {
            item(edit,title,selector,key.lowercased(),nil,key=="Z" ? [.command,.shift] : [.command])
        }
        edit.addItem(.separator())
        item(edit,"Find…","findInNote:","f")
        item(edit,"Find Next","findInNote:","g").tag = 1
        item(edit,"Find Previous","findInNote:","g",nil,[.command,.shift]).tag = -1
        let format = group("Format")
        for (title,command,key) in [("Link…","link","k"),("Bold","bold","b"),("Italic","italic","i")] {
            item(format,title,"changeFormat:",key,nil,key.first!.isNumber ? [.command,.shift] : [.command]).representedObject = command
        }
        let lists = group("Lists")
        for (title, command, key) in listStyles {
            item(lists, title, "changeFormat:", key, nil, key.isEmpty ? [] : [.command, .shift]).representedObject = command
        }
        ChecklistSorting.addItem(to: lists, target: self)
        let windows = group("Window");NSApp.windowsMenu=windows
        item(windows,"Minimize","performMiniaturize:","m")
        item(windows,"Next Window","cycleToNextWindow:","`")
        let help = group("Help")
        item(help, "Keyboard Shortcuts…", "showShortcuts:", "/", self)
    }
    func applicationShouldOpenUntitledFile(_ sender: NSApplication) -> Bool {
        // showWritingWindow creates the fallback document after session restoration.
        false
    }
    private var trackingSession = false
    private var lastSession: DocumentSession?
    func applicationDidUpdate(_ notification: Notification) {
        guard trackingSession, documentController.sessionBeforeReview == nil else { return }
        let open = DocumentSession.capture()
        guard open != lastSession else { return }
        lastSession = open
        open.save()
    }
    func applicationWillTerminate(_ notification: Notification) {
        // Preserve the pre-quit tab order even if window updates ran during teardown.
        (documentController.sessionBeforeReview ?? (NSApp as? NoteApplication)?.sessionAtQuit)?.save()
    }
    func applicationDidFinishLaunching(_ notification: Notification) {
        if let url = Bundle.main.url(forResource: "GNote", withExtension: "icns"),
           let image = NSImage(contentsOf: url) {
            NSApp.applicationIconImage = image
        }
        DocumentSession.saved?.restore()
        if NSDocumentController.shared.documents.isEmpty { showWritingWindow() }
        trackingSession = true
        updater?.startUpdater()
        NSApp.activate(ignoringOtherApps: true)
    }
    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        showWritingWindow()
        return false
    }
    private func showWritingWindow() {
        let documents = NSDocumentController.shared
        if let note = (documents.currentDocument ?? documents.documents.last) {
            if note.windowControllers.isEmpty { note.makeWindowControllers() }
            if let window = note.windowControllers.first?.window {
                if window.isMiniaturized { window.deminiaturize(nil) }
                Editor.repairFrame(of: window)
                window.makeKeyAndOrderFront(nil)
            }
        } else {
            documents.newDocument(nil)
        }
    }
    @objc func setTheme(_ sender: NSPopUpButton) {
        guard let theme = sender.titleOfSelectedItem else { return }
        UserDefaults.standard.set(theme, forKey: "theme")
        applyTheme()
    }
    func applyTheme() {
        let theme=UserDefaults.standard.string(forKey:"theme") ?? "System"
        NSApp.appearance = theme=="System" ? nil : NSAppearance(named:theme=="Dark" ? .darkAqua : .aqua)
    }
}
let app = NoteApplication.shared
private let documentController = SessionDocumentController()
let delegate = App()
app.setActivationPolicy(.regular)
app.delegate = delegate
app.run()
