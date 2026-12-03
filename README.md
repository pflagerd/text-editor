# text-editor

A small plain-text editor in the spirit of [FeatherPad](https://github.com/tsujan/FeatherPad), built the same way as
[dolphin-lite-web](https://github.com/pflagerd/dolphin-lite-web): a `#!/usr/bin/node` launcher drives its own Chrome
window over the DevTools protocol through a pipe. There is no HTTP server, no TCP port and no npm dependency.

![Find and replace](docs/find.png)

## What it does

- Open a file from a link, from the command line, or with **Open…** (Ctrl+O). A file that doesn't exist yet opens
  empty and is created on the first save.
- **Save** (Ctrl+S) and **Save As…** (Ctrl+Shift+S). The Save As dialog has a **New folder** button that suggests the
  next name in a numbered series (`2.1`, `2.2` → `2.3`; `1`, `2` → `3`; `Chapter09` → `Chapter10`).
- **New** (Ctrl+Alt+N) opens an untitled file whose Save As starts in the current file's folder. Chrome doesn't let a
  page use Ctrl+N.
- **Find** (Ctrl+F), **Replace** (Ctrl+R or Ctrl+H), F3 / Shift+F3 for next and previous. Find has match case, whole
  words, and JavaScript regular expressions (`$1` and `$&` work in the replacement). **Go to line** (Ctrl+L) takes
  `line` or `line:column`.
- Line numbers, current-line highlight, bracket matching, auto-indent, Ctrl+/ to comment lines, a word-wrap toggle,
  and text size (Ctrl+= / Ctrl+- / Ctrl+0).
- Syntax highlighting for Python, JavaScript/TypeScript, JSON, HTML, XML, CSS, Markdown, shell, C, C++, Java, C#,
  Kotlin and YAML. The language comes from the file name or a `#!` line, or from the menu at the top right.
- It asks before you lose changes: when a window or tab is closed, and when you save over a file that changed on disk
  since you opened it. A file changed on disk while you have no unsaved changes is reloaded when the window gets
  focus.
- It keeps the file's line endings (LF or CRLF), its UTF-8 byte-order mark if it had one, and its permissions (it writes
  in place). Indentation (tabs, or 2/4/8 spaces) is guessed from the file.
- `?view` on a link (or `--view` on the command line) opens a file read-only, for looking at it with line numbers,
  highlighting and find. This covers what the `display-text-file` server in cracking-the-coding-interview did.
- Dark or light colours, following your desktop.

![Save As, making the next numbered folder](docs/save-as.png)

Not in this version: several files as tabs inside one window (each window or tab holds one file), encodings other than
UTF-8 (other files open read-only), printing, spell checking.

## Run it

```bash
./launch some/file.py         # edit a file in a window
./launch --view some/file.py  # look at it, read-only
./launch some/folder/         # an untitled file that saves into that folder
./launch --help
```

It needs `node` at `/usr/bin/node` and Chrome or Chromium (the first of `google-chrome`, `google-chrome-stable`,
`chromium`, `chromium-browser` on `PATH`, or `$CHROME_APP_BROWSER`). All windows share one Chrome, which uses its own
profile in `~/.cache/text-editor/chrome`. Settings (text size, wrap, window size) are kept in
`~/.config/text-editor/settings.json`.

## Links

Two kinds of links open the editor. Relative paths are relative to the folder that contains this checkout; absolute
paths start with `///`.

| Link | Needs | Opens |
|---|---|---|
| `text-editor:dpp/…/2.1/problem.py` | `./launch --install-url-handler` | a tab in your Chrome if the extension is installed, else a window |
| `web+tedit:dpp/…/2.1/problem.py` | the extension, and its setup page's button | a tab in your Chrome |

Add `?window` for a separate window, or `?view` to open read-only, for example `text-editor:dpp/…/2.1/problem.py?view`.
A link to a folder (`text-editor:dpp/…/2.4/`) opens an untitled file that saves there. In a page, use
`target="_blank"` with `web+tedit:` links so the page with the link stays open.

### The desktop link handler

```bash
./launch --install-url-handler [BASE]   # BASE: what relative links are relative to
./launch --uninstall-url-handler
```

This writes `~/.local/share/applications/text-editor-url-handler.desktop`, a small script
`~/.local/bin/text-editor-url-handler`, and a line in `~/.config/mimeapps.list`, following the
[freedesktop MIME applications spec](https://specifications.freedesktop.org/mime-apps-spec/latest/). No root needed.

### Tabs in your everyday Chrome (the extension)

```bash
./launch --install-extension     # writes extension/app.html and Chrome's native messaging host file
./launch --uninstall-extension
```

Then once in Chrome: `chrome://extensions` → Developer mode → **Load unpacked** → choose `extension/`. Its ID is
`afepchiogkihkoienagaiecbjpablnmm`. Chrome starts `launch` as the extension's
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
| `launch` | the launcher, link handler and native messaging host |
| `api.js` | the file operations the page calls (read, write, list, mkdir, …) |
| `index.html`, `app.js`, `style.css` | the editor page |
| `chrome-app.js`, `cdp.js`, `native-messaging.js` | unchanged copies from dolphin-lite-web at commit `bbc0a4a` |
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
