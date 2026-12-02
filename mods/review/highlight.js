// Lightweight syntax highlighting for diff rows: comments, strings, numbers, keywords and config keys
// per language family. Simple scanning on purpose: QuickJS chokes on full TextMate grammars.

const words = (s) => new Set(s.split(" "));
const CONSTANTS = words("true false null undefined nil None True False");
const JS = words("as async await break case catch class const continue debugger default delete do else enum export extends finally for from function get if implements import in instanceof interface let new of private protected public readonly return set static super switch this throw try type typeof var void while with yield");
const JAVA = words("abstract as assert boolean break byte case catch char class const continue def default do double else enum extends final finally float for if implements import in instanceof int interface long native new package private protected public return short static super switch synchronized this throw throws trait transient try var void volatile while");
const RUST = words("as async await break const continue crate dyn else enum extern fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait type unsafe use where while");
const SHELL = words("if then else elif fi for while until do done case esac in function return local export readonly declare unset source alias");
const PYTHON = words("and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield");
const LUA = words("and break do else elseif end for function goto if in local not or repeat return then until while");
const NONE = new Set();

const C_LIKE = { line: "//", block: ["/*", "*/"], quotes: ['"', "'"] };
const HASH = { line: "#", hashBoundary: true, quotes: ['"', "'"] };
const SPECS = {
  js: { ...C_LIKE, multi: ["`"], keywords: JS },
  java: { ...C_LIKE, multi: ['"""', "'''"], keywords: JAVA },
  rust: { ...C_LIKE, quotes: ['"'], keywords: RUST },
  css: { block: ["/*", "*/"], quotes: ['"', "'"], keywords: NONE },
  json: { ...C_LIKE, quotes: ['"'], keywords: NONE, jsonKeys: true },
  kdl: { ...C_LIKE, quotes: ['"'], keywords: NONE },
  shell: { ...HASH, keywords: SHELL },
  python: { ...HASH, multi: ['"""', "'''"], keywords: PYTHON },
  conf: { ...HASH, multi: ['"""', "'''"], keywords: NONE, keys: true, ident: /[A-Za-z_][\w.-]*/y },
  lua: { line: "--", block: ["--[[", "]]"], long: ["[[", "]]"], quotes: ['"', "'"], keywords: LUA },
  markdown: {},
};
const EXTENSIONS = {
  js: "js", mjs: "js", cjs: "js", jsx: "js", ts: "js", mts: "js", cts: "js", tsx: "js", qml: "js",
  java: "java", groovy: "java", gradle: "java", gsp: "java", kt: "java", kts: "java",
  rs: "rust",
  css: "css", scss: "css", json: "json", jsonc: "json", json5: "json", kdl: "kdl",
  sh: "shell", bash: "shell", zsh: "shell", fish: "shell", py: "python",
  toml: "conf", yaml: "conf", yml: "conf", ini: "conf", conf: "conf", cfg: "conf", env: "conf", service: "conf", desktop: "conf",
  lua: "lua", md: "markdown", markdown: "markdown",
};
const NAMES = { ".zshrc": "shell", ".zshenv": "shell", ".zprofile": "shell", ".bashrc": "shell", ".profile": "shell", "pkgbuild": "shell", "dockerfile": "shell", ".gitconfig": "conf", "config": "conf" };

