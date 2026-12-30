// Tests for tools/factory/state.mjs. node --test copy-into-your-repo/tools/factory/state.test.mjs
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { initRun, readEvents, readState, recordCheck, setLead, snapshot, summary, updatePackage } from "./state.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = fs.mkdtempSync(path.join(os.tmpdir(), "factory-state-test-"));
after(() => fs.rmSync(root, { recursive: true, force: true }));

let cliFolder = root;
const cli = (...args) =>
  spawnSync(process.execPath, [path.join(here, "state.mjs"), ...args], {
    cwd: cliFolder,
    encoding: "utf8",
    timeout: 15_000,
  });

const makeRunDir = (name) => path.join(root, name);
const checked = (runDir, name, repo, check) => {
  fs.mkdirSync(path.join(runDir, "handbacks"), { recursive: true });
  fs.writeFileSync(path.join(runDir, "handbacks", `check-${name}.md`), "report\n");
  return recordCheck(runDir, name, { repo, ...check });
};

function makeGitRepo(name) {
  const dir = path.join(root, name);
  fs.mkdirSync(dir, { recursive: true });
  const git = (...a) => execFileSync("git", a, { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  git("init", "-q", "-b", "main");
  fs.appendFileSync(
    path.join(dir, ".git", "config"),
    "[user]\n  name = test\n  email = test@example.com\n[commit]\n  gpgsign = false\n"
  );
  fs.writeFileSync(path.join(dir, "README.md"), "start\n");
  git("add", "-A");
  git("commit", "-q", "-m", "init");
  return { dir, git };
}

test("init creates state.json and events.jsonl, and refuses to overwrite an existing run", () => {
  const runDir = makeRunDir("run-init");
  const t0 = "2026-01-10T10:00:00.000Z";
  const state = initRun(runDir, {
    run: "wave-1",
    lead: "alice",
    session: "sess-1",
    go: "Ship P1 through P4",
    base: "v2-hardening",
    now: () => t0,
  });

  assert.equal(state.run, "wave-1");
  assert.equal(state.lead, "alice");
  assert.equal(state.session, "sess-1");
  assert.equal(state.base, "v2-hardening");
  assert.equal(state.go, "Ship P1 through P4");
  assert.equal(state.createdAt, t0);
  assert.deepEqual(state.packages, {});

  assert.deepEqual(readState(runDir), state);
  const events = readEvents(runDir);
  assert.equal(events.length, 1);
  assert.equal(events[0].type, "init");
  assert.equal(events[0].ts, t0);
  assert.equal(events[0].run, "wave-1");

  // Re-initializing must fail and leave existing state intact.
  assert.throws(
    () => initRun(runDir, { run: "wave-2", lead: "bob", session: "sess-2", go: "Other" }),
    /already exists/i
  );
  assert.equal(readState(runDir).run, "wave-1");
  assert.equal(readEvents(runDir).length, 1);
  // No leftover temp files.
  assert.deepEqual(fs.readdirSync(runDir).filter((f) => f.endsWith(".tmp")), []);
});

test("package tracks lifecycle transitions, timestamps, metrics, and rejects invalid inputs", () => {
  const runDir = makeRunDir("run-pkg");
  initRun(runDir, {
    run: "wave-2",
    lead: "alice",
    session: "s1",
    go: "Build state tool",
    now: () => "2026-01-10T10:00:00.000Z",
  });

  const p1 = updatePackage(runDir, "p4-state", {
    status: "planned",
    branch: "p4-state",
    level: "medium",
    now: () => "2026-01-10T10:05:00.000Z",
  });
  assert.equal(p1.status, "planned");
  assert.equal(p1.startedAt, "2026-01-10T10:05:00.000Z");
  assert.equal(p1.mergedAt, null);

  updatePackage(runDir, "p4-state", {
    status: "building",
    note: "started coding",
    now: () => "2026-01-10T10:10:00.000Z",
  });
  updatePackage(runDir, "p4-state", {
    status: "checking",
    round: 1,
    now: () => "2026-01-10T10:20:00.000Z",
  });
  updatePackage(runDir, "p4-state", {
    status: "sent-back",
    round: 1,
    note: "fix edge case",
    now: () => "2026-01-10T10:25:00.000Z",
  });
  const merged = updatePackage(runDir, "p4-state", {
    status: "merged",
    round: 2,
    now: () => "2026-01-10T10:35:00.000Z",
  });

  assert.equal(merged.status, "merged");
  assert.equal(merged.branch, "p4-state");
  assert.equal(merged.level, "medium");
  assert.equal(merged.rounds, 2);
  assert.equal(merged.startedAt, "2026-01-10T10:05:00.000Z");
  assert.equal(merged.mergedAt, "2026-01-10T10:35:00.000Z");
  assert.equal(merged.note, "fix edge case");

  // Validation errors
  assert.throws(() => updatePackage(runDir, "p4-state", { status: "shipped" }), /invalid status/i);
  assert.throws(() => updatePackage(runDir, "p4-state", { status: "building", level: "extreme" }), /invalid level/i);
  assert.throws(() => updatePackage(runDir, "p4-state", { status: "building", round: -1 }), /non-negative integer/i);

  // Append-only events.jsonl integrity: 1 init + 5 valid package updates (failed updates must not append).
  const events = readEvents(runDir);
  assert.equal(events.length, 6);
  assert.deepEqual(
    events.map((e) => `${e.type}:${e.status ?? ""}`),
    ["init:", "package:planned", "package:building", "package:checking", "package:sent-back", "package:merged"]
  );
});

test("lead supports handoff and release with none, logging each change to events.jsonl", () => {
  const runDir = makeRunDir("run-lead");
  initRun(runDir, {
    run: "wave-3",
    lead: "alice",
    session: "s1",
    go: "Handover test",
    now: () => "2026-01-10T10:00:00.000Z",
  });

  const handed = setLead(runDir, { lead: "bob", session: "s2", now: () => "2026-01-10T11:00:00.000Z" });
  assert.equal(handed.lead, "bob");
  assert.equal(handed.session, "s2");
  assert.equal(handed.leadSince, "2026-01-10T11:00:00.000Z");

  const released = setLead(runDir, { lead: "none", now: () => "2026-01-10T12:00:00.000Z" });
  assert.equal(released.lead, null);
  assert.equal(released.session, null);
  assert.equal(released.leadSince, "2026-01-10T12:00:00.000Z");

  const events = readEvents(runDir);
  assert.equal(events.length, 3);
  assert.equal(events[1].type, "lead");
  assert.equal(events[1].lead, "bob");
  assert.equal(events[1].previousLead, "alice");
  assert.equal(events[2].type, "lead");
  assert.equal(events[2].lead, null);
  assert.equal(events[2].previousLead, "bob");
});

test("snapshot generates deterministic RESUME.md, inspects live git worktrees, and reports discrepancies", () => {
  const { dir: repo, git } = makeGitRepo("repo-snap");
  const runDir = makeRunDir("run-snap");

  // Create branches and worktrees in the temp git repo:
  // 1) pkg-merged: branch actually merged into main (no discrepancy)
  git("switch", "-q", "-c", "pkg-merged", "main");
  fs.writeFileSync(path.join(repo, "merged.txt"), "ok\n");
  git("add", "merged.txt");
  git("commit", "-q", "-m", "merged work");
  git("switch", "-q", "main");
  git("merge", "-q", "--no-ff", "pkg-merged", "-m", "Merge pkg-merged");

  // 2) pkg-unmerged: branch has commits NOT merged into main, but state.json claims merged (discrepancy!)
  git("switch", "-q", "-c", "pkg-unmerged", "main");
  fs.writeFileSync(path.join(repo, "unmerged.txt"), "pending\n");
  git("add", "unmerged.txt");
  git("commit", "-q", "-m", "unmerged work");
  git("switch", "-q", "main");

  // 3) pkg-active: active worktree for a building package (no discrepancy)
  const wtActive = path.join(root, "wt-active");
  git("worktree", "add", "-q", "-b", "pkg-active", wtActive, "main");

  // 4) wt-stray: untracked worktree not in state.json (discrepancy!)
  const wtStray = path.join(root, "wt-stray");
  git("worktree", "add", "-q", "-b", "stray-branch", wtStray, "main");

  initRun(runDir, {
    run: "wave-snap",
    lead: "carol",
    session: "sess-9",
    go: "Verify snapshot accuracy",
    base: "main",
    now: () => "2026-01-10T10:00:00.000Z",
  });
  updatePackage(runDir, "a-merged", {
    status: "merged",
    branch: "pkg-merged",
    level: "low",
    round: 1,
    now: () => "2026-01-10T10:15:00.000Z",
  });
  updatePackage(runDir, "b-fake-merged", { status: "checking", branch: "pkg-unmerged", now: () => "2026-01-10T10:20:00.000Z" });
  checked(runDir, "b-fake-merged", repo, { result: "holds", faultsCaught: 4, faultsMissed: 1 });
  updatePackage(runDir, "b-fake-merged", {
    status: "merged",
    level: "high",
    round: 2,
    now: () => "2026-01-10T10:20:00.000Z",
  });
  updatePackage(runDir, "c-building", {
    status: "building",
    branch: "pkg-active",
    level: "medium",
    now: () => "2026-01-10T10:10:00.000Z",
  });
  updatePackage(runDir, "d-ghost", {
    status: "building",
    branch: "no-such-branch",
    level: "medium",
    now: () => "2026-01-10T10:12:00.000Z",
  });

  const snapTime = () => "2026-01-10T10:30:00.000Z";
  const first = snapshot(runDir, { repo, now: snapTime });
  const second = snapshot(runDir, { repo, now: snapTime });

  // Deterministic output
  assert.equal(first.markdown, second.markdown);
  assert.equal(fs.readFileSync(path.join(runDir, "RESUME.md"), "utf8"), first.markdown);

  // Required header & sections
  assert.ok(first.markdown.startsWith("Lead: carol (session sess-9) since 2026-01-10T10:00:00.000Z\n"));
  assert.match(first.markdown, /## The Go\n> Verify snapshot accuracy/);
  assert.match(first.markdown, /## Live Git State/);
  assert.match(first.markdown, /Current branch: `main`/);
  assert.match(first.markdown, /pkg-active/);
  assert.match(first.markdown, /## Packages/);
  assert.match(first.markdown, /\| a-merged \| merged \| low \| - \| pkg-merged \| 1 \| - \| 0\.0 \|/);
  assert.match(first.markdown, /\| b-fake-merged \| merged \| high \| holds @ [0-9a-f]{7} \| pkg-unmerged \| 2 \| 4\/1 \|/);
  assert.match(first.markdown, /\| c-building \| building \| medium \| - \| pkg-active \| 0 \| - \| 20\.0 \|/);

  // Discrepancies detected
  assert.equal(first.discrepancies.length, 3, first.discrepancies.join("\n"));
  assert.ok(first.discrepancies.some((d) => d.includes("b-fake-merged") && d.includes("not merged")));
  assert.ok(first.discrepancies.some((d) => d.includes("d-ghost") && d.includes("does not exist")));
  assert.ok(first.discrepancies.some((d) => d.includes("stray-branch") && d.includes("not tracked")));
});

test("snapshot handles a freshly initialized git repo with unborn HEAD (0 commits)", () => {
  const emptyRepo = path.join(root, "repo-unborn");
  fs.mkdirSync(emptyRepo, { recursive: true });
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: emptyRepo, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

  const runDir = makeRunDir("run-unborn");
  initRun(runDir, {
    run: "wave-unborn",
    lead: "alice",
    session: "s-0",
    go: "Bootstrap empty repo",
    base: "main",
    now: () => "2026-01-10T10:00:00.000Z",
  });

  const res = snapshot(runDir, { repo: emptyRepo, now: () => "2026-01-10T10:05:00.000Z" });
  assert.equal(res.git.branch, "main");
  assert.equal(res.git.head, "(unborn)");
  assert.equal(res.git.mergedBranches.size, 0);
  assert.deepEqual(res.discrepancies, []);
  assert.match(res.markdown, /- HEAD: `\(unborn\)`/);
});

test("summary computes metrics across all statuses and averages merged durations", () => {
  const { dir: repo, git } = makeGitRepo("repo-summary");
  git("branch", "p1");
  git("branch", "p2");
  const runDir = makeRunDir("run-summary");
  initRun(runDir, {
    run: "wave-metrics",
    lead: "dan",
    session: "s-42",
    go: "Measure everything",
    now: () => "2026-01-10T10:00:00.000Z",
  });

  // p1: merged in 20 min, 2 rounds, 3 caught, 1 missed
  updatePackage(runDir, "p1", { status: "building", now: () => "2026-01-10T10:00:00.000Z" });
  checked(runDir, "p1", repo, { result: "holds", faultsCaught: 3, faultsMissed: 1 });
  updatePackage(runDir, "p1", { status: "merged", round: 2, now: () => "2026-01-10T10:20:00.000Z" });

  // p2: merged in 40 min, 1 round, 1 caught, 0 missed
  updatePackage(runDir, "p2", { status: "building", now: () => "2026-01-10T10:10:00.000Z" });
  checked(runDir, "p2", repo, { result: "holds-with-fix", faultsCaught: 1, faultsMissed: 0 });
  updatePackage(runDir, "p2", { status: "merged", round: 1, now: () => "2026-01-10T10:50:00.000Z" });

  // p3: checking, 1 round, nothing recorded yet
  updatePackage(runDir, "p3", { status: "checking", round: 1, now: () => "2026-01-10T10:45:00.000Z" });

  // p4: dropped
  updatePackage(runDir, "p4", { status: "dropped", now: () => "2026-01-10T10:55:00.000Z" });

  const { text, metrics } = summary(runDir, { now: () => "2026-01-10T11:00:00.000Z" });
  assert.equal(metrics.run, "wave-metrics");
  assert.equal(metrics.elapsedMinutes, 60);
  assert.equal(metrics.byStatus.merged, 2);
  assert.equal(metrics.byStatus.checking, 1);
  assert.equal(metrics.byStatus.dropped, 1);
  assert.equal(metrics.byStatus.building, 0);
  assert.equal(metrics.totalRounds, 4);
  assert.equal(metrics.totalFaultsCaught, 4);
  assert.equal(metrics.totalFaultsMissed, 1);
  assert.equal(metrics.avgMergedMinutes, 30);

  assert.match(text, /Run:\s+wave-metrics/);
  assert.match(text, /Elapsed:\s+60\.0m/);
  assert.match(text, /merged=2/);
  assert.match(text, /Checker rounds:\s+4/);
  assert.match(text, /Faults:\s+4 caught, 1 missed/);
  assert.match(text, /Avg merged:\s+30\.0m/);
});

test("CLI executes init, package, verdict, lead, snapshot, summary and returns exit 2 on invalid input", () => {
  const { dir: repo, git } = makeGitRepo("repo-cli");
  git("branch", "p1-feat");
  cliFolder = repo;
  const runDir = path.join(repo, ".factory", "runs", "run-cli");

  let r = cli("init", runDir, "--run", "cli-wave", "--lead", "eve", "--session", "cli-1", "--go", "CLI end-to-end", "--base", "main");
  assert.equal(r.status, 0, r.stderr);

  r = cli("package", runDir, "p1", "--status", "building", "--branch", "p1-feat", "--level", "low", "--note", "working");
  assert.equal(r.status, 0, r.stderr);

  fs.writeFileSync(path.join(runDir, "report.md"), "report\n");
  r = cli("verdict", runDir, "p1", "--result", "holds", "--faults-caught", "2", "--faults-missed", "0", "--report", "report.md");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Recorded "p1": holds at [0-9a-f]{7}/);

  r = cli("package", runDir, "p1", "--status", "merged", "--round", "1");
  assert.equal(r.status, 0, r.stderr);

  // The counts come from the checker's result, not from the orchestrator's memory.
  r = cli("package", runDir, "p1", "--status", "merged", "--faults-caught", "9");
  assert.equal(r.status, 2);
  assert.match(r.stderr, /unknown option/i);

  r = cli("lead", runDir, "--lead", "none");
  assert.equal(r.status, 0, r.stderr);

  r = cli("snapshot", runDir);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(fs.readFileSync(path.join(runDir, "RESUME.md"), "utf8").startsWith("Lead: none (session none) since "));

  r = cli("summary", runDir);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Run:\s+cli-wave/);
  assert.match(r.stdout, /Faults:\s+2 caught, 0 missed/);

  // Invalid status via CLI exits with code 2.
  const bad = cli("package", runDir, "p2", "--status", "bogus");
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /invalid status/i);

  // Unknown flag via CLI exits with code 2.
  const unknown = cli("summary", runDir, "--nope");
  assert.equal(unknown.status, 2);
  assert.match(unknown.stderr, /unknown option/i);
});
