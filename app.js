'use strict';
// text-editor: the page. One file per window (or tab). Talks to node through
// window.chromeApp.call(op, args), defined by chrome-app.js in window mode
// and by extension/app-shim.js in tab mode; the operations are in api.js.

const MODE = (window.chromeApp && chromeApp.mode) || 'window';
// ?view: read-only, for looking at a file (line numbers, highlighting, find)
const VIEW = new URLSearchParams(location.search).has('view');
const $ = id => document.getElementById(id);

// ── Paths (POSIX; the page has no node path module) ─────────────────────────
const basename = p => p.replace(/\/+$/, '').split('/').pop() || '/';
const dirname  = p => { const d = p.replace(/\/+$/, '').replace(/\/[^/]*$/, ''); return d || '/'; };
const join     = (d, n) => n.startsWith('/') ? n : (d.endsWith('/') ? d + n : d + '/' + n);
function normalize(p) {
  const out = [];
  for (const part of p.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') out.pop(); else out.push(part);
  }
  return '/' + out.join('/');
}

// ── Languages ────────────────────────────────────────────────────────────────
// [label, CodeMirror mode spec]. Only modes whose scripts index.html loads.
const LANGUAGES = [
  ['Plain text', null],
  ['Python', { name: 'python', version: 3 }],
  ['JavaScript', 'javascript'],
  ['TypeScript', 'text/typescript'],
  ['JSON', 'application/json'],
  ['HTML', 'htmlmixed'],
  ['XML', 'xml'],
  ['CSS', 'css'],
  ['Markdown', 'markdown'],
  ['Shell', 'shell'],
  ['C', 'text/x-csrc'],
  ['C++', 'text/x-c++src'],
  ['Java', 'text/x-java'],
  ['C#', 'text/x-csharp'],
  ['Kotlin', 'text/x-kotlin'],
  ['YAML', 'yaml'],
];

// The language for a file name and its first line (for #! scripts)
function languageFor(name, firstLine) {
  const ext = (/\.([^.\/]+)$/.exec(name) || [])[1];
  const byExt = {
    py: 'Python', pyw: 'Python', js: 'JavaScript', mjs: 'JavaScript', cjs: 'JavaScript', jsx: 'JavaScript',
    ts: 'TypeScript', tsx: 'TypeScript', json: 'JSON', html: 'HTML', htm: 'HTML', xml: 'XML', svg: 'XML',
    css: 'CSS', md: 'Markdown', markdown: 'Markdown', sh: 'Shell', bash: 'Shell', zsh: 'Shell',
    c: 'C', h: 'C', cc: 'C++', cpp: 'C++', cxx: 'C++', hpp: 'C++', hh: 'C++', java: 'Java',
    cs: 'C#', kt: 'Kotlin', kts: 'Kotlin', yml: 'YAML', yaml: 'YAML',
  };
  if (ext && byExt[ext.toLowerCase()]) return byExt[ext.toLowerCase()];
  const base = name.toLowerCase();
  if (['runme', 'setmeup', '.bashrc', '.profile', '.bash_profile', '.bash_aliases'].includes(base)) return 'Shell';
  const m = /^#!\s*(?:\S*\/)?(?:env\s+(?:-\S+\s+)*)?(\S+)/.exec(firstLine || '');
  if (m) {
    const interp = m[1];
    if (/^python/.test(interp)) return 'Python';
    if (/^(ba|da|z|k)?sh$/.test(interp)) return 'Shell';
    if (/^(node|nodejs|deno|bun)$/.test(interp)) return 'JavaScript';
  }
  return 'Plain text';
}

// ── State ────────────────────────────────────────────────────────────────────
const S = {
  path: null,        // absolute path, or null for an untitled file
  dir: null,         // where Save As starts
  mtimeMs: null,     // the file's mtime when read or last saved (null: not on disk yet)
  bom: false,
  eol: '\n',
  utf8: true,
  readOnly: false,
  cleanGen: 0,       // CodeMirror change generation at the last load/save
  language: 'Plain text',
  settings: { fontSize: 14, wrap: false },
  externalWarned: null,   // mtime we already warned about
};

