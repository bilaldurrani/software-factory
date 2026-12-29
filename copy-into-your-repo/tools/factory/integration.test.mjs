// Cross-package integration tests: verifies state.mjs, guard.mjs, wt.mjs, and batch.mjs working together
// the way a real factory run executes them.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { evaluate } from "./guard.mjs";
import { initRun, snapshot, updatePackage } from "./state.mjs";
import { cleanupWorktrees, createWorktree } from "./wt.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = fs.mkdtempSync(path.join(os.tmpdir(), "factory-integration-"));
after(() => fs.rmSync(repo, { recursive: true, force: true }));

const git = (cwd, ...args) =>
  execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

const baseConfig = {
  baseBranch: "main",
  protectedBranches: ["main"],
  runsFolder: ".factory/runs",
  levels: { high: ["src/money"], holdout: ["tests/holdout"] },
  checks: {
    batch: [{ name: "ok", run: "node ok.mjs", heavy: false }],
    gate: [{ name: "ok", run: "node ok.mjs", heavy: false }],
  },
};

git(repo, "init", "-q", "-b", "main");
fs.appendFileSync(path.join(repo, ".git", "config"), `[user]\n  name = test\n  email = test@example.com\n[commit]\n  gpgsign = false\n`);
fs.writeFileSync(path.join(repo, ".gitignore"), ".scratch/\n.factory/\n.claude/worktrees/\n");
fs.writeFileSync(path.join(repo, "factory.config.json"), JSON.stringify(baseConfig, null, 2));
fs.writeFileSync(path.join(repo, "ok.mjs"), 'console.log("ok");\n');
fs.mkdirSync(path.join(repo, "tests", "holdout"), { recursive: true });
fs.writeFileSync(path.join(repo, "tests", "holdout", "secret.test.mjs"), "// holdout\n");
git(repo, "add", "-A");
git(repo, "commit", "-q", "-m", "init");

test("state.mjs init + guard.mjs: real lead is NOT locked out, while a builder subagent sharing the lead session IS blocked", () => {
  // Create an older stale run folder that never released its lead, plus a newer active run
  const staleRun = path.join(repo, ".factory", "runs", "2026-12-01-stale");
  initRun(staleRun, { run: "stale", lead: "old-lead", session: "sess-stale-000", go: "Old", base: "main" });

  const runDir = path.join(repo, ".factory", "runs", "2026-12-30-demo");
  initRun(runDir, {
    run: "demo-wave",
    lead: "lead-chat-w2",
    session: "sess-real-lead-999",
    go: "Ship P1",
    base: "main",
  });

  // Lead works inside its own background worktree under .claude/worktrees/
  const leadWt = createWorktree({ root: repo, name: "demo-wave-w2", from: "main" });
  const builderWt = createWorktree({ root: repo, name: "pkg-builder-1", from: "main" });

  // 1. Real lead (no agent_id) CAN run batch.mjs merge and edit skills (newest run folder wins over stale run)
  const mergeRes = evaluate(
    {
      tool_name: "Bash",
      tool_input: { command: "node tools/factory/batch.mjs merge . pkg-1" },
      cwd: leadWt.path,
      session_id: "sess-real-lead-999",
    },
    { config: baseConfig, env: {} },
  );
  assert.equal(mergeRes.allow, true, `real lead was blocked: ${mergeRes.reason}`);

  const skillEdit = evaluate(
    {
      tool_name: "Edit",
      tool_input: { file_path: path.join(leadWt.path, ".claude", "skills", "factory", "SKILL.md") },
      cwd: leadWt.path,
      session_id: "sess-real-lead-999",
    },
    { config: baseConfig, env: {} },
  );
  assert.equal(skillEdit.allow, true, `lead in worktree treated as builder: ${skillEdit.reason}`);

  // 2. Builder subagent sharing the EXACT SAME session_id as the lead (with agent_id) IS BLOCKED from all 5 actions
  const subBase = { cwd: builderWt.path, session_id: "sess-real-lead-999", agent_id: "agent-builder-42" };
  assert.equal(evaluate({ ...subBase, tool_name: "Bash", tool_input: { command: "git push origin HEAD:main" } }, { config: baseConfig, env: {} }).allow, false);
  assert.equal(evaluate({ ...subBase, tool_name: "Bash", tool_input: { command: "git stash" } }, { config: baseConfig, env: {} }).allow, false);
  assert.equal(evaluate({ ...subBase, tool_name: "Bash", tool_input: { command: "git reset --hard HEAD~1" } }, { config: baseConfig, env: {} }).allow, false);
  assert.equal(evaluate({ ...subBase, tool_name: "Edit", tool_input: { file_path: path.join(builderWt.path, "factory.config.json") } }, { config: baseConfig, env: {} }).allow, false);
  assert.equal(evaluate({ ...subBase, tool_name: "Bash", tool_input: { command: "node tools/factory/batch.mjs merge . pkg-1" } }, { config: baseConfig, env: {} }).allow, false);
  assert.equal(evaluate({ ...subBase, tool_name: "Read", tool_input: { file_path: path.join(builderWt.path, "tests", "holdout", "secret.test.mjs") } }, { config: baseConfig, env: {} }).allow, false);

  // 3. A DIFFERENT session IS blocked from running batch.mjs merge
  const impostor = evaluate(
    {
      tool_name: "Bash",
      tool_input: { command: "node tools/factory/batch.mjs merge . pkg-1" },
      cwd: leadWt.path,
      session_id: "sess-other-chat-111",
    },
    { config: baseConfig, env: {} },
  );
  assert.equal(impostor.allow, false);
  assert.match(impostor.reason, /sess-real-lead-999/);

  cleanupWorktrees({ root: repo, names: ["demo-wave-w2", "pkg-builder-1"], mergedInto: "main" });
});

