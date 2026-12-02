import { test } from "node:test";
import assert from "node:assert/strict";
import { syncedPath, saveText } from "../mods/xh-spaces/paths.js";

test("syncedPath: personal files live in user/xh-spaces/", () => {
  assert.equal(syncedPath("xh.spaceIcons"), "user/xh-spaces/space-icons.json");
  assert.equal(syncedPath("xh.spaceGroups"), "user/xh-spaces/space-groups.json");
  assert.throws(() => syncedPath("nope"));
});

// A fake of the app's file calls: a map of path -> text, and a set of folders.
function fakeIo(files = {}, dirs = []) {
  const io = {
    files: { ...files },
    dirs: new Set(dirs),
    calls: [],
    async mkdir(path, opts) {
      io.calls.push(["mkdir", path, opts]);
      io.dirs.add(path);
    },
    async readTextFile(path) {
      return path in io.files ? io.files[path] : null;
    },
    async writeTextFile(path, text, expected) {
      io.calls.push(["write", path]);
      const dir = path.slice(0, path.lastIndexOf("/"));
      if (!io.dirs.has(dir)) throw new Error("no such folder");
      const now = path in io.files ? io.files[path] : null;
      if (now !== expected) throw new Error("stale");
      io.files[path] = text;
      return null;
    },
  };
  return io;
}

test("saveText: first save makes the user folder, then writes", async () => {
  const io = fakeIo();
  await saveText(io, "/home/app/user/xh-spaces/space-icons.json", "{}\n", null);
  assert.deepEqual(io.calls[0], ["mkdir", "/home/app/user/xh-spaces", { recursive: true }]);
  assert.equal(io.files["/home/app/user/xh-spaces/space-icons.json"], "{}\n");
});

test("saveText: a file changed on disk is retried once against what is there now", async () => {
  const path = "/home/app/user/xh-spaces/space-groups.json";
  const io = fakeIo({ [path]: "other\n" }, ["/home/app/user/xh-spaces"]);
  await saveText(io, path, "mine\n", "old\n");
  assert.equal(io.files[path], "mine\n");
});

test("saveText: a failed mkdir still tries the write and reports its error", async () => {
  const io = fakeIo();
  io.mkdir = async () => {
    throw new Error("denied");
  };
  await assert.rejects(saveText(io, "/home/app/user/xh-spaces/x.json", "{}\n", null), /no such folder/);
});
