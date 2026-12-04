# text-editor

A small plain-text editor in the spirit of [FeatherPad](https://github.com/tsujan/FeatherPad), built the same way as
[dolphin-lite-web](https://github.com/pflagerd/dolphin-lite-web): a `#!/usr/bin/node` launcher drives its own Chrome
window over the DevTools protocol through a pipe. There is no HTTP server, no TCP port and no npm dependency.

![The main window](docs/main.png)

## What it looks like

The window is laid out like FeatherPad's (its [`fp.ui`](https://github.com/tsujan/FeatherPad/blob/master/featherpad/fp.ui)):
a menu bar (File, Edit, Options, Search, Help), a tool bar (New, Open, Save | Undo, Redo, Reload | Find, Replace,
Jump to | Side-Pane, Session), the files as tabs, a search bar along the bottom, and a status bar with Encoding,
Lines, Sel. Chars and Words. Colours are KDE Breeze Light, or Breeze Dark (the ◐ button at the right of the tool bar, or Options → Dark Theme, flips Light ↔ Dark; Options → Preferences also has Automatic, which follows the
desktop). The menus' items and shortcuts are FeatherPad's.

Windows started by `text-editor` are Chrome *app* windows: no address bar or Chrome tab strip, and Chrome keeps none of
its shortcuts from the page there, so Ctrl+N, Ctrl+T, Ctrl+W and Ctrl+Q mean what they mean in FeatherPad
([Chromium: `IsReservedCommandOrKey`](https://source.chromium.org/chromium/chromium/src/+/main:chrome/browser/ui/browser_command_controller.cc)).
In a tab of your everyday Chrome (the extension), Chrome keeps Ctrl+N, Ctrl+W and Ctrl+Shift+Q; use the menus for
those there.

**Two modes** (see [CLAUDE.md](CLAUDE.md)):

| | Its own window (`./text-editor`, `?window`) | A tab of your everyday Chrome (the extension) |
|---|---|---|
| Files | several, as tabs in the window | one per Chrome tab |
| New, Open, a link, Restore Session | a new tab in the window | a new Chrome tab, unless this one holds an empty Untitled file |
| Tab bar, Detach Tab, tab switching | yes | no |
| Side-Pane (folder tree) | yes; a click opens a tab | yes; a click opens a new Chrome tab |

![The Options menu](docs/options-menu.png)

## What it does

- **Files as tabs** (in a window of its own). New (Ctrl+N) adds an Untitled tab; Open (Ctrl+O) opens a file as a tab, taking over an empty
  Untitled one; a file that is open already just gets its tab shown. Another `./text-editor` or a link opens its file as a
  tab of the window used last. Alt+Left/Right, Alt+Up/Down and F1 (last active tab) move between tabs; Ctrl+Shift+Q
  closes one, and closing the last closes the window. Detach Tab (Ctrl+T) moves a file to a window of its own. Save/Restore Session (Ctrl+M) keeps named lists of files to open together;
  File → Recently Modified lists the files saved last.
- **Side-Pane** (Ctrl+Alt+P, or the toolbar button): a folder tree, like the Folders panel in Dolphin or WebStorm's
  Project view. Its root is the current file's folder, and it moves when you switch to a file in another folder. A
  click opens a folder in place (▸/▾) or opens a file; double-click a folder, or right-click → Set as Root, to make it
  the root; ↑ goes to the parent folder; the eye button shows hidden files. Drag the bar on its right to make it wider
  or narrower (or focus the bar and use ←/→); the width is remembered. Arrow keys, Enter, Home and End work when
  the tree has focus.
- **Save** (Ctrl+S), **Save As** (Ctrl+Shift+S), Save All Files, Reload (Ctrl+Shift+R). The Save As dialog has a
  **New folder** button that suggests the next name in a numbered series (`2.1`, `2.2` → `2.3`; `1`, `2` → `3`;
  `Chapter09` → `Chapter10`). A file that doesn't exist yet opens empty and is created on the first save.
- **Search bar**: searches as you type and highlights every match; Enter / Shift+Enter (or F3 / Shift+F3) for next
  and previous; match case, whole word and regular expression buttons. **Replace** (Ctrl+R) opens the replacement
  dock: replace and go to the next or previous match, or Replace All (`$1` and `$&` work in regular expression
  mode). **Jump to** (Ctrl+J) goes to a line, optionally selecting up to it.
- **Options**: Line Numbers (Ctrl+L), Wrap Lines (Ctrl+W), Auto-Indentation (Ctrl+I), Syntax Highlighting
  (Ctrl+Shift+H), the syntax for this file, Font, Preferences (Ctrl+Shift+P). These are remembered.
- **Edit**: undo/redo, cut/copy/paste, upper/lower/start case (Ctrl+Shift+U / Ctrl+Shift+L), Sort Lines (and
  reversely), Text Tabs to Spaces, Paste Date and Time (Ctrl+Shift+V). Also Ctrl+/ to comment lines and Ctrl+= /
  Ctrl+- / Ctrl+0 for the text size.
- Syntax highlighting for Python, JavaScript/TypeScript, JSON, HTML, XML, CSS, Markdown, shell, C, C++, Java, C#,
  Kotlin and YAML, chosen from the file name or a `#!` line, or from the status bar's syntax button.
- It asks before you lose changes: when a tab or window is closed, and when you save over a file that changed on disk
  since you opened it. A file changed on disk while you have no unsaved changes is reloaded.
- It keeps the file's line endings (LF or CRLF), its UTF-8 byte-order mark if it had one, and its permissions (it
  writes in place). Indentation (tabs, or 2/4/8 spaces) is guessed from the file.
- `?view` on a link (or `--view` on the command line) opens a file read-only, with an Edit button
  (Ctrl+Shift+E) to start editing. This covers what the `display-text-file` server in cracking-the-coding-interview
  did.
- File → Print (Ctrl+P) prints the text; Document Properties (Ctrl+Shift+D) shows its details.

![Replacement dock, dark colours](docs/dark-replace.png)

Not in this version (FeatherPad has them): encodings other than UTF-8 (other files open read-only, shown as
ISO-8859-1), spell checking, Run (Ctrl+E), dragging tabs between windows.

## Run it

```bash
./text-editor some/file.py         # edit a file in a window
./text-editor --view some/file.py  # look at it, read-only
./text-editor some/folder/         # an untitled file that saves into that folder
./text-editor --help
```

It needs `node` at `/usr/bin/node` and Chrome or Chromium (the first of `google-chrome`, `google-chrome-stable`,
`chromium`, `chromium-browser` on `PATH`, or `$CHROME_APP_BROWSER`). All windows share one Chrome, which uses its own
profile in `~/.cache/text-editor/chrome`. Settings (Options, Preferences, sessions, recent files, window size) are kept in
`~/.config/text-editor/settings.json`.

## Links

Two kinds of links open the editor. Relative paths are relative to the folder that contains this checkout; absolute
paths start with `///`.

| Link | Needs | Opens |
|---|---|---|
| `text-editor:dpp/…/2.1/problem.py` | `./text-editor --install-url-handler` | a tab in your Chrome if the extension is installed, else a window |
| `web+tedit:dpp/…/2.1/problem.py` | `./text-editor --install-extension`, then in Chrome: `chrome://extensions` → Developer mode → **Load unpacked** → `extension/`. On pages other than `localhost`, `127.0.0.1` and `file://`, also the **Handle web+tedit: links** button on `chrome-extension://afepchiogkihkoienagaiecbjpablnmm/setup.html` (it opens by itself when the extension is first loaded) | a tab in your Chrome |

Add `?window` for a separate window, or `?view` to open read-only, for example `text-editor:dpp/…/2.1/problem.py?view`.
A link to a folder (`text-editor:dpp/…/2.4/`) opens an untitled file that saves there. In a page, use
`target="_blank"` with `web+tedit:` links so the page with the link stays open.

### The desktop link handler

```bash
./text-editor --install-url-handler [BASE]   # BASE: what relative links are relative to
./text-editor --uninstall-url-handler
```

This writes `~/.local/share/applications/text-editor-url-handler.desktop`, a small script
`~/.local/bin/text-editor-url-handler`, and a line in `~/.config/mimeapps.list`, following the
[freedesktop MIME applications spec](https://specifications.freedesktop.org/mime-apps-spec/latest/). No root needed.

### Tabs in your everyday Chrome (the extension)

```bash
./text-editor --install-extension     # writes extension/app.html and Chrome's native messaging host file
./text-editor --uninstall-extension
```

Then once in Chrome: `chrome://extensions` → Developer mode → **Load unpacked** → choose `extension/`. Its ID is
`afepchiogkihkoienagaiecbjpablnmm`. Chrome starts `text-editor` as the extension's
[native messaging host](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging); the file
operations run in that process. After editing `index.html`, `app.js` or `style.css`, run `--install-extension` again
and reload the extension.

### In the workbench

A text-editor tab refuses to run inside another page's frame, except inside
[pflagerd/workbench](https://github.com/pflagerd/workbench) (extension ID `eplpknohkbedmgnfakaoiekcoolfalmb`), whose
panels hold apps. There each panel gets its own native host, as a tab of its own would. To allow another framing
extension, add its origin to `FRAME_ANCESTORS` in `extension/tab.js` and its ID to `extension_ids` in
`extension/manifest.json`.

## Files

| File | What it is |
|---|---|
| `text-editor` | the launcher (formerly `launch`), link handler and native messaging host |
| `api.js` | the file operations the page calls (read, write, list, mkdir, …) |
| `index.html`, `app.js`, `style.css` | the editor page |
| `splitter.js` | the draggable bar beside the Side-Pane, after python-editor's `makeSplitter`. Self-contained like `filetree.js`; its styles are under "Splitters" in `style.css` |
| `filetree.js`, `filetree.css` | the Side-Pane's folder tree. Self-contained so other apps can copy both files unchanged: the app passes `list(dir)` and `open(path)` (see the comment at the top of `filetree.js`) |
| `chrome-app.js`, `cdp.js`, `native-messaging.js` | copies from dolphin-lite-web at commit `bbc0a4a`, with if/else reformatted to JAVASCRIPT.md; `chrome-app.js` adds the `appWindows` option |
| `extension/` | the Chrome extension for tab mode |
| `vendor/codemirror/` | [CodeMirror 5.65.21](https://github.com/codemirror/codemirror5) (MIT): the editing component, a subset of its modes and add-ons, unmodified |
| `test/check-window.js` | an end-to-end check of the editor in window mode |

## Checks

```bash
node test/check-window.js              # needs a display
HEADLESS=1 node test/check-window.js
```

It works in a temporary directory with its own Chrome profile and settings.

## License

MIT, see [LICENSE](LICENSE). CodeMirror is MIT-licensed too ([vendor/codemirror/LICENSE](vendor/codemirror/LICENSE)).
