// The checker records its result, and "batch.mjs merge" lets only checked code in.
//   node --test copy-into-your-repo/tools/factory/check-results.test.mjs
import assert from "node:assert/strict";
import { execFile, execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { initRun, readEvents, readState, recordCheck, setLead, snapshot, updatePackage } from "./state.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = fs.mkdtempSync(path.join(os.tmpdir(), "factory-check-results-"));
after(() => fs.rmSync(root, { recursive: true, force: true }));
const { HEAVY_SLOT_HELD, FACTORY_RUN_DIR, ...env } = process.env;
const runGit = (cwd) => (...a) => execFileSync("git", a, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

/** A project with an integration worktree "run" and a led run in the main checkout. packages: { name: file it changes }. */
function project(name, packages) {
  const repo = path.join(root, name), wt = path.join(repo, ".claude", "worktrees", "run"), runDir = path.join(repo, ".factory", "runs", "2026-01-10-run");
  fs.mkdirSync(repo);
  const git = runGit(repo);
  git("init", "-q", "-b", "main");
  fs.appendFileSync(path.join(repo, ".git", "config"), "[user]\n  name = test\n  email = test@example.com\n[commit]\n  gpgsign = false\n");
  fs.writeFileSync(path.join(repo, ".gitignore"), ".scratch/\n.factory/\n.claude/\n");
  fs.writeFileSync(path.join(repo, "factory.config.json"), JSON.stringify({
    baseBranch: "main", levels: { high: ["pay"], low: ["docs"] }, checks: { batch: [{ name: "ok", run: "node -e 0", heavy: false }] },
  }));
  git("add", "-A");
  git("commit", "-q", "-m", "init");
  initRun(runDir, { run: "run", lead: "lead", session: "s1", go: "go" });
  fs.mkdirSync(path.join(runDir, "handbacks"));
  const commit = (branch, file, text) => {
    git("switch", "-q", branch);
    fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
    fs.writeFileSync(path.join(repo, file), text);
    git("add", "-A");
    git("commit", "-q", "-m", text);
    git("switch", "-q", "main");
  };
  for (const [pkg, file] of Object.entries(packages)) {
    git("branch", pkg);
    commit(pkg, file, pkg);
    updatePackage(runDir, pkg, { status: "building", branch: pkg });
    fs.writeFileSync(path.join(runDir, "handbacks", `check-${pkg}.md`), "report\n");
  }
  git("worktree", "add", "-q", "-b", "run", wt);
  const merge = (...args) => spawnSync(process.execPath, [path.join(here, "batch.mjs"), "merge", wt, ...args], { encoding: "utf8", timeout: 30_000, env });
  const merges = () => Number(git("rev-list", "--count", "--merges", "main..run"));
  return { repo, wt, runDir, git, commit, merge, merges };
}

test("only a good check on the commit of now lets a package in, and one that is not ready holds back the batch", () => {
  const p = project("results", { pay: "pay/a.txt", stale: "src/b.txt", none: "src/c.txt", partly: "src/d.txt", good: "src/e.txt" });
  recordCheck(p.runDir, "pay", { result: "holds-with-fix", faultsCaught: 3, faultsMissed: 1 });
  recordCheck(p.runDir, "good", { result: "holds" });
  recordCheck(p.runDir, "partly", { result: "partly" });
  recordCheck(p.runDir, "stale", { result: "holds" });
  p.commit("stale", "src/b.txt", "one more change");

  let r = p.merge("pay", "stale", "none", "partly", "good");
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /READY {2}pay {2}holds-with-fix at [0-9a-f]{7}/);
  assert.match(r.stdout, /STOP {3}stale {2}changed after its check/);
  assert.match(r.stdout, /STOP {3}none {2}no check recorded \(medium\)/);
  assert.match(r.stdout, /STOP {3}partly {2}the check says partly/);
  assert.match(r.stdout, /NOTHING MERGED: 3 not ready\. Run again with: pay good\nEND 1/);
  assert.equal(p.merges(), 0);

  r = p.merge("pay", "good", "--run", p.runDir);
  assert.equal(r.status, 0, r.stdout);
  assert.match(r.stdout, /BATCH GOOD/);
  assert.equal(p.merges(), 2);

  r = p.merge("pay", "good");
  assert.match(r.stdout, /pay: already in/);
});

test("a low package needs no check, unless one was started; its level comes from its files, not from the notes", () => {
  const p = project("low", { docs: "docs/a.md", picked: "docs/b.md", talked: "pay/c.txt" });
  updatePackage(p.runDir, "picked", { status: "checking" });
  updatePackage(p.runDir, "talked", { status: "building", level: "low" });
  let r = p.merge("docs", "picked", "talked");
  assert.match(r.stdout, /READY {2}docs {2}low: automatic checks only/);
  assert.match(r.stdout, /STOP {3}picked {2}its check was started/);
  assert.match(r.stdout, /STOP {3}talked {2}no check recorded \(high\)/);
  assert.equal(p.merges(), 0);
  r = p.merge("docs");
  assert.equal(r.status, 0, r.stdout);
});

test("a branch outside the run stops with --run, and is named without it; the base branch needs no check", () => {
  const p = project("outside", { pkg: "src/a.txt" });
  p.git("branch", "stranger");
  p.commit("stranger", "src/z.txt", "stranger");
  let r = p.merge("stranger", "--run", p.runDir);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /STOP {3}stranger {2}is not a package of this run/);
  r = p.merge("stranger");
  assert.equal(r.status, 0, r.stdout);
  assert.match(r.stdout, /NOTE {3}stranger {2}belongs to no run with a lead/);

  p.commit("main", "src/new.txt", "main moved");
  r = p.merge("main", "--run", p.runDir);
  assert.equal(r.status, 0, r.stdout);

  r = p.merge("pkg", "--run", path.join(root, "nowhere"));
  assert.match(r.stdout, /no state\.json in .*nowhere\nEND 1/);

  // A run that was released no longer decides.
  setLead(p.runDir, { lead: "none" });
  assert.match(p.merge("pkg").stdout, /NOTE {3}pkg/);
});