test("guard.mjs allows Claude memory and scratch writes, allows checker reading holdouts, and blocks Grep/PowerShell/subshell .env.local", () => {
  const pkgWt = createWorktree({ root: repo, name: "pkg-check", from: "main" });

  // 1. Claude saving to ~/.claude/projects/.../memory/ and scratch/tmpdir is allowed
  const fakeClaudeHome = path.join(repo, ".scratch", "fake-claude-home");
  const memPath = path.join(fakeClaudeHome, "projects", "proj", "memory", "notes.md");
  const memWrite = evaluate(
    { tool_name: "Write", tool_input: { file_path: memPath }, cwd: pkgWt.path },
    { config: baseConfig, env: { CLAUDE_CONFIG_DIR: fakeClaudeHome } },
  );
  assert.equal(memWrite.allow, true, `Claude memory write blocked: ${memWrite.reason}`);

  const scratchWrite = evaluate(
    { tool_name: "Write", tool_input: { file_path: path.join(repo, ".scratch", "notes.txt") }, cwd: pkgWt.path },
    { config: baseConfig, env: {} },
  );
  assert.equal(scratchWrite.allow, true, `repo .scratch write blocked: ${scratchWrite.reason}`);

  const tmpWrite = evaluate(
    { tool_name: "Write", tool_input: { file_path: path.join(os.tmpdir(), "claude", "factory-scratch-note.txt") }, cwd: pkgWt.path },
    { config: baseConfig, env: {} },
  );
  assert.equal(tmpWrite.allow, true, `os.tmpdir write blocked: ${tmpWrite.reason}`);

  // 2. Checker subagent (agent_type="checker" or FACTORY_ROLE=checker) CAN read holdout tests, but cannot merge
  const checkerRead = evaluate(
    {
      tool_name: "Read",
      tool_input: { file_path: path.join(pkgWt.path, "tests", "holdout", "secret.test.mjs") },
      cwd: pkgWt.path,
      session_id: "sess-real-lead-999",
      agent_id: "agent-checker-7",
      agent_type: "factory-checker",
    },
    { config: baseConfig, env: {} },
  );
  assert.equal(checkerRead.allow, true, `checker blocked from holdout: ${checkerRead.reason}`);

  const checkerMerge = evaluate(
    {
      tool_name: "Bash",
      tool_input: { command: "node tools/factory/batch.mjs merge . pkg-check" },
      cwd: pkgWt.path,
      session_id: "sess-real-lead-999",
      agent_id: "agent-checker-7",
      agent_type: "factory-checker",
    },
    { config: baseConfig, env: {} },
  );
  assert.equal(checkerMerge.allow, false);

  // 3. Grep, PowerShell, and subshell $(cat .env.local) / `cat .env` are blocked
  assert.equal(evaluate({ tool_name: "Grep", tool_input: { path: path.join(pkgWt.path, ".env.local"), pattern: "SECRET" }, cwd: pkgWt.path }, { config: baseConfig, env: {} }).allow, false);
  assert.equal(evaluate({ tool_name: "PowerShell", tool_input: { command: "Get-Content .env.local" }, cwd: pkgWt.path }, { config: baseConfig, env: {} }).allow, false);
  assert.equal(evaluate({ tool_name: "Bash", tool_input: { command: "echo $(cat .env.local)" }, cwd: pkgWt.path }, { config: baseConfig, env: {} }).allow, false);
  assert.equal(evaluate({ tool_name: "Bash", tool_input: { command: "echo `cat .env`" }, cwd: pkgWt.path }, { config: baseConfig, env: {} }).allow, false);

  cleanupWorktrees({ root: repo, names: ["pkg-check"], mergedInto: "main" });
});

