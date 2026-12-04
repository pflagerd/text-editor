'use strict';
// text-editor: the page. Laid out and behaving like FeatherPad
// (https://github.com/tsujan/FeatherPad, featherpad/fp.ui): a menu bar, a
// tool bar, several files as tabs, a side pane, a search bar, a replace
// dock, a jump-to bar and a status bar.
//
// Talks to node through window.chromeApp.call(op, args), defined by
// chrome-app.js in window mode and by extension/app-shim.js in tab mode; the
// operations are in api.js (and "focused"/"closeWindow" in the text-editor launcher).

const MODE = (window.chromeApp && chromeApp.mode) || 'window';
// Windows opened by the launcher hold several files as tabs. In a Chrome tab (the
// extension) a tab holds one file, and New, Open and links open more Chrome
// tabs (CLAUDE.md).
const TABS = MODE === 'window';
document.documentElement.dataset.mode = MODE;
const $ = id => document.getElementById(id);
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls)
    e.className = cls;
  if (text != null)
    e.textContent = text;
  return e;
};

// ── Paths (POSIX; the page has no node path module) ─────────────────────────
const basename = p => p.replace(/\/+$/, '').split('/').pop() || '/';
const dirname  = p => { const d = p.replace(/\/+$/, '').replace(/\/[^/]*$/, ''); return d || '/'; };
const join     = (d, n) => n.startsWith('/') ? n : (d.endsWith('/') ? d + n : d + '/' + n);
function normalize(p) {
  const out = [];
  for (const part of p.split('/')) {
    if (!part || part === '.')
      continue;
    if (part === '..')
      out.pop();
    else
      out.push(part);
  }
  return '/' + out.join('/');
}

// ── Icons (drawn for this editor; 24×24, stroked) ───────────────────────────
const ICONS = {
  new:      '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/><path d="M9 14h6M12 11v6"/>',
  open:     '<path d="M3 6.5V19h17V8.5h-8.5L9.5 6H3.5"/><path d="M3 10h17"/>',
  save:     '<path d="M5 4h11.5L20 7.5V20H5z"/><path d="M8 4v5h7V4"/><path d="M8 20v-6h9v6"/>',
  undo:     '<path d="M8.5 5 4 9.5 8.5 14"/><path d="M4 9.5h10.5a5 5 0 0 1 0 10H9"/>',
  redo:     '<path d="M15.5 5 20 9.5 15.5 14"/><path d="M20 9.5H9.5a5 5 0 0 0 0 10H15"/>',
  reload:   '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"/><path d="M19.5 4v4h-4"/>',
  find:     '<circle cx="10" cy="10" r="6"/><path d="M14.5 14.5 20 20"/>',
  replace:  '<circle cx="9" cy="9" r="5"/><path d="M12.7 12.7 15 15"/><path d="m13.5 20.5.7-2.8 5.3-5.3 2.1 2.1-5.3 5.3z"/>',
  jump:     '<path d="m5 6 6 6-6 6"/><path d="m12 6 6 6-6 6"/>',
  sidepane: '<rect x="3.5" y="4.5" width="17" height="15" rx="1"/><rect class="fill" x="4" y="5" width="6" height="14"/>',
  session:  '<path d="M7 3.5h10v17l-5-4-5 4z"/>',
  theme:    '<circle cx="12" cy="12" r="8"/><path class="fill" d="M12 4a8 8 0 0 1 0 16z"/>',
  edit:     '<path d="m4 20 1-4.5L15.5 5l3.5 3.5L8.5 19z"/><path d="m13.5 7 3.5 3.5"/>',
  down:     '<path d="m6 9 6 6 6-6"/>',
  up:       '<path d="m6 15 6-6 6 6"/>',
  close:    '<path d="M6 6l12 12M18 6 6 18"/>',
  case:     '<text x="2" y="18" font-size="15" font-family="sans-serif" class="fill">A</text><text x="13" y="12" font-size="10" font-family="sans-serif" class="fill">a</text>',
  word:     '<path d="M6 7H4v10h2M18 7h2v10h-2"/><path d="M8 12h8M10 10l-2 2 2 2M14 10l2 2-2 2"/>',
  regex:    '<text x="2" y="17" font-size="14" font-family="serif" class="fill">R</text><text x="12" y="20" font-size="11" font-family="serif" class="fill">x</text>',
  all:      '<path d="M4 7h10M4 12h10M4 17h10"/><path d="m16 15 2.5 2.5L22 13"/>',
};
const icon = name => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;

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
  if (ext && byExt[ext.toLowerCase()])
    return byExt[ext.toLowerCase()];
  const base = name.toLowerCase();
  if (['runme', 'setmeup', '.bashrc', '.profile', '.bash_profile', '.bash_aliases'].includes(base))
    return 'Shell';
  const m = /^#!\s*(?:\S*\/)?(?:env\s+(?:-\S+\s+)*)?(\S+)/.exec(firstLine || '');
  if (m) {
    const interp = m[1];
    if (/^python/.test(interp))
      return 'Python';
    if (/^(ba|da|z|k)?sh$/.test(interp))
      return 'Shell';
    if (/^(node|nodejs|deno|bun)$/.test(interp))
      return 'JavaScript';
  }
  return 'Plain text';
}

// ── Preferences (kept in ~/.config/text-editor/settings.json) ──────────────
const P = {
  lineNumbers: false, wrap: false, autoIndent: true, syntax: true,
  fontSize: 14, fontFamily: '', theme: 'auto', highlightLine: true, sidePane: false, sideWidth: 240,
  recent: [], sessions: {},
};
const PREF_KEYS = Object.keys(P);
function savePrefs(keys = PREF_KEYS) {
  const v = {};
  for (const k of keys)
    v[k] = P[k];
  chromeApp.call('settingsSet', v).catch(() => {});
}

// ── Documents ────────────────────────────────────────────────────────────────
// One per tab. CodeMirror keeps each one's text, undo history, cursor and
// mode in a CodeMirror.Doc, swapped into the one editor.
const docs = [];
let cur = null, lastActive = null, nextId = 1;
const VIEW_START = new URLSearchParams(location.search).has('view');

function makeDoc(o = {}) {
  return Object.assign({
    id: nextId++,
    cmDoc: CodeMirror.Doc('', null),
    path: null,        // absolute path, or null for an untitled file
    dir: null,         // where Save As starts
    mtimeMs: null,     // mtime when read or last saved (null: not on disk yet)
    bom: false, eol: '\n', utf8: true,
    readOnly: false,   // can't be written (not UTF-8, or no permission)
    viewOnly: false,   // opened to look at (?view); Edit (Ctrl+Shift+E) ends it
    cleanGen: 0,
    language: 'Plain text',
    indent: { tabs: false, unit: 4 },
    scroll: null,
    externalWarned: null,
  }, o);
}

const isDirty = d => !d.cmDoc.isClean(d.cleanGen);
const docName = d => d.path ? basename(d.path) : 'Untitled';
const docLabel = d => (isDirty(d) ? '*' : '') + docName(d);
const isBlank = d => !d.path && !isDirty(d) && d.cmDoc.getValue() === '';

// ── Editor ───────────────────────────────────────────────────────────────────
const cm = CodeMirror($('editor'), {
  theme: 'te',
  lineNumbers: false,
  styleActiveLine: true,
  matchBrackets: true,
  indentUnit: 4, tabSize: 4, indentWithTabs: false,
  smartIndent: true, electricChars: true,
  lineWrapping: false,
  autofocus: true,
  extraKeys: {
    'Tab': c => {
      if (c.somethingSelected())
        return c.indentSelection('add');
      if (c.getOption('indentWithTabs'))
        return c.replaceSelection('\t');
      const unit = c.getOption('indentUnit');
      c.replaceSelection(' '.repeat(unit - (c.getCursor().ch % unit)));
    },
    'Shift-Tab': 'indentLess',
    'Enter': c => P.autoIndent ? c.execCommand('newlineAndIndent') : c.replaceSelection('\n'),
    'Ctrl-/': 'toggleComment',
    'Ctrl-Y': 'redo',
    // These belong to the menus (the window keydown listener below)
    'Ctrl-F': false, 'Ctrl-G': false, 'Shift-Ctrl-G': false, 'Shift-Ctrl-F': false, 'Shift-Ctrl-R': false,
    'Ctrl-L': false, 'Ctrl-U': false, 'Shift-Ctrl-U': false, 'Ctrl-D': false, 'Ctrl-T': false,
  },
});
cm.setOption('styleActiveLine', true);

function applyIndent({ tabs, unit }) {
  cm.setOption('indentWithTabs', tabs);
  cm.setOption('indentUnit', unit);
  cm.setOption('tabSize', tabs ? 4 : unit);
}

// Tabs or spaces, and how many, guessed from the first 2000 lines
function detectIndent(text) {
  const lines = text.split('\n', 2000);
  let tabs = 0, spaces = 0;
  const widths = {};
  for (const l of lines) {
    if (l.startsWith('\t')) {
      tabs++;
    } else {
      const m = /^( +)\S/.exec(l);
      if (m) {
        spaces++;
        const n = m[1].length;
        if (n >= 2)
          widths[n] = (widths[n] || 0) + 1;
      }
    }
  }
  if (tabs > spaces)
    return { tabs: true, unit: 4 };
  let unit = 4;
  const counts = Object.keys(widths).map(Number);
  if (counts.length) {
    const smallest = Math.min(...counts);
    if ([2, 3, 4, 8].includes(smallest))
      unit = smallest;
  }
  return { tabs: false, unit };
}