// ── Editor ───────────────────────────────────────────────────────────────────
const cm = CodeMirror($('editor'), {
  theme: 'te',
  lineNumbers: true,
  styleActiveLine: true,
  matchBrackets: true,
  indentUnit: 4,
  tabSize: 4,
  indentWithTabs: false,
  smartIndent: true,
  electricChars: true,
  lineWrapping: false,
  autofocus: true,
  extraKeys: {
    'Tab': c => {
      if (c.somethingSelected()) return c.indentSelection('add');
      if (c.getOption('indentWithTabs')) return c.replaceSelection('\t');
      const unit = c.getOption('indentUnit');
      c.replaceSelection(' '.repeat(unit - (c.getCursor().ch % unit)));
    },
    'Shift-Tab': 'indentLess',
    'Ctrl-/': 'toggleComment',
    'Ctrl-Y': 'redo',
    'Ctrl-Shift-Z': 'redo',
    // Handled by the window keydown listener below; keep CodeMirror's own
    // bindings for these from running first
    'Ctrl-F': false, 'Ctrl-G': false, 'Shift-Ctrl-G': false, 'Shift-Ctrl-F': false, 'Shift-Ctrl-R': false,
  },
});

const isDirty = () => !cm.isClean(S.cleanGen);

function setLanguage(label) {
  const lang = LANGUAGES.find(l => l[0] === label) || LANGUAGES[0];
  S.language = lang[0];
  cm.setOption('mode', lang[1]);
  $('language').value = lang[0];
}

// Tabs or spaces, and how many, guessed from the first 2000 lines
function detectIndent(text) {
  const lines = text.split('\n', 2000);
  let tabs = 0, spaces = 0;
  const widths = {};
  for (const l of lines) {
    if (l.startsWith('\t')) tabs++;
    else {
      const m = /^( +)\S/.exec(l);
      if (m) { spaces++; const n = m[1].length; if (n >= 2) widths[n] = (widths[n] || 0) + 1; }
    }
  }
  if (tabs > spaces) return { tabs: true, unit: 4 };
  let unit = 4;
  const counts = Object.keys(widths).map(Number);
  if (counts.length) {
    const smallest = Math.min(...counts);
    if ([2, 3, 4, 8].includes(smallest)) unit = smallest;
  }
  return { tabs: false, unit };
}

function applyIndent({ tabs, unit }) {
  cm.setOption('indentWithTabs', tabs);
  cm.setOption('indentUnit', unit);
  cm.setOption('tabSize', tabs ? 4 : unit);
  $('st-indent').textContent = tabs ? 'Tabs' : `Spaces: ${unit}`;
}

// ── Title and status bar ─────────────────────────────────────────────────────
function updateTitle() {
  const name = S.path ? basename(S.path) : 'Untitled';
  const dirty = isDirty();
  document.title = `${dirty ? '*' : ''}${name} — text-editor`;
  if (MODE === 'tab') parent.postMessage({ dirty }, '*');   // tab.js asks before closing
}

function updateStatus() {
  // (The box is right-to-left so a long path loses its start, not its file
  // name; the marks keep the leading / where it belongs.)
  $('st-path').textContent = '\u200E' + (S.path || `Untitled (in ${S.dir})`) + '\u200E';
  $('st-path').title = S.path || '';
  $('st-eol').textContent = S.eol === '\r\n' ? 'CRLF' : 'LF';
  $('st-enc').textContent = !S.utf8 ? 'Not UTF-8' : S.bom ? 'UTF-8 BOM' : 'UTF-8';
  $('st-ro').hidden = !S.readOnly;
  $('st-ro').textContent = VIEW && S.utf8 ? 'View only' : 'Read-only';
  updatePos();
}

function updatePos() {
  const c = cm.getCursor();
  const sel = cm.getSelection();
  const n = cm.lineCount() - (cm.getLine(cm.lastLine()) === '' && cm.lineCount() > 1 ? 1 : 0);
  $('st-pos').textContent = `Ln ${c.line + 1}, Col ${c.ch + 1}` + (sel ? ` (${sel.length} selected)` : '') + ` · ${n} line${n === 1 ? '' : 's'}`;
}

cm.on('cursorActivity', updatePos);
cm.on('changes', () => updateTitle());

// ── Notices (a bar above the editor) ─────────────────────────────────────────
function notice(text, buttons = [], kind = 'warn') {
  $('notice-text').textContent = text;
  const box = $('notice-buttons');
  box.textContent = '';
  for (const [label, fn] of [...buttons, ['Dismiss', () => {}]]) {
    const b = document.createElement('button');
    b.textContent = label;
    b.onclick = () => { $('notice').hidden = true; fn(); };
    box.appendChild(b);
  }
  $('notice').classList.toggle('error', kind === 'error');
  $('notice').hidden = false;
}
const clearNotice = () => { $('notice').hidden = true; };