const IDENT = /[A-Za-z_$][\w$]*/y;
const NUMBER = /0x[0-9a-fA-F_]+|\d[\d_]*(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
const WORD = /[\w$]/;

/** The language family for a path, or null when it has none. */
export function langOf(path) {
  const name = path.split(/[\\/]/).pop().toLowerCase();
  if (NAMES[name]) return NAMES[name];
  const dot = name.lastIndexOf(".");
  return dot > 0 ? EXTENSIONS[name.slice(dot + 1)] ?? null : null;
}

// Index just past `end` from `i`, honoring backslash escapes; -1 when the line ends first.
function findEnd(line, i, end, escape) {
  for (let j = i; j < line.length; j++) {
    if (escape && line[j] === "\\") j++;
    else if (line.startsWith(end, j)) return j + end.length;
  }
  return -1;
}

function markdown(line, state) {
  const out = [];
  const fence = /^ {0,3}(```|~~~)/.test(line);
  if (state || fence) return { tokens: [{ kind: "string", text: line }], state: fence ? (state ? null : { kind: "fence" }) : state };
  if (/^#{1,6}\s/.test(line)) return { tokens: [{ kind: "heading", text: line }], state: null };
  line.split(/(`[^`]*`)/).forEach((part, n) => part && out.push({ kind: n % 2 ? "string" : "plain", text: part }));
  return { tokens: out, state: null };
}

/**
 * Splits one line into [{kind, text}] (kind: plain, comment, string, number, keyword, key, heading).
 * `state` carries an open block comment or multi-line string from the previous line; pass the returned one on.
 */
export function tokenizeLine(line, lang, state = null) {
  if (lang === "markdown") return markdown(line, state);
  const spec = SPECS[lang], out = [];
  const push = (kind, text) => {
    if (!text) return;
    const last = out[out.length - 1];
    if (last?.kind === kind) last.text += text;
    else out.push({ kind, text });
  };
  let i = 0;
  while (i < line.length) {
    if (state) {
      const j = findEnd(line, i, state.end, state.escape);
      push(state.kind, line.slice(i, j < 0 ? line.length : j));
      if (j < 0) break;
      i = j; state = null;
      continue;
    }
    const opener = [[spec.block, "comment", false], [spec.long, "string", false]].find(([pair]) => pair && line.startsWith(pair[0], i));
    if (opener) {
      const [[open, end], kind, escape] = opener;
      push(kind, open); i += open.length; state = { kind, end, escape };
      continue;
    }
    if (spec.line && line.startsWith(spec.line, i) && (!spec.hashBoundary || i === 0 || /\s/.test(line[i - 1]))) {
      push("comment", line.slice(i));
      break;
    }
    const multi = spec.multi?.find((q) => line.startsWith(q, i));
    if (multi) {
      push("string", multi); i += multi.length; state = { kind: "string", end: multi, escape: true };
      continue;
    }
    const quote = spec.quotes?.find((q) => line[i] === q);
    if (quote) {
      const j = findEnd(line, i + 1, quote, true), end = j < 0 ? line.length : j;
      push(spec.jsonKeys && /^\s*:/.test(line.slice(end)) ? "key" : "string", line.slice(i, end));
      i = end;
      continue;
    }
    if (/\d/.test(line[i]) && (i === 0 || !WORD.test(line[i - 1]))) {
      NUMBER.lastIndex = i;
      const m = NUMBER.exec(line);
      if (m && !WORD.test(line[i + m[0].length] ?? "")) { push("number", m[0]); i += m[0].length; continue; }
    }
    const ident = spec.ident ?? IDENT;
    ident.lastIndex = i;
    const m = /[A-Za-z_$]/.test(line[i]) && (i === 0 || !WORD.test(line[i - 1])) ? ident.exec(line) : null;
    if (m) {
      const word = m[0];
      const key = spec.keys && !line.slice(0, i).trim() && /^\s*[:=]/.test(line.slice(i + word.length));
      push(key ? "key" : spec.keywords.has(word) ? "keyword" : CONSTANTS.has(word) ? "number" : "plain", word);
      i += word.length;
      continue;
    }
    push("plain", line[i]);
    i++;
  }
  return { tokens: out, state };
}

/** Adds `tokens` to each code row of a diff, each side carrying its own state; hunks start fresh. */
export function highlightRows(rows, path) {
  for (const _ of highlightSteps(rows, path, Infinity));
}

/** highlightRows a slice at a time: pauses (yields) after every `size` rows, so a caller can let other work run. */
export function* highlightSteps(rows, path, size) {
  const lang = langOf(path);
  if (!lang) return;
  let old = null, next = null, n = 0;
  for (const r of rows) {
    if (r.kind === "@") old = next = null;
    else if (r.kind === "-") ({ tokens: r.tokens, state: old } = tokenizeLine(r.text, lang, old));
    else if (r.kind === "+") ({ tokens: r.tokens, state: next } = tokenizeLine(r.text, lang, next));
    else if (r.kind === " ") {
      old = tokenizeLine(r.text, lang, old).state;
      ({ tokens: r.tokens, state: next } = tokenizeLine(r.text, lang, next));
    }
    if (++n % size === 0 && n < rows.length) yield;
  }
}

/** `tokens` hard-wrapped into lines of at most `cols` characters, splitting tokens where they cross. */
export function wrapTokens(tokens, cols) {
  const lines = [[]];
  let used = 0;
  for (const tk of tokens) {
    let text = tk.text;
    while (text) {
      if (used === cols) { lines.push([]); used = 0; }
      const part = text.slice(0, cols - used);
      lines[lines.length - 1].push({ ...tk, text: part });
      used += part.length; text = text.slice(part.length);
    }
  }
  return lines;
}