function modeOf(d) {
  if (!P.syntax)
    return null;
  return (LANGUAGES.find(l => l[0] === d.language) || LANGUAGES[0])[1];
}
function setLanguage(d, label) {
  d.language = (LANGUAGES.find(l => l[0] === label) || LANGUAGES[0])[0];
  if (d === cur)
    cm.setOption('mode', modeOf(d));
  else
    d.cmDoc.modeOption = modeOf(d);
  if (d === cur)
    updateStatus();
}

// ── Tabs ─────────────────────────────────────────────────────────────────────
function activate(d) {
  if (!d)
    return;
  if (cur && cur !== d) {
    cur.scroll = cm.getScrollInfo();
    lastActive = cur;
  }
  cur = d;
  if (cm.getDoc() !== d.cmDoc)
    cm.swapDoc(d.cmDoc);
  cm.setOption('mode', modeOf(d));
  applyIndent(d.indent);
  cm.setOption('readOnly', d.readOnly || d.viewOnly);
  if (d.scroll)
    cm.scrollTo(d.scroll.left, d.scroll.top);
  clearNotice();
  if (d.pendingNotice)
    notice(...d.pendingNotice);
  renderTabs(); updateTitle(); updateStatus(); updateToolbar(); setUrl();
  if (searchQuery)
    refreshSearch(false);
  if (!$('jumpbar').hidden)
    updateJumpMax();
  cm.focus();
  checkDisk(d);
}

function addDoc(d) {
  // Replace an untitled, empty, unchanged tab (as FeatherPad does)
  const i = cur && isBlank(cur) && d.path ? docs.indexOf(cur) : -1;
  if (i >= 0)
    docs.splice(i, 1, d);
  else
    docs.splice(cur ? docs.indexOf(cur) + 1 : docs.length, 0, d);
  activate(d);
  return d;
}