// ── Modal dialogs ────────────────────────────────────────────────────────────
let modalOpen = false;

// Show a dialog. buttons: [{ label, value, primary }]. Resolves with the
// chosen button's value, or null on Escape. body: a node or text.
function modal({ title, body, buttons, cls = '', onOpen, onKey }) {
  return new Promise(resolve => {
    modalOpen = true;
    $('modal').className = cls;
    $('modal-title').textContent = title;
    const mb = $('modal-body');
    mb.textContent = '';
    if (typeof body === 'string') { const p = document.createElement('p'); p.textContent = body; mb.appendChild(p); }
    else if (body) mb.appendChild(body);
    const bb = $('modal-buttons');
    bb.textContent = '';
    const done = v => {
      if (!modalOpen) return;
      modalOpen = false;
      $('modal-back').hidden = true;
      document.removeEventListener('keydown', key, true);
      cm.focus();
      resolve(v);
    };
    let primary = null;
    for (const b of buttons) {
      const el = document.createElement('button');
      el.textContent = b.label;
      if (b.primary) { el.className = 'primary'; primary = el; }
      el.onclick = async () => {
        if (b.check && !(await b.check())) return;
        done(typeof b.value === 'function' ? b.value() : b.value);
      };
      bb.appendChild(el);
    }
    const key = e => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(null); return; }
      if (onKey && onKey(e)) return;
      if (e.key === 'Enter' && primary && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault(); e.stopPropagation(); primary.click();
      }
    };
    document.addEventListener('keydown', key, true);
    $('modal-back').hidden = false;
    if (onOpen) onOpen(done); else (primary || bb.lastChild).focus();
  });
}

const alertBox = (title, text) => modal({ title, body: text, buttons: [{ label: 'OK', value: true, primary: true }] });

// "Save changes?" before something that would lose them. Resolves true if it
// is fine to go on.
async function confirmDiscard(what) {
  if (!isDirty()) return true;
  const name = S.path ? basename(S.path) : 'Untitled';
  const v = await modal({
    title: 'Unsaved changes',
    body: `${name} has unsaved changes. Save them before ${what}?`,
    buttons: [
      { label: 'Cancel', value: 'cancel' },
      { label: 'Discard', value: 'discard' },
      { label: 'Save', value: 'save', primary: true },
    ],
  });
  if (v === 'discard') return true;
  if (v === 'save') return await save();
  return false;
}

// ── File dialog (Open / Save As) ─────────────────────────────────────────────
// The name a new folder gets by default: the next in a numbered series of
// sibling folders (1, 2, 3 → 4; 1.1, 1.2 → 1.3; chapter9 → chapter10),
// else "New Folder".
function nextFolderName(entries) {
  const groups = new Map();
  for (const e of entries) {
    if (!e.isDir) continue;
    const m = /^(.*?)(\d+)$/.exec(e.name);
    if (!m) continue;
    const g = groups.get(m[1]) || { count: 0, max: -1, width: 0 };
    g.count++;
    g.max = Math.max(g.max, +m[2]);
    if (m[2].startsWith('0')) g.width = Math.max(g.width, m[2].length);   // zero-padded: 01, 02
    groups.set(m[1], g);
  }
  let best = null;
  for (const [prefix, g] of groups) if (!best || g.count > best[1].count) best = [prefix, g];
  if (!best) return 'New Folder';
  const [prefix, g] = best;
  return prefix + String(g.max + 1).padStart(g.width, '0');
}

