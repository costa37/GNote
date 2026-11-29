import Cocoa
import WebKit
import Sparkle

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
    override func makeWindowControllers() {
        let editor = Editor(note: self)
        controller = editor
        addWindowController(editor)
    }
    private var failedFolder: URL?
    func update(_ content: String) {
        guard html != content else { return }
        html = content
        updateChangeCount(.changeDone)
        guard fileURL == nil, failedFolder != NotesFolder.url else { return }
        do {
            fileURL = try NotesFolder.createNote(contents: Data(html.utf8))
            updateChangeCount(.changeCleared)
        } catch {
            failedFolder = NotesFolder.url
            presentError(error)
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

final class Editor: NSWindowController, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
    weak var note: Note?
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
        window.contentMinSize = NSSize(width: 360, height: 240)
        window.center()
        window.setFrameAutosaveName("GNote Writing Window")
        Self.repairFrame(of: window)
        web.configuration.userContentController.add(self, name: "note")
        web.configuration.userContentController.add(self, name: "openLink")
        web.uiDelegate = self
        web.navigationDelegate = self
        let url = Bundle.main.url(forResource: "editor", withExtension: "html")!
        web.loadFileURL(url, allowingReadAccessTo: url.deletingLastPathComponent())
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
        if message.name == "note" {
            note?.update(value)
        } else if message.name == "openLink" {
            openExternalLink(URL(string: value))
        }
    }
    override func close() {
        web.configuration.userContentController.removeScriptMessageHandler(forName: "note")
        web.configuration.userContentController.removeScriptMessageHandler(forName: "openLink")
        super.close()
    }
    @objc func changeFormat(_ sender: NSMenuItem) {
        guard let command = sender.representedObject as? String else {return}
        web.callAsyncJavaScript("format(command)", arguments: ["command":command], in: nil, in: .page, completionHandler: nil)
    }
}

private final class SettingsPanel: NSPanel {
    override func cancelOperation(_ sender: Any?) { performClose(sender) }
}

private final class ThemePicker: NSPopUpButton {
    override var acceptsFirstResponder: Bool { true }
}

final class App: NSObject, NSApplicationDelegate {
    var updater: SPUStandardUpdaterController?
    let preview = Bundle.main.object(forInfoDictionaryKey:"GNotePreview") as? Bool == true
    @objc func previewUpdates(_ sender: Any?) {
        let alert = NSAlert()
        alert.messageText = "You’re using the GNote preview"
        alert.informativeText = "Update checks will be available in the published release."
        alert.runModal()
    }
    private let folderPath = NSTextField(labelWithString: "")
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
    private let themePicker = ThemePicker()
    private lazy var settings: NSPanel = {
        let panel = SettingsPanel(contentRect: NSRect(x: 0, y: 0, width: 480, height: 134),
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
        let choose = NSButton(title: "Choose…", target: self, action: #selector(chooseFolder(_:)))
        choose.keyEquivalent = "o"
        choose.keyEquivalentModifierMask = [.command, .shift]
        folderPath.lineBreakMode = .byTruncatingMiddle
        folderPath.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        let folderRow = NSStackView(views: [NSTextField(labelWithString: "New notes folder"), folderPath, choose])
        let stack = NSStackView(views: [row, folderRow])
        stack.orientation = .vertical
        stack.alignment = .leading
        stack.spacing = 16
        stack.translatesAutoresizingMaskIntoConstraints = false
        let content = panel.contentView!
        content.addSubview(stack)
        NSLayoutConstraint.activate([
            stack.centerYAnchor.constraint(equalTo: content.centerYAnchor),
            stack.leadingAnchor.constraint(equalTo: content.leadingAnchor, constant: 24),
            stack.trailingAnchor.constraint(equalTo: content.trailingAnchor, constant: -24)
        ])
        panel.initialFirstResponder = themePicker
        panel.center()
        return panel
    }()
    @objc func showSettings(_ sender: Any?) {
        let panel = settings
        folderPath.stringValue = NotesFolder.url.path
        folderPath.toolTip = NotesFolder.url.path
        themePicker.selectItem(withTitle: UserDefaults.standard.string(forKey: "theme") ?? "System")
        panel.makeKeyAndOrderFront(sender)
        panel.makeFirstResponder(themePicker)
    }
    func applicationWillFinishLaunching(_ notification: Notification) {
        UserDefaults.standard.register(defaults: ["WebContinuousSpellCheckingEnabled":true, "WebKitContinuousSpellCheckingEnabled":true])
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
        item(file,"Save","saveDocument:","s").image = NSImage(systemSymbolName:"square.and.arrow.down",accessibilityDescription:"Save");item(file,"Save As…","saveDocumentAs:","s",nil,[.command,.shift])
        item(file,"Rename…","renameDocument:","r",nil,[.command,.shift])
        item(file,"Close","performClose:","w")
        let edit = group("Edit")
        for (title,selector,key) in [("Undo","undo:","z"),("Redo","redo:","Z"),("Cut","cut:","x"),("Copy","copy:","c"),("Paste","paste:","v"),("Select All","selectAll:","a")] {
            item(edit,title,selector,key.lowercased(),nil,key=="Z" ? [.command,.shift] : [.command])
        }
        let format = group("Format")
        for (title,command,key) in [("Link…","link","k"),("Bold","bold","b"),("Italic","italic","i")] {
            item(format,title,"changeFormat:",key,nil,key.first!.isNumber ? [.command,.shift] : [.command]).representedObject = command
        }
        let lists = group("Lists")
        for (title, command, key) in [("Toggle Bulleted List", "ul", "8"), ("Toggle Numbered List", "ol", "7"), ("Remove List", "none", "0")] {
            item(lists, title, "changeFormat:", key, nil, [.command, .shift]).representedObject = command
        }
        let windows = group("Window");NSApp.windowsMenu=windows
        item(windows,"Minimize","performMiniaturize:","m")
        item(windows,"Next Window","cycleToNextWindow:","`")
    }
    func applicationDidFinishLaunching(_ notification: Notification) {
        if let url = Bundle.main.url(forResource: "DockIcon", withExtension: "png"),
           let image = NSImage(contentsOf: url) {
            let tile = NSApp.dockTile
            let icon = NSImageView(frame: NSRect(origin: .zero, size: tile.size))
            icon.image = image
            icon.imageScaling = .scaleAxesIndependently
            tile.contentView = icon
            tile.display()
        }
        updater?.startUpdater()
        showWritingWindow()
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
let app = NSApplication.shared
let delegate = App()
app.setActivationPolicy(.regular)
app.delegate = delegate
app.run()