function renderTabs() {
  const bar = $('tabbar');
  bar.textContent = '';
  for (const d of docs) {
    const t = el('div', 'tab' + (d === cur ? ' active' : ''));
    t.setAttribute('role', 'tab');
    t.title = d.path || `Untitled (in ${d.dir})`;
    t.append(el('span', 'tl', docLabel(d)));
    const x = el('button', 'tx');
    x.innerHTML = icon('close');
    x.title = 'Close (Ctrl+Shift+Q)';
    x.addEventListener('mousedown', e => e.stopPropagation());
    x.onclick = e => { e.stopPropagation(); closeDoc(d); };
    t.append(x);
    t.addEventListener('mousedown', e => {
      if (e.button === 0) {
        e.preventDefault();
        activate(d);
      }
    });
    t.addEventListener('auxclick', e => {
      if (e.button === 1) {
        e.preventDefault();
        closeDoc(d);
      }
    });
    bar.append(t);
    if (d === cur)
      requestAnimationFrame(() => t.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
  }
  renderSidePane();
}
$('tabbar').addEventListener('dblclick', e => {
  if (e.target === $('tabbar'))
    newTab();
});

// The side pane: a folder tree (filetree.js) of the current file's folder.
// It follows the current file: switching to a file in another folder moves
// the root there. Up and Set as Root look around until then.
let tree = null;
let treeFollows = null;   // the folder the tree last followed
function renderSidePane() {
  $('sidepane').hidden = !P.sidePane;
  $('side-split').hidden = !P.sidePane;
  if ($('sidepane').hidden || !cur)
    return;
  if (!tree) {
    tree = new FileTree($('sidepane'), {
      list: dir => chromeApp.call('list', { dir, hidden: true }),
      open: p => openPath(p),
    });
  }
  if (cur.dir !== treeFollows) {
    treeFollows = cur.dir;
    tree.setRoot(cur.dir).then(() => tree.reveal(cur.path)).catch(() => {});
  } else {
    tree.reveal(cur.path);
  }
}

function updateTitle() {
  document.title = cur ? docLabel(cur) : 'text-editor';
  if (MODE === 'tab')
    parent.postMessage({ dirty: docs.some(isDirty) }, '*');   // tab.js asks before closing
}

function refreshDirty() {
  // Labels only (cheaper than re-rendering the tabs)
  const tabs = $('tabbar').children;
  docs.forEach((d, i) => {
    const l = tabs[i] && tabs[i].querySelector('.tl');
    if (l && l.textContent !== docLabel(d))
      l.textContent = docLabel(d);
  });
  updateTitle(); updateToolbar();
}

async function closeDoc(d, { quitting = false } = {}) {
  if (isDirty(d)) {
    if (d !== cur)
      activate(d);
    if (!(await confirmDiscard(d, 'closing it')))
      return false;
  }
  const i = docs.indexOf(d);
  docs.splice(i, 1);
  if (lastActive === d)
    lastActive = null;
  if (!docs.length) {
    if (quitting)
      return true;
    // The last tab closed: FeatherPad closes its window
    cur = null;
    closeWindow();
    return true;
  }
  if (cur === d) {
    cur = null;
    activate(lastActive && docs.includes(lastActive) ? lastActive : docs[Math.min(i, docs.length - 1)]);
  } else {
    renderTabs();
  }
  return true;
}

function closeWindow() {
  if (MODE === 'tab')
    parent.postMessage({ close: true }, '*');
  else
    chromeApp.call('closeWindow').catch(() => window.close());
}

// ── Status bar and tool bar state ───────────────────────────────────────────
let wordsTimer = null;
function updateStatus() {
  if (!cur)
    return;
  const d = cur;
  $('st-enc').textContent = !d.utf8 ? 'ISO-8859-1' : d.bom ? 'UTF-8 (BOM)' : 'UTF-8';
  $('st-eol').textContent = d.eol === '\r\n' ? 'CRLF' : 'LF';
  $('st-syntax').textContent = P.syntax ? d.language : 'No highlighting';
  $('st-ro').hidden = !(d.readOnly || d.viewOnly);
  $('st-ro').textContent = d.viewOnly ? 'View only' : 'Read-only';
  updateCursorStatus();
  clearTimeout(wordsTimer);
  wordsTimer = setTimeout(countWords, 150);
}
function updateCursorStatus() {
  const c = cm.getCursor();
  $('st-pos').textContent = `Ln ${c.line + 1}, Col ${c.ch + 1}`;
  $('st-lines').textContent = cm.lineCount();
  $('st-sel').textContent = cm.getSelections().reduce((n, s) => n + s.length, 0);
}
function countWords() {
  const m = cm.getValue().match(/[\p{L}\p{N}_]+(?:['’][\p{L}\p{N}_]+)*/gu);
  $('st-words').textContent = m ? m.length : 0;
}

function updateToolbar() {
  if (!cur)
    return;
  const h = cm.historySize();
  const set = (cmd, on) => {
    const b = document.querySelector(`#toolbar [data-cmd="${cmd}"]`);
    if (b)
      b.disabled = !on;
  };
  set('save', isDirty(cur) || !cur.path || cur.mtimeMs === null);
  set('undo', h.undo > 0);
  set('redo', h.redo > 0);
  set('reload', !!cur.path);
  const editBtn = document.querySelector('#toolbar [data-cmd="edit"]');
  if (editBtn)
    editBtn.hidden = !cur.viewOnly;
}

cm.on('cursorActivity', updateCursorStatus);
cm.on('changes', () => {
  refreshDirty();
  clearTimeout(wordsTimer); wordsTimer = setTimeout(countWords, 300);
  $('st-lines').textContent = cm.lineCount();
  if (searchQuery)
    countMatches();
});

// ── Notices (a bar above the editor) ─────────────────────────────────────────
function notice(text, buttons = [], kind = 'warn') {
  $('notice-text').textContent = text;
  const box = $('notice-buttons');
  box.textContent = '';
  for (const [label, fn] of [...buttons, ['Dismiss', () => {}]]) {
    const b = el('button', '', label);
    b.onclick = () => {
      $('notice').hidden = true;
      if (cur)
        cur.pendingNotice = null;
      fn();
    };
    box.appendChild(b);
  }
  $('notice').classList.toggle('error', kind === 'error');
  $('notice').hidden = false;
  if (cur)
    cur.pendingNotice = [text, buttons, kind];
}
const clearNotice = () => { $('notice').hidden = true; };

// ── Modal dialogs ────────────────────────────────────────────────────────────
let modalOpen = false;

// Show a dialog. buttons: [{ label, value, primary, check }]. Resolves with
// the chosen button's value, or null on Escape. body: a node or text.
function modal({ title, body, buttons, cls = '', onOpen, onKey }) {
  closeMenus();
  return new Promise(resolve => {
    modalOpen = true;
    $('modal').className = cls;
    $('modal-title').textContent = title;
    const mb = $('modal-body');
    mb.textContent = '';
    if (typeof body === 'string')
      mb.appendChild(el('p', '', body));
    else if (body)
      mb.appendChild(body);
    const bb = $('modal-buttons');
    bb.textContent = '';
    const done = v => {
      if (!modalOpen)
        return;
      modalOpen = false;
      $('modal-back').hidden = true;
      document.removeEventListener('keydown', key, true);
      cm.focus();
      resolve(v);
    };
    let primary = null;
    for (const b of buttons) {
      const e = el('button', b.primary ? 'primary' : '', b.label);
      if (b.primary)
        primary = e;
      e.onclick = async () => {
        if (b.check && !(await b.check()))
          return;
        done(typeof b.value === 'function' ? b.value() : b.value);
      };
      bb.appendChild(e);
    }
    const key = e => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        done(null);
        return;
      }
      if (onKey && onKey(e))
        return;
      if (e.key === 'Enter' && primary && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault(); e.stopPropagation(); primary.click();
      }
    };
    document.addEventListener('keydown', key, true);
    $('modal-back').hidden = false;
    if (onOpen)
      onOpen(done);
    else
      (primary || bb.lastChild).focus();
  });
}

const alertBox = (title, text) => modal({ title, body: text, buttons: [{ label: 'OK', value: true, primary: true }] });

// "Save changes?" before something that would lose them. Resolves true if
// it is fine to go on.
async function confirmDiscard(d, what) {
  if (!isDirty(d))
    return true;
  const v = await modal({
    title: 'Unsaved changes',
    body: `${docName(d)} has been modified. Save the changes before ${what}?`,
    buttons: [
      { label: 'Cancel', value: 'cancel' },
      { label: 'Discard changes', value: 'discard' },
      { label: 'Save', value: 'save', primary: true },
    ],
  });
  if (v === 'discard')
    return true;
  if (v === 'save')
    return await save(d);
  return false;
}

// A one-line text question. Resolves with the text, or null.
function promptBox(title, text, value = '') {
  const body = el('div');
  const input = el('input'); input.value = value; input.spellcheck = false;
  body.append(el('p', '', text), input);
  return modal({
    title, body,
    buttons: [{ label: 'Cancel', value: null }, { label: 'OK', primary: true, value: () => input.value.trim() || null }],
    onOpen: () => { input.focus(); input.select(); },
  });
}

// ── File dialog (Open / Save As) ─────────────────────────────────────────────
// The name a new folder gets by default: the next in a numbered series of
// sibling folders (1, 2, 3 → 4; 1.1, 1.2 → 1.3; chapter9 → chapter10),
// else "New Folder".
function nextFolderName(entries) {
  const groups = new Map();
  for (const e of entries) {
    if (!e.isDir)
      continue;
    const m = /^(.*?)(\d+)$/.exec(e.name);
    if (!m)
      continue;
    const g = groups.get(m[1]) || { count: 0, max: -1, width: 0 };
    g.count++;
    g.max = Math.max(g.max, +m[2]);
    if (m[2].startsWith('0'))
      g.width = Math.max(g.width, m[2].length);   // zero-padded: 01, 02
    groups.set(m[1], g);
  }
  let best = null;
  for (const [prefix, g] of groups) {
    if (!best || g.count > best[1].count)
      best = [prefix, g];
  }
  if (!best)
    return 'New Folder';
  const [prefix, g] = best;
  return prefix + String(g.max + 1).padStart(g.width, '0');
}

// Resolves with an absolute path, or null if cancelled.
// mode: 'open' (an existing file) or 'save' (a name, maybe new).
async function fileDialog({ mode, dir, name = '' }) {
  const wrap = el('div');
  wrap.style.display = 'contents';
  wrap.innerHTML = `
    <div class="fd-bar">
      <button class="fd-up icon" title="Parent folder (Alt+Up)">${icon('up')}</button>
      <button class="fd-home" title="Home folder">Home</button>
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
  let curDir = null, entries = [], sel = -1, result = null, replaceOk = null;
  nameInput.value = name;
  nameInput.addEventListener('input', () => { replaceOk = null; err.textContent = ''; });

  async function go(d) {
    try {
      const r = await chromeApp.call('list', { dir: d, hidden: q('.fd-hidden').checked });
      curDir = r.dir; entries = r.entries; sel = -1; replaceOk = null;
      dirInput.value = curDir;
      err.textContent = '';
      render();
      list.scrollTop = 0;
      return r;
    } catch (e) {
      err.textContent = e.message;
      dirInput.value = curDir || d;
    }
  }
  function render() {
    list.textContent = '';
    if (!entries.length)
      list.appendChild(el('li', 'empty', '(empty folder)'));
    entries.forEach((e, i) => {
      const li = el('li', (e.isDir ? 'dir' : 'file') + (i === sel ? ' sel' : ''), e.name);
      li.onclick = () => select(i);
      li.ondblclick = () => activateEntry(i);
      list.appendChild(li);
    });
  }
  function select(i) {
    sel = i;
    const e = entries[i];
    if (e && !e.isDir) {
      nameInput.value = e.name;
      replaceOk = null;
      err.textContent = '';
    }
    [...list.children].forEach((li, j) => li.classList.toggle('sel', j === i));
    list.children[i]?.scrollIntoView({ block: 'nearest' });
  }
  function activateEntry(i) {
    const e = entries[i];
    if (!e)
      return;
    if (e.isDir) {
      go(join(curDir, e.name));
    } else {
      nameInput.value = e.name;
      $('modal-buttons').querySelector('.primary').click();
    }
  }

  q('.fd-up').onclick = () => go(dirname(curDir));
  q('.fd-home').onclick = async () => { const r = await chromeApp.call('list', { dir: curDir }); go(r.home); };
  q('.fd-hidden').onchange = () => go(curDir);
  dirInput.onkeydown = e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      go(normalize(dirInput.value.trim() || '/'));
    }
  };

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
    if (!n)
      return;
    try {
      await chromeApp.call('mkdir', { path: normalize(join(curDir, n)) });
      closeNew();
      await go(normalize(join(curDir, n)));
      (mode === 'save' ? nameInput : list).focus();
    } catch (e) {
      err.textContent = e.message;
    }
  };
  q('.fd-create').onclick = create;
  q('.fd-nocreate').onclick = closeNew;
  newName.onkeydown = e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      create();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeNew();
    }
  };

  list.onkeydown = e => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      select(Math.min(sel + 1, entries.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      select(Math.max(sel - 1, 0));
    } else if (e.key === 'Enter' && sel >= 0) {
      e.preventDefault();
      e.stopPropagation();
      activateEntry(sel);
    } else if (e.key === 'Backspace') {
      e.preventDefault();
      go(dirname(curDir));
    }
  };

  // What OK means. A name with a / in it is a path (relative to the folder
  // shown); a folder's name goes into that folder. Saving over an existing
  // file needs a second click.
  async function check() {
    const n = nameInput.value.trim();
    if (!n) {
      err.textContent = 'Type a file name.';
      return false;
    }
    const p = normalize(join(curDir, n));
    let st;
    try {
      st = await chromeApp.call('stat', { path: p });
    } catch (e) {
      err.textContent = e.message;
      return false;
    }
    if (st.exists && st.isDir) {
      nameInput.value = '';
      await go(p);
      return false;
    }
    if (mode === 'open' && !st.exists) {
      err.textContent = `${p} does not exist.`;
      return false;
    }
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
      if (e.altKey && e.key === 'ArrowUp') {
        e.preventDefault();
        go(dirname(curDir));
        return true;
      }
      return e.key === 'Enter' && (e.target === dirInput || e.target === list || e.target === newName);
    },
    onOpen: () => {
      if (mode === 'save') {
        nameInput.focus();
        const dot = nameInput.value.lastIndexOf('.');
        nameInput.setSelectionRange(0, dot > 0 ? dot : nameInput.value.length);
      } else {
        list.focus();
      }
    },
  });
}

// ── Loading and saving ───────────────────────────────────────────────────────
function setUrl() {
  if (!cur)
    return;
  const enc = p => encodeURIComponent(p).replace(/%2F/g, '/');
  const q = cur.path ? `?file=${enc(cur.path)}` : `?dir=${enc(cur.dir)}`;
  try {
    history.replaceState(null, '', q + (cur.viewOnly ? '&view' : ''));
  } catch {}
}

function setText(d, text) {
  d.eol = /\r\n/.test(text) ? '\r\n' : '\n';
  d.cmDoc.setValue(d.eol === '\r\n' ? text.replace(/\r\n/g, '\n') : text);
  d.cmDoc.clearHistory();
  d.cleanGen = d.cmDoc.changeGeneration(true);
  d.indent = detectIndent(text);
  d.cmDoc.setCursor(0, 0);
}

function newTab(dir) {
  dir = dir || (cur && cur.dir) || HOME;
  if (!TABS && cur) {
    // One file per Chrome tab: keep an empty one, else open another Chrome tab
    if (isBlank(cur)) {
      cur.dir = dir;
      return cur;
    }
    openChromeTab({ dir });
    return null;
  }
  const d = makeDoc({ dir });
  docs.splice(cur ? docs.indexOf(cur) + 1 : docs.length, 0, d);
  activate(d);
  return d;
}

// Tab mode: ask tab.js to open t ({ file, view } or { dir }) in a new Chrome
// tab, as a text-editor:/// link (each segment percent-encoded, as the launcher's
// linkFor does)
function openChromeTab(t) {
  const link = 'text-editor://' + (t.file || t.dir).split('/').map(encodeURIComponent).join('/') + (t.view ? '?view' : '');
  parent.postMessage({ openTab: link }, '*');
}

// Read path into a doc (new, or d to reload). Resolves with the doc, or null.
async function readInto(p, d) {
  let r;
  try {
    r = await chromeApp.call('read', { path: p });
  } catch (e) {
    await alertBox('Cannot open', e.message);
    return null;
  }
  d.pendingNotice = null;
  if (r.missing) {
    Object.assign(d, { path: r.path, dir: dirname(r.path), mtimeMs: null, bom: false, utf8: true, readOnly: false, externalWarned: null });
    setText(d, '');
    d.pendingNotice = !r.dirExists
      ? [`${d.dir} does not exist; Save will fail. Use Save As to choose another folder.`, [], 'warn']
      : [`${basename(r.path)} does not exist yet; it will be created when you save.`, [], 'warn'];
  } else {
    Object.assign(d, { path: r.path, dir: dirname(r.path), mtimeMs: r.mtimeMs, bom: r.bom, utf8: r.utf8, readOnly: r.readOnly, externalWarned: null });
    setText(d, r.text);
    if (!r.utf8)
      d.pendingNotice = ['This file is not valid UTF-8, so it is open read-only (shown as ISO-8859-1).', [], 'warn'];
    else if (r.readOnly)
      d.pendingNotice = ['You cannot write to this file, so it is open read-only. Save As writes a copy.', [], 'warn'];
  }
  d.language = languageFor(basename(d.path), d.cmDoc.getLine(0));
  d.cmDoc.modeOption = modeOf(d);
  return d;
}

// Open a file in a tab (or go to its tab if it is open already)
async function openPath(p, { view = false } = {}) {
  const open = docs.find(d => d.path === p);
  if (open) {
    activate(open);
    return open;
  }
  if (!TABS && cur && !isBlank(cur)) {
    openChromeTab({ file: p, view });
    return null;
  }
  const d = await readInto(p, makeDoc({ viewOnly: view }));
  if (!d)
    return null;
  addDoc(d);
  return d;
}

function textToSave(d) {
  const t = d.cmDoc.getValue();
  return d.eol === '\r\n' ? t.replace(/\n/g, '\r\n') : t;
}

// Resolves true if saved
async function save(d = cur) {
  if (!d)
    return false;
  if (!d.path || d.readOnly)
    return saveAs(d);
  return writeTo(d, d.path, d.mtimeMs, false);
}

async function writeTo(d, p, expectMtimeMs, force) {
  try {
    const r = await chromeApp.call('write', { path: p, text: textToSave(d), bom: d.bom, expectMtimeMs, force });
    d.mtimeMs = r.mtimeMs;
    if (tree)
      tree.refresh(dirname(p)).then(() => tree.reveal(cur && cur.path)).catch(() => {});   // a new file shows up
    d.externalWarned = null;
    d.cleanGen = d.cmDoc.changeGeneration(true);
    d.pendingNotice = null;
    if (d === cur)
      clearNotice();
    rememberRecent(p);
    refreshDirty();
    return true;
  } catch (e) {
    const msg = e.message;
    if (/^(CHANGED|EXISTS): /.test(msg)) {
      if (d !== cur)
        activate(d);
      const ok = await modal({
        title: 'File changed on disk',
        body: msg.replace(/^\w+: /, '') + '. Overwrite it with your version?',
        buttons: [{ label: 'Cancel', value: false }, { label: 'Overwrite', value: true, primary: true }],
      });
      return ok ? writeTo(d, p, expectMtimeMs, true) : false;
    }
    await alertBox('Cannot save', msg);
    return false;
  }
}

async function saveAs(d = cur) {
  if (!d)
    return false;
  if (d !== cur)
    activate(d);
  const p = await fileDialog({ mode: 'save', dir: d.dir, name: d.path ? basename(d.path) : 'Untitled.txt' });
  if (!p)
    return false;
  const was = { path: d.path, dir: d.dir, readOnly: d.readOnly, utf8: d.utf8, viewOnly: d.viewOnly };
  Object.assign(d, { path: p, dir: dirname(p), readOnly: false, utf8: true, viewOnly: false });
  if (!(await writeTo(d, p, null, true))) {
    Object.assign(d, was);
    return false;
  }
  d.language = languageFor(basename(p), d.cmDoc.getLine(0));
  if (d === cur)
    activate(d);
  else
    renderTabs();
  return true;
}

async function saveAll() {
  for (const d of [...docs]) {
    if (isDirty(d) && !(await save(d)))
      return false;
  }
  return true;
}

async function openFile() {
  const p = await fileDialog({ mode: 'open', dir: cur ? cur.dir : HOME });
  if (p)
    await openPath(p);
}

async function reload(d = cur) {
  if (!d || !d.path)
    return;
  if (isDirty(d) && !(await modal({
    title: 'Reload', body: `Reloading ${docName(d)} loses your unsaved changes. Reload anyway?`,
    buttons: [{ label: 'Cancel', value: false }, { label: 'Reload', value: true, primary: true }],
  })))
    return;
  const pos = d.cmDoc.getCursor(), scroll = d === cur ? cm.getScrollInfo() : d.scroll;
  if (!(await readInto(d.path, d)))
    return;
  d.cmDoc.setCursor(pos);
  d.scroll = scroll;
  if (d === cur)
    activate(d);
  else
    renderTabs();
}

// Changed on disk by something else? Checked when the window gets focus and
// when a tab is shown.
async function checkDisk(d = cur) {
  if (!d || !d.path || modalOpen)
    return;
  let st;
  try {
    st = await chromeApp.call('stat', { path: d.path });
  } catch {
    return;
  }
  if (d.mtimeMs === null)
    return;                 // not on disk yet: nothing to compare
  if (!st.exists) {
    if (d.externalWarned !== 'gone') {
      d.externalWarned = 'gone';
      d.mtimeMs = null;
      if (d === cur)
        notice(`${d.path} has been deleted or moved. Save writes it again.`);
      else
        d.pendingNotice = [`${d.path} has been deleted or moved. Save writes it again.`, [], 'warn'];
    }
    return;
  }
  if (st.mtimeMs === d.mtimeMs || st.mtimeMs === d.externalWarned)
    return;
  d.externalWarned = st.mtimeMs;
  if (!isDirty(d)) {
    await reload(d);
    if (d === cur)
      notice(`${basename(d.path)} was changed on disk and has been reloaded.`);
    return;
  }
  if (d === cur)
    notice(`${basename(d.path)} has been modified on disk.`, [['Reload (lose my changes)', () => reload(d)]]);
}
window.addEventListener('focus', () => {
  checkDisk();
  if (MODE === 'window')
    chromeApp.post('focused');
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden)
    checkDisk();
});

function rememberRecent(p) {
  P.recent = [p, ...P.recent.filter(x => x !== p)].slice(0, 10);
  savePrefs(['recent']);
}

// Moving the only tab to a new window would just swap windows, so Detach Tab
// needs at least two
const canDetach = () => docs.length > 1;

async function detachTab() {
  const d = cur;
  if (!d || !canDetach())
    return;
  if (!d.path || isDirty(d)) {
    const ok = await modal({
      title: 'Detach Tab',
      body: `${docName(d)} has to be saved before it can move to a window of its own. Save it now?`,
      buttons: [{ label: 'Cancel', value: false }, { label: 'Save', value: true, primary: true }],
    });
    if (!ok || !(await save(d)))
      return;
  }
  try {
    await chromeApp.call('open', { file: d.path, view: d.viewOnly, newWindow: true });
  } catch (e) {
    return alertBox('Cannot detach', e.message);
  }
  await closeDoc(d, { quitting: true });
  if (!docs.length)
    closeWindow();
  else if (!docs.includes(cur))
    activate(docs[0]);
}

async function quit() {
  for (const d of [...docs]) {
    if (isDirty(d)) {
      activate(d);
      if (!(await confirmDiscard(d, 'closing the window')))
        return;
      d.cleanGen = d.cmDoc.changeGeneration(true);
    }
  }
  docs.length = 0;
  closeWindow();
}

// ── Search bar, replace dock, jump-to bar ───────────────────────────────────
let searchQuery = null;     // RegExp (global) or null
let overlay = null;
const opt = { case: false, word: false, regex: false };

function buildQuery(text, input) {
  input.classList.remove('bad');
  if (!text)
    return null;
  let src = opt.regex ? text : text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (opt.word)
    src = `\\b(?:${src})\\b`;
  try {
    return new RegExp(src, 'g' + (opt.case ? '' : 'i') + 'u');
  } catch {
    input.classList.add('bad');
    return null;
  }
}

function setOverlay(q) {
  if (overlay)
    cm.removeOverlay(overlay);
  overlay = null;
  if (!q)
    return;
  const re = new RegExp(q.source, q.flags);
  overlay = {
    token(stream) {
      re.lastIndex = stream.pos;
      const m = re.exec(stream.string);
      if (m && m.index === stream.pos) {
        if (m[0].length) {
          stream.pos += m[0].length;
          return 'searching';
        }
        stream.next(); return null;
      }
      if (m)
        stream.pos = m.index;
      else
        stream.skipToEnd();
      return null;
    },
  };
  cm.addOverlay(overlay);
}

// The search bar's text (or the replace dock's, while it is open) as the
// current query; highlights every match. jump: select the first match at or
// after the cursor (search as you type).
function refreshSearch(jump = true) {
  const dock = !$('replacedock').hidden;
  const input = dock ? $('rd-find') : $('search');
  searchQuery = buildQuery(input.value, input);
  setOverlay(searchQuery);
  countMatches();
  if (jump && searchQuery)
    findNext(false, cm.getCursor('from'));
}

function countMatches() {
  const out = $('rd-count');
  if (!searchQuery) {
    out.textContent = '';
    return;
  }
  const re = new RegExp(searchQuery.source, searchQuery.flags);
  const text = cm.getValue();
  let n = 0, m;
  while ((m = re.exec(text)) && n < 100000) {
    n++;
    if (!m[0].length)
      re.lastIndex++;
  }
  out.textContent = n === 0 ? 'No match' : n === 1 ? '1 match' : `${n} matches`;
  $('search').title = out.textContent;
}

function findNext(reverse = false, from = null) {
  if (!searchQuery)
    return false;
  const start = from || (reverse ? cm.getCursor('from') : cm.getCursor('to'));
  let c = cm.getSearchCursor(searchQuery, start);
  if (!(reverse ? c.findPrevious() : c.findNext())) {
    c = cm.getSearchCursor(searchQuery, reverse ? CodeMirror.Pos(cm.lastLine()) : CodeMirror.Pos(cm.firstLine(), 0));
    if (!(reverse ? c.findPrevious() : c.findNext()))
      return false;
  }
  cm.setSelection(c.from(), c.to());
  cm.scrollIntoView({ from: c.from(), to: c.to() }, 60);
  return true;
}

function rememberSearch(text) {
  if (!text)
    return;
  const dl = $('search-history');
  for (const o of [...dl.options]) {
    if (o.value === text)
      o.remove();
  }
  const o = el('option'); o.value = text;
  dl.prepend(o);
  while (dl.options.length > 20) dl.lastChild.remove();
}

function focusSearch() {
  const sel = cm.getSelection();
  if (sel && !sel.includes('\n'))
    $('search').value = sel;
  $('searchbar').hidden = false;
  $('search').focus();
  $('search').select();
  refreshSearch(false);
}

// $1, $&, $$ in the replacement, in regular-expression mode
function expand(rep, m) {
  if (!opt.regex || !Array.isArray(m))
    return rep;
  return rep.replace(/\$(\d+|&|\$)/g, (_, k) => k === '$' ? '$' : k === '&' ? m[0] : (m[+k] ?? ''));
}

// Replace the selected match (if the selection is one), then find the next
// (or previous) one, as FeatherPad's replace dock does
function replaceStep(reverse) {
  if (!searchQuery || !cur || cur.readOnly || cur.viewOnly)
    return;
  if (cm.somethingSelected()) {
    const from = cm.getCursor('from'), to = cm.getCursor('to');
    const c = cm.getSearchCursor(searchQuery, from);
    const m = c.findNext();
    if (m && CodeMirror.cmpPos(c.from(), from) === 0 && CodeMirror.cmpPos(c.to(), to) === 0) {
      c.replace(expand($('rd-replace').value, m));
      cm.setCursor(reverse ? c.from() : c.to());
    }
  }
  findNext(reverse);
  countMatches();
}

function replaceAll() {
  if (!searchQuery || !cur || cur.readOnly || cur.viewOnly)
    return;
  const rep = $('rd-replace').value;
  let n = 0;
  cm.operation(() => {
    const c = cm.getSearchCursor(searchQuery, CodeMirror.Pos(cm.firstLine(), 0));
    let m;
    while ((m = c.findNext())) {
      c.replace(expand(rep, m));
      if (++n > 100000)
        break;
    }
  });
  countMatches();
  $('rd-count').textContent = n === 1 ? '1 replacement' : `${n} replacements`;
}

function openReplace() {
  $('replacedock').hidden = false;
  const sel = cm.getSelection();
  $('rd-find').value = sel && !sel.includes('\n') ? sel : ($('rd-find').value || $('search').value);
  $('rd-find').focus(); $('rd-find').select();
  refreshSearch(false);
}
function closeReplace() {
  $('replacedock').hidden = true;
  $('rd-count').textContent = '';
  refreshSearch(false);
  cm.focus();
}

function updateJumpMax() {
  $('jump-line').max = cm.lineCount();
  $('jump-max').textContent = `of ${cm.lineCount()}`;
}
function openJump() {
  $('jumpbar').hidden = false;
  updateJumpMax();
  $('jump-line').value = cm.getCursor().line + 1;
  $('jump-line').focus(); $('jump-line').select();
}
function closeJump() { $('jumpbar').hidden = true; cm.focus(); }
function doJump() {
  const n = Math.min(Math.max(parseInt($('jump-line').value, 10) || 1, 1), cm.lineCount()) - 1;
  const target = CodeMirror.Pos(n, 0);
  if ($('jump-select').checked)
    cm.setSelection(cm.getCursor('anchor'), target);
  else
    cm.setCursor(target);
  cm.scrollIntoView(null, cm.getScrollInfo().clientHeight / 3);
  closeJump();
}

$('search').addEventListener('input', () => refreshSearch(true));
$('search').addEventListener('keydown', e => {
  if (e.key === 'Enter') {
    e.preventDefault();
    rememberSearch($('search').value);
    findNext(e.shiftKey);
  } else if (e.key === 'Escape') {
    e.preventDefault();
    cm.focus();
  }
});
$('rd-find').addEventListener('input', () => refreshSearch(true));
for (const id of ['rd-find', 'rd-replace']) $(id).addEventListener('keydown', e => {
  if (e.key === 'Enter') {
    e.preventDefault();
    replaceStep(e.shiftKey);
  } else if (e.key === 'Escape') {
    e.preventDefault();
    closeReplace();
  }
});
$('jump-line').addEventListener('keydown', e => {
  if (e.key === 'Enter') {
    e.preventDefault();
    doJump();
  } else if (e.key === 'Escape') {
    e.preventDefault();
    closeJump();
  }
});
$('s-next').onclick = () => { rememberSearch($('search').value); findNext(false); };
$('s-prev').onclick = () => { rememberSearch($('search').value); findNext(true); };
$('rd-next').onclick = () => replaceStep(false);
$('rd-prev').onclick = () => replaceStep(true);
$('rd-all').onclick = replaceAll;
$('rd-close').onclick = closeReplace;
$('jump-close').onclick = closeJump;
for (const [id, k] of [['s-case', 'case'], ['s-word', 'word'], ['s-regex', 'regex']])
  $(id).onclick = () => { opt[k] = !opt[k]; $(id).classList.toggle('on', opt[k]); refreshSearch(false); };
// The bars' buttons leave the focus where it is (in the search box)
for (const b of document.querySelectorAll('.bar button'))
  b.addEventListener('mousedown', e => e.preventDefault());
for (const [id, i] of [['s-next', 'down'], ['s-prev', 'up'], ['s-case', 'case'], ['s-word', 'word'], ['s-regex', 'regex'],
  ['rd-next', 'down'], ['rd-prev', 'up'], ['rd-all', 'all'], ['rd-close', 'close'], ['jump-close', 'close']])
  $(id).innerHTML = icon(i);

// ── View options ─────────────────────────────────────────────────────────────
const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
function applyPrefs() {
  const dark = P.theme === 'dark' || (P.theme === 'auto' && darkQuery.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  const tb = document.querySelector('#toolbar [data-cmd="theme"]');
  if (tb)
    tb.title = THEME_TIP[P.theme] || THEME_TIP.auto;
  document.documentElement.style.setProperty('--font-size', P.fontSize + 'px');
  if (P.fontFamily)
    document.documentElement.style.setProperty('--font-family', `"${P.fontFamily.replace(/"/g, '')}", monospace`);
  else
    document.documentElement.style.removeProperty('--font-family');
  cm.setOption('lineNumbers', !!P.lineNumbers);
  cm.setOption('lineWrapping', !!P.wrap);
  cm.setOption('styleActiveLine', !!P.highlightLine);
  if (cur)
    cm.setOption('mode', modeOf(cur));
  renderSidePane();
  updateStatus();
  cm.refresh();
}
darkQuery.addEventListener('change', applyPrefs);