// Resolves with an absolute path, or null if cancelled.
// mode: 'open' (an existing file) or 'save' (a name, maybe new).
async function fileDialog({ mode, dir, name = '' }) {
  const wrap = document.createElement('div');
  wrap.style.display = 'contents';
  wrap.innerHTML = `
    <div class="fd-bar">
      <button class="fd-up" title="Parent folder (Alt+Up)">↑</button>
      <button class="fd-home" title="Home folder">⌂</button>
      <input class="fd-dir" spellcheck="false" title="Folder (type a path and press Enter)">
      <button class="fd-mkdir" title="Make a new folder here">New folder</button>
      <label title="Show files and folders whose names start with a dot"><input type="checkbox" class="fd-hidden"> Hidden</label>
    </div>
    <div class="fd-bar fd-newdir" hidden>
      <span>New folder:</span><input class="fd-newname" spellcheck="false">
      <button class="fd-create">Create</button><button class="fd-nocreate">Cancel</button>
    </div>
    <ul class="fd-list" tabindex="0"></ul>
    <div class="fd-name"><span>${mode === 'save' ? 'Save as:' : 'File:'}</span><input class="fd-file" spellcheck="false"></div>
    <div class="fd-error"></div>`;
  const q = s => wrap.querySelector(s);
  const list = q('.fd-list'), dirInput = q('.fd-dir'), nameInput = q('.fd-file'), err = q('.fd-error');
  const newRow = q('.fd-newdir'), newName = q('.fd-newname');
  let cur = null, entries = [], sel = -1, result = null, replaceOk = null;
  nameInput.value = name;
  nameInput.addEventListener('input', () => { replaceOk = null; err.textContent = ''; });

  async function go(d) {
    try {
      const r = await chromeApp.call('list', { dir: d, hidden: q('.fd-hidden').checked });
      cur = r.dir; entries = r.entries; sel = -1; replaceOk = null;
      dirInput.value = cur;
      err.textContent = '';
      render();
      list.scrollTop = 0;
      return r;
    } catch (e) { err.textContent = e.message; dirInput.value = cur || d; }
  }
  function render() {
    list.textContent = '';
    if (!entries.length) {
      const li = document.createElement('li'); li.className = 'empty'; li.textContent = '(empty folder)'; list.appendChild(li);
    }
    entries.forEach((e, i) => {
      const li = document.createElement('li');
      li.className = (e.isDir ? 'dir' : 'file') + (i === sel ? ' sel' : '');
      li.textContent = e.name;
      li.onclick = () => select(i);
      li.ondblclick = () => activate(i);
      list.appendChild(li);
    });
  }
  function select(i) {
    sel = i;
    const e = entries[i];
    if (e && !e.isDir) { nameInput.value = e.name; replaceOk = null; err.textContent = ''; }
    [...list.children].forEach((li, j) => li.classList.toggle('sel', j === i));
    list.children[i]?.scrollIntoView({ block: 'nearest' });
  }
  function activate(i) {
    const e = entries[i];
    if (!e) return;
    if (e.isDir) go(join(cur, e.name));
    else { nameInput.value = e.name; $('modal-buttons').querySelector('.primary').click(); }
  }

  q('.fd-up').onclick = () => go(dirname(cur));
  q('.fd-home').onclick = async () => { const r = await chromeApp.call('list', { dir: cur }); go(r.home); };
  q('.fd-hidden').onchange = () => go(cur);
  dirInput.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); go(normalize(dirInput.value.trim() || '/')); } };

  // New folder: a row in this dialog, named after the numbered series it
  // continues, if any
  q('.fd-mkdir').onclick = () => {
    newRow.hidden = false;
    newName.value = nextFolderName(entries);
    newName.focus(); newName.select();
  };
  const closeNew = () => { newRow.hidden = true; };
  const create = async () => {
    const n = newName.value.trim();
    if (!n) return;
    try {
      await chromeApp.call('mkdir', { path: normalize(join(cur, n)) });
      closeNew();
      await go(normalize(join(cur, n)));
      (mode === 'save' ? nameInput : list).focus();
    } catch (e) { err.textContent = e.message; }
  };
  q('.fd-create').onclick = create;
  q('.fd-nocreate').onclick = closeNew;
  newName.onkeydown = e => {
    if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); create(); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeNew(); }
  };

  list.onkeydown = e => {
    if (e.key === 'ArrowDown') { e.preventDefault(); select(Math.min(sel + 1, entries.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); select(Math.max(sel - 1, 0)); }
    else if (e.key === 'Enter' && sel >= 0) { e.preventDefault(); e.stopPropagation(); activate(sel); }
    else if (e.key === 'Backspace') { e.preventDefault(); go(dirname(cur)); }
  };

  // What OK means. A name with a / in it is a path (relative to the folder
  // shown); a folder's name goes into that folder. Saving over an existing
  // file needs a second click.
  async function check() {
    const n = nameInput.value.trim();
    if (!n) { err.textContent = 'Type a file name.'; return false; }
    const p = normalize(join(cur, n));
    let st;
    try { st = await chromeApp.call('stat', { path: p }); } catch (e) { err.textContent = e.message; return false; }
    if (st.exists && st.isDir) { nameInput.value = ''; await go(p); return false; }
    if (mode === 'open' && !st.exists) { err.textContent = `${p} does not exist.`; return false; }
    if (mode === 'save' && st.exists && replaceOk !== p) {
      replaceOk = p;
      err.textContent = `${basename(p)} already exists. Click Save again to replace it.`;
      return false;
    }
    result = p;
    return true;
  }

  await go(dir);
  return modal({
    title: mode === 'save' ? 'Save As' : 'Open',
    body: wrap, cls: 'files',
    buttons: [
      { label: 'Cancel', value: null },
      { label: mode === 'save' ? 'Save' : 'Open', primary: true, check, value: () => result },
    ],
    onKey: e => {
      if (e.altKey && e.key === 'ArrowUp') { e.preventDefault(); go(dirname(cur)); return true; }
      // Enter in these boxes is theirs
      return e.key === 'Enter' && (e.target === dirInput || e.target === list || e.target === newName);
    },
    onOpen: () => {
      if (mode === 'save') {
        nameInput.focus();
        const dot = nameInput.value.lastIndexOf('.');
        nameInput.setSelectionRange(0, dot > 0 ? dot : nameInput.value.length);
      } else list.focus();
    },
  });
}

