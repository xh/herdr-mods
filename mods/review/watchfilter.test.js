// Run: node --test watchfilter.test.js
import { test } from "node:test";
import assert from "node:assert/strict";
import { anyRelevant, watchPlan } from "./watchfilter.js";

const root = "/r/app";

test("watchPlan refreshes on an empty or root-wide wake, or a path outside the repo", () => {
  assert.deepEqual(watchPlan(root, []), { refresh: true });
  assert.deepEqual(watchPlan(root, ["/r/app"]), { refresh: true });
  assert.deepEqual(watchPlan(root, ["/r/app/"]), { refresh: true });
  assert.deepEqual(watchPlan(root, ["/r/other/x"]), { refresh: true });
});

test("watchPlan refreshes on HEAD, index and ref changes but skips object, log and lock writes", () => {
  assert.deepEqual(watchPlan(root, ["/r/app/.git/HEAD"]), { refresh: true });
  assert.deepEqual(watchPlan(root, ["/r/app/.git/index"]), { refresh: true });
  assert.deepEqual(watchPlan(root, ["/r/app/.git/refs/heads/main"]), { refresh: true });
  assert.deepEqual(watchPlan(root, ["/r/app/.git/objects/ab/cd", "/r/app/.git/logs/HEAD", "/r/app/.git/index.lock"]), { refresh: false, check: [] });
});

test("watchPlan hands other paths to git, relative and deduplicated", () => {
  assert.deepEqual(watchPlan(root, ["/r/app/shared.json", "/r/app/src/a.js", "/r/app/shared.json"]), { refresh: false, check: ["shared.json", "src/a.js"] });
});

test("watchPlan refreshes outright when there are too many paths to check", () => {
  assert.deepEqual(watchPlan(root, ["/r/app/a", "/r/app/b", "/r/app/c"], 2), { refresh: true });
});

test("anyRelevant: refresh only when some checked path isn't ignored", () => {
  assert.equal(anyRelevant([], "", 1), false);
  assert.equal(anyRelevant(["shared.json", "view.json"], "shared.json\nview.json\n", 0), false);
  assert.equal(anyRelevant(["shared.json", "src/a.js"], "shared.json\n", 0), true);
  assert.equal(anyRelevant(["src/a.js"], "", 1), true);
  assert.equal(anyRelevant(["src/a.js"], "", 128), true);
});