// The toolbar's theme button flips between Light and Dark, so every click
// shows a change. Automatic (follow the desktop) is in Preferences.
const THEME_TIP = {
  auto: 'Theme: Automatic (follows the desktop). Click to switch',
  light: 'Theme: Light. Click for Dark',
  dark: 'Theme: Dark. Click for Light',
};
function toggleTheme() {
  P.theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  applyPrefs();
  savePrefs(['theme']);
}
function toggle(k) { P[k] = !P[k]; applyPrefs(); savePrefs([k]); }
const zoom = d => { P.fontSize = d === 0 ? 14 : Math.min(48, Math.max(7, P.fontSize + d)); applyPrefs(); savePrefs(['fontSize']); };

async function fontDialog() {
  const body = el('div', 'form');
  const fam = el('input'); fam.value = P.fontFamily; fam.placeholder = 'Hack, DejaVu Sans Mono, …';
  const size = el('input'); size.type = 'number'; size.min = 7; size.max = 48; size.value = P.fontSize;
  body.append(el('label', '', 'Font family:'), fam, el('label', '', 'Size (px):'), size);
  const ok = await modal({ title: 'Font', body, buttons: [{ label: 'Cancel', value: false }, { label: 'OK', value: true, primary: true }],
    onOpen: () => fam.focus() });
  if (!ok)
    return;
  P.fontFamily = fam.value.trim();
  P.fontSize = Math.min(48, Math.max(7, parseInt(size.value, 10) || 14));
  applyPrefs(); savePrefs(['fontFamily', 'fontSize']);
}

