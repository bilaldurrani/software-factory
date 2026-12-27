// Runs the factory scripts on a throwaway repository. node --test tools/factory/selftest.mjs
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { levelOf, picked } from "./level.mjs";
import { acquire, lightSince, setLight } from "./slot.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = fs.mkdtempSync(path.join(os.tmpdir(), "factory-test-"));
after(() => fs.rmSync(repo, { recursive: true, force: true }));
const git = (...a) => execFileSync("git", a, { cwd: repo, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const put = (file, text) => {
  fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
  fs.writeFileSync(path.join(repo, file), text);
};
const branch = (name, files, from = "main") => {
  git("switch", "-q", "-c", name, from);
  for (const [f, text] of Object.entries(files)) put(f, text);
  git("add", "-A");
  git("commit", "-q", "-m", name);
  git("switch", "-q", "main");
};
const batch = (...a) => spawnSync(process.execPath, [path.join(here, "batch.mjs"), ...a], { encoding: "utf8", env: { ...process.env, HEAVY_MIN_FREE_GB: "0.1" } });
const config = {
  protectedBranches: ["main"],
  levels: { high: ["src/money"], low: ["docs"], neverLow: ["docs/legal"], newTests: [":(glob)tests/**/*.test.mjs"] },
  checks: {
    batch: [{ name: "good", run: "node ok.mjs", mustPrint: "[1-9]\\d* passed, 0 failed", heavy: false }],
    gate: [{ name: "one", run: "node bad.mjs", heavy: false }, { name: "two", run: "node skipped.mjs", mustPrint: "[1-9]\\d* passed", heavy: false }, { name: "three", run: "node ok.mjs", heavy: false }],
  },
};

git("init", "-q", "-b", "main");
git("config", "user.email", "test@example.com");
git("config", "user.name", "test");
git("config", "commit.gpgsign", "false");
put("factory.config.json", JSON.stringify(config));
put("ok.mjs", 'console.log("3 passed, 0 failed")');
put("bad.mjs", 'console.log("broken"); process.exit(3)');
put("skipped.mjs", 'console.log("SKIPPED")');
put(".gitignore", ".scratch/\n");
put("src/a.txt", "a\n");
put("tests/old.test.mjs", "1\n");
git("add", "-A");
git("commit", "-q", "-m", "start");

test("the level comes from the files", () => {
  branch("low", { "docs/x.md": "x", "tests/new.test.mjs": "1" });
  branch("medium", { "docs/x.md": "x", "src/b.txt": "b" });
  branch("high", { "docs/x.md": "x", "src/money/tax.txt": "1" });
  branch("changed-test", { "tests/old.test.mjs": "2\n" });
  branch("legal", { "docs/legal/terms.md": "x" });
  const level = (b) => levelOf(repo, "main", b).level;
  assert.deepEqual(["low", "medium", "high", "changed-test", "legal"].map(level), ["low", "medium", "high", "medium", "medium"]);
});

test("a branch cannot change the lists it is judged by", () => {
  branch("cheat", { "factory.config.json": JSON.stringify({ ...config, levels: { low: ["src"] } }), "src/money/tax.txt": "0" });
  assert.equal(levelOf(repo, "main", "cheat").level, "high");
  branch("cheat-2", { "factory.config.json": JSON.stringify({ ...config, levels: { low: ["."] } }) });
  assert.equal(levelOf(repo, "main", "cheat-2").level, "medium");
});

test("one low package in five is picked: 1, 6, 11", () => {
  assert.deepEqual([1, 2, 5, 6, 7, 11].map((n) => picked(n)), [true, false, false, true, false, true]);
});

test("a batch merges each branch with its own commit and runs the checks", () => {
  git("switch", "-q", "-c", "wave", "main");
  const r = batch("merge", repo, "medium", "high", "--trailer", "Co-Authored-By: A Model <a@example.com>");
  assert.match(r.stdout, /BATCH GOOD at \w+\nEND 0/, r.stdout + r.stderr);
  assert.equal(git("log", "--merges", "--format=%(trailers:key=Co-Authored-By,valueonly)").split("\n").filter(Boolean).length, 2);
});

test("a conflict stops the batch with the merge open", () => {
  branch("left", { "src/a.txt": "left\n" });
  branch("right", { "src/a.txt": "right\n" });
  git("switch", "-q", "wave");
  const r = batch("merge", repo, "left", "right");
  assert.equal(r.status, 1);
  assert.match(r.stdout, /CONFLICTS in right, merge left open:\nsrc\/a\.txt/);
  assert.match(batch("merge", repo, "right").stdout, /worktree not clean/);
  git("merge", "--abort");
});

test("the gate runs to the end, lists every fault, and a skipped run is not a pass", () => {
  const r = batch("gate", repo);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /FAIL .* one {2}exit 3: broken/);
  assert.match(r.stdout, /FAIL .* two {2}exit 0, but never printed/);
  assert.match(r.stdout, /PASS .* three/);
  assert.match(r.stdout, /GATE NOT GOOD at \w+, 2 red: one, two/);
});

test("check runs the batch checks without a merge", () => {
  assert.match(batch("check", repo).stdout, /BATCH GOOD at \w+\nEND 0/);
});

test("the last line is END, also when there is no config and when a hook refuses the commit", () => {
  const bare = path.join(repo, ".git", "bare-test");
  execFileSync("git", ["init", "-q", bare]);
  const none = batch("gate", bare);
  assert.match(none.stdout, /STOPPED: no factory\.config\.json[^]*\nEND 1\n$/, none.stdout + none.stderr);
  branch("hooked", { "src/h.txt": "h" });
  git("switch", "-q", "wave");
  const hook = path.join(repo, ".git", "hooks", "commit-msg");
  fs.mkdirSync(path.dirname(hook), { recursive: true });
  fs.writeFileSync(hook, "#!/bin/sh\necho no >&2\nexit 1\n", { mode: 0o755 });
  const r = batch("merge", repo, "hooked");
  fs.rmSync(hook);
  assert.match(r.stdout, /git refused the merge commit of hooked[^]*no[^]*\nEND 1\n$/, r.stdout + r.stderr);
  git("merge", "--abort");
});

test("one argument to the slot is a whole shell line", () => {
  const r = spawnSync(process.execPath, [path.join(here, "slot.mjs"), "--", "echo one&& echo two"], { cwd: repo, encoding: "utf8", env: { ...process.env, HEAVY_SLOT_HELD: "1" } });
  assert.match(r.stdout, /one\r?\ntwo/, r.stderr);
});

test("nothing is merged into a protected branch", () => {
  git("switch", "-q", "main");
  assert.match(batch("merge", repo, "low").stdout, /will not merge into main/);
});

test("light load lets one heavy command run at a time", async () => {
  const dir = path.join(repo, ".git", "slots");
  const open = { dir, freeBytes: () => 64 * 1024 ** 3, startOf: () => "x", alive: () => true, log: () => {} };
  const first = await acquire({ ...open, slots: 3, pid: 1 });
  const second = await acquire({ ...open, slots: 3, pid: 2 });
  second();
  setLight(true, { dir });
  assert.ok(lightSince({ dir }));
  let waited = 0;
  const third = await acquire({ ...open, slots: 3, pid: 3, sleep: async () => { waited++; first(); } });
  assert.equal(waited, 1);
  third();
  assert.equal(setLight(false, { dir }), null);
});