// A one-line text question. Resolves with the text, or null.
function promptBox(title, text, value = '') {
  const body = document.createElement('div');
  const p = document.createElement('p'); p.textContent = text;
  const input = document.createElement('input'); input.value = value; input.spellcheck = false;
  body.append(p, input);
  return modal({
    title, body,
    buttons: [{ label: 'Cancel', value: null }, { label: 'OK', primary: true, value: () => input.value.trim() || null }],
    onOpen: () => { input.focus(); input.select(); },
  });
}

// ── Loading and saving ───────────────────────────────────────────────────────
function setUrl() {
  const q = S.path ? `?file=${encodeURIComponent(S.path).replace(/%2F/g, '/')}`
                   : `?dir=${encodeURIComponent(S.dir).replace(/%2F/g, '/')}`;
  try { history.replaceState(null, '', q + (VIEW && S.readOnly ? '&view' : '')); } catch {}
}

function loadText(text) {
  S.eol = /\r\n/.test(text) ? '\r\n' : '\n';
  cm.setValue(S.eol === '\r\n' ? text.replace(/\r\n/g, '\n') : text);
  cm.clearHistory();
  S.cleanGen = cm.changeGeneration(true);
  applyIndent(detectIndent(text));
  cm.setCursor(0, 0);
}

function newDoc(dir) {
  Object.assign(S, { path: null, dir, mtimeMs: null, bom: false, utf8: true, readOnly: false, externalWarned: null });
  loadText('');
  setLanguage('Plain text');
  cm.setOption('readOnly', false);
  updateStatus(); updateTitle(); setUrl();
}

async function loadFile(p) {
  let r;
  try { r = await chromeApp.call('read', { path: p }); }
  catch (e) {
    newDoc(dirname(p));
    notice(e.message, [], 'error');
    return;
  }
  clearNotice();
  if (r.missing) {
    // A new file: created on the first save
    Object.assign(S, { path: r.path, dir: dirname(r.path), mtimeMs: null, bom: false, utf8: true, readOnly: false, externalWarned: null });
    loadText('');
    if (!r.dirExists) notice(`${S.dir} does not exist; Save will fail. Use Save As to choose another folder.`);
    else notice(`${basename(r.path)} does not exist yet; it will be created when you save.`);
  } else {
    Object.assign(S, { path: r.path, dir: dirname(r.path), mtimeMs: r.mtimeMs, bom: r.bom, utf8: r.utf8, readOnly: r.readOnly || VIEW, externalWarned: null });
    loadText(r.text);
    if (VIEW) {}
    else if (!r.utf8) notice('This file is not valid UTF-8, so it is open read-only (shown as Latin-1).');
    else if (r.readOnly) notice('You cannot write to this file, so it is open read-only. Save As writes a copy.');
  }
  setLanguage(languageFor(basename(S.path), cm.getLine(0)));
  cm.setOption('readOnly', S.readOnly);
  updateStatus(); updateTitle(); setUrl();
  cm.focus();
}

function textToSave() {
  const t = cm.getValue();
  return S.eol === '\r\n' ? t.replace(/\n/g, '\r\n') : t;
}

// Resolves true if saved
async function save() {
  if (!S.path || S.readOnly) return saveAs();
  return writeTo(S.path, S.mtimeMs, false);
}

