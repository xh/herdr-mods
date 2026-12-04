import { test } from "node:test";
import assert from "node:assert/strict";
import { FOCUS, newToken, addToken } from "../mods/xh-worktree/focus.js";
import { FOCUS as SPACES_FOCUS, focusMatches, withoutTokens } from "../mods/xh-spaces/focus.js";

test("both mods use the same shared key", () => assert.equal(FOCUS, SPACES_FOCUS));

test("tokens are 32 hex characters and differ", () => {
  const a = newToken(), b = newToken();
  assert.match(a, /^[0-9a-f]{32}$/);
  assert.notEqual(a, b);
});

test("addToken keeps recent entries and drops ones older than an hour", () => {
  const now = 10_000_000;
  const list = addToken([{ token: "old", at: now - 3_600_001 }, { token: "new", at: now - 1000 }], "t", now);
  assert.deepEqual(list.map((e) => e.token), ["new", "t"]);
  assert.deepEqual(addToken(undefined, "t", now), [{ token: "t", at: now }]);
});

const spaces = [
  { id: "spL", tabs: [{ id: "tbL" }] },
  { id: "studio/spR", tabs: [{ id: "studio/tbR" }] },
];
const term = (address, labels) => ({ address, labels });

test("a local terminal with a pending token maps to its space and tab", () => {
  const hits = focusMatches([{ token: "k" }], [term("t3", { "xh.focus": "k", "herdr.space": "spL", "herdr.tab": "tbL" })], spaces);
  assert.deepEqual(hits, [{ token: "k", space: "spL", tab: "tbL" }]);
});

test("a remote terminal's local ids get its machine prefix", () => {
  const hits = focusMatches([{ token: "k" }], [term("studio/t9", { "xh.focus": "k", "herdr.space": "spR", "herdr.tab": "tbR" })], spaces);
  assert.deepEqual(hits, [{ token: "k", space: "studio/spR", tab: "studio/tbR" }]);
});

test("nothing happens for tokens this window didn't ask for, or spaces not shown yet", () => {
  assert.deepEqual(focusMatches([{ token: "k" }], [term("t3", { "xh.focus": "other", "herdr.space": "spL" })], spaces), []);
  assert.deepEqual(focusMatches([{ token: "k" }], [term("t3", { "xh.focus": "k", "herdr.space": "spNew" })], spaces), []);
  assert.deepEqual(focusMatches([], [term("t3", { "xh.focus": "k", "herdr.space": "spL" })], spaces), []);
});

test("a tab not shown yet waits, keeping the token", () => {
  const hits = focusMatches([{ token: "k" }], [term("t3", { "xh.focus": "k", "herdr.space": "spL", "herdr.tab": "tbX" })], spaces);
  assert.deepEqual(hits, []);
});

test("without a tab label, the space alone", () => {
  const hits = focusMatches([{ token: "k" }], [term("t3", { "xh.focus": "k", "herdr.space": "spL" })], spaces);
  assert.deepEqual(hits, [{ token: "k", space: "spL", tab: null }]);
});

test("withoutTokens drops the handled ones", () => {
  assert.deepEqual(withoutTokens([{ token: "a" }, { token: "b" }], [{ token: "a" }]), [{ token: "b" }]);
});