test("the run is found when a background lead keeps it in a worktree", () => {
  const p = project("background", { pkg: "src/a.txt" });
  fs.cpSync(path.join(p.repo, ".factory"), path.join(p.wt, ".factory"), { recursive: true });
  fs.rmSync(path.join(p.repo, ".factory"), { recursive: true });
  assert.match(p.merge("pkg").stdout, /STOP {3}pkg {2}no check recorded/);
});

test("a result is refused without a report, with uncommitted changes, for an unknown or merged package, or with half a count", () => {
  const p = project("refused", { pkg: "src/a.txt", gone: "src/b.txt" });
  const record = (name, o) => () => recordCheck(p.runDir, name, { result: "holds", ...o });
  assert.throws(record("other"), /no package "other"/);
  assert.throws(record("pkg", { result: "fine" }), /invalid result "fine"/);
  assert.throws(record("pkg", { faultsCaught: 3 }), /give both/);
  assert.throws(record("pkg", { faultsCaught: -1, faultsMissed: 0 }), /non-negative integer/);
  assert.throws(record("pkg", { report: "handbacks/none.md" }), /no report in/);
  p.git("branch", "-D", "gone");
  assert.throws(record("gone"), /no branch "gone"/);
  updatePackage(p.runDir, "gone", { status: "merged" });
  assert.throws(record("gone"), /already merged/);

  const wt = path.join(p.repo, ".claude", "worktrees", "pkg");
  p.git("worktree", "add", "-q", wt, "pkg");
  fs.writeFileSync(path.join(wt, "src", "a.txt"), "a fix nobody committed");
  assert.throws(record("pkg"), /not committed/);
  assert.equal(readState(p.runDir).packages.pkg.check, null);
  assert.equal(readEvents(p.runDir).filter((e) => e.type === "check").length, 0);
});

test("checkers that finish at the same moment, while the orchestrator writes too, lose nothing", async () => {
  const names = ["a", "b", "c", "d"];
  const p = project("together", Object.fromEntries(names.map((n) => [n, `src/${n}.txt`])));
  const verdicts = names.map((n, i) =>
    promisify(execFile)(process.execPath, [path.join(here, "state.mjs"), "verdict", p.runDir, n, "--result", "holds", "--faults-caught", String(i), "--faults-missed", "0"]));
  for (let i = 0; i < 20; i++) updatePackage(p.runDir, names[i % 4], { status: "checking", note: `note ${i}` });
  await Promise.all(verdicts);
  const { packages } = readState(p.runDir);
  assert.deepEqual(names.map((n) => packages[n].check.faultsCaught), [0, 1, 2, 3]);
  assert.deepEqual(names.map((n) => packages[n].status), Array(4).fill("checking"));
  assert.equal(readEvents(p.runDir).filter((e) => e.type === "check").length, 4);
});

test("the snapshot names a package that changed after its check, and one that was merged without any", () => {
  const p = project("snapshot", { moved: "src/a.txt", skipped: "src/b.txt" });
  recordCheck(p.runDir, "moved", { result: "holds" });
  p.commit("moved", "src/a.txt", "later");
  updatePackage(p.runDir, "skipped", { status: "merged", level: "medium" });
  const { discrepancies } = snapshot(p.runDir, { repo: p.repo });
  assert.ok(discrepancies.some((d) => /"moved" changed after its check/.test(d)), discrepancies.join("\n"));
  assert.ok(discrepancies.some((d) => /"skipped" is "merged".*no check is recorded/.test(d)), discrepancies.join("\n"));
});
