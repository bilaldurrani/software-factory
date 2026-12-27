// Runs the factory scripts on a throwaway repository. node --test tools/factory/selftest.mjs
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { levelOf, picked } from "./level.mjs";

process.env.HEAVY_MIN_FREE_GB = "1"; // read when slot.mjs loads
const { acquire, lightSince, processAlive, processStart, setLight, slotCount, statusLines } = await import("./slot.mjs");

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = fs.mkdtempSync(path.join(os.tmpdir(), "factory-test-"));
after(() => fs.rmSync(repo, { recursive: true, force: true }));
const git = (...a) => execFileSync("git", a, { cwd: repo, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
// A temp folder of its own, so the heavy checks here do not queue behind real work on this machine.
const temp = path.join(repo, ".git", "temp"), slotDir = path.join(temp, "factory-heavy-slot");
const { HEAVY_SLOT_HELD, HEAVY_SLOTS, ...clean } = process.env;
const env = { ...clean, HEAVY_MIN_FREE_GB: "0", TMPDIR: temp, TEMP: temp, TMP: temp };
const tool = (name, args) => spawnSync(process.execPath, [path.join(here, name), ...args], { cwd: repo, encoding: "utf8", timeout: 30_000, env });
const put = (file, text) => {
  fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
  fs.writeFileSync(path.join(repo, file), text);
};
const data = (text) => `data ${Buffer.byteLength(text)}\n${text}\n`;
/** A branch with one commit, in one git call and without touching the folder. A file is its text, null to delete it, or a mode with an id or a text. */
const branch = (name, files, from = "main") => {
  const lines = Object.entries(files).map(([file, v]) => {
    if (v === null) return `D ${file}\n`;
    const { mode = "100644", id, text } = typeof v === "string" ? { text: v } : v;
    return id ? `M ${mode} ${id} ${file}\n` : `M ${mode} inline ${file}\n${data(text)}`;
  });
  const who = `committer test <test@example.com> ${Math.floor(Date.now() / 1000)} +0000`;
  execFileSync("git", ["-c", "core.ignoreCase=false", "fast-import", "--quiet"], { cwd: repo, input: `commit refs/heads/${name}\n${who}\n${data(name)}from refs/heads/${from}^0\n${lines.join("")}` });
};
const batch = (...a) => tool("batch.mjs", a);
const config = {
  protectedBranches: ["main", "Release"],
  levels: { high: ["src/money"], low: ["docs"], neverLow: ["docs/legal"], newTests: [":(glob)tests/**/*.test.mjs"] },
  checks: {
    batch: [{ name: "good", run: "node ok.mjs", mustPrint: "[1-9]\\d* passed, 0 failed", heavy: false }],
    gate: [{ name: "one", run: "node bad.mjs", heavy: false }, { name: "two", run: "node skipped.mjs", mustPrint: "[1-9]\\d* passed", heavy: false }, { name: "three", run: "node ok.mjs", heavy: false }, { name: "four", run: "node killed.mjs", heavy: false }],
  },
};

const MOVED = "a file long enough for git to see that it only moved\n";

git("init", "-q", "-b", "main");
// The last three are settings a person can have for every repository: they must not hide a change or a hook from the scripts.
fs.appendFileSync(path.join(repo, ".git", "config"), `[user]
  name = test
  email = test@example.com
[commit]
  gpgsign = false
[core]
  hooksPath = "${path.join(repo, ".git", "hooks").replaceAll("\\", "/")}"
[diff]
  ignoreSubmodules = all
[status]
  showUntrackedFiles = no
`);
fs.mkdirSync(temp);
put("factory.config.json", JSON.stringify(config));
put("ok.mjs", 'console.log("3 passed, 0 failed")');
put("bad.mjs", 'console.log("broken"); process.exit(3)');
put("killed.mjs", 'process.kill(process.pid, "SIGKILL")');
put("writes.mjs", 'import fs from "node:fs"; fs.writeFileSync(".scratch-left", "x")');
put("commits.mjs", 'import { execSync } from "node:child_process"; execSync("git commit -q --allow-empty -m more")');
put("holds.mjs", 'import fs from "node:fs"; import os from "node:os"; console.log(fs.readdirSync(os.tmpdir() + "/factory-heavy-slot").length + " in the slot")');
put("skipped.mjs", 'console.log("SKIPPED")');
put(".gitignore", ".scratch/\n");
put("src/a.txt", "a\n");
put("src/money/old.txt", MOVED);
put("docs/guide.md", `${MOVED}${MOVED}`);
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

test("a move out of a high folder is high, and so is a high folder written in another case", () => {
  branch("moved", { "src/money/old.txt": null, "docs/old.txt": MOVED });
  assert.deepEqual(levelOf(repo, "main", "moved").because, ["src/money/old.txt"]);
  branch("moved-in", { "docs/guide.md": null, "src/guide.md": `${MOVED}${MOVED}` });
  assert.deepEqual(levelOf(repo, "main", "moved-in").because, ["src/guide.md"]);
  branch("other-case", { "src/Money/fee.txt": "1" });
  assert.equal(levelOf(repo, "main", "other-case").level, "high");
});

test("a link or a submodule is never low, also when its changes are hidden", () => {
  branch("link", { "docs/link": { mode: "120000", text: "../src/money" } });
  branch("submodule", { "docs/theme": { mode: "160000", id: git("rev-parse", "main") } });
  assert.deepEqual(["link", "submodule"].map((b) => levelOf(repo, "main", b).level), ["medium", "medium"]);
});

test("what agents obey is never low, whatever the lists say", () => {
  const loose = { high: [], low: ["."] };
  branch("loose", { "factory.config.json": JSON.stringify({ ...config, levels: loose }) });
  const kit = [".claude/skills/a.md", "AGENTS.md", "CLAUDE.md", "FACTORY.md", "docs/.claude/skills/b.md", "docs/AGENTS.md", "docs/CLAUDE.md", "tools/factory/x.mjs"];
  branch("kit", Object.fromEntries([...kit, "docs/caf\u00e9.md"].map((f) => [f, "x"])), "loose");
  assert.deepEqual(levelOf(repo, "loose", "kit").because, kit);
  assert.equal(levelOf(repo, "loose", "low").level, "low"); // loose moved on since low left main: that is not low's change
});

test("lists that cannot be read stop the level", () => {
  assert.throws(() => levelOf(repo, "main", "main"), /nothing changed/);
  branch("text", { "factory.config.json": JSON.stringify({ levels: { high: "migrations" } }) });
  assert.throws(() => levelOf(repo, "text", "high"), /levels\.high .* has to be a list/);
  branch("broken", { "factory.config.json": "{" });
  assert.throws(() => levelOf(repo, "broken", "high"), /in commit \w+ is not valid JSON/);
  assert.equal(tool("level.mjs", ["nosuch", "high"]).status, 2);
});

test("without a config in the base the level comes with a warning", () => {
  branch("kitless", { "factory.config.json": null });
  git("switch", "-q", "kitless");
  put("factory.config.json", `\uFEFF${JSON.stringify({ ...config, limits: { checkOneLowPackageIn: 2, heavyJobsAtOnce: 7 } })}`);
  assert.match(tool("level.mjs", ["kitless", "high"]).stdout, /^high .*working folder\)\n {2}WARNING: kitless holds no factory\.config\.json/);
  assert.match(tool("level.mjs", ["--pick", "3"]).stdout, /full check/);
  const cwd = process.cwd();
  process.chdir(repo);
  assert.deepEqual([{}, { HEAVY_SLOTS: "2" }, { HEAVY_SLOTS: "many" }].map(slotCount), [7, 2, 7]);
  process.chdir(cwd);
  fs.rmSync(path.join(repo, "factory.config.json"));
  git("switch", "-q", "main");
});

test("a branch cannot change the lists it is judged by", () => {
  branch("cheat", { "factory.config.json": JSON.stringify({ ...config, levels: { low: ["src"] } }), "src/money/tax.txt": "0" });
  git("switch", "-q", "cheat");
  assert.equal(levelOf(repo, "main", "cheat").level, "high");
  git("switch", "-q", "main");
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
  assert.match(r.stdout, /GATE NOT GOOD at \w+, 3 red: one, two, four/);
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

test("one argument to the slot is a whole shell line, and its exit code is handed on", () => {
  const r = spawnSync(process.execPath, [path.join(here, "slot.mjs"), "--", "echo one&& node bad.mjs"], { cwd: repo, encoding: "utf8", env: { ...process.env, HEAVY_SLOT_HELD: "1" } });
  assert.match(r.stdout, /one\r?\nbroken/, r.stderr);
  assert.equal(r.status, 3);
});

test("nothing is merged into a protected branch", () => {
  git("switch", "-q", "main");
  assert.match(batch("merge", repo, "low").stdout, /will not merge into main/);
  // On a Mac or Windows disk another spelling is the same branch.
  git("switch", "-q", "-c", "release", "main");
  assert.match(batch("merge", repo, "low").stdout, /will not merge into release/);
  branch("no-list", { "factory.config.json": JSON.stringify({ checks: config.checks }) });
  git("switch", "-q", "-c", "master", "no-list");
  assert.match(batch("merge", repo, "low").stdout, /will not merge into master/);
  git("switch", "-q", "--detach", "main");
  assert.match(batch("merge", repo, "low").stdout, /no branch is checked out there/);
});

test("a folder that is not the top of a worktree is refused: git would work on the checkout around it", () => {
  git("switch", "-q", "wave");
  const at = git("rev-parse", "HEAD"), left = path.join(repo, ".scratch", "removed-worktree");
  fs.mkdirSync(left, { recursive: true });
  assert.match(batch("merge", left, "low").stdout, /is not the top folder of a worktree\nEND 1/);
  assert.match(batch("check", path.join(repo, "nosuch")).stdout, /no folder .*nosuch\nEND 1/);
  assert.equal(git("rev-parse", "HEAD"), at);
});

test("a branch that does not exist, and an option in the wrong place", () => {
  assert.match(batch("merge", repo, "nosuch").stdout, /could not merge nosuch[^]*END 1/);
  assert.match(batch("merge", repo, "low", "--trailer=x").stdout, /END 2/);
});

const withChecks = (name, checks) => {
  branch(name, { "factory.config.json": JSON.stringify({ checks }) }, "main");
  git("switch", "-q", name);
};

test("a red check after a merge leaves that merge open", () => {
  withChecks("red-after", { afterEachMerge: [{ name: "types", run: "node bad.mjs", heavy: false }], batch: config.checks.batch });
  assert.match(batch("merge", repo, "medium").stdout, /RED after medium: types\. The merge is left open\.\nEND 1/);
  git("merge", "--abort");
});

test("checks that cannot be right stop before anything is merged", () => {
  withChecks("none", { gate: [] });
  assert.match(batch("gate", repo).stdout, /names no "gate" checks[^]*END 1/);
  for (const [name, bad, said] of [["pattern", { name: "types", run: "node ok.mjs", mustPrint: "(" }, /STOPPED: Invalid regular expression/], ["no-run", { name: "types" }, /has no name or no run/]]) {
    withChecks(name, { afterEachMerge: [bad], batch: config.checks.batch });
    assert.match(batch("merge", repo, "medium").stdout, said);
    assert.equal(git("status", "--porcelain"), "");
  }
});

test("a check that leaves a file or adds a commit is not good", () => {
  withChecks("dirties", { batch: [{ name: "writes", run: "node writes.mjs", heavy: false }], gate: [{ name: "commits", run: "node commits.mjs", heavy: false }] });
  assert.match(batch("gate", repo).stdout, /NOT GOOD .* a commit was added while the checks ran/);
  assert.match(batch("check", repo).stdout, /NOT GOOD .* the checks changed files \(\.scratch-left\)/);
  fs.rmSync(path.join(repo, ".scratch-left"));
});

test("a heavy check takes one slot and gives it back; inside a slot it takes no second one", () => {
  const holds = { run: "node holds.mjs", mustPrint: "^1 in the slot" }, slot = path.join(here, "slot.mjs");
  withChecks("heavy", { batch: [{ name: "outside", ...holds }, { name: "inside", ...holds, run: `node "${slot}" -- node holds.mjs`, heavy: false }] });
  assert.match(batch("check", repo).stdout, /BATCH GOOD/);
  assert.deepEqual(fs.readdirSync(slotDir), []);
  setLight(true, { dir: slotDir });
  const r = tool("slot.mjs", ["--", process.execPath, slot, "--", process.execPath, path.join(here, "batch.mjs"), "check", repo]);
  setLight(false, { dir: slotDir });
  assert.match(r.stdout, /BATCH GOOD/, `waited for itself: ${r.stdout}${r.stderr}`);
  assert.deepEqual(fs.readdirSync(slotDir), []);
});

test("the slot hands on every argument", () => {
  const args = ["a b", 'q"x&y', "C:\\p q\\", "", "x;y", "*", "it's"];
  const r = tool("slot.mjs", ["--", "node", "-p", "JSON.stringify(process.argv.slice(1))", "--", ...args]);
  assert.deepEqual(JSON.parse(r.stdout), args, r.stderr);
});

/** What a slot in a folder of its own sees: enough memory, and processes that all live and never change. */
const machine = (name) => ({ dir: path.join(temp, name), freeBytes: () => 64 * 1024 ** 3, startOf: () => "x", alive: () => true, log: () => {} });
const entry = (dir, pid, more) => {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${String(Date.now() - 1000).padStart(15, "0")}-${pid}.json`), JSON.stringify({ pid, born: "x", started: Date.now() - 1000, command: "old", running: true, ...more }));
};
/** How often a newcomer has to wait before `free` lets it in. */
const waits = async (options, free) => {
  let n = 0;
  const release = await acquire({ slots: 1, pid: 99, ...options, sleep: async () => { if (++n === 2) free(); assert.ok(n < 9, "never let in"); } });
  release();
  return n;
};

test("a holder keeps its place while it lives, and loses it when it is gone", async () => {
  const m = machine("holders");
  const clear = () => fs.rmSync(m.dir, { recursive: true });
  const gone = { dead: { alive: (pid) => pid !== 1 }, "id used again": { startOf: () => "y" }, "from before the start of the machine": { bootedAt: Date.now() - 10 } };
  for (const [why, more] of Object.entries(gone)) {
    entry(m.dir, 1);
    assert.equal(await waits({ ...m, ...more }, clear), 0, why);
    assert.deepEqual(fs.readdirSync(m.dir), [], why);
  }
  const there = { alive: {}, "start time not readable": { startOf: (pid) => (pid === 1 ? null : "x") } };
  for (const [why, more] of Object.entries(there)) {
    entry(m.dir, 1);
    assert.equal(await waits({ ...m, ...more }, () => { clear(); fs.mkdirSync(m.dir); }), 2, why);
  }
  entry(m.dir, 1, { running: false });
  assert.equal(await waits(m, () => { clear(); fs.mkdirSync(m.dir); }), 2, "one that came first and still waits");
});

test("two that look at the same moment do not both get the last place", async () => {
  const m = machine("race");
  let looks = 0;
  // The other one starts to run between this one's look and its own start.
  const n = await waits({ ...m, freeBytes: () => { if (looks++ === 0) entry(m.dir, 1); return 64 * 1024 ** 3; } }, () => fs.readdirSync(m.dir).filter((f) => f.endsWith("-1.json")).forEach((f) => fs.rmSync(path.join(m.dir, f))));
  assert.equal(n, 2);
});

test("a command waits for free memory", async () => {
  let free = 0;
  assert.equal(await waits({ ...machine("memory"), freeBytes: () => free }, () => { free = 2 * 1024 ** 3; }), 2);
  const read = `import(${JSON.stringify(new URL("slot.mjs", import.meta.url).href)}).then((m) => console.log(m.MIN_FREE_BYTES >= 0))`;
  assert.match(execFileSync(process.execPath, ["-e", read], { encoding: "utf8", env: { ...env, HEAVY_MIN_FREE_GB: "5GB" } }), /true/); // not a number: the default, not a wait without end
});

test("what the system says about a process", () => {
  assert.equal(processAlive(process.pid), true);
  assert.equal(processAlive(process.pid, "linux", () => "1 (a) b) Z 1"), false);
  assert.notEqual(processStart(process.pid), "", "a live process never reads as gone");
  // Windows does not show everybody when its own processes started: there, but not readable.
  if (process.platform === "win32") assert.notEqual(processStart(4), "");
  // Two agents with another language or time zone have to read the same text.
  assert.deepEqual(processStart(1, "darwin", (_cmd, _args, { env: { LC_ALL, TZ } }) => ({ status: 0, stdout: `${LC_ALL} ${TZ}\n` })), "C UTC0");
});

test("light load lets one heavy command run at a time", async () => {
  const open = machine("light"), { dir } = open;
  const first = await acquire({ ...open, slots: 3, pid: 1 });
  const second = await acquire({ ...open, slots: 3, pid: 2 });
  second();
  setLight(true, { dir });
  const since = lightSince({ dir });
  assert.ok(since);
  assert.equal(setLight(true, { dir, now: () => since + 60_000 }), since);
  assert.equal(lightSince({ dir, bootedAt: since + 1 }), null);
  assert.match(statusLines(open).join("\n"), /^light load: on since .*\nrunning: 1\n.*process 1\)\nwaiting: 0$/);
  let waited = 0;
  const third = await acquire({ ...open, slots: 3, pid: 3, sleep: async () => { waited++; first(); } });
  assert.equal(waited, 1);
  third();
  assert.equal(setLight(false, { dir }), null);
});