async function preferences() {
  const body = el('div', 'form');
  const theme = el('select');
  for (const [v, l] of [['auto', 'Automatic (follow the desktop)'], ['light', 'Light'], ['dark', 'Dark']]) {
    const o = el('option', '', l); o.value = v; theme.append(o);
  }
  theme.value = P.theme;
  const hl = el('input'); hl.type = 'checkbox'; hl.checked = P.highlightLine;
  const ln = el('input'); ln.type = 'checkbox'; ln.checked = P.lineNumbers;
  const wr = el('input'); wr.type = 'checkbox'; wr.checked = P.wrap;
  body.append(el('label', '', 'Colours:'), theme,
    el('label', '', 'Highlight the current line:'), hl,
    el('label', '', 'Line numbers:'), ln,
    el('label', '', 'Wrap lines:'), wr);
  const ok = await modal({ title: 'Preferences', body, buttons: [{ label: 'Cancel', value: false }, { label: 'OK', value: true, primary: true }],
    onOpen: () => theme.focus() });
  if (!ok)
    return;
  Object.assign(P, { theme: theme.value, highlightLine: hl.checked, lineNumbers: ln.checked, wrap: wr.checked });
  applyPrefs(); savePrefs(['theme', 'highlightLine', 'lineNumbers', 'wrap']);
}