async function writeTo(p, expectMtimeMs, force) {
  try {
    const r = await chromeApp.call('write', { path: p, text: textToSave(), bom: S.bom, expectMtimeMs, force });
    S.mtimeMs = r.mtimeMs;
    S.externalWarned = null;
    S.cleanGen = cm.changeGeneration(true);
    clearNotice();
    updateTitle();
    return true;
  } catch (e) {
    const msg = e.message;
    if (/^(CHANGED|EXISTS): /.test(msg)) {
      const ok = await modal({
        title: 'File changed on disk',
        body: msg.replace(/^\w+: /, '') + '. Overwrite it with your version?',
        buttons: [{ label: 'Cancel', value: false }, { label: 'Overwrite', value: true, primary: true }],
      });
      return ok ? writeTo(p, expectMtimeMs, true) : false;
    }
    await alertBox('Could not save', msg);
    return false;
  }
}

async function saveAs() {
  const p = await fileDialog({ mode: 'save', dir: S.dir, name: S.path ? basename(S.path) : 'untitled.txt' });
  if (!p) return false;
  const was = { path: S.path, dir: S.dir, readOnly: S.readOnly, utf8: S.utf8 };
  S.path = p; S.dir = dirname(p);
  S.readOnly = false; S.utf8 = true;
  if (!(await writeTo(p, null, true))) { Object.assign(S, was); return false; }
  setLanguage(languageFor(basename(p), cm.getLine(0)));
  cm.setOption('readOnly', false);
  updateStatus(); updateTitle(); setUrl();
  return true;
}

async function openFile() {
  const p = await fileDialog({ mode: 'open', dir: S.dir });
  if (!p) return;
  // An untitled, unchanged file is replaced; otherwise a new window/tab
  if (!S.path && !isDirty()) return loadFile(p);
  try { await chromeApp.call('open', { file: p }); } catch (e) { alertBox('Could not open', e.message); }
}

async function newFile() {
  try { await chromeApp.call('open', { dir: S.dir }); } catch (e) { alertBox('Could not open', e.message); }
}

async function reloadFromDisk() {
  if (!S.path) return;
  if (isDirty() && !(await modal({
    title: 'Reload', body: 'Reloading loses your unsaved changes. Reload anyway?',
    buttons: [{ label: 'Cancel', value: false }, { label: 'Reload', value: true, primary: true }],
  }))) return;
  const pos = cm.getCursor(), scroll = cm.getScrollInfo();
  await loadFile(S.path);
  cm.setCursor(pos);
  cm.scrollTo(scroll.left, scroll.top);
}

// Changed on disk by something else? Checked when the window gets focus.
async function checkDisk() {
  if (!S.path || modalOpen) return;
  let st;
  try { st = await chromeApp.call('stat', { path: S.path }); } catch { return; }
  if (S.mtimeMs === null) return;                 // not on disk yet: nothing to compare
  if (!st.exists) {
    if (S.externalWarned !== 'gone') { S.externalWarned = 'gone'; notice(`${S.path} has been deleted or moved. Save writes it again.`); }
    S.mtimeMs = null;
    return;
  }
  if (st.mtimeMs === S.mtimeMs || st.mtimeMs === S.externalWarned) return;
  S.externalWarned = st.mtimeMs;
  if (!isDirty()) { await reloadFromDisk(); notice(`${basename(S.path)} was changed on disk and has been reloaded.`); return; }
  notice(`${basename(S.path)} has changed on disk.`, [['Reload (lose my changes)', reloadFromDisk]]);
}
window.addEventListener('focus', checkDisk);
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkDisk(); });

// ── Find and replace ─────────────────────────────────────────────────────────
let overlay = null;
let query = null;        // RegExp (global) or null

function buildQuery() {
  const text = $('find-text').value;
  $('find-text').classList.remove('bad');
  if (!text) return null;
  let src = $('find-regex').checked ? text : text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if ($('find-word').checked) src = `\\b(?:${src})\\b`;
  try { return new RegExp(src, 'g' + ($('find-case').checked ? '' : 'i') + 'u'); }
  catch { $('find-text').classList.add('bad'); return null; }
}

