#!/usr/bin/node
'use strict';
// End-to-end check of the editor in window mode: starts Chrome through
// chrome-app.js (app windows) with api.js answering the page, as the text-editor launcher
// does, drives the page over the same DevTools pipe, and checks what lands
// on disk.
//
//   node test/check-window.js            (needs a display, or:)
//   HEADLESS=1 node test/check-window.js
//
// Works in a temporary directory; touches nothing else (its own Chrome
// profile and settings are in that directory too).

const fs   = require('fs');
const os   = require('os');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const { ChromeApp } = require(path.join(ROOT, 'chrome-app.js'));

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'text-editor-check-'));
process.env.XDG_CONFIG_HOME = path.join(tmp, 'config');    // settings go here, not in ~/.config
const { makeApi } = require(path.join(ROOT, 'api.js'));
const work = path.join(tmp, 'work');
const ch2 = path.join(work, 'Chapter02');
fs.mkdirSync(path.join(ch2, '2.1'), { recursive: true });
fs.mkdirSync(path.join(ch2, '2.2'), { recursive: true });
const pyPath = path.join(ch2, 'problem.py');
fs.writeFileSync(pyPath, 'import unittest\n\n\nclass Problem:\n    def solve(self, x):\n        return x  # TODO\n');
fs.writeFileSync(path.join(work, 'crlf.txt'), 'one\r\ntwo\r\n');
fs.writeFileSync(path.join(work, 'other.txt'), 'other\n');

// Same answers as the launcher's serve()
const serve = async url => {
  if (url.pathname === '/')
    return { headers: { 'Content-Type': 'text/html' }, body: fs.readFileSync(path.join(ROOT, 'index.html')) };
  const rel = decodeURIComponent(url.pathname.slice(1));
  if (!(rel === 'app.js' || rel === 'style.css' || rel === 'filetree.js' || rel === 'filetree.css' || rel === 'splitter.js' || /^vendor\/[\w./-]+\.(js|css)$/.test(rel)))
    return null;
  return { headers: { 'Content-Type': rel.endsWith('.css') ? 'text/css' : 'text/javascript' }, body: fs.readFileSync(path.join(ROOT, rel)) };
};

