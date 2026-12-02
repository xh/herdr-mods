// The slice of bun:test's API these tests use, on node:test, so `node --test` runs them.
// Herdr never loads this file: only *.test.js import it.
import { describe, test } from "node:test";
import assert from "node:assert/strict";

// bun's toEqual ignores properties set to undefined. Drop them before comparing.
const clean = (v) => {
  if (Array.isArray(v)) return v.map(clean);
  if (v && typeof v === "object" && Object.getPrototypeOf(v) === Object.prototype) {
    return Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => [k, clean(x)]));
  }
  return v;
};

// Every key in `want` matches in `got`, recursively. Extra keys in `got` are fine.
const matches = (got, want) => {
  if (want === null || typeof want !== "object") return Object.is(got, want);
  if (got === null || typeof got !== "object") return false;
  if (Array.isArray(want)) return Array.isArray(got) && got.length === want.length && want.every((w, i) => matches(got[i], w));
  return Object.keys(want).every((k) => matches(got[k], want[k]));
};

function expect(got) {
  return {
    toBe: (want) => assert.equal(got, want),
    toEqual: (want) => assert.deepEqual(clean(got), clean(want)),
    toBeNull: () => assert.equal(got, null),
    toBeUndefined: () => assert.equal(got, undefined),
    toMatchObject: (want) => assert.ok(matches(got, want), `expected ${JSON.stringify(got)} to match ${JSON.stringify(want)}`),
    not: {
      toBeNull: () => assert.notEqual(got, null),
    },
  };
}

export { describe, test, expect };
