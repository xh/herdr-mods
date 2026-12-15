import { test } from "node:test";
import assert from "node:assert/strict";
import { stackIndex, orderMembers } from "../mods/xh-agents/stacks.js";

const term = (address, stack, repo, role, space, state = "live") => ({
  address, state, labels: { "xh.stack": stack, "xh.stack.repo": repo, "xh.stack.role": role, "herdr.space": space },
});

test("a stack holds its tagged terminals' spaces and knows the lead's", () => {
  const { stacks, spaceStack } = stackIndex([term("t1", "ty", "hoist-react", "lead", "A"), term("t2", "ty", "toolbox", "helper", "B")], []);
  assert.equal(stacks.length, 1);
  assert.equal(stacks[0].leadSpace, "A");
  assert.deepEqual([...stacks[0].repoOf], [["A", "hoist-react"], ["B", "toolbox"]]);
  assert.equal(spaceStack.get("B"), "/ty");
});

test("an untagged worktree on the stack's branch joins, a main checkout does not", () => {
  const spaces = [{ id: "W", branch: "ty", machine: null }, { id: "M", branch: "ty", machine: null }, { id: "X", branch: "other", machine: null }];
  const repos = { W: { repo: "jobsite", linked: true }, M: { repo: "toolbox", linked: false }, X: { repo: "jobsite", linked: true } };
  const { spaceStack } = stackIndex([term("t1", "ty", "hoist-react", "lead", "A")], spaces, repos);
  assert.deepEqual([...spaceStack.keys()], ["A", "W"]);
});

test("stacks of the same name on two machines stay apart, this computer's first", () => {
  const spaces = [{ id: "studio/W", branch: "ty", machine: "studio" }];
  const { stacks, spaceStack } = stackIndex(
    [term("studio/t1", "ty", "toolbox", "lead", "A"), term("t1", "ty", "toolbox", "lead", "A")],
    spaces, { "studio/W": { repo: "jobsite", linked: true } });
  assert.deepEqual(stacks.map((s) => s.machine), [null, "studio"]);
  assert.equal(spaceStack.get("A"), "/ty");
  assert.equal(spaceStack.get("studio/A"), "studio/ty");
  assert.equal(spaceStack.get("studio/W"), "studio/ty");
});

test("finished and untagged terminals make no stack", () => {
  assert.equal(stackIndex([term("t1", "ty", "toolbox", "lead", "A", "finished"), { address: "t2", state: "live" }], []).stacks.length, 0);
});

test("members: the lead's space first, then by repo, the tagged agent first in each", () => {
  const { stacks } = stackIndex([term("t1", "ty", "toolbox", "lead", "T"), term("t2", "ty", "hoist-react", "helper", "R"), term("t3", "ty", "hoist-core", "helper", "C")], []);
  const agent = (address, space, seq) => ({ address, space, seq });
  const list = [agent("t2", "R", 1), agent("t9", "T", 2), agent("t3", "C", 3), agent("t1", "T", 4)];
  const tagged = new Set(["t1", "t2", "t3"]);
  const out = orderMembers(stacks[0], list, (id) => stacks[0].repoOf.get(id), (a) => tagged.has(a));
  assert.deepEqual(out.map((a) => a.address), ["t1", "t9", "t3", "t2"]);
});