let failures = 0;
function check(what, ok, detail = '') {
  console.log(`${ok ? '✔' : '✘'} ${what}${ok ? '' : `  (${detail})`}`);
  if (!ok)
    failures++;
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const opened = [];
  const app = new ChromeApp({
    origin: 'http://text-editor.localhost',
    profileDir: path.join(tmp, 'chrome'),
    appWindows: !process.env.HEADLESS,
    chromeArgs: process.env.HEADLESS ? ['--headless=new'] : [],
    handlers: {
      ...makeApi({ openOther: async (t, newWindow) => { opened.push({ ...t, newWindow }); return { window: true }; } }),
      focused: async () => {},
      closeWindow: async (a, win) => { win.closedByPage = true; await win.close(); },
    },
    serve,
  });
  const cdp = () => app._cdp;
  const q = t => '?' + (t.file ? 'file=' + encodeURIComponent(t.file) : 'dir=' + encodeURIComponent(t.dir)) + (t.view ? '&view' : '');

  async function page(t) {
    const win = await app.open('/' + q(t), { width: 1000, height: 760 });
    const ev = async expr => {
      const r = await cdp().send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }, win.sessionId);
      if (r.exceptionDetails)
        throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    };
    const until = async (expr, ms = 5000) => {
      const end = Date.now() + ms;
      while (Date.now() < end) {
        try {
          if (await ev(expr))
            return true;
        } catch {}
        await sleep(50);
      }
      return false;
    };
    const CODES = { Enter: 13, Escape: 27, F1: 112, F3: 114, Tab: 9, Left: 37, Up: 38, Right: 39, Down: 40, '=': 187, '-': 189 };
    const key = async (k, mods = {}) => {
      const modifiers = (mods.alt ? 1 : 0) | (mods.ctrl ? 2 : 0) | (mods.shift ? 8 : 0);
      const code = CODES[k] || k.toUpperCase().charCodeAt(0);
      const dk = { Left: 'ArrowLeft', Right: 'ArrowRight', Up: 'ArrowUp', Down: 'ArrowDown' }[k] || (k.length === 1 && mods.shift ? k.toUpperCase() : k);
      const text = k.length === 1 && !mods.ctrl && !mods.alt ? k : undefined;
      await cdp().send('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', key: dk, windowsVirtualKeyCode: code, modifiers, text,
        code: k === '=' ? 'Equal' : k === '-' ? 'Minus' : undefined }, win.sessionId);
      await cdp().send('Input.dispatchKeyEvent', { type: 'keyUp', key: dk, windowsVirtualKeyCode: code, modifiers }, win.sessionId);
    };
    const type = text => cdp().send('Input.insertText', { text }, win.sessionId);
    const click = async sel => {
      const r = await ev(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
      for (const type of ['mousePressed', 'mouseReleased'])
        await cdp().send('Input.dispatchMouseEvent', { type, x: r[0], y: r[1], button: 'left', clickCount: 1 }, win.sessionId);
    };
    const shot = async name => {
      const s = await cdp().send('Page.captureScreenshot', { format: 'png' }, win.sessionId);
      const f = path.join(tmp, name); fs.writeFileSync(f, Buffer.from(s.data, 'base64')); return f;
    };
    await until('document.readyState === "complete" && typeof cur !== "undefined" && cur !== null');
    return { win, ev, until, key, type, click, shot };
  }
  const tabs = p => p.ev('[...document.querySelectorAll("#tabbar .tab .tl")].map(t => t.textContent).join("|")');

  // 1. Open an existing Python file
  let p = await page({ file: pyPath });
  if (!process.env.HEADLESS) {
    require('child_process').spawnSync('import', ['-window', 'root', path.join(tmp, 'screen.png')]);
    console.log(`(whole screen: ${path.join(tmp, 'screen.png')}; locationbar.visible = ${await p.ev('window.locationbar.visible')})`);
  }
  check('window title is the file name', await p.ev('document.title') === 'problem.py', await p.ev('document.title'));
  check('one tab, named after the file', await tabs(p) === 'problem.py', await tabs(p));
  check('menu bar: File Edit Options Search Help', await p.ev('[...document.querySelectorAll("#menubar .mb")].map(b => b.textContent).join(" ")') === 'File Edit Options Search Help');
  check('tool bar has FeatherPad\'s buttons, plus the theme button', await p.ev('[...document.querySelectorAll("#toolbar button:not([hidden])")].map(b => b.dataset.cmd).join(",")') ===
    'new,open,save,undo,redo,reload,find,replace,jump,sidePane,session,theme');
  check('syntax is Python, and highlighted', await p.ev('cur.language') === 'Python' && await p.until('document.querySelector(".cm-keyword")'));
  check('status bar: Encoding UTF-8, Lines 7, Words 11',
    await p.until('$("st-enc").textContent === "UTF-8" && $("st-lines").textContent === "7" && $("st-words").textContent === "11"'),
    await p.ev('$("status").innerText'));
  check('line numbers are off at first (as in FeatherPad)', await p.ev('!cm.getOption("lineNumbers")'));
  await p.key('l', { ctrl: true });
  check('Ctrl+L turns line numbers on', await p.ev('cm.getOption("lineNumbers") && !!document.querySelector(".CodeMirror-linenumber")'));
  await p.key('w', { ctrl: true });
  check('Ctrl+W turns line wrapping on (and the window stays open)', await p.ev('cm.getOption("lineWrapping")'));
  await p.key('w', { ctrl: true });
  await p.key('l', { ctrl: true });

  // 2. Edit, Ctrl+S
  await p.ev('cm.focus(); cm.setCursor(5, 99)');
  await p.type('\nprint("hi")');
  check('tab and title show unsaved changes with *', await tabs(p) === '*problem.py' && await p.ev('document.title') === '*problem.py');
  check('Save is enabled while modified', await p.ev('!document.querySelector("#toolbar [data-cmd=save]").disabled'));
  await p.key('s', { ctrl: true });
  await p.until('document.title === "problem.py"');
  check('Ctrl+S saves to disk', fs.readFileSync(pyPath, 'utf8').endsWith('# TODO\nprint("hi")\n'), JSON.stringify(fs.readFileSync(pyPath, 'utf8')));
  check('… and Save is disabled again', await p.ev('document.querySelector("#toolbar [data-cmd=save]").disabled'));

  // 3. Changed on disk
  await sleep(20);
  fs.writeFileSync(pyPath, 'changed = True\n');
  await p.ev('checkDisk()');
  check('reloads a clean file changed on disk', await p.until('cm.getValue() === "changed = True\\n"'));
  await p.ev('cm.replaceRange("x", {line: 0, ch: 0})');
  await sleep(20);
  fs.writeFileSync(pyPath, 'changed again\n');
  await p.ev('checkDisk()');
  check('warns about a modified file changed on disk', await p.until('!$("notice").hidden && /modified on disk/.test($("notice-text").textContent)'));
  await p.key('s', { ctrl: true });
  check('Save asks before overwriting an outside change', await p.until('!$("modal-back").hidden && /changed on disk/.test($("modal-title").textContent)'));
  await p.key('Escape');
  check('… and Cancel leaves the file alone', fs.readFileSync(pyPath, 'utf8') === 'changed again\n');

  // 4. Search bar and replace dock
  await p.ev('cm.setValue("cat bat cat\\nCat dog\\n"); cm.setCursor(0, 0)');
  await p.key('f', { ctrl: true });
  check('Ctrl+F puts the cursor in the search bar', await p.ev('document.activeElement === $("search")'));
  await p.type('cat');
  check('searches as you type, ignoring case: 3 matches, first selected',
    await p.until('$("rd-count").textContent === "3 matches" && cm.getSelection() === "cat"'), await p.ev('$("rd-count").textContent'));
  check('matches are highlighted', await p.until('document.querySelectorAll(".cm-searching").length === 3'));
  await p.click('#s-case');
  check('match case narrows it to 2', await p.until('$("rd-count").textContent === "2 matches" && $("s-case").classList.contains("on")'));
  await p.key('Enter');
  check('Enter goes to the next match', await p.ev('cm.getCursor("from").ch === 8'));
  await p.click('#s-case');
  await p.key('r', { ctrl: true });
  check('Ctrl+R opens the replace dock', await p.until('!$("replacedock").hidden && document.activeElement === $("rd-find")'));
  await p.click('#s-regex');
  await p.ev('$("rd-find").value = "(c|b)at"; refreshSearch(false); $("rd-replace").value = "<$1>"');
  await p.click('#rd-all');
  check('regex Replace All with $1', await p.ev('cm.getValue()') === '<c> <b> <c>\n<C> dog\n', await p.ev('JSON.stringify(cm.getValue())'));
  check('… says how many', await p.ev('$("rd-count").textContent') === '4 replacements');
  await p.key('Escape');
  check('Esc closes the replace dock', await p.until('$("replacedock").hidden'));
  await p.click('#s-regex');

  // 5. Jump to (Ctrl+J)
  await p.ev('cm.focus()');
  await p.key('j', { ctrl: true });
  check('Ctrl+J opens the jump-to bar', await p.until('!$("jumpbar").hidden && $("jump-max").textContent === "of 3"'));
  await p.ev('$("jump-line").value = "2"');
  await p.key('Enter');
  check('… and Enter goes to line 2', await p.until('$("jumpbar").hidden && cm.getCursor().line === 1'));

  // 6. Save As into a new numbered folder
  await p.key('s', { ctrl: true, shift: true });
  check('Ctrl+Shift+S opens Save As in the file\'s folder', await p.until(`!$("modal-back").hidden && document.querySelector(".fd-dir").value === ${JSON.stringify(ch2)}`));
  await p.ev('document.querySelector(".fd-mkdir").click()');
  check('New folder suggests the next number (2.3)', await p.ev('document.querySelector(".fd-newname").value') === '2.3');
  await p.ev('document.querySelector(".fd-create").click()');
  check('… creates it and goes into it', await p.until(`document.querySelector(".fd-dir").value === ${JSON.stringify(path.join(ch2, '2.3'))}`));
  await p.ev('document.querySelector("#modal-buttons .primary").click()');
  const saved = path.join(ch2, '2.3', 'problem.py');
  check('saves into the new folder', await p.until('$("modal-back").hidden') && fs.existsSync(saved) && fs.readFileSync(saved, 'utf8') === '<c> <b> <c>\n<C> dog\n');
  check('the tab now edits the new file', await p.ev('cur.path') === saved && await tabs(p) === 'problem.py');
  check('the old file is untouched', fs.readFileSync(pyPath, 'utf8') === 'changed again\n');

  // 7. Tabs: New, Open, switching, closing
  await p.key('n', { ctrl: true });
  check('Ctrl+N opens a new Untitled tab', await tabs(p) === 'problem.py|Untitled');
  await p.key('o', { ctrl: true });
  await p.until('!$("modal-back").hidden && document.querySelectorAll(".fd-list li").length > 0');
  await p.ev('document.querySelector(".fd-up").click()');
  await p.until('document.querySelectorAll(".fd-list li").length === 4');
  const up = await p.ev('[...document.querySelectorAll(".fd-list li")].map(li => li.textContent).join(",")');
  check('Open lists folders first, in number order', up === '2.1,2.2,2.3,problem.py', up);
  await p.ev('[...document.querySelectorAll(".fd-list li")].find(li => li.textContent === "problem.py").dispatchEvent(new MouseEvent("dblclick"))');
  check('opening a file takes over the empty Untitled tab', await p.until('$("modal-back").hidden') && await tabs(p) === 'problem.py|problem.py', await tabs(p));
  await p.ev(`openPath(${JSON.stringify(saved)}).then(() => true)`);
  check('opening a file that is open already goes to its tab', await p.ev('docs.length') === 2 && await p.ev('cur.path') === saved);
  await p.key('Right', { alt: true });
  check('Alt+Right: next tab', await p.ev('cur.path') === pyPath);
  await p.key('Left', { alt: true });
  check('Alt+Left: previous tab', await p.ev('cur.path') === saved);
  await p.key('F1');
  check('F1: last active tab', await p.ev('cur.path') === pyPath);
  await p.win.send('open', { file: path.join(work, 'other.txt') });
  check('a file from another run of the launcher or a link opens as a tab here', await p.until('cur.path.endsWith("other.txt")') && await tabs(p) === 'problem.py|problem.py|other.txt', await tabs(p));
  await p.ev('cm.replaceRange("!", {line: 0, ch: 0})');
  await p.key('q', { ctrl: true, shift: true });
  check('Ctrl+Shift+Q on a modified tab asks first', await p.until('!$("modal-back").hidden && /modified/.test($("modal-body").textContent)'));
  await p.ev('[...document.querySelectorAll("#modal-buttons button")].find(b => b.textContent === "Discard changes").click()');
  check('… Discard closes the tab, unsaved', await p.until('docs.length === 2') && fs.readFileSync(path.join(work, 'other.txt'), 'utf8') === 'other\n');
  await p.key('t', { ctrl: true });
  check('Ctrl+T detaches the tab into a window of its own', await p.until('docs.length === 1') && opened.at(-1)?.newWindow === true, JSON.stringify(opened));
  const opens = opened.length;
  await p.key('t', { ctrl: true });
  await sleep(300);
  check('Ctrl+T does nothing when only one tab is left', await p.ev('docs.length') === 1 && opened.length === opens);
  await p.key('p', { ctrl: true, alt: true });
  check('Ctrl+Alt+P shows the side pane: a folder tree rooted at the file\'s folder', await p.until('!$("sidepane").hidden && tree && tree.root === cur.dir && document.querySelector(".ft-root").textContent === basename(cur.dir)'));
  check('… with the open file selected', await p.until('tree.rows.get(cur.path)?.classList.contains("sel")'));
  {
    // Drag the bar between the side pane and the editor
    const [x, y] = await p.ev('(r => [r.left + 2, r.top + 100])($("side-split").getBoundingClientRect())');
    const mouse = (type, mx, buttons) => cdp().send('Input.dispatchMouseEvent', { type, x: mx, y, button: 'left', buttons, clickCount: 1 }, p.win.sessionId);
    await mouse('mousePressed', x, 1);
    await mouse('mouseMoved', x + 60, 1);
    await mouse('mouseMoved', x + 100, 1);
    await mouse('mouseReleased', x + 100, 0);
    const w = await p.ev('$("sidepane").getBoundingClientRect().width');
    check('dragging the bar beside the side pane resizes it by as much as the pointer moved', w === 340, w);
    check('… and the width is saved', await p.until('JSON.stringify(P.sideWidth) === "340"') && JSON.parse(fs.readFileSync(path.join(tmp, 'config', 'text-editor', 'settings.json'), 'utf8')).sideWidth === 340, await p.ev('P.sideWidth'));
    await p.ev('$("side-split").focus()');
    await p.key('Left');
    check('… Left arrow on the focused bar narrows it by 16', await p.until('Math.round($("sidepane").getBoundingClientRect().width) === 324'));
  }
  await p.ev('document.querySelector(".ft-up").click()');
  check('… ↑ moves the root to the parent folder, keeping the file shown', await p.until('tree.root === dirname(cur.dir) && tree.rows.get(cur.path)?.classList.contains("sel")'));
  await p.ev(`tree.setRoot(${JSON.stringify(work)})`);
  await p.until(`tree.rows.has(${JSON.stringify(path.join(work, 'Chapter02'))})`);
  await p.ev(`tree.rows.get(${JSON.stringify(path.join(work, 'Chapter02'))}).querySelector(".ft-row").click()`);
  check('… a click on a folder opens it in place', await p.until(`tree.rows.has(${JSON.stringify(path.join(ch2, '2.2'))})`));
  await p.ev(`tree.rows.get(${JSON.stringify(path.join(work, 'other.txt'))}).querySelector(".ft-row").click()`);
  check('… a click on a file opens it as a tab', await p.until(`docs.length === 2 && cur.path === ${JSON.stringify(path.join(work, 'other.txt'))}`));
  check('… and the root follows it to its folder', await p.until(`tree.root === ${JSON.stringify(work)} && tree.rows.get(cur.path)?.classList.contains("sel")`));
  await p.ev('closeDoc(cur)');
  await p.until('docs.length === 1');
  await p.key('p', { ctrl: true, alt: true });

  // The theme button flips Light ↔ Dark, one click each way, and is saved
  const themeSaved = () => JSON.parse(fs.readFileSync(path.join(tmp, 'config', 'text-editor', 'settings.json'), 'utf8')).theme;
  const look0 = await p.ev('document.documentElement.dataset.theme');
  await p.click('#toolbar [data-cmd="theme"]');
  check('one click on the theme button switches Light → Dark', look0 === 'light' && await p.until('P.theme === "dark" && document.documentElement.dataset.theme === "dark"') && /Click for Light/.test(await p.ev('document.querySelector(\'#toolbar [data-cmd="theme"]\').title')));
  check('… and saves it', await p.until('true') && themeSaved() === 'dark', themeSaved());
  await p.click('#toolbar [data-cmd="theme"]');
  check('… one more click switches back to Light', await p.until('P.theme === "light" && document.documentElement.dataset.theme === "light"'));
  await p.ev('P.theme = "auto"; applyPrefs(); savePrefs(["theme"]); true');

  // 8. Menus
  await p.click('#menubar .mb:nth-child(1)');
  check('Detach Tab is greyed out with one tab', await p.ev('[...document.querySelectorAll("#menu-popup .mi")].find(m => m.querySelector(".lb").textContent === "Detach Tab").classList.contains("disabled")'));
  const fileMenu = await p.ev('[...document.querySelectorAll("#menu-popup .mi")].map(m => m.querySelector(".lb").textContent + (m.querySelector(".ky") ? "=" + m.querySelector(".ky").textContent : "")).join("; ")');
  check('File menu items and shortcuts follow FeatherPad', fileMenu.startsWith('New=Ctrl+N; Open=Ctrl+O; Recently Modified; Save/Restore Session=Ctrl+M; Side-Pane=Ctrl+Alt+P; Detach Tab=Ctrl+T') &&
    fileMenu.includes('Save As=Ctrl+Shift+S') && fileMenu.endsWith('Close=Ctrl+Shift+Q; Quit=Ctrl+Q'), fileMenu);
  await p.key('Escape');
  await p.key('o', { alt: true });
  check('Alt+O opens the Options menu', await p.until('!$("menu-popup").hidden && $("menubar").children[2].classList.contains("open")'));
  await p.key('l');
  check('… and its mnemonic L toggles Line Numbers', await p.until('$("menu-popup").hidden && cm.getOption("lineNumbers")'));
  await p.key('l', { ctrl: true });
  await p.ev('cm.setSelection({line: 0, ch: 0}, {line: 0, ch: 3})');
  await p.key('u', { ctrl: true, shift: true });
  check('Ctrl+Shift+U: to upper case', (await p.ev('cm.getLine(0)')).startsWith('<C>'));

  // 9. Closing with unsaved changes: Chrome asks (beforeunload)
  let dialog = null;
  const onDialog = (prm, sid) => {
    if (sid === p.win.sessionId)
      dialog = prm;
  };
  cdp().on('Page.javascriptDialogOpening', onDialog);
  await p.ev('cm.replaceRange("y", {line: 0, ch: 0})');
  await p.click('#editor');
  cdp().send('Page.close', {}, p.win.sessionId).catch(() => {});
  const t0 = Date.now();
  while (!dialog && Date.now() - t0 < 3000) await sleep(50);
  check('closing the window with unsaved changes makes Chrome ask', dialog && dialog.type === 'beforeunload', JSON.stringify(dialog));
  if (dialog)
    await cdp().send('Page.handleJavaScriptDialog', { accept: true }, p.win.sessionId).catch(() => {});
  cdp().off('Page.javascriptDialogOpening', onDialog);
  await sleep(300);

  // 10. CRLF kept; view mode; Quit
  const crlf = path.join(work, 'crlf.txt');
  p = await page({ file: crlf });
  check('CRLF shown in the status bar', await p.ev('$("st-eol").textContent') === 'CRLF');
  await p.ev('cm.focus(); cm.setCursor(1, 3)');
  await p.type('!');
  await p.key('s', { ctrl: true });
  await p.until('!document.title.startsWith("*")');
  check('CRLF line endings are kept on save', fs.readFileSync(crlf, 'utf8') === 'one\r\ntwo!\r\n', JSON.stringify(fs.readFileSync(crlf, 'utf8')));
  // Not awaited: the window can close between keyDown and keyUp, and a
  // message to a closed target may never be answered
  p.key('q', { ctrl: true }).catch(() => {});
  const closed = async () => {
    for (let i = 0; i < 40; i++) {
      if (p.win.closedByPage)
        return true;
      await sleep(50);
    }
    return false;
  };
  check('Ctrl+Q closes the window', await closed());

  p = await page({ file: crlf, view: true });
  check('?view opens read-only, with an Edit button', await p.ev('cm.getOption("readOnly") === true && $("st-ro").textContent === "View only" && !document.querySelector("#toolbar [data-cmd=edit]").hidden'));
  await p.ev('cm.focus()');
  await p.type('zzz');
  check('… typing changes nothing', await p.ev('cm.getValue()') === 'one\ntwo!\n');
  await p.key('e', { ctrl: true, shift: true });
  check('… and Ctrl+Shift+E (Edit) makes it editable', await p.ev('cm.getOption("readOnly") === false && document.querySelector("#toolbar [data-cmd=edit]").hidden'));
  await p.win.close();

  // 11. A new file from a link to a file that does not exist yet
  const fresh = path.join(ch2, '2.1', 'solution.py');
  p = await page({ file: fresh });
  check('a missing file opens empty, with a note', await p.until('/created when you save/.test($("notice-text").textContent)'));
  await p.type('x = 1\n');
  await p.key('s', { ctrl: true });
  check('… and Save creates it', await p.until('!document.title.startsWith("*")') && fs.readFileSync(fresh, 'utf8') === 'x = 1\n');
  await p.win.close();

  // Screenshots for a person to look at
  fs.writeFileSync(pyPath, fs.readFileSync(path.join(ROOT, 'test', 'sample.py'), 'utf8'));
  p = await page({ dir: ch2 });
  await p.ev(`openPath(${JSON.stringify(pyPath)}).then(() => newTab()).then(() => { activate(docs[0]); return true; })`);
  await p.until('docs.length === 2 && cur === docs[0]');
  await p.ev('cm.setCursor(9, 4); $("search").value = "node"; refreshSearch(false); cm.focus()');
  const shots = [await p.shot('main.png')];
  await p.key('p', { ctrl: true, alt: true });
  await p.ev('document.querySelector(".ft-up").click()');
  await p.until(`tree.rows.has(${JSON.stringify(path.join(ch2, '2.1'))})`);
  await p.ev(`tree.rows.get(${JSON.stringify(path.join(ch2, '2.1'))}).querySelector(".ft-row").click()`);
  await sleep(200);
  shots.push(await p.shot('side-pane.png'));
  await p.click('#menubar .mb:nth-child(3)');
  shots.push(await p.shot('options-menu.png'));
  await p.key('Escape');
  await cdp().send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] }, p.win.sessionId);
  await p.until('document.documentElement.dataset.theme === "dark"');
  await p.key('r', { ctrl: true });
  shots.push(await p.shot('dark-replace.png'));
  console.log(`(screenshots: ${shots.join(' ')})`);

  await app.close();
  console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
