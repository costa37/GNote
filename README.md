# GNote

A small Apple Silicon Mac editor with numbered lines, native spelling underlines, multiple document windows and automatic saving. GNote files store UTF-8 HTML fragments. The editor copies semantic HTML and plain text and accepts both when pasting. Rich clipboard coverage includes links, bold, italic, and bulleted and numbered lists.

New notes get a timestamped file on the first edit in `~/Downloads/GNote`. Choose a different destination in Settings. Subsequent edits autosave in place. Open documents in tabs and use File → Save or ⌘S to save immediately.

When you quit GNote, it remembers your open notes, their tab order, and the selected tab in each window. The next launch restores that session, including after an app update. Files that are no longer at their saved paths are skipped.

Settings also controls document font size across open and reopened notes. The title bar shows the last saved time and provides Show in Finder, Lists, Find, Save, and Move to Trash.

Press ⌘F or click the magnifying glass to search the current note. Select a word first to use it as the query. Find ignores capitalization, treats punctuation literally, and highlights matches as you type. The arrows wrap around at either end of the note. For large result sets, Find highlights groups of 500 as you navigate. The count includes every match.

Checkbox auto-sorting is enabled by default. Tab nests a checkbox under its preceding sibling, and Shift+Tab moves it out one level. Checking an item moves it below its siblings. Unchecking moves it above them. Any children move with their parent and keep their checked states. Change this preference in Lists → Auto-sort Checkboxes. It applies to future toggles across all notes. Manual moves keep their order across saves and reopening. Changing the setting does not rearrange existing rows.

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
| Find text in the current note | ⌘F |
| Next or previous match | ⌘G or ⇧⌘G, or Return or ⇧Return in the search field |
| Close Find | Escape |
| Bold, italic, link | ⌘B, ⌘I, ⌘K |
| Toggle bullets or numbering | ⇧⌘8, ⇧⌘7 |
| Start a checkbox at the beginning of a line | + then Space |
| Check or uncheck the current item | ⌥⌘Return |
| Move a checklist item up or down within adjacent checklist rows (or drag the dotted handle) | ⌥⌘↑ or ⌥⌘↓ |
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

## Download and updates

Download the Apple Silicon ZIP from the [latest release](https://github.com/costa37/GNote/releases/latest), quit any running preview, unzip GNote, and move it into Applications. Requires macOS 13 or later. Version 1.0.0 uses ad-hoc signing. macOS may require approval in System Settings → Privacy & Security on first launch. Preview installations need this one manual upgrade. Release builds check for updates using Sparkle.

## Release signing

Version 1.0.0 follows G-Clip’s local release process. Set `AD_HOC_RELEASE=1` for both `bash scripts/build.sh` and `bash scripts/package.sh` to use this mode. The packaging script checks the extracted application signature, creates a checksum, and verifies the Sparkle archive signature against the public key embedded in the app. The matching private key stays in the release Mac’s Keychain under `com.costa37.GNote`. Preserve this key for future updates.

For a Developer ID release, omit `AD_HOC_RELEASE`, set `DEVELOPER_ID_APPLICATION` to the application signing identity and `NOTARY_PROFILE` to a configured notarytool Keychain profile. Packaging then notarizes and staples the app and assesses the extracted ZIP with Gatekeeper.

For each release increase both values in version.json, then publish the ZIP, checksum and appcast.xml together on GitHub under the matching version tag.

## Regression tests

Run these commands in sequence on an Apple Silicon Mac with a logged-in desktop session.

```sh
bash scripts/test-editor.sh
python3 scripts/test-app.py
```

| Area | What the tests observe |
|---|---|
| Find | Search across formatted text, navigate with shortcuts, track results through edits, and preserve note undo and redo history. |
| Rich-text editing | WebKit exercises clipboard HTML and plain text, links, lists and nesting, multi-line formatting, checklist sorting and dragging, undo/redo, and the line-number gutter. Six checks measure the painted caret. |
| Documents | The app creates a note on its first edit, autosaves subsequent text to the same file, clears the edited status on explicit Save, opens and closes document tabs, and cancels a Move to Trash confirmation. |
| Update and relaunch | The test edits the middle of three tabs, cancels and then accepts the native save sheet, replaces the disposable bundle with a higher build number, and checks the reopened files, order, selected tab and saved text. It also checks explicit-save quit and a file removed between launches. A separate 1.2.2-format session checks two window groups with different selected tabs. |
| Native interface | The test inspects the linked macOS SDK, visible unified toolbar and icons, save subtitle, tab strip, Settings focus order, tab keyboard navigation, theme, font and checklist preference persistence, and shortcut guide. |

The app test builds the current sources in a temporary directory and uses its own bundle identifier, preferences and notes folder. It exercises the local quit, replacement and relaunch steps. Sparkle feed delivery and macOS authorization prompts are separate release checks. The packaging script verifies the archive signature and checksum generation. Pixel-perfect appearance across macOS releases, native spelling suggestions, Finder reveal, and system file panels still need manual checks.

The repository pre-commit hook runs both suites against the staged revision when relevant files change. Enable it once per checkout with `git config --local core.hooksPath .githooks`.
