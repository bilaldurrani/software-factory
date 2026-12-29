// Integration tests for batch.mjs hardening: timeouts, config tamper check, requires tiers, and parallel light checks.
//   node --test copy-into-your-repo/tools/factory/batch.test.mjs
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = fs.mkdtempSync(path.join(os.tmpdir(), "factory-batch-test-"));
after(() => fs.rmSync(repo, { recursive: true, force: true }));

const git = (...a) => execFileSync("git", a, { cwd: repo, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const temp = path.join(repo, ".git", "temp");
const slotDir = path.join(temp, "factory-heavy-slot");
const { HEAVY_SLOT_HELD, HEAVY_SLOTS, ...clean } = process.env;
const env = { ...clean, HEAVY_MIN_FREE_GB: "0", TMPDIR: temp, TEMP: temp, TMP: temp };
const batch = (...args) => spawnSync(process.execPath, [path.join(here, "batch.mjs"), ...args], { cwd: repo, encoding: "utf8", timeout: 30_000, env });

const put = (file, text) => {
  fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
  fs.writeFileSync(path.join(repo, file), text);
};

const data = (text) => `data ${Buffer.byteLength(text)}\n${text}\n`;
const branch = (name, files, from = "main") => {
  const lines = Object.entries(files).map(([file, v]) =>
    v === null ? `D ${file}\n` : `M 100644 inline ${file}\n${data(v)}`
  );
  const who = `committer test <test@example.com> ${Math.floor(Date.now() / 1000)} +0000`;
  execFileSync("git", ["-c", "core.ignoreCase=false", "fast-import", "--quiet"], {
    cwd: repo,
    input: `commit refs/heads/${name}\n${who}\n${data(name)}from refs/heads/${from}^0\n${lines.join("")}`,
  });
};

const baseConfig = {
  baseBranch: "main",
  protectedBranches: ["main", "master"],
  checks: {
    batch: [{ name: "ok", run: "node ok.mjs", heavy: false }],
    gate: [{ name: "ok", run: "node ok.mjs", heavy: false }],
  },
};

git("init", "-q", "-b", "main");
fs.appendFileSync(path.join(repo, ".git", "config"), `[user]
  name = test
  email = test@example.com
[commit]
  gpgsign = false
`);
fs.mkdirSync(temp, { recursive: true });
put("factory.config.json", JSON.stringify(baseConfig, null, 2));
put("ok.mjs", 'console.log("ok")');
put("bad.mjs", 'console.log("broken"); process.exit(2)');
put("hang.mjs", 'setTimeout(() => console.log("too late"), 30_000)');
put("touch-temp.mjs", 'import fs from "node:fs"; fs.writeFileSync(process.argv[2], "ran"); console.log("ran")');
put("rendezvous.mjs", `
import fs from "node:fs";
import path from "node:path";
const [dir, mine, other, delayMs = "0"] = process.argv.slice(2);
fs.writeFileSync(path.join(dir, mine), "here");
const deadline = Date.now() + 5000;
while (!fs.existsSync(path.join(dir, other))) {
  if (Date.now() > deadline) {
    console.log("never saw " + other);
    process.exit(1);
  }
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
}
if (Number(delayMs) > 0) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Number(delayMs));
console.log("met " + other);
`);
put(".gitignore", ".scratch/\n");
git("add", "-A");
git("commit", "-q", "-m", "init");

const useConfig = (name, cfg) => {
  branch(name, { "factory.config.json": JSON.stringify(cfg, null, 2) }, "main");
  git("switch", "-q", name);
};

test("timeoutSeconds kills a hung heavy check, releases the slot, and reports timed out", () => {
  useConfig("timeout-branch", {
    checks: {
      batch: [
        { name: "hung", run: "node hang.mjs", heavy: true, timeoutSeconds: 1 },
        { name: "after", run: "node ok.mjs", heavy: false },
      ],
    },
  });
  const started = Date.now();
  const r = batch("check", repo);
  const elapsed = Date.now() - started;
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.ok(elapsed < 15_000, `took too long: ${elapsed}ms`);
  assert.match(r.stdout, /FAIL\s+\d+s\s+hung\s+timed out after 1s/, r.stdout);
  assert.match(r.stdout, /PASS\s+\d+s\s+after/, r.stdout);
  assert.match(r.stdout, /BATCH NOT GOOD at \w+, 1 red: hung\nEND 1/, r.stdout);
  assert.deepEqual(fs.readdirSync(slotDir), [], "heavy slot was not released after timeout");
});

test("invalid timeoutSeconds stops before running checks or merging", () => {
  useConfig("bad-timeout", {
    checks: {
      batch: [{ name: "bad", run: "node ok.mjs", heavy: false, timeoutSeconds: 0 }],
    },
  });
  const r = batch("check", repo);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /timeoutSeconds[^]*\nEND 1/, r.stdout);
});

test("tampering with checks relative to baseBranch is blocked unless --allow-config-change is passed", () => {
  useConfig("tamper-branch", {
    baseBranch: "main",
    checks: {
      batch: [{ name: "weakened", run: "node ok.mjs", heavy: false }],
    },
  });
  const blocked = batch("check", repo);
  assert.equal(blocked.status, 1, blocked.stdout + blocked.stderr);
  assert.match(
    blocked.stdout,
    /STOPPED: checks in factory\.config\.json differ from main; pass --allow-config-change if intentional\nEND 1/,
    blocked.stdout
  );

  // Merge mode also stops before merging anything.
  branch("feature-a", { "a.txt": "hello\n" }, "main");
  const headBefore = git("rev-parse", "HEAD");
  const blockedMerge = batch("merge", repo, "feature-a");
  assert.equal(blockedMerge.status, 1);
  assert.match(blockedMerge.stdout, /STOPPED: checks in factory\.config\.json differ from main/);
  assert.equal(git("rev-parse", "HEAD"), headBefore);
  assert.equal(git("status", "--porcelain"), "");

  // Passing --allow-config-change permits the run.
  const allowed = batch("check", repo, "--allow-config-change");
  assert.equal(allowed.status, 0, allowed.stdout + allowed.stderr);
  assert.match(allowed.stdout, /BATCH GOOD at \w+\nEND 0/, allowed.stdout);
});

test("baseBranch check allows unchanged checks and ignores unresolvable baseBranch refs", () => {
  // Same checks (different key order / extra non-check field) -> allowed without flag.
  useConfig("same-checks", {
    baseBranch: "main",
    limits: { heavyJobsAtOnce: 2 },
    checks: {
      gate: [{ heavy: false, run: "node ok.mjs", name: "ok" }],
      batch: [{ heavy: false, name: "ok", run: "node ok.mjs" }],
    },
  });
  const same = batch("check", repo);
  assert.equal(same.status, 0, same.stdout + same.stderr);
  assert.match(same.stdout, /BATCH GOOD at \w+\nEND 0/);

  // Unresolvable baseBranch ref -> allowed without flag.
  useConfig("no-ref-base", {
    baseBranch: "origin/does-not-exist",
    checks: {
      batch: [{ name: "different", run: "node ok.mjs", heavy: false }],
    },
  });
  const noRef = batch("check", repo);
  assert.equal(noRef.status, 0, noRef.stdout + noRef.stderr);
  assert.match(noRef.stdout, /BATCH GOOD at \w+\nEND 0/);
});

test("requires skips dependent checks when prerequisite fails, while independent checks still run", () => {
  const marker = path.join(temp, "should-not-run.txt");
  fs.rmSync(marker, { force: true });
  useConfig("requires-fail", {
    checks: {
      batch: [
        { name: "types", run: "node bad.mjs", heavy: false },
        { name: "build", run: `node touch-temp.mjs "${marker}"`, heavy: false, requires: ["types"] },
        { name: "e2e", run: "node ok.mjs", heavy: false, requires: ["build"] },
        { name: "lint", run: "node ok.mjs", heavy: false },
      ],
    },
  });
  const r = batch("check", repo);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /FAIL\s+\d+s\s+types\s+exit 2: broken/, r.stdout);
  assert.match(r.stdout, /FAIL\s+\d+s\s+build\s+SKIPPED \(requires types\)/, r.stdout);
  assert.match(r.stdout, /FAIL\s+\d+s\s+e2e\s+SKIPPED \(requires build\)/, r.stdout);
  assert.match(r.stdout, /PASS\s+\d+s\s+lint/, r.stdout);
  assert.match(r.stdout, /BATCH NOT GOOD at \w+, 3 red: types, build, e2e\nEND 1/, r.stdout);
  assert.equal(fs.existsSync(marker), false, "skipped check should never have executed");
});

