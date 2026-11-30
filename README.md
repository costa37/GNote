# GNote

A small Apple Silicon Mac editor with numbered lines, native spelling underlines, multiple document windows and automatic saving. GNote files store UTF-8 HTML fragments. The editor copies semantic HTML and plain text and accepts both when pasting. Rich clipboard coverage includes links, bold, italic, and bulleted and numbered lists.

New notes get a timestamped file on the first edit in `~/Downloads/GNote`. Choose a different destination in Settings. Subsequent edits autosave in place. Open documents in tabs and use File → Save or ⌘S to save immediately.

Settings also controls document font size across open and reopened notes. The title bar shows the last saved time and provides Show in Finder, Lists, Save, and Move to Trash.

## Keyboard

| Action | Shortcut |
|---|---|
| New, open, save, save as | ⌘N, ⌘O, ⌘S, ⇧⌘S |
| Rename the current file | ⇧⌘R, or Shift-Tab at the start of the first line |
| Show in Finder | ⌥⌘R |
| Move to Trash | ⌘Delete |
| New tab | ⌘T |
| Next or previous tab | Control-Tab, Control-Shift-Tab |
| Select tab or jump to last | Control-1 through Control-8, Control-9 |
| Close, minimize, next window | ⌘W, ⌘M, ⌘` |
| Undo, redo | ⌘Z, ⇧⌘Z |
| Cut, copy, paste, select all | ⌘X, ⌘C, ⌘V, ⌘A |
| Bold, italic, link | ⌘B, ⌘I, ⌘K |
| Bullets, numbering, remove list | ⇧⌘8, ⇧⌘7, ⇧⌘0 |
| Continue a list, including an empty item | Return |
| Nest under the preceding item, promote one level | Tab, Shift-Tab |
| Remove a marker at the start of an item or promote a nested item | Delete |
| Move through selection controls | Tab, Shift-Tab |
| Dismiss selection | Escape |
| Search keyboard shortcuts | ⌘/ |
| Settings | ⌘, |
| Choose a theme in Settings | Space, ↑ or ↓, Return |
| Close Settings | Escape or ⌘W |
| About, check for updates | ⌥⌘A, ⌥⌘U |
| Hide, quit | ⌘H, ⌘Q |

## Build

Run `PREVIEW=1 bash scripts/build.sh` on an Apple Silicon Mac with Xcode command line tools. The app is written to `dist/GNote.app`. Preview builds do not contact the update feed. To reuse an existing Sparkle 2.10.1 distribution, set SPARKLE_SDK to its unpacked directory.

Release builds use Sparkle's signed update feed from costa37/GNote. Before the first release, generate a dedicated Ed25519 key using Sparkle's generate_keys tool with account com.costa37.GNote and save only its public key to updates/public-key.txt. Keep the same key for all later releases. Bump version.json, build without PREVIEW, and run bash scripts/package.sh. Publish the ZIP, checksum and appcast.xml together in a release tagged v plus the version number.
