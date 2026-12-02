import { describe, expect, test } from "./testing.js";
import { age, clip, parseCommits, parseShortstat } from "./commits.js";

const record = (f) => [f.hash, f.author, f.email, f.at, f.committer, f.time, f.refs, f.subject, f.body].join("\x1f") + "\x1e\n";

describe("parseCommits", () => {
  test("splits records and fields, marking unpushed hashes", () => {
    const a = { hash: "aaa1", author: "Jo", email: "jo@x", at: "90", committer: "Jo", time: "100", refs: "HEAD -> main", subject: "Fix a thing", body: "Why:\n\n- one\n" };
    const b = { hash: "bbb2", author: "Al", email: "al@x", at: "50", committer: "Bo", time: "50", refs: "", subject: "Older", body: "" };
    expect(parseCommits(record(a) + record(b), "aaa1\n")).toEqual([
      { hash: "aaa1", author: "Jo", email: "jo@x", at: 90, committer: "Jo", time: 100, refs: ["HEAD -> main"], subject: "Fix a thing", body: "Why:\n\n- one", pushed: false },
      { hash: "bbb2", author: "Al", email: "al@x", at: 50, committer: "Bo", time: 50, refs: [], subject: "Older", body: "", pushed: true },
    ]);
  });

  test("splits decorations", () => {
    const c = { hash: "c", author: "", email: "", at: "1", committer: "", time: "1", refs: "HEAD -> main, origin/main, tag: v1", subject: "", body: "" };
    expect(parseCommits(record(c), "")[0].refs).toEqual(["HEAD -> main", "origin/main", "tag: v1"]);
  });

  test("empty log", () => {
    expect(parseCommits("", "")).toEqual([]);
  });
});

describe("parseShortstat", () => {
  test("files, insertions and deletions", () => {
    expect(parseShortstat(" 3 files changed, 10 insertions(+), 2 deletions(-)\n")).toEqual({ files: 3, add: 10, del: 2 });
    expect(parseShortstat(" 1 file changed, 1 insertion(+)\n")).toEqual({ files: 1, add: 1, del: 0 });
    expect(parseShortstat("")).toEqual({ files: 0, add: 0, del: 0 });
  });
});

describe("clip", () => {
  test("keeps short text whole", () => {
    expect(clip("a\nb", 5, 100)).toEqual({ lines: ["a", "b"], more: 0 });
  });

  test("caps lines and counts the rest", () => {
    expect(clip("1\n2\n3\n4", 2, 100)).toEqual({ lines: ["1", "2"], more: 2 });
  });

  test("caps characters", () => {
    expect(clip("abcdef\nghi", 10, 4)).toEqual({ lines: ["abcd…"], more: 1 });
  });
});

describe("age", () => {
  test("compact units", () => {
    expect(age(30)).toBe("<1m");
    expect(age(5 * 60)).toBe("5m");
    expect(age(3 * 3600)).toBe("3h");
    expect(age(2 * 86400)).toBe("2d");
    expect(age(15 * 86400)).toBe("2w");
    expect(age(90 * 86400)).toBe("3mo");
    expect(age(800 * 86400)).toBe("2y");
  });
});