// ── Edit commands ────────────────────────────────────────────────────────────
const editable = () => cur && !cur.readOnly && !cur.viewOnly;
function transformSelection(fn) {
  if (!editable() || !cm.somethingSelected())
    return;
  cm.replaceSelections(cm.getSelections().map(fn), 'around');
}
const startCase = s => s.toLowerCase().replace(/(^|[^\p{L}\p{N}'’])(\p{L})/gu, (_, a, b) => a + b.toUpperCase());

function sortLines(reverse) {
  if (!editable())
    return;
  let from = cm.getCursor('from').line, to = cm.getCursor('to').line;
  if (!cm.somethingSelected()) {
    from = cm.firstLine();
    to = cm.lastLine();
  } else if (cm.getCursor('to').ch === 0 && to > from) {
    to--;
  }
  const lines = [];
  for (let i = from; i <= to; i++)
    lines.push(cm.getLine(i));
  lines.sort((a, b) => a.localeCompare(b));
  if (reverse)
    lines.reverse();
  cm.replaceRange(lines.join('\n'), CodeMirror.Pos(from, 0), CodeMirror.Pos(to, cm.getLine(to).length));
}

// Tab characters that indent text become spaces (FeatherPad: "Text Tabs to Spaces")
function tabsToSpaces() {
  if (!editable())
    return;
  const width = cm.getOption('tabSize');
  cm.operation(() => {
    for (let i = cm.firstLine(); i <= cm.lastLine(); i++) {
      const line = cm.getLine(i);
      if (!line.includes('\t'))
        continue;
      let out = '', col = 0;
      for (const ch of line) {
        if (ch === '\t') {
          const n = width - (col % width);
          out += ' '.repeat(n);
          col += n;
        } else {
          out += ch;
          col++;
        }
      }
      cm.replaceRange(out, CodeMirror.Pos(i, 0), CodeMirror.Pos(i, line.length));
    }
  });
  cur.indent = { tabs: false, unit: cm.getOption('indentUnit') };
  applyIndent(cur.indent);
}

async function clipboardCut() {
  if (!cm.somethingSelected())
    return;
  try {
    await navigator.clipboard.writeText(cm.getSelection());
    if (editable())
      cm.replaceSelection('');
  } catch {
    alertBox('Cut', 'This browser did not allow access to the clipboard here. Ctrl+X works.');
  }
}
async function clipboardCopy() {
  if (!cm.somethingSelected())
    return;
  try {
    await navigator.clipboard.writeText(cm.getSelection());
  } catch {
    alertBox('Copy', 'This browser did not allow access to the clipboard here. Ctrl+C works.');
  }
}
async function clipboardPaste() {
  if (!editable())
    return;
  try {
    cm.replaceSelection(await navigator.clipboard.readText());
  } catch {
    alertBox('Paste', 'This browser did not allow reading the clipboard here. Ctrl+V works.');
  }
}
function pasteDate() {
  if (!editable())
    return;
  const d = new Date(), z = n => String(n).padStart(2, '0');
  cm.replaceSelection(`${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}:${z(d.getMinutes())}:${z(d.getSeconds())}`);
}

function printDoc() {
  if (!cur)
    return;
  $('print-area').textContent = cm.getValue();
  window.print();
}

function documentProperties() {
  if (!cur)
    return;
  const d = cur;
  const text = cm.getValue();
  const t = el('table');
  const row = (k, v) => { const tr = el('tr'); tr.append(el('td', '', k), el('td', '', v)); t.append(tr); };
  row('File', d.path || `Untitled (Save As starts in ${d.dir})`);
  row('Encoding', $('st-enc').textContent);
  row('Line endings', d.eol === '\r\n' ? 'CRLF (Windows)' : 'LF (Unix)');
  row('Syntax', d.language);
  row('Indentation', cm.getOption('indentWithTabs') ? 'Tabs' : `${cm.getOption('indentUnit')} spaces`);
  row('Lines', String(cm.lineCount()));
  row('Characters', String(text.length));
  row('Words', $('st-words').textContent);
  if (d.mtimeMs)
    row('Last saved or loaded', new Date(d.mtimeMs).toLocaleString());
  row('State', [isDirty(d) ? 'modified' : 'unmodified', d.viewOnly ? 'view only' : d.readOnly ? 'read-only' : ''].filter(Boolean).join(', '));
  modal({ title: 'Document Properties', body: t, buttons: [{ label: 'Close', value: true, primary: true }] });
}

// ── Sessions (Ctrl+M) ────────────────────────────────────────────────────────
async function sessions() {
  const body = el('div');
  const ul = el('ul', 'sess-list');
  let sel = null;
  const render = () => {
    ul.textContent = '';
    const names = Object.keys(P.sessions).sort((a, b) => a.localeCompare(b));
    if (!names.length)
      ul.append(el('li', 'empty', 'No saved sessions yet.'));
    for (const n of names) {
      const li = el('li', n === sel ? 'sel' : '', `${n}  (${P.sessions[n].length} file${P.sessions[n].length === 1 ? '' : 's'})`);
      li.title = P.sessions[n].join('\n');
      li.onclick = () => { sel = n; render(); };
      li.ondblclick = () => { sel = n; $('modal-buttons').querySelector('.primary').click(); };
      ul.append(li);
    }
  };
  render();
  const bar = el('div', 'fd-bar');
  const saveBtn = el('button', '', 'Save the open files as…');
  const delBtn = el('button', '', 'Remove');
  bar.append(saveBtn, delBtn);
  body.append(el('p', '', 'A session is a named list of files to open together.'), ul, bar);
  saveBtn.onclick = async () => {
    const files = docs.filter(d => d.path).map(d => d.path);
    if (!files.length)
      return;
    const name = await promptBox('Save Session', 'Name for this session:', sel || 'Session');
    if (name) {
      P.sessions[name] = files;
      savePrefs(['sessions']);
    }
    sessions();
  };
  delBtn.onclick = () => {
    if (sel) {
      delete P.sessions[sel];
      sel = null;
      savePrefs(['sessions']);
      render();
    }
  };
  const v = await modal({
    title: 'Save/Restore Session', body,
    buttons: [{ label: 'Close', value: null }, { label: 'Open session', primary: true, value: () => sel }],
  });
  if (v && P.sessions[v]) {
    for (const p of P.sessions[v])
      await openPath(p);
  }
}

// ── Help ─────────────────────────────────────────────────────────────────────
function help() {
  const t = el('table');
  for (const m of MENUS) {
    for (const it of m.items) {
      const c = typeof it === 'string' && COMMANDS[it];
      if (!c || !c.key)
        continue;
      const tr = el('tr');
      tr.append(el('td', '', c.key), el('td', '', `${m.label.replace('&', '')} → ${c.label.replace('&', '')}`));
      t.append(tr);
    }
  }
  const body = el('div');
  body.append(el('p', '', 'Keyboard shortcuts (the same as FeatherPad\'s). Extra: Ctrl+/ comments lines; F3 and Shift+F3 find again; Ctrl+= and Ctrl+- change the text size.'), t);
  if (MODE === 'tab')
    body.append(el('p', '', 'In a Chrome tab, Chrome keeps Ctrl+N, Ctrl+W and Ctrl+Shift+Q for itself; use the menus for those. Each Chrome tab holds one file: New and Open open another Chrome tab. Windows opened by ./text-editor hold several files as tabs and get every shortcut.'));
  modal({ title: 'Help', body, buttons: [{ label: 'Close', value: true, primary: true }] });
}
function about() {
  const body = el('div');
  body.append(
    el('p', '', 'text-editor: a small plain-text editor in a Chrome window, driven by node.'),
    el('p', '', 'Its menus, tool bar and shortcuts follow FeatherPad (github.com/tsujan/FeatherPad). Editing uses CodeMirror 5 (codemirror.net, MIT license).'),
    el('p', '', 'MIT license. Copyright (c) 2026 Daniel P. Pflager.'));
  modal({ title: 'About text-editor', body, buttons: [{ label: 'Close', value: true, primary: true }] });
}

// ── Commands, menus, tool bar, keys ──────────────────────────────────────────
// Labels and shortcuts follow FeatherPad's fp.ui. key: shown in menus and
// matched by the keydown listener (unless inEditor: CodeMirror handles it).
const C = (label, key, run, o = {}) => ({ label, key, run, ...o });
const COMMANDS = {
  new:        C('&New', 'Ctrl+N', () => newTab()),
  open:       C('&Open', 'Ctrl+O', openFile),
  session:    C('Sa&ve/Restore Session', 'Ctrl+M', sessions),
  sidePane:   C('Side-Pane', 'Ctrl+Alt+P', () => toggle('sidePane'), { checked: () => P.sidePane }),
  detach:     C('&Detach Tab', 'Ctrl+T', detachTab, { tabs: true, enabled: canDetach }),
  lastActive: C('Last Active Tab', 'F1', () => {
    if (lastActive && docs.includes(lastActive))
      activate(lastActive);
  }, { tabs: true }),
  nextTab:    C('Ne&xt Tab', 'Alt+Right', () => activate(docs[(docs.indexOf(cur) + 1) % docs.length]), { tabs: true }),
  prevTab:    C('Previous Ta&b', 'Alt+Left', () => activate(docs[(docs.indexOf(cur) - 1 + docs.length) % docs.length]), { tabs: true }),
  lastTab:    C('&Last Tab', 'Alt+Up', () => activate(docs[docs.length - 1]), { tabs: true }),
  firstTab:   C('&First Tab', 'Alt+Down', () => activate(docs[0]), { tabs: true }),
  reload:     C('Reload', 'Ctrl+Shift+R', () => reload()),
  save:       C('&Save', 'Ctrl+S', () => save()),
  saveAs:     C('Save &As', 'Ctrl+Shift+S', () => saveAs()),
  saveAll:    C('Save All Files', '', saveAll),
  print:      C('&Print', 'Ctrl+P', printDoc),
  docProps:   C('Documen&t Properties', 'Ctrl+Shift+D', documentProperties),
  close:      C('&Close', 'Ctrl+Shift+Q', () => cur && closeDoc(cur)),
  quit:       C('&Quit', 'Ctrl+Q', quit),

  edit:       C('&Edit', 'Ctrl+Shift+E', () => {
    if (!cur || !cur.viewOnly)
      return;
    cur.viewOnly = false; activate(cur);
  }, { enabled: () => cur && cur.viewOnly }),
  undo:       C('&Undo', 'Ctrl+Z', () => cm.undo(), { inEditor: true }),
  redo:       C('&Redo', 'Ctrl+Shift+Z', () => cm.redo(), { inEditor: true }),
  cut:        C('&Cut', 'Ctrl+X', clipboardCut, { inEditor: true }),
  copy:       C('C&opy', 'Ctrl+C', clipboardCopy, { inEditor: true }),
  paste:      C('&Paste', 'Ctrl+V', clipboardPaste, { inEditor: true }),
  del:        C('&Delete', '', () => editable() && cm.replaceSelection('')),
  selectAll:  C('&Select All', 'Ctrl+A', () => cm.execCommand('selectAll'), { inEditor: true }),
  softTab:    C('Text Tabs to Spaces', '', tabsToSpaces),
  upper:      C('To Upper Case', 'Ctrl+Shift+U', () => transformSelection(s => s.toUpperCase())),
  lower:      C('To Lower Case', 'Ctrl+Shift+L', () => transformSelection(s => s.toLowerCase())),
  startCase:  C('To Start Case', '', () => transformSelection(startCase)),
  sort:       C('Sort Lines', '', () => sortLines(false)),
  rsort:      C('Sort Lines Reversely', '', () => sortLines(true)),
  date:       C('Paste Date and Time', 'Ctrl+Shift+V', pasteDate),

  lineNumbers:C('&Line Numbers', 'Ctrl+L', () => toggle('lineNumbers'), { checked: () => P.lineNumbers }),
  wrap:       C('&Wrap Lines', 'Ctrl+W', () => toggle('wrap'), { checked: () => P.wrap }),
  indent:     C('&Auto-Indentation', 'Ctrl+I', () => toggle('autoIndent'), { checked: () => P.autoIndent }),
  syntax:     C('&Syntax Highlighting', 'Ctrl+Shift+H', () => toggle('syntax'), { checked: () => P.syntax }),
  font:       C('&Font', '', fontDialog),
  prefs:      C('&Preferences', 'Ctrl+Shift+P', preferences),
  theme:      C('&Dark Theme', '', toggleTheme, { checked: () => document.documentElement.dataset.theme === 'dark' }),

  find:       C('&Find', 'Ctrl+F', focusSearch),
  replace:    C('&Replace', 'Ctrl+R', openReplace),
  jump:       C('&Jump to', 'Ctrl+J', openJump),

  help:       C('&Help', 'Ctrl+H', help),
  about:      C('&About', '', about),

  // Not in FeatherPad's menus
  findNext:   C('Find Next', 'F3', () => {
    if (!searchQuery)
      focusSearch();
    else
      findNext(false);
  }),
  findPrev:   C('Find Previous', 'Shift+F3', () => findNext(true)),
  zoomIn:     C('Larger Text', 'Ctrl+=', () => zoom(1)),
  zoomIn2:    C('Larger Text', 'Ctrl++', () => zoom(1)),
  zoomOut:    C('Smaller Text', 'Ctrl+-', () => zoom(-1)),
  zoomReset:  C('Normal Text Size', 'Ctrl+0', () => zoom(0)),
};

// Tab mode has no tabs: drop the commands that show, switch or move them
if (!TABS) {
  for (const [id, c] of Object.entries(COMMANDS)) {
    if (c.tabs)
      delete COMMANDS[id];
  }
}

// Menus: command ids, '-' for a separator, { sub, items } for a submenu
const MENUS = [
  { label: '&File', items: ['new', 'open', { sub: 'Recently &Modified', items: () => recentItems() }, 'session', 'sidePane', '-',
    'detach', 'lastActive', 'nextTab', 'prevTab', 'lastTab', 'firstTab', '-', 'reload', '-', 'save', 'saveAs', 'saveAll', '-',
    'print', '-', 'docProps', '-', 'close', 'quit'] },
  { label: '&Edit', items: ['edit', '-', 'undo', 'redo', '-', 'cut', 'copy', 'paste', 'del', '-', 'selectAll', '-', 'softTab', '-',
    'upper', 'lower', 'startCase', '-', 'sort', 'rsort', '-', 'date'] },
  { label: '&Options', items: ['lineNumbers', 'wrap', 'indent', 'syntax', '-',
    { sub: '&Encoding', items: () => encodingItems() }, { sub: 'S&yntax', items: () => languageItems() }, '-', 'font', 'theme', 'prefs'] },
  { label: '&Search', items: ['find', 'replace', 'jump'] },
  { label: '&Help', items: ['help', 'about'] },
];

function recentItems() {
  const items = P.recent.map(p => ({ label: p, run: () => openPath(p) }));
  if (!items.length)
    items.push({ label: '(none)', disabled: true });
  items.push('-', { label: '&Clear', run: () => { P.recent = []; savePrefs(['recent']); } });
  return items;
}
function encodingItems() {
  // This editor reads and writes UTF-8 only; other files open read-only
  return [
    { label: '&UTF-8', checked: () => !cur || cur.utf8, run: () => {} },
    { label: 'UTF-&16', disabled: true }, { label: '&ISO-8859-1 (read-only)', checked: () => cur && !cur.utf8, disabled: true },
  ];
}
function languageItems() {
  return LANGUAGES.map(([l]) => ({ label: l, checked: () => cur && cur.language === l, run: () => cur && setLanguage(cur, l) }));
}

// ── Menu bar ──
const mnemonic = s => s.replace(/&(.)/, '<u>$1</u>');
const plain = s => s.replace('&', '');
let openMenu = null;   // { index, items, active, sub }

function buildMenubar() {
  const bar = $('menubar');
  MENUS.forEach((m, i) => {
    const b = el('button', 'mb mn');
    b.innerHTML = mnemonic(m.label);
    b.addEventListener('mousedown', e => { e.preventDefault(); openMenu && openMenu.index === i ? closeMenus() : showMenu(i); });
    b.addEventListener('mouseenter', () => {
      if (openMenu && openMenu.index !== i)
        showMenu(i);
    });
    bar.append(b);
  });
}

function resolveItems(items) {
  // Skip commands this mode doesn't have, then separators left doubled or
  // at either end
  const list = (typeof items === 'function' ? items() : items)
    .filter(it => typeof it !== 'string' || it === '-' || COMMANDS[it])
    .filter((it, i, a) => it !== '-' || (i > 0 && i < a.length - 1 && a[i + 1] !== '-'));
  return list.map(it => {
    if (it === '-')
      return '-';
    if (typeof it === 'string') {
      const c = COMMANDS[it];
      return { label: c.label, key: c.key, run: c.run, checked: c.checked, disabled: c.enabled ? !c.enabled() : false };
    }
    if (it.sub)
      return { label: it.sub, sub: it.items };
    return { ...it, disabled: !!it.disabled };
  });
}

function renderMenu(box, items, x, y) {
  box.textContent = '';
  box.hidden = false;
  items.forEach((it, i) => {
    if (it === '-') {
      box.append(el('div', 'sep'));
      return;
    }
    const row = el('div', 'mi mn' + (it.disabled ? ' disabled' : ''));
    row.dataset.i = i;
    const ck = el('span', 'ck', it.checked ? (it.checked() ? '✓' : '') : '');
    const lb = el('span', 'lb'); lb.innerHTML = mnemonic(it.label.replace(/</g, '&lt;'));
    row.append(ck, lb);
    if (it.sub)
      row.append(el('span', 'sub', '▸'));
    else if (it.key)
      row.append(el('span', 'ky', it.key));
    row.addEventListener('mouseenter', () => setActive(box, i));
    row.addEventListener('mousedown', e => e.preventDefault());
    row.addEventListener('click', () => chooseItem(box, i));
    box.append(row);
  });
  box.style.left = '0px'; box.style.top = '0px';
  const r = box.getBoundingClientRect();
  box.style.left = Math.max(0, Math.min(x, innerWidth - r.width - 2)) + 'px';
  box.style.top = Math.max(0, Math.min(y, innerHeight - r.height - 2)) + 'px';
  box._items = items;
  box._active = -1;
}

function showMenu(i) {
  closeMenus();
  const b = $('menubar').children[i];
  b.classList.add('open');
  const r = b.getBoundingClientRect();
  openMenu = { index: i, sub: null };
  renderMenu($('menu-popup'), resolveItems(MENUS[i].items), r.left, r.bottom);
}

function setActive(box, i) {
  box._active = i;
  [...box.children].forEach(c => c.classList.toggle('active', +c.dataset.i === i));
  const it = box._items[i];
  // Submenus open on hover
  if (box === $('menu-popup')) {
    if (openMenu && openMenu.sub && openMenu.subOf !== i) {
      openMenu.sub.remove();
      openMenu.sub = null;
    }
    if (it && it.sub && (!openMenu.sub)) {
      const row = box.querySelector(`[data-i="${i}"]`).getBoundingClientRect();
      const sub = el('div', 'menu'); sub.setAttribute('role', 'menu');
      document.body.append(sub);
      openMenu.sub = sub; openMenu.subOf = i;
      renderMenu(sub, resolveItems(it.sub), row.right - 2, row.top - 5);
    }
  }
}

function chooseItem(box, i) {
  const it = box._items[i];
  if (!it || it === '-' || it.disabled)
    return;
  if (it.sub) {
    setActive(box, i);
    if (openMenu.sub)
      setActive(openMenu.sub, firstEnabled(openMenu.sub, 0, 1));
    return;
  }
  closeMenus();
  cm.focus();
  Promise.resolve().then(() => it.run && it.run());
}

function firstEnabled(box, from, dir) {
  const n = box._items.length;
  for (let k = 0, i = from; k < n; k++, i = (i + dir + n) % n) {
    const it = box._items[i];
    if (it !== '-' && !it.disabled)
      return i;
  }
  return -1;
}

function closeMenus() {
  if (!openMenu)
    return;
  if (openMenu.sub)
    openMenu.sub.remove();
  $('menu-popup').hidden = true;
  for (const b of $('menubar').children)
    b.classList.remove('open');
  openMenu = null;
}
document.addEventListener('mousedown', e => {
  if (openMenu && !e.target.closest('.menu') && !e.target.closest('#menubar'))
    closeMenus();
});
window.addEventListener('blur', closeMenus);
window.addEventListener('resize', closeMenus);

// Keys while a menu is open
function menuKey(e) {
  const main = $('menu-popup');
  const box = openMenu.sub && openMenu.sub._active >= 0 ? openMenu.sub : main;
  const k = e.key;
  if (k === 'Escape') {
    if (box !== main) {
      openMenu.sub.remove();
      openMenu.sub = null;
    } else {
      closeMenus();
      cm.focus();
    }
  } else if (k === 'ArrowDown') {
    setActive(box, firstEnabled(box, box._active + 1, 1));
  } else if (k === 'ArrowUp') {
    setActive(box, firstEnabled(box, box._active < 0 ? box._items.length - 1 : box._active - 1, -1));
  } else if (k === 'ArrowRight') {
    const it = main._items[main._active];
    if (box === main && it && it.sub)
      chooseItem(main, main._active);
    else
      showMenu((openMenu.index + 1) % MENUS.length), setActive($('menu-popup'), firstEnabled($('menu-popup'), 0, 1));
  } else if (k === 'ArrowLeft') {
    if (box !== main) {
      openMenu.sub.remove();
      openMenu.sub = null;
    } else {
      showMenu((openMenu.index - 1 + MENUS.length) % MENUS.length), setActive($('menu-popup'), firstEnabled($('menu-popup'), 0, 1));
    }
  } else if (k === 'Enter' || k === ' ') {
    if (box._active >= 0)
      chooseItem(box, box._active);
  } else if (k.length === 1 && !e.ctrlKey) {
    // Mnemonic letter
    const i = box._items.findIndex(it => it !== '-' && !it.disabled && /&(.)/.exec(it.label)?.[1].toLowerCase() === k.toLowerCase());
    if (i >= 0)
      chooseItem(box, i);
  } else {
    return false;
  }
  return true;
}

// ── Tool bar (FeatherPad's mainToolBar) ──
const TOOLBAR = [['new', 'new'], ['open', 'open'], ['save', 'save'], '-', ['undo', 'undo'], ['redo', 'redo'], ['reload', 'reload'], '-',
  ['find', 'find'], ['replace', 'replace'], ['jump', 'jump'], '-', ['sidePane', 'sidepane'], ['session', 'session'], '-', ['edit', 'edit'], ['theme', 'theme']];
function buildToolbar() {
  const bar = $('toolbar');
  for (const t of TOOLBAR) {
    if (t === '-') {
      bar.append(el('span', 'sep'));
      continue;
    }
    const [cmd, ic] = t;
    const c = COMMANDS[cmd];
    if (!c)
      continue;   // not in this mode
    const b = el('button');
    b.dataset.cmd = cmd;
    b.innerHTML = icon(ic);
    b.title = plain(c.label) + (c.key ? ` (${c.key})` : '');
    b.addEventListener('mousedown', e => e.preventDefault());   // keep the editor's focus and selection
    b.addEventListener('click', () => c.run());
    bar.append(b);
  }
  // Like FeatherPad, Edit only shows for a document opened to view
  bar.querySelector('[data-cmd="edit"]').hidden = true;
}

$('st-syntax').addEventListener('click', () => {
  const r = $('st-syntax').getBoundingClientRect();
  closeMenus();
  openMenu = { index: -1, sub: null };
  renderMenu($('menu-popup'), resolveItems(() => languageItems()), r.left, r.top);
  const box = $('menu-popup');
  box.style.top = (r.top - box.getBoundingClientRect().height) + 'px';
});
$('st-syntax').addEventListener('mousedown', e => e.preventDefault());

// ── Keys ──
// "Ctrl+Shift+S" etc. for a keydown event
function keyName(e) {
  let k = e.key;
  if (k === ' ')
    k = 'Space';
  else if (k.length === 1)
    k = k.toUpperCase();
  else if (k.startsWith('Arrow'))
    k = k.slice(5);
  if (['Control', 'Shift', 'Alt', 'Meta'].includes(k))
    return null;
  // Shift turns = into + and - into _ on many layouts; keep the key's own name
  if (e.code === 'Equal' && e.ctrlKey)
    k = e.shiftKey ? '+' : '=';
  if (e.code === 'Minus' && e.ctrlKey)
    k = '-';
  const mods = [];
  if (e.ctrlKey || e.metaKey)
    mods.push('Ctrl');
  if (e.altKey)
    mods.push('Alt');
  if (e.shiftKey && !(k === '+' && e.code === 'Equal'))
    mods.push('Shift');
  return [...mods, k].join('+');
}
const KEYMAP = new Map();
for (const [id, c] of Object.entries(COMMANDS)) {
  if (c.key)
    KEYMAP.set(c.key, id);
}

window.addEventListener('keydown', e => {
  document.body.classList.toggle('alt-held', e.key === 'Alt');
  if (modalOpen)
    return;
  if (openMenu) {
    if (menuKey(e)) {
      e.preventDefault();
      e.stopPropagation();
    }
    return;
  }
  // Alt+letter opens a menu (Alt alone, released, is not used)
  if (e.altKey && !e.ctrlKey && !e.shiftKey && e.key.length === 1) {
    const i = MENUS.findIndex(m => /&(.)/.exec(m.label)[1].toLowerCase() === e.key.toLowerCase());
    if (i >= 0) {
      e.preventDefault();
      e.stopPropagation();
      showMenu(i);
      setActive($('menu-popup'), firstEnabled($('menu-popup'), 0, 1));
      return;
    }
  }
  if (e.key === 'Escape' && !$('replacedock').hidden) {
    e.preventDefault();
    closeReplace();
    return;
  }
  if (e.key === 'Escape' && !$('jumpbar').hidden) {
    e.preventDefault();
    closeJump();
    return;
  }
  const name = keyName(e);
  const id = name && KEYMAP.get(name);
  if (!id)
    return;
  const c = COMMANDS[id];
  if (c.inEditor)
    return;   // CodeMirror and text boxes do these themselves
  e.preventDefault();
  e.stopPropagation();
  if (!c.enabled || c.enabled())
    c.run();
}, true);
window.addEventListener('keyup', e => {
  if (e.key === 'Alt')
    document.body.classList.remove('alt-held');
});

// Unsaved changes when the window or tab closes: Chrome asks
window.addEventListener('beforeunload', e => {
  if (MODE === 'window')
    chromeApp.post('settingsSet', { window: { w: window.outerWidth, h: window.outerHeight, x: window.screenX, y: window.screenY } });
  if (docs.some(isDirty)) {
    e.preventDefault();
    e.returnValue = '';
  }
});

// node asks this window to open a file (another run of the launcher, or a link)
chromeApp.on('open', async t => {
  if (t.file)
    await openPath(t.file, { view: !!t.view });
  else
    newTab(t.dir);
});

// ── Start ────────────────────────────────────────────────────────────────────
let HOME = '/';
buildMenubar();
buildToolbar();
(async () => {
  try {
    const s = await chromeApp.call('settingsGet');
    for (const k of PREF_KEYS) {
      if (s[k] !== undefined)
        P[k] = s[k];
    }
  } catch {}
  try {
    HOME = (await chromeApp.call('list', { dir: '/' })).home;
  } catch {}
  applyPrefs();
  // The bar between the side pane and the editor (splitter.js)
  makeSplitter($('side-split'), {
    kind: 'v',
    variable: '--side-w',
    measure: e => e.clientX - $('main').getBoundingClientRect().left,
    limits: () => ({ min: 120, max: Math.max(120, $('main').clientWidth - 200) }),
    size: P.sideWidth,
    moved: () => cm.refresh(),
    changed: w => {
      P.sideWidth = w;
      savePrefs(['sideWidth']);
    },
  });
  const q = new URLSearchParams(location.search);
  if (q.get('file')) {
    const d = await openPath(q.get('file'), { view: VIEW_START });
    if (!d)
      newTab(dirname(q.get('file')));
  } else {
    newTab(q.get('dir') || HOME);
  }
  if (MODE === 'window')
    chromeApp.post('focused');
})();
