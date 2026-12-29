// Tests for levels.highTests in level.mjs and batched Windows PID lookup in slot.mjs.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { levelOf } from "./level.mjs";
import { processStarts, statusLines } from "./slot.mjs";

const repo = fs.mkdtempSync(path.join(os.tmpdir(), "factory-p2-test-"));
after(() => fs.rmSync(repo, { recursive: true, force: true }));

const git = (...a) => execFileSync("git", a, { cwd: repo, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const put = (file, text) => {
  fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
  fs.writeFileSync(path.join(repo, file), text);
};
const data = (text) => `data ${Buffer.byteLength(text)}\n${text}\n`;
const branch = (name, files, from = "main") => {
  const lines = Object.entries(files).map(([file, v]) => {
    if (v === null) return `D ${file}\n`;
    return `M 100644 inline ${file}\n${data(v)}`;
  });
  const who = `committer test <test@example.com> ${Math.floor(Date.now() / 1000)} +0000`;
  execFileSync("git", ["-c", "core.ignoreCase=false", "fast-import", "--quiet"], {
    cwd: repo,
    input: `commit refs/heads/${name}\n${who}\n${data(name)}from refs/heads/${from}^0\n${lines.join("")}`,
  });
};

const baseConfig = {
  levels: {
    high: ["src/money"],
    highTests: ["tests/money", ":(glob)tests/auth/**/*.test.mjs"],
    low: ["docs"],
    neverLow: ["docs/legal"],
    newTests: [":(glob)tests/**/*.test.mjs"],
  },
};

git("init", "-q", "-b", "main");
fs.appendFileSync(path.join(repo, ".git", "config"), "[user]\n  name = test\n  email = test@example.com\n[commit]\n  gpgsign = false\n");
put("factory.config.json", JSON.stringify(baseConfig));
put("src/money/pay.mjs", "export const pay = () => 1;\n");
put("tests/money/pay.test.mjs", "test('pay', () => {});\n");
put("tests/auth/login.test.mjs", "test('login', () => {});\n");
put("tests/other.test.mjs", "test('other', () => {});\n");
put("docs/readme.md", "hi\n");
git("add", "-A");
git("commit", "-q", "-m", "start");

test("modifying or deleting a file matching levels.highTests makes the package high (case-insensitively)", () => {
  branch("mod-high-test", { "tests/money/pay.test.mjs": "test('pay', () => {}); // weakened\n" });
  branch("del-high-test", { "tests/auth/login.test.mjs": null });
  branch("move-out-high-test", { "tests/money/pay.test.mjs": null, "docs/pay.test.mjs": "test('pay', () => {});\n" });
  // Create a base commit with mixed-case path via fast-import so Windows's case-insensitive FS doesn't fold it.
  branch("icase-base", { "tests/Money/refund.test.mjs": "test('refund', () => {});\n" });
  branch("mod-high-test-icase", { "tests/Money/refund.test.mjs": "test('refund', () => {}); // changed\n" }, "icase-base");

  for (const [base, tip, expected] of [
    ["main", "mod-high-test", ["tests/money/pay.test.mjs"]],
    ["main", "del-high-test", ["tests/auth/login.test.mjs"]],
    ["main", "move-out-high-test", ["tests/money/pay.test.mjs"]],
    ["icase-base", "mod-high-test-icase", ["tests/Money/refund.test.mjs"]],
  ]) {
    const r = levelOf(repo, base, tip);
    assert.equal(r.level, "high", tip);
    assert.deepEqual(r.because, expected, tip);
  }
});

test("adding a new file matching levels.highTests does not force high", () => {
  // Matches highTests + newTests -> low
  branch("add-high-test-low", { "tests/money/new.test.mjs": "test('new', () => {});\n" });
  assert.equal(levelOf(repo, "main", "add-high-test-low").level, "low");

  // Matches highTests (tests/money) but NOT newTests (not *.test.mjs) -> medium
  branch("add-high-helper-med", { "tests/money/helper.mjs": "export const h = 1;\n" });
  assert.equal(levelOf(repo, "main", "add-high-helper-med").level, "medium");

  // Without newTests configured at all, adding a file in highTests is medium
  const withoutNewTests = { levels: { high: ["src/money"], highTests: ["tests/money"], low: ["docs"] } };
  branch("no-new-tests-base", { "factory.config.json": JSON.stringify(withoutNewTests) });
  branch("add-high-test-no-newtests", { "tests/money/brand-new.test.mjs": "test('x', () => {});\n" }, "no-new-tests-base");
  assert.equal(levelOf(repo, "no-new-tests-base", "add-high-test-no-newtests").level, "medium");
});

test("invalid levels.highTests throws a clear error", () => {
  branch("bad-high-tests-str", { "factory.config.json": JSON.stringify({ levels: { highTests: "tests/money" } }) });
  assert.throws(() => levelOf(repo, "bad-high-tests-str", "add-high-test-low"), /levels\.highTests in factory\.config\.json has to be a list/);

  branch("bad-high-tests-obj", { "factory.config.json": JSON.stringify({ levels: { highTests: { dir: "tests" } } }) });
  assert.throws(() => levelOf(repo, "bad-high-tests-obj", "add-high-test-low"), /levels\.highTests in factory\.config\.json has to be a list/);

  branch("bad-high-tests-false", { "factory.config.json": JSON.stringify({ levels: { highTests: false } }) });
  assert.throws(() => levelOf(repo, "bad-high-tests-false", "add-high-test-low"), /levels\.highTests in factory\.config\.json has to be a list/);
});

test("processStarts on Windows batches multiple PIDs in a single PowerShell call", () => {
  let calls = 0;
  const fakeSpawn = (cmd, args) => {
    calls++;
    assert.equal(cmd, "powershell");
    assert.ok(args.join(" ").includes("101"));
    assert.ok(args.join(" ").includes("4"));
    assert.ok(args.join(" ").includes("999"));
    assert.ok(args.join(" ").includes("202"));
    return {
      status: 0,
      stdout: "101=133800000000000000\r\n999=none\r\n4=\r\n",
    };
  };

  // Pass duplicate PID 101 and unreadable PIDs (4 has empty value, 202 omitted from stdout)
  const result = processStarts([101, 4, 999, 202, 101], "win32", fakeSpawn);
  assert.equal(calls, 1, "must invoke powershell only once for all PIDs");
  assert.equal(result.get(101), "133800000000000000");
  assert.equal(result.get(999), "");
  assert.equal(result.get(4), null);
  assert.equal(result.get(202), null);
});

test("processStarts on Windows returns null for all PIDs when PowerShell fails", () => {
  const errSpawn = () => ({ error: new Error("ETIMEDOUT"), status: null, stdout: "" });
  const r1 = processStarts([10, 20], "win32", errSpawn);
  assert.equal(r1.get(10), null);
  assert.equal(r1.get(20), null);

  const nonZeroSpawn = () => ({ status: 1, stdout: "10=none\n20=none\n" });
  const r2 = processStarts([10, 20], "win32", nonZeroSpawn);
  assert.equal(r2.get(10), null);
  assert.equal(r2.get(20), null);
});

test("processStarts with no PIDs returns empty map without spawning", () => {
  let calls = 0;
  const result = processStarts([], "win32", () => { calls++; return { status: 0, stdout: "" }; });
  assert.equal(calls, 0);
  assert.equal(result.size, 0);
});

test("processStarts on real Windows distinguishes live, unreadable, and missing PIDs in one call", { skip: process.platform !== "win32" }, () => {
  const missingPid = 999_999_999;
  const result = processStarts([process.pid, 4, missingPid]);
  assert.ok(typeof result.get(process.pid) === "string" && result.get(process.pid).length > 0, "live process has start time");
  assert.notEqual(result.get(4), "", "system PID 4 must not read as gone");
  assert.equal(result.get(missingPid), "", "nonexistent PID reads as empty string");
});

test("statusLines keeps custom startOf DI working and preserves unreadable holders", () => {
  const dir = path.join(repo, ".slot-di-test");
  fs.mkdirSync(dir, { recursive: true });
  const now = Date.now();
  const writeSlot = (pid, born) => {
    fs.writeFileSync(
      path.join(dir, `${String(now).padStart(15, "0")}-${pid}.json`),
      JSON.stringify({ pid, born, started: now, command: `cmd-${pid}`, running: true }),
    );
  };
  writeSlot(1, "t1"); // matches
  writeSlot(2, "t2"); // unreadable -> null -> must stay
  writeSlot(3, "t3"); // reused -> "other" -> must be evicted

  const lookedUp = [];
  const lines = statusLines({
    dir,
    bootedAt: now - 10_000,
    alive: () => true,
    startOf: (pid) => {
      lookedUp.push(pid);
      return pid === 1 ? "t1" : pid === 2 ? null : "other";
    },
  });
  assert.deepEqual(lookedUp.sort(), [1, 2, 3]);
  assert.match(lines.join("\n"), /running: 2\n.*process 1\)\n.*process 2\)/);
  assert.equal(fs.readdirSync(dir).length, 2);
});
