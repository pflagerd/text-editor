#!/usr/bin/node
'use strict';
// End-to-end check of the editor page in window mode: starts Chrome through
// chrome-app.js with api.js answering the page (as launch does), drives the
// page over the same DevTools pipe, and checks what lands on disk.
//
//   node test/check-window.js            (needs a display, or:)
//   HEADLESS=1 node test/check-window.js
//
// Works in a temporary directory; touches nothing else (its own Chrome
// profile is in that directory too).

const fs   = require('fs');
const os   = require('os');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const { ChromeApp } = require(path.join(ROOT, 'chrome-app.js'));
const { makeApi }   = require(path.join(ROOT, 'api.js'));

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'text-editor-check-'));
process.env.XDG_CONFIG_HOME = path.join(tmp, 'config');    // settings go here, not in ~/.config
const work = path.join(tmp, 'work');
fs.mkdirSync(path.join(work, 'Chapter02', '2.1'), { recursive: true });
fs.mkdirSync(path.join(work, 'Chapter02', '2.2'), { recursive: true });
fs.writeFileSync(path.join(work, 'Chapter02', 'problem.py'),
  'import unittest\n\n\nclass Problem:\n    def solve(self, x):\n        return x  # TODO\n');
fs.writeFileSync(path.join(work, 'crlf.txt'), 'one\r\ntwo\r\n');

// Same answers as launch's serve()
const serve = async url => {
  if (url.pathname === '/') return { headers: { 'Content-Type': 'text/html' }, body: fs.readFileSync(path.join(ROOT, 'index.html')) };
  const rel = decodeURIComponent(url.pathname.slice(1));
  if (!(rel === 'app.js' || rel === 'style.css' || /^vendor\/[\w./-]+\.(js|css)$/.test(rel))) return null;
  return { headers: { 'Content-Type': rel.endsWith('.css') ? 'text/css' : 'text/javascript' }, body: fs.readFileSync(path.join(ROOT, rel)) };
};

