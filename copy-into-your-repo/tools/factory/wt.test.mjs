// Tests for tools/factory/wt.mjs. Run: node --test copy-into-your-repo/tools/factory/wt.test.mjs
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { cleanupWorktrees, createWorktree, listWorktrees } from "./wt.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = fs.mkdtempSync(path.join(os.tmpdir(), "factory-wt-test-"));
after(() => fs.rmSync(repo, { recursive: true, force: true }));

const git = (cwd, ...args) =>
  execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

git(repo, "init", "-q", "-b", "main");
fs.appendFileSync(path.join(repo, ".git", "config"), `[user]\n  name = test\n  email = test@example.com\n[commit]\n  gpgsign = false\n`);
fs.writeFileSync(path.join(repo, ".gitignore"), ".scratch/\n.claude/worktrees/\n");
fs.writeFileSync(path.join(repo, "README.md"), "hello\n");
git(repo, "add", "-A");
git(repo, "commit", "-q", "-m", "init");

test("createWorktree creates an isolated --no-track worktree and listWorktrees reports it", () => {
  const created = createWorktree({ root: repo, name: "pkg-a", from: "main" });
  assert.ok(fs.existsSync(created.path));
  assert.equal(git(created.path, "branch", "--show-current"), "pkg-a");
  // --no-track means no upstream config
  assert.throws(() => git(created.path, "config", "--get", "branch.pkg-a.merge"));

  const listed = listWorktrees({ root: repo });
  assert.equal(listed.length, 1);
  assert.equal(listed[0].name, "pkg-a");
  assert.deepEqual(listed[0].dirty, []);
});

test("createWorktree rejects unsafe names and duplicate branches", () => {
  assert.throws(() => createWorktree({ root: repo, name: "../escape", from: "main" }), /unsafe worktree name/);
  assert.throws(() => createWorktree({ root: repo, name: "pkg-a", from: "main" }), /already exists/);
});

test("cleanupWorktrees refuses dirty worktrees and unmerged branches, removes merged clean ones", () => {
  const pkgPath = path.join(repo, ".claude", "worktrees", "pkg-a");

  // 1. Dirty worktree is skipped
  fs.writeFileSync(path.join(pkgPath, "feature.txt"), "work\n");
  let res = cleanupWorktrees({ root: repo, names: ["pkg-a"], mergedInto: "main" });
  assert.equal(res[0].status, "skipped");
  assert.match(res[0].reason, /dirty worktree/);

  // 2. Committed but unmerged branch is skipped
  git(pkgPath, "add", "feature.txt");
  git(pkgPath, "commit", "-q", "-m", "add feature");
  res = cleanupWorktrees({ root: repo, names: ["pkg-a"], mergedInto: "main" });
  assert.equal(res[0].status, "skipped");
  assert.match(res[0].reason, /not merged into main/);

  // 3. After merging into main, cleanup removes worktree and branch
  git(repo, "merge", "--no-ff", "pkg-a", "-m", "merge pkg-a");
  res = cleanupWorktrees({ root: repo, names: ["pkg-a"], mergedInto: "main" });
  assert.equal(res[0].status, "removed");
  assert.ok(!fs.existsSync(pkgPath));
  assert.equal(listWorktrees({ root: repo }).length, 0);
});

test("CLI create, list, and cleanup work end-to-end", () => {
  const run = (args) => spawnSync(process.execPath, [path.join(here, "wt.mjs"), ...args], { cwd: repo, encoding: "utf8" });

  const c = run(["create", "pkg-cli", "--from", "main", "--root", repo]);
  assert.equal(c.status, 0, c.stderr);
  assert.match(c.stdout.trim(), /pkg-cli$/);

  const l = run(["list", "--root", repo]);
  assert.equal(l.status, 0, l.stderr);
  assert.match(l.stdout, /pkg-cli\tpkg-cli\t[0-9a-f]+\tclean/);

  const cl = run(["cleanup", "pkg-cli", "--merged-into", "main", "--root", repo]);
  assert.equal(cl.status, 0, cl.stderr);
  assert.match(cl.stdout, /REMOVED\s+pkg-cli/);
});
