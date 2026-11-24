# Flow — Vitest migration (5 Nov 2026)

## The conversion, file by file

1. Each package.json gained vitest 3.2.4 in devDependencies and its
   test script became vitest run. Frontend lost tsx (unused
   elsewhere); backend services kept tsx (dev scripts use tsx watch).

2. Each test file swapped its imports:

   Old: import test from node:test, plus import assert from
   node:assert/strict.
   New: import { expect, test } from vitest (plus afterAll where the
   file used node:test's after, plus describe/it only if used — none
   did).

3. Assertions were mapped one to one:

   - assert.equal(a, b) -> expect(a).toBe(b)
   - assert.strictEqual(a, b) -> expect(a).toBe(b)
   - assert.notEqual(a, b) -> expect(a).not.toBe(b)
   - assert.deepEqual(a, b) -> expect(a).toEqual(b)
   - assert.ok(x) and assert.ok(x, message) -> expect(x).toBeTruthy()
     (the message argument is kept: expect(x, message).toBeTruthy())
   - assert.match(s, re) -> expect(s).toMatch(re)
   - assert.throws(fn, re) -> expect(fn).toThrow(re)
   - assert.rejects(promise, re) -> await
     expect(promise).rejects.toThrow(re)
   - node:test after(fn) -> Vitest afterAll(fn) (gateway rateLimit
     test only: stops the retrying Redis client so the process exits)

4. Everything else stayed put: test names, order, bodies, dynamic
   imports, per-file env setup, fake MediaStream in the streams
   test, and source imports including .js extensions in backend
   tests.

## How a run works now

npm test -> vitest run -> Vitest discovers tests/*.test.ts in that
service (no config file, no explicit file list) -> each file runs in
its own worker with the node environment -> results print in the
Vitest format, process exits.

The old runner needed the file list spelled out in the npm test
script; that list is what silently dropped subtitles.test.ts (see
change.md). Discovery by default removes that failure mode: a new
test file in tests/ runs without any script change.