function refreshFind() {
  query = buildQuery();
  if (overlay) cm.removeOverlay(overlay);
  overlay = null;
  if (!query) { $('find-count').textContent = ''; return; }
  const re = new RegExp(query.source, query.flags);
  overlay = {
    token(stream) {
      re.lastIndex = stream.pos;
      const m = re.exec(stream.string);
      if (m && m.index === stream.pos) {
        if (m[0].length) { stream.pos += m[0].length; return 'searching'; }
        stream.next(); return null;
      }
      if (m) stream.pos = m.index; else stream.skipToEnd();
      return null;
    },
  };
  cm.addOverlay(overlay);
  countMatches();
}

function countMatches() {
  if (!query) { $('find-count').textContent = ''; return; }
  const re = new RegExp(query.source, query.flags);
  const text = cm.getValue();
  let n = 0, m;
  while ((m = re.exec(text)) && n < 100000) { n++; if (!m[0].length) re.lastIndex++; }
  $('find-count').textContent = n === 0 ? 'No matches' : n === 1 ? '1 match' : `${n} matches`;
}

function findNext(reverse = false) {
  if (!query) return false;
  const start = reverse ? cm.getCursor('from') : cm.getCursor('to');
  let cur = cm.getSearchCursor(query, start);
  if (!(reverse ? cur.findPrevious() : cur.findNext())) {
    // Wrap around
    cur = cm.getSearchCursor(query, reverse ? CodeMirror.Pos(cm.lastLine()) : CodeMirror.Pos(cm.firstLine(), 0));
    if (!(reverse ? cur.findPrevious() : cur.findNext())) return false;
  }
  cm.setSelection(cur.from(), cur.to());
  cm.scrollIntoView({ from: cur.from(), to: cur.to() }, 60);
  return true;
}

// $1, $&, $$ in the replacement, in regular-expression mode
function expand(rep, m) {
  if (!$('find-regex').checked || !Array.isArray(m)) return rep;
  return rep.replace(/\$(\d+|&|\$)/g, (_, k) => k === '$' ? '$' : k === '&' ? m[0] : (m[+k] ?? ''));
}

function replaceOne() {
  if (!query || S.readOnly) return;
  // If the selection is a match, replace it, then go to the next one
  const from = cm.getCursor('from');
  const cur = cm.getSearchCursor(query, from);
  const m = cur.findNext();
  if (m && CodeMirror.cmpPos(cur.from(), from) === 0 && CodeMirror.cmpPos(cur.to(), cm.getCursor('to')) === 0 && cm.somethingSelected()) {
    cur.replace(expand($('replace-text').value, m));
    cm.setCursor(cur.to());
  }
  findNext(false);
  countMatches();
}

function replaceAll() {
  if (!query || S.readOnly) return;
  const rep = $('replace-text').value;
  let n = 0;
  cm.operation(() => {
    const cur = cm.getSearchCursor(query, CodeMirror.Pos(cm.firstLine(), 0));
    let m;
    while ((m = cur.findNext())) {
      cur.replace(expand(rep, m));
      n++;
      if (n > 100000) break;
    }
  });
  countMatches();
  $('find-count').textContent = `Replaced ${n}`;
}

function openFind(withReplace) {
  $('findbar').hidden = false;
  $('replace-row').hidden = !withReplace;
  const sel = cm.getSelection();
  if (sel && !sel.includes('\n')) $('find-text').value = sel;
  $('find-text').focus();
  $('find-text').select();
  refreshFind();
}

function closeFind() {
  $('findbar').hidden = true;
  if (overlay) cm.removeOverlay(overlay);
  overlay = null;
  cm.focus();
}

$('find-text').addEventListener('input', refreshFind);
for (const id of ['find-case', 'find-word', 'find-regex']) $(id).addEventListener('change', refreshFind);
$('find-next').onclick = () => findNext(false);
$('find-prev').onclick = () => findNext(true);
$('find-close').onclick = closeFind;
$('replace-one').onclick = replaceOne;
$('replace-all').onclick = replaceAll;
$('find-text').addEventListener('keydown', e => {
  if (e.key === 'Enter') { e.preventDefault(); findNext(e.shiftKey); }
});
$('replace-text').addEventListener('keydown', e => {
  if (e.key === 'Enter') { e.preventDefault(); e.ctrlKey ? replaceAll() : replaceOne(); }
});
cm.on('changes', () => { if (!$('findbar').hidden && query) countMatches(); });

