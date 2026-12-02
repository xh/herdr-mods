import { describe, expect, test } from "./testing.js";
import { highlightRows, highlightSteps, langOf, tokenizeLine, wrapTokens } from "./highlight.js";

const kinds = (tokens) => tokens.map((t) => [t.kind, t.text]);

describe("langOf", () => {
  test("maps extensions and dotfile names", () => {
    expect(langOf("a/b/main.ts")).toBe("js");
    expect(langOf("Build.groovy")).toBe("java");
    expect(langOf("zsh/.zshrc")).toBe("shell");
    expect(langOf("config.toml")).toBe("conf");
    expect(langOf("README.md")).toBe("markdown");
    expect(langOf("LICENSE")).toBeNull();
  });
});

describe("tokenizeLine", () => {
  test("keywords, strings, numbers and comments in C-like code", () => {
    const { tokens } = tokenizeLine('const a = "x // y" + 42; // done', "js");
    expect(kinds(tokens)).toEqual([
      ["keyword", "const"], ["plain", " a = "], ["string", '"x // y"'], ["plain", " + "], ["number", "42"], ["plain", "; "], ["comment", "// done"],
    ]);
  });

  test("escaped quotes stay inside the string", () => {
    expect(kinds(tokenizeLine(String.raw`s = 'it\'s' + b`, "js").tokens)).toEqual([["plain", "s = "], ["string", String.raw`'it\'s'`], ["plain", " + b"]]);
  });

  test("identifiers containing keywords or digits are plain", () => {
    expect(kinds(tokenizeLine("constant x1 = iffy", "js").tokens)).toEqual([["plain", "constant x1 = iffy"]]);
  });

  test("true, false and null are constants", () => {
    expect(kinds(tokenizeLine("x = null ?? true", "js").tokens)).toEqual([["plain", "x = "], ["number", "null"], ["plain", " ?? "], ["number", "true"]]);
  });

  test("a block comment carries over to the next line", () => {
    const first = tokenizeLine("a /* open", "js");
    expect(kinds(first.tokens)).toEqual([["plain", "a "], ["comment", "/* open"]]);
    const second = tokenizeLine("still */ b", "js", first.state);
    expect(kinds(second.tokens)).toEqual([["comment", "still */"], ["plain", " b"]]);
    expect(second.state).toBeNull();
  });

  test("a template string carries over, a quoted one ends at the line", () => {
    const tpl = tokenizeLine("x = `a", "js");
    expect(tpl.state).not.toBeNull();
    expect(kinds(tokenizeLine("b` + 1", "js", tpl.state).tokens)).toEqual([["string", "b`"], ["plain", " + "], ["number", "1"]]);
    expect(tokenizeLine('x = "open', "js").state).toBeNull();
  });

  test("hash comments only start at a word boundary in shell", () => {
    expect(kinds(tokenizeLine('echo "$#" ${#arr} # note', "shell").tokens)).toEqual([
      ["plain", "echo "], ["string", '"$#"'], ["plain", " ${#arr} "], ["comment", "# note"],
    ]);
  });

  test("config keys before = or :", () => {
    expect(kinds(tokenizeLine('  gpu_device = 1 # Vulkan', "conf").tokens)).toEqual([
      ["plain", "  "], ["key", "gpu_device"], ["plain", " = "], ["number", "1"], ["plain", " "], ["comment", "# Vulkan"],
    ]);
    expect(kinds(tokenizeLine("name: x", "conf").tokens)).toEqual([["key", "name"], ["plain", ": x"]]);
  });

  test("lua comments and long strings", () => {
    expect(kinds(tokenizeLine("local x = 1 -- one", "lua").tokens)).toEqual([["keyword", "local"], ["plain", " x = "], ["number", "1"], ["plain", " "], ["comment", "-- one"]]);
    const open = tokenizeLine("--[[ block", "lua");
    expect(kinds(tokenizeLine("end ]] y", "lua", open.state).tokens)).toEqual([["comment", "end ]]"], ["plain", " y"]]);
  });

  test("markdown headings, inline code and fences", () => {
    expect(kinds(tokenizeLine("## Git", "markdown").tokens)).toEqual([["heading", "## Git"]]);
    expect(kinds(tokenizeLine("run `rotz` now", "markdown").tokens)).toEqual([["plain", "run "], ["string", "`rotz`"], ["plain", " now"]]);
    const fence = tokenizeLine("```sh", "markdown");
    expect(kinds(tokenizeLine("# not a heading", "markdown", fence.state).tokens)).toEqual([["string", "# not a heading"]]);
  });
});

describe("highlightRows", () => {
  test("each diff side carries its own state, reset at hunks", () => {
    const rows = [
      { kind: "@", text: "@@ -1,2 +1,2 @@" },
      { kind: "-", text: "/* old" },
      { kind: "+", text: "x = 1" },
      { kind: " ", text: "y */" },
      { kind: "@", text: "@@ -9 +9 @@" },
      { kind: "+", text: "z" },
    ];
    highlightRows(rows, "a.js");
    expect(rows[0].tokens).toBeUndefined();
    expect(kinds(rows[1].tokens)).toEqual([["comment", "/* old"]]);
    expect(kinds(rows[2].tokens)).toEqual([["plain", "x = "], ["number", "1"]]);
    expect(kinds(rows[3].tokens)).toEqual([["plain", "y */"]]);
    expect(kinds(rows[5].tokens)).toEqual([["plain", "z"]]);
  });

  test("unknown languages are left plain", () => {
    const rows = [{ kind: "+", text: "x" }];
    highlightRows(rows, "LICENSE");
    expect(rows[0].tokens).toBeUndefined();
  });
});

describe("wrapTokens", () => {
  test("splits tokens across lines of at most cols characters, keeping kinds", () => {
    const lines = wrapTokens([{ kind: "keyword", text: "const" }, { text: " ab = " }, { kind: "string", text: '"xyz"' }], 4);
    expect(lines.map(kinds)).toEqual([
      [["keyword", "cons"]],
      [["keyword", "t"], [undefined, " ab"]],
      [[undefined, " = "], ["string", '"']],
      [["string", 'xyz"']],
    ]);
  });

  test("one line when it fits, and for empty input", () => {
    expect(wrapTokens([{ text: "abc" }], 3).map(kinds)).toEqual([[[undefined, "abc"]]]);
    expect(wrapTokens([], 3)).toEqual([[]]);
  });
});

describe("highlightSteps", () => {
  test("pauses every `size` rows and ends where highlightRows does", () => {
    const make = () => ["@@ -1,3 +1,3 @@", " const a = 1;", "-let b = '/*';", "+let b = 2;", " // c"].map((text) => (text.startsWith("@@") ? { kind: "@", text } : { kind: text[0], text: text.slice(1) }));
    const whole = make(), sliced = make();
    highlightRows(whole, "a.js");
    expect([...highlightSteps(sliced, "a.js", 2)].length).toBe(2);
    expect(sliced).toEqual(whole);
  });
});