test("requires runs dependent check when prerequisite passes", () => {
  useConfig("requires-pass", {
    checks: {
      batch: [
        { name: "types", run: "node ok.mjs", heavy: false },
        { name: "build", run: "node ok.mjs", heavy: false, requires: ["types"] },
      ],
    },
  });
  const r = batch("check", repo);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /PASS\s+\d+s\s+types/);
  assert.match(r.stdout, /PASS\s+\d+s\s+build/);
  assert.match(r.stdout, /BATCH GOOD at \w+\nEND 0/);
});

test("parallel light checks run concurrently with deterministic output order and respect requires", () => {
  const rvDir = path.join(temp, "rv");
  fs.mkdirSync(rvDir, { recursive: true });
  useConfig("parallel-ok", {
    checks: {
      batch: [
        // p1 and p2 wait for each other's files: they can ONLY both pass if they run concurrently.
        // p1 delays 250ms after rendezvous so p2 finishes first, proving output order stays deterministic (p1 before p2).
        { name: "p1", run: `node rendezvous.mjs "${rvDir}" p1 p2 250`, heavy: false, parallel: true },
        { name: "p2", run: `node rendezvous.mjs "${rvDir}" p2 p1 0`, heavy: false, parallel: true },
        { name: "after-p1", run: "node ok.mjs", heavy: false, parallel: true, requires: ["p1"] },
      ],
    },
  });
  const r = batch("check", repo);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const idx1 = r.stdout.indexOf("  p1");
  const idx2 = r.stdout.indexOf("  p2");
  const idx3 = r.stdout.indexOf("  after-p1");
  assert.ok(idx1 >= 0 && idx2 > idx1 && idx3 > idx2, `unexpected output order:\n${r.stdout}`);
  assert.match(r.stdout, /BATCH GOOD at \w+\nEND 0/);

  // Failure inside a parallel group is reported cleanly and skips dependent checks after it.
  useConfig("parallel-fail", {
    checks: {
      batch: [
        { name: "good-1", run: "node ok.mjs", heavy: false, parallel: true },
        { name: "bad-1", run: "node bad.mjs", heavy: false, parallel: true },
        { name: "dep-on-bad", run: "node ok.mjs", heavy: false, parallel: true, requires: ["bad-1"] },
        { name: "good-2", run: "node ok.mjs", heavy: false, parallel: true },
      ],
    },
  });
  const f = batch("check", repo);
  assert.equal(f.status, 1, f.stdout + f.stderr);
  assert.match(f.stdout, /PASS\s+\d+s\s+good-1/, f.stdout);
  assert.match(f.stdout, /FAIL\s+\d+s\s+bad-1\s+exit 2: broken/, f.stdout);
  assert.match(f.stdout, /FAIL\s+\d+s\s+dep-on-bad\s+SKIPPED \(requires bad-1\)/, f.stdout);
  assert.match(f.stdout, /PASS\s+\d+s\s+good-2/, f.stdout);
  assert.match(f.stdout, /BATCH NOT GOOD at \w+, 2 red: bad-1, dep-on-bad\nEND 1/, f.stdout);
});