// ── Go to line ───────────────────────────────────────────────────────────────
async function gotoLine() {
  const c = cm.getCursor();
  const v = await promptBox('Go to line', `Line (1–${cm.lineCount()}), optionally :column`, String(c.line + 1));
  if (!v) return;
  const m = /^\s*(\d+)\s*(?:[:,]\s*(\d+))?\s*$/.exec(v);
  if (!m) return;
  const line = Math.min(Math.max(+m[1], 1), cm.lineCount()) - 1;
  const ch = m[2] ? +m[2] - 1 : 0;
  cm.setCursor(line, ch);
  cm.scrollIntoView(null, cm.getScrollInfo().clientHeight / 3);
}

// ── View settings ────────────────────────────────────────────────────────────
function applySettings() {
  document.documentElement.style.setProperty('--font-size', S.settings.fontSize + 'px');
  cm.setOption('lineWrapping', !!S.settings.wrap);
  $('btn-wrap').classList.toggle('on', !!S.settings.wrap);
  cm.refresh();
}
function changeSettings(values) {
  Object.assign(S.settings, values);
  applySettings();
  chromeApp.call('settingsSet', { fontSize: S.settings.fontSize, wrap: S.settings.wrap }).catch(() => {});
}
const zoom = d => changeSettings({ fontSize: d === 0 ? 14 : Math.min(48, Math.max(7, S.settings.fontSize + d)) });

// ── Commands and keys ────────────────────────────────────────────────────────
const COMMANDS = {
  new: newFile, open: openFile, save, saveAs,
  undo: () => cm.undo(), redo: () => cm.redo(),
  find: () => openFind(false), replace: () => openFind(true), goto: gotoLine,
  wrap: () => changeSettings({ wrap: !S.settings.wrap }),
  zoomIn: () => zoom(1), zoomOut: () => zoom(-1), zoomReset: () => zoom(0),
};
for (const b of document.querySelectorAll('#toolbar [data-cmd]')) {
  b.addEventListener('click', () => { COMMANDS[b.dataset.cmd](); if (!modalOpen && $('findbar').hidden) cm.focus(); });
  b.addEventListener('mousedown', e => e.preventDefault());   // keep the editor's focus and selection
}

// Shortcuts, caught before CodeMirror and the browser see them. Chrome does
// not let a page take some keys (Ctrl+N, Ctrl+T, Ctrl+W), so New is
// Ctrl+Alt+N here.
window.addEventListener('keydown', e => {
  if (modalOpen) return;
  const ctrl = e.ctrlKey || e.metaKey;
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  let cmd = null;
  if (ctrl && !e.altKey) {
    if (k === 's') cmd = e.shiftKey ? 'saveAs' : 'save';
    else if (k === 'o') cmd = 'open';
    else if (k === 'f' && !e.shiftKey) cmd = 'find';
    else if ((k === 'r' || k === 'h') && !e.shiftKey) cmd = 'replace';
    else if (k === 'l' && !e.shiftKey) cmd = 'goto';
    else if (k === '=' || k === '+') cmd = 'zoomIn';
    else if (k === '-') cmd = 'zoomOut';
    else if (k === '0') cmd = 'zoomReset';
  } else if (ctrl && e.altKey && k === 'n') cmd = 'new';
  else if (k === 'F3') { e.preventDefault(); if ($('findbar').hidden) openFind(false); else findNext(e.shiftKey); return; }
  else if (k === 'Escape' && !$('findbar').hidden) { e.preventDefault(); closeFind(); return; }
  if (!cmd) return;
  e.preventDefault();
  e.stopPropagation();
  COMMANDS[cmd]();
}, true);

// Unsaved changes when the window or tab closes: Chrome asks
window.addEventListener('beforeunload', e => {
  if (MODE === 'window') {
    chromeApp.post('settingsSet', { window: { w: window.outerWidth, h: window.outerHeight, x: window.screenX, y: window.screenY } });
  }
  if (isDirty()) { e.preventDefault(); e.returnValue = ''; }
});

// ── Languages menu ───────────────────────────────────────────────────────────
for (const [label] of LANGUAGES) {
  const o = document.createElement('option'); o.value = o.textContent = label; $('language').appendChild(o);
}
$('language').addEventListener('change', () => { setLanguage($('language').value); cm.focus(); });

// ── Start ────────────────────────────────────────────────────────────────────
(async () => {
  try { Object.assign(S.settings, await chromeApp.call('settingsGet')); } catch {}
  applySettings();
  const q = new URLSearchParams(location.search);
  if (q.get('file')) await loadFile(q.get('file'));
  else newDoc(q.get('dir') || (await chromeApp.call('list', { dir: '/' })).home);
})();
