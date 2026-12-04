# JavaScript style

These rules cover `if` / `else if` / `else` and `try` / `catch` / `finally`. Indent by 2 spaces. Other statements
(loops, functions, `switch`) are not covered here.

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
