// YAML frontmatter at the top of a doc. No herdr imports, so Node can test it.
// Marked has no frontmatter support: it reads the block as text under a setext heading.

const OPEN = /^\uFEFF?---[ \t]*\r?\n/;
const CLOSE = /^(?:---|\.\.\.)[ \t]*$/m;

function unquote(v) {
  const m = v.match(/^(['"])(.*)\1$/s);
  return m ? m[2] : v;
}

// Splits text into {fields, body}. fields is null when the doc has no frontmatter.
// Each field is {key, value}. A simple reader, not a YAML parser: top-level keys only.
// Indented lines and list items join their key's value. Block scalar marks (| >) are dropped.
export function splitFrontmatter(text) {
  const open = text.match(OPEN);
  if (!open) return { fields: null, body: text };
  const rest = text.slice(open[0].length);
  const close = rest.match(CLOSE);
  if (!close) return { fields: null, body: text };
  const yaml = rest.slice(0, close.index);
  const body = rest.slice(close.index + close[0].length).replace(/^\r?\n/, "");
  const fields = [];
  for (const line of yaml.split(/\r?\n/)) {
    if (!line.trim() || /^\s*#/.test(line)) continue;
    const kv = line.match(/^([^\s:#][^:]*):(?:\s+(.*)|\s*)$/);
    if (kv) {
      const value = (kv[2] ?? "").trim();
      fields.push({ key: kv[1].trim(), value: /^[|>][-+]?$/.test(value) ? "" : unquote(value) });
    } else if (fields.length) {
      const f = fields[fields.length - 1], part = line.trim();
      f.value = f.value ? `${f.value}${part.startsWith("- ") ? ", " + part.slice(2) : " " + part}` : part.replace(/^- /, "");
    } else {
      fields.push({ key: "", value: line.trim() });
    }
  }
  return { fields, body };
}