let failures = 0;
function check(what, ok, detail = '') {
  console.log(`${ok ? '✔' : '✘'} ${what}${ok ? '' : `  (${detail})`}`);
  if (!ok) failures++;
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const opened = [];
  const app = new ChromeApp({
    origin: 'http://text-editor.localhost',
    profileDir: path.join(tmp, 'chrome'),
    chromeArgs: process.env.HEADLESS ? ['--headless=new'] : [],
    handlers: makeApi({ openOther: async t => { opened.push(t); return { window: true }; } }),
    serve,
  });
  const cdp = () => app._cdp;
  const q = t => '?' + (t.file ? 'file=' + encodeURIComponent(t.file) : 'dir=' + encodeURIComponent(t.dir)) + (t.view ? '&view' : '');

  async function page(t) {
    const win = await app.open('/' + q(t), { width: 1100, height: 800 });
    const ev = async expr => {
      const r = await cdp().send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }, win.sessionId);
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    };
    const until = async (expr, ms = 5000) => {
      const end = Date.now() + ms;
      while (Date.now() < end) { try { if (await ev(expr)) return true; } catch {} await sleep(50); }
      return false;
    };
    const key = async (k, mods = {}) => {
      const modifiers = (mods.alt ? 1 : 0) | (mods.ctrl ? 2 : 0) | (mods.shift ? 8 : 0);
      const named = { Enter: 13, Escape: 27, F3: 114, Tab: 9 };
      const code = named[k] || k.toUpperCase().charCodeAt(0);
      const text = k.length === 1 && !mods.ctrl && !mods.alt ? k : undefined;
      await cdp().send('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', key: k, windowsVirtualKeyCode: code, modifiers, text }, win.sessionId);
      await cdp().send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, windowsVirtualKeyCode: code, modifiers }, win.sessionId);
    };
    const type = text => cdp().send('Input.insertText', { text }, win.sessionId);
    await until('document.readyState === "complete" && window.cm && document.title !== "text-editor"');
    return { win, ev, until, key, type };
  }

  // 1. Open an existing Python file
  const pyPath = path.join(work, 'Chapter02', 'problem.py');
  let p = await page({ file: pyPath });
  check('title is the file name', await p.ev('document.title') === 'problem.py — text-editor', await p.ev('document.title'));
  check('language is Python', await p.ev('$("language").value') === 'Python');
  check('Python is highlighted', await p.until('document.querySelector(".cm-keyword")'));
  check('status bar counts 6 lines', /· 6 lines/.test(await p.ev('$("st-pos").textContent')), await p.ev('$("st-pos").textContent'));
  check('indentation detected as 4 spaces', await p.ev('$("st-indent").textContent') === 'Spaces: 4');

  // 2. Edit, Ctrl+S
  await p.ev('cm.focus(); cm.setCursor(5, 99)');
  await p.type('\nprint("hi")');
  check('title shows unsaved changes', (await p.ev('document.title')).startsWith('*'));
  await p.key('s', { ctrl: true });
  await p.until('!document.title.startsWith("*")');
  check('Ctrl+S saves to disk', fs.readFileSync(pyPath, 'utf8').endsWith('# TODO\nprint("hi")\n'), JSON.stringify(fs.readFileSync(pyPath, 'utf8')));
  check('title clean after save', !(await p.ev('document.title')).startsWith('*'));

  // 3. Changed on disk while clean: reloaded on focus
  await sleep(20);
  fs.writeFileSync(pyPath, 'changed = True\n');
  await p.ev('checkDisk()');
  check('reloads a clean file changed on disk', await p.until('cm.getValue() === "changed = True\\n"'));
  // ... and while dirty: a notice, and Save refuses to overwrite silently
  await p.ev('cm.replaceRange("x", {line: 0, ch: 0})');
  await sleep(20);
  fs.writeFileSync(pyPath, 'changed again\n');
  await p.ev('checkDisk()');
  check('warns about a dirty file changed on disk', await p.until('!$("notice").hidden && /changed on disk/.test($("notice-text").textContent)'));
  await p.key('s', { ctrl: true });
  check('Save asks before overwriting an outside change', await p.until('!$("modal-back").hidden && /changed on disk/.test($("modal-title").textContent)'));
  await p.key('Escape');
  check('… and Cancel leaves the file alone', fs.readFileSync(pyPath, 'utf8') === 'changed again\n');

  // 4. Find and replace
  await p.ev('cm.setValue("cat bat cat\\nCat dog\\n")');
  await p.key('f', { ctrl: true });
  check('Ctrl+F opens the find bar', await p.until('!$("findbar").hidden && $("replace-row").hidden'));
  await p.type('cat');
  check('counts matches, ignoring case', await p.until('$("find-count").textContent === "3 matches"'), await p.ev('$("find-count").textContent'));
  await p.ev('$("find-case").click()');
  check('Match case narrows it', await p.until('$("find-count").textContent === "2 matches"'));
  check('matches are highlighted', await p.until('document.querySelectorAll(".cm-searching").length === 2'));
  await p.ev('$("find-case").click(); $("find-regex").click(); $("find-text").value = "(c|b)at"; refreshFind();');
  await p.key('h', { ctrl: true });
  await p.ev('$("replace-text").value = "<$1>"; replaceAll()');
  check('regex Replace all with $1', await p.ev('cm.getValue()') === '<c> <b> <c>\n<C> dog\n', await p.ev('JSON.stringify(cm.getValue())'));
  await p.key('Escape');
  check('Esc closes the find bar', await p.until('$("findbar").hidden'));

  // 5. Go to line
  await p.key('l', { ctrl: true });
  await p.until('!$("modal-back").hidden');
  await p.ev('document.querySelector("#modal-body input").value = "2:3"');
  await p.key('Enter');
  check('Ctrl+L goes to line 2, column 3', await p.until('cm.getCursor().line === 1 && cm.getCursor().ch === 2'));

  // 6. Save As into a new numbered folder
  await p.key('s', { ctrl: true, shift: true });
  check('Ctrl+Shift+S opens Save As in the file\'s folder',
    await p.until(`!$("modal-back").hidden && document.querySelector(".fd-dir").value === ${JSON.stringify(path.join(work, 'Chapter02'))}`));
  await p.ev('document.querySelector(".fd-mkdir").click()');
  check('New folder suggests the next number (2.3)', await p.ev('document.querySelector(".fd-newname").value') === '2.3',
    await p.ev('document.querySelector(".fd-newname").value'));
  await p.ev('document.querySelector(".fd-create").click()');
  check('… creates it and goes into it', await p.until(`document.querySelector(".fd-dir").value === ${JSON.stringify(path.join(work, 'Chapter02', '2.3'))}`));
  check('the name box keeps the file name', await p.ev('document.querySelector(".fd-file").value') === 'problem.py');
  await p.ev('document.querySelector("#modal-buttons .primary").click()');
  const saved = path.join(work, 'Chapter02', '2.3', 'problem.py');
  check('saves into the new folder', await p.until('$("modal-back").hidden') && fs.existsSync(saved) && fs.readFileSync(saved, 'utf8') === '<c> <b> <c>\n<C> dog\n');
  check('the window now edits the new file', await p.ev('S.path') === saved && !(await p.ev('document.title')).startsWith('*'));
  check('the old file is untouched', fs.readFileSync(pyPath, 'utf8') === 'changed again\n');

  // Save As onto an existing file asks first
  await p.key('s', { ctrl: true, shift: true });
  await p.until('!$("modal-back").hidden');
  await p.ev(`document.querySelector(".fd-file").value = ${JSON.stringify(pyPath)}; document.querySelector(".fd-file").dispatchEvent(new Event("input"))`);
  await p.ev('document.querySelector("#modal-buttons .primary").click()');
  check('Save As onto an existing file asks first', await p.until('/already exists/.test(document.querySelector(".fd-error").textContent)'));
  check('… and has not written yet', fs.readFileSync(pyPath, 'utf8') === 'changed again\n');
  await p.key('Escape');

  // 7. Open dialog; New
  await p.ev('cm.setValue("x")');
  await p.key('o', { ctrl: true });
  await p.until('!$("modal-back").hidden && document.querySelectorAll(".fd-list li").length > 0');
  const names = await p.ev('[...document.querySelectorAll(".fd-list li")].map(li => li.textContent)');
  check('Open lists folders first, in number order', names.join(',') === 'problem.py', names.join(','));
  await p.ev('document.querySelector(".fd-up").click()');
  await p.until('document.querySelectorAll(".fd-list li").length === 4');
  const up = await p.ev('[...document.querySelectorAll(".fd-list li")].map(li => li.textContent)');
  check('… parent folder: 2.1, 2.2, 2.3, problem.py', up.join(',') === '2.1,2.2,2.3,problem.py', up.join(','));
  await p.ev('[...document.querySelectorAll(".fd-list li")].find(li => li.textContent === "problem.py").dispatchEvent(new MouseEvent("dblclick"))');
  check('opening while this file has changes asks node for a new window', await p.until('true') && opened.length === 1 && opened[0].file === pyPath, JSON.stringify(opened));
  await p.key('n', { ctrl: true, alt: true });
  await sleep(200);
  check('Ctrl+Alt+N asks for a new untitled window here', opened.length === 2 && opened[1].dir === path.join(work, 'Chapter02', '2.3'), JSON.stringify(opened));

  // 8. Closing with unsaved changes: Chrome asks (beforeunload)
  let dialog = null;
  const onDialog = (prm, sid) => { if (sid === p.win.sessionId) dialog = prm; };
  cdp().on('Page.javascriptDialogOpening', onDialog);
  await p.ev('cm.replaceRange("y", {line: 0, ch: 0})');
  // beforeunload needs a user gesture on the page first
  await cdp().send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 400, y: 300, button: 'left', clickCount: 1 }, p.win.sessionId);
  await cdp().send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 400, y: 300, button: 'left', clickCount: 1 }, p.win.sessionId);
  cdp().send('Page.close', {}, p.win.sessionId).catch(() => {});
  const t0 = Date.now();
  while (!dialog && Date.now() - t0 < 3000) await sleep(50);
  check('closing with unsaved changes makes Chrome ask', dialog && dialog.type === 'beforeunload', JSON.stringify(dialog));
  if (dialog) await cdp().send('Page.handleJavaScriptDialog', { accept: true }, p.win.sessionId).catch(() => {});
  cdp().off('Page.javascriptDialogOpening', onDialog);
  await sleep(300);

  // 9. CRLF kept; view mode
  const crlf = path.join(work, 'crlf.txt');
  p = await page({ file: crlf });
  check('CRLF shown in the status bar', await p.ev('$("st-eol").textContent') === 'CRLF');
  await p.ev('cm.focus(); cm.setCursor(1, 3)');
  await p.type('!');
  await p.key('s', { ctrl: true });
  await p.until('!document.title.startsWith("*")');
  check('CRLF line endings are kept on save', fs.readFileSync(crlf, 'utf8') === 'one\r\ntwo!\r\n', JSON.stringify(fs.readFileSync(crlf, 'utf8')));
  await p.win.close();

  p = await page({ file: crlf, view: true });
  check('?view opens read-only', await p.ev('cm.getOption("readOnly") === true && $("st-ro").textContent === "View only"'));
  await p.ev('cm.focus()');
  await p.type('zzz');
  check('… and typing changes nothing', await p.ev('cm.getValue()') === 'one\ntwo!\n');

  // 10. A new file from a link to a file that does not exist yet
  await p.win.close();
  const fresh = path.join(work, 'Chapter02', '2.1', 'solution.py');
  p = await page({ file: fresh });
  check('a missing file opens empty, with a note', await p.until('/created when you save/.test($("notice-text").textContent)'));
  await p.type('x = 1\n');
  await p.key('s', { ctrl: true });
  check('… and Save creates it', await p.until('!document.title.startsWith("*")') && fs.readFileSync(fresh, 'utf8') === 'x = 1\n');

  // Screenshots for a person to look at (dark theme): find bar, Save As
  await p.win.close();
  fs.writeFileSync(pyPath, fs.readFileSync(path.join(ROOT, 'test', 'sample.py'), 'utf8'));
  p = await page({ file: pyPath });
  await cdp().send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] }, p.win.sessionId);
  await p.ev('cm.setCursor(8, 8)');
  await p.key('h', { ctrl: true });
  await p.type('node');
  await p.ev('findNext()');
  const shots = [];
  const snap = async name => {
    const shot = await cdp().send('Page.captureScreenshot', { format: 'png' }, p.win.sessionId);
    const f = path.join(tmp, name); fs.writeFileSync(f, Buffer.from(shot.data, 'base64')); shots.push(f);
  };
  await snap('find.png');
  await p.key('Escape');
  await p.key('s', { ctrl: true, shift: true });
  await p.until('document.querySelectorAll(".fd-list li").length > 2');
  await p.ev('document.querySelector(".fd-mkdir").click()');
  await snap('save-as.png');
  console.log(`(screenshots: ${shots.join(' ')})`);

  await app.close();
  console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
