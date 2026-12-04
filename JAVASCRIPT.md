# JavaScript style

Follow the JavaScript formatting style used on [developer.chrome.com/docs](https://developer.chrome.com/docs).

Its code samples don't name a style guide and aren't fully consistent with one another, so this file pins down what
they leave open. Where a rule below differs from those samples, the rule below wins.

## Taken from developer.chrome.com

These are what the samples consistently do, for example on
[Native messaging](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging) and
[Message passing](https://developer.chrome.com/docs/extensions/develop/concepts/messaging):

- **Indent:** 2 spaces.
- **Semicolons:** end every statement with a semicolon.
- **Multi-line object literals:** one property per line.
- **Template literals** (`` `Tab ${tab.id}` ``) for strings built from values.
- **`async`/`await`** with `try`/`catch` rather than chains of callbacks, where the API allows.

## Chosen here, where the samples mix styles

- **Quotes:** single quotes, except where the string contains a single quote, or is HTML or JSON text.
- **Declarations:** `const` by default, `let` for a variable that is reassigned, never `var`.
- **Callbacks:** arrow functions. Use `function` declarations for named helpers.
- **Object literal braces:** a space inside them, as in `{ active: true }`.
- **Trailing commas** in multi-line object and array literals are allowed. The samples have none, but they make diffs
  smaller.

## Different from the samples

The samples write `} else {` and `} catch (e) {` on one line. Here, `else`, `else if`, `catch` and `finally` start
their own line, as the sections below describe. The samples also mix braced and unbraced one-statement bodies. Here
the rule is fixed: a body that fits on one line goes on the next line, without braces.

The rules below cover `if` / `else if` / `else`, `for` (including `for…of` and `for…in`) and `try` / `catch` /
`finally`.

## if / else if / else

1. **Each keyword starts its own line.** `if (…)`, `else if (…)` and `else` each begin a line, aligned with one
   another. `else` never follows `}` on the same line, and an `if` never follows other code on its line.

2. **A body that fits on one line goes on the next line, indented, without braces.**

   ```js
   if (q.get('link'))
     t = targetOfLink(q.get('link'), defaultBase);
   else if (q.get('file'))
     t = targetOf(path.resolve(q.get('file')));
   else
     t = { dir: q.get('dir') || os.homedir() };
   ```

3. **A body of more than one line has braces.** `{` goes at the end of the `if` / `else if` / `else` line. Each
   statement goes on its own line, indented. `}` sits alone on its own line, aligned with the keyword.

   ```js
   if (a === '-h' || a === '--help') {
     printHelp();
     process.exit(0);
   }
   else if (a.startsWith('-'))
     die(`Unknown option: ${a} (see --help)`);
   ```

4. **One statement that spans several lines because it embeds a multi-line `{…}`** starts on the `if` / `else if` /
   `else` line, with no braces of its own. The embedded block's contents are indented, and its closing `}` lines up
   with the keyword.

   ```js
   if (q.get('link'))
     t = targetOfLink(q.get('link'), defaultBase);
   else t = {
     dir: q.get('dir') || os.homedir(),
     view: q.has('view'),
   };
   ```

5. **Apart from rule 4, a body never shares a line with its condition**, even a short one such as `if (!d) return;`.

## for

`for`, `for…of` and `for…in` follow the same rules as `if`: the `for (…)` starts its own line; a body that fits on
one line goes on the next line, indented, without braces; a longer body has `{` on the `for` line and `}` alone,
aligned with the `for`.

```js
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP'])
  process.on(sig, stop);
```

A body that is itself an `if` or a loop spans several lines once formatted, so it takes braces. The same goes for an
`if` whose body is a loop:

```js
for (const [id, c] of Object.entries(COMMANDS)) {
  if (c.key)
    KEYMAP.set(c.key, id);
}
```

## try / catch / finally

JavaScript requires braces on all three, so the brace rules always apply.

1. **Each keyword starts its own line.** `try`, `catch (…)` and `finally` each begin a line, aligned with one another.
   `catch` and `finally` never follow `}` on the same line.
2. **`{` goes at the end of the keyword's line.** Each statement goes on its own line, indented, and `}` sits alone on
   its own line, aligned with the keyword.
3. **An empty block may stay `{}`**, as in `catch {}`.

```js
try {
  p = decodeURIComponent(rest);
}
catch {
  throw new Error(`Badly encoded link: ${link}`);
}
```

## Where the rules apply

- **What's covered:** all JavaScript in the repository: `launch`, the `.js` files, `extension/` and `test/`. That
  includes the files copied from other repositories (`chrome-app.js`, `cdp.js`, `native-messaging.js`).
- **What's not:** third-party code under `vendor/`, which keeps its own style.