test("state.mjs snapshot preserves hand-written notes in RESUME.md", () => {
  const runDir = path.join(repo, ".factory", "runs", "2026-12-30-preserve");
  initRun(runDir, { run: "preserve-test", lead: "lead-1", session: "s-1", go: "Build X", base: "main" });
  const resumePath = path.join(runDir, "RESUME.md");

  // Write hand-crafted notes before snapshot
  const manualNotes = "Lead: old (session old) since 2026-01-01\n\n## Work Order\n1. Do NOT touch billing.\n";
  fs.writeFileSync(resumePath, manualNotes, "utf8");

  updatePackage(runDir, "p1", { status: "building", level: "high", branch: "p1" });
  snapshot(runDir, { repo });
  const first = fs.readFileSync(resumePath, "utf8");
  assert.match(first, /^Lead: lead-1 \(session s-1\)/);
  assert.match(first, /## Work Order\n1\. Do NOT touch billing\./);
  assert.match(first, /<!-- factory:state:start -->/);

  // Re-running snapshot updates state block while still preserving manual notes
  updatePackage(runDir, "p1", { status: "merged", level: "high", branch: "p1" });
  snapshot(runDir, { repo });
  const second = fs.readFileSync(resumePath, "utf8");
  assert.match(second, /## Work Order\n1\. Do NOT touch billing\./);
  assert.match(second, /\| p1 \| merged \|/);
  assert.equal(second.match(/<!-- factory:state:start -->/g).length, 1);
});

test("batch.mjs check does not block an honest branch when main updates its checks later", () => {
  const honestWt = createWorktree({ root: repo, name: "honest-branch", from: "main" });
  fs.writeFileSync(path.join(honestWt.path, "feature.txt"), "honest work\n");
  git(honestWt.path, "add", "feature.txt");
  git(honestWt.path, "commit", "-q", "-m", "honest feature");

  // Meanwhile, main updates its checks
  const updatedMainConfig = {
    ...baseConfig,
    checks: {
      batch: [{ name: "ok", run: "node ok.mjs", heavy: false }, { name: "extra", run: "node ok.mjs", heavy: false }],
      gate: [{ name: "ok", run: "node ok.mjs", heavy: false }],
    },
  };
  fs.writeFileSync(path.join(repo, "factory.config.json"), JSON.stringify(updatedMainConfig, null, 2));
  git(repo, "add", "factory.config.json");
  git(repo, "commit", "-q", "-m", "main adds extra check");

  // Running batch.mjs check on honest-branch must succeed (branch never tampered with factory.config.json)
  const r = spawnSync(process.execPath, [path.join(here, "batch.mjs"), "check", honestWt.path], {
    cwd: repo,
    encoding: "utf8",
  });
  assert.equal(r.status, 0, `honest branch blocked after main updated checks:\n${r.stdout}\n${r.stderr}`);
  assert.match(r.stdout, /BATCH GOOD/);

  // Merging main (baseBranch) into honest-branch to catch up with main's updated checks must also succeed
  const m = spawnSync(process.execPath, [path.join(here, "batch.mjs"), "merge", honestWt.path, "main"], {
    cwd: repo,
    encoding: "utf8",
  });
  assert.equal(m.status, 0, `merging main into integration branch was blocked:\n${m.stdout}\n${m.stderr}`);
  assert.match(m.stdout, /BATCH GOOD/);

  git(repo, "worktree", "remove", honestWt.path);
  git(repo, "branch", "-D", "honest-branch");
});