test("merge blocks incoming branch that removes baseBranch and weakens checks unless --allow-config-change", () => {
  git("switch", "-q", "-c", "wave-tamper-1", "main");
  branch("evil-drop-base", {
    "factory.config.json": JSON.stringify({
      protectedBranches: ["main", "master"],
      checks: { batch: [{ name: "weak", run: "node ok.mjs", heavy: false }] },
    }),
  }, "main");

  const headBefore = git("rev-parse", "HEAD");
  const blocked = batch("merge", repo, "evil-drop-base");
  assert.equal(blocked.status, 1, blocked.stdout + blocked.stderr);
  assert.match(blocked.stdout, /STOPPED:.*--allow-config-change.*\nEND 1/, blocked.stdout);
  assert.equal(git("rev-parse", "HEAD"), headBefore, "HEAD must not advance when incoming branch tampers with config");
  assert.equal(git("status", "--porcelain"), "", "worktree must stay clean on pre-merge tamper rejection");

  const allowed = batch("merge", repo, "evil-drop-base", "--allow-config-change");
  assert.equal(allowed.status, 0, allowed.stdout + allowed.stderr);
  assert.match(allowed.stdout, /BATCH GOOD at \w+\nEND 0/, allowed.stdout);
});

test("merge blocks incoming branch that keeps baseBranch and weakens checks unless --allow-config-change", () => {
  git("switch", "-q", "-c", "wave-tamper-2", "main");
  branch("evil-weaken-checks", {
    "factory.config.json": JSON.stringify({
      baseBranch: "main",
      protectedBranches: ["main", "master"],
      checks: { batch: [{ name: "weak", run: "node ok.mjs", heavy: false }] },
    }),
  }, "main");

  const headBefore = git("rev-parse", "HEAD");
  const blocked = batch("merge", repo, "evil-weaken-checks");
  assert.equal(blocked.status, 1, blocked.stdout + blocked.stderr);
  assert.match(blocked.stdout, /STOPPED:.*--allow-config-change.*\nEND 1/, blocked.stdout);
  assert.equal(git("rev-parse", "HEAD"), headBefore, "HEAD must not advance when incoming branch weakens checks");
  assert.equal(git("status", "--porcelain"), "", "worktree must stay clean on pre-merge tamper rejection");

  const allowed = batch("merge", repo, "evil-weaken-checks", "--allow-config-change");
  assert.equal(allowed.status, 0, allowed.stdout + allowed.stderr);
  assert.match(allowed.stdout, /BATCH GOOD at \w+\nEND 0/, allowed.stdout);
});
