import AppKit
import SwiftUI

struct ShortcutEntry: Identifiable {
    let section: String
    let action: String
    let keys: String
    var id: String { section + "|" + action + "|" + keys }

    static func catalog(menu: NSMenu) -> [Self] {
        var entries: [Self] = []
        func collect(_ menu: NSMenu) {
            for item in menu.items {
                if let submenu = item.submenu { collect(submenu) }
                guard !item.keyEquivalent.isEmpty else { continue }
                let modifiers: [(NSEvent.ModifierFlags, String)] = [
                    (.control, "⌃"), (.option, "⌥"), (.shift, "⇧"), (.command, "⌘")
                ]
                let prefix = modifiers.filter { item.keyEquivalentModifierMask.contains($0.0) }.map { $0.1 }.joined()
                let labels = ["\u{8}": "Delete", "\r": "Return", "\u{f700}": "↑", "\u{f701}": "↓"]
                let key = labels[item.keyEquivalent] ?? item.keyEquivalent.uppercased()
                entries.append(Self(section: menu.title, action: item.title, keys: prefix + key))
            }
        }
        collect(menu)
        func add(_ section: String, _ action: String, _ keys: String) {
            entries.append(Self(section: section, action: action, keys: keys))
        }
        add("Tabs", "Next tab", "⌃Tab")
        add("Tabs", "Previous tab", "⌃⇧Tab")
        for n in 1...8 { add("Tabs", "Select tab \(n)", "⌃\(n)") }
        add("Tabs", "Select last tab", "⌃9")
        add("Editor", "Rename at the start of the first line", "⇧Tab")
        add("Find", "Next match in search field", "Return")
        add("Find", "Previous match in search field", "⇧Return")
        add("Find", "Close Find", "Escape")
        add("Selection", "Focus next formatting control", "Tab")
        add("Selection", "Focus previous formatting control", "⇧Tab")
        add("Selection", "Dismiss toolbar and clear selection", "Escape")
        add("Lists", "Start a bulleted list", "- then Space")
        add("Lists", "Start a numbered list", "1. then Space")
        add("Lists", "Continue the list", "Return")
        add("Lists", "Start a checkbox", "+ then Space")
        add("Lists", "Check or uncheck item", "⌥⌘Return")
        add("Lists", "Move checkbox up", "⌥⌘↑")
        add("Lists", "Move checkbox down", "⌥⌘↓")
        add("Lists", "Indent a list item", "Tab")
        add("Lists", "Outdent a list item", "⇧Tab")
        add("Lists", "Remove marker or outdent at start of item", "Delete")
        add("Lists", "Remove or outdent an empty item", "Forward Delete")
        add("Link dialog", "Apply link", "Return")
        add("Link dialog", "Cancel link editing", "Escape")
        add("Settings", "Move between settings", "Tab / ⇧Tab")
        add("Settings", "Choose the new notes folder", "⇧⌘O")
        add("Settings", "Open a settings picker", "Space")
        add("Settings", "Move between picker choices", "↑ / ↓")
        add("Settings", "Apply picker choice", "Return")
        add("Panels", "Close Settings or Keyboard Shortcuts", "Escape")
        return entries
    }

    static func tokens(_ value: String) -> [String] {
        var text = value.lowercased()
        for (symbol, name) in [("⌘","command"),("⌥","option"),("⌃","control"),("⇧","shift"),("↑","up"),("↓","down")] {
            text = text.replacingOccurrences(of: symbol, with: " " + name + " ")
        }
        text = text.replacingOccurrences(of: #"(?<=\w)-(?=\w)"#, with: " ", options: .regularExpression)
        let aliases = ["cmd":"command","ctrl":"control","alt":"option","esc":"escape","enter":"return","backspace":"delete"]
        return text.split { $0.isWhitespace || $0 == "+" }.map { aliases[String($0)] ?? String($0) }
    }

    func matches(_ query: String) -> Bool {
        let words = Self.tokens(section + " " + action + " " + keys)
        return Self.tokens(query).allSatisfy { token in
            words.contains { token.count == 1 ? $0 == token : $0.contains(token) }
        }
    }
}

final class ShortcutFilter: ObservableObject {
    @Published var query = ""
}

struct ShortcutGuide: View {
    let entries: [ShortcutEntry]
    let close: () -> Void
    @ObservedObject var filter: ShortcutFilter
    @FocusState private var searching: Bool
    var body: some View {
        let results = entries.filter { $0.matches(filter.query) }
        VStack(spacing: 0) {
            TextField("Filter by action or shortcut", text: $filter.query)
                .textFieldStyle(.roundedBorder)
                .accessibilityLabel("Filter keyboard shortcuts")
                .focused($searching)
                .padding(12)
            Divider()
            if results.isEmpty {
                Text("No matching shortcuts").foregroundStyle(.secondary)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                List {
                    ForEach(entries.map(\.section).reduce(into: [String]()) {
                        if !$0.contains($1) { $0.append($1) }
                    }, id: \.self) { section in
                        let rows = results.filter { $0.section == section }
                        if !rows.isEmpty {
                            Section(section) {
                                ForEach(rows) { entry in
                                    HStack {
                                        Text(entry.action)
                                        Spacer()
                                        Text(entry.keys).foregroundStyle(.secondary)
                                    }
                                    .accessibilityElement(children: .combine)
                                }
                            }
                        }
                    }
                }
            }
        }
        .onAppear { searching = true }
        .onExitCommand(perform: close)
    }
}
