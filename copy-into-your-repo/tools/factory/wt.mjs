// Worktree plumbing for factory runs: create isolated worktrees with --no-track, list their state, and safely clean up merged ones.
//   node tools/factory/wt.mjs create  <name> --from <ref> [--root <repo>]
//   node tools/factory/wt.mjs list    [--root <repo>]
//   node tools/factory/wt.mjs cleanup <name>... --merged-into <ref> [--root <repo>]
import fs from "node:fs";
import path from "node:path";
import { git, isEntry } from "./config.mjs";

const USAGE = `usage: node tools/factory/wt.mjs create <name> --from <ref> [--root <repo>]
       node tools/factory/wt.mjs list [--root <repo>]
       node tools/factory/wt.mjs cleanup <name>... --merged-into <ref> [--root <repo>]`;

const SAFE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

function real(p) {
  let out = path.resolve(p);
  try {
    out = fs.realpathSync.native(out);
  } catch {
    // Not on disk yet: keep resolved path.
  }
  return process.platform === "win32" ? out.toLowerCase() : out;
}

export function mainCheckout(cwd) {
  const common = path.resolve(cwd, git(cwd, "rev-parse", "--git-common-dir"));
  const dir = path.dirname(common);
  try {
    return fs.realpathSync.native(dir);
  } catch {
    return dir;
  }
}

export function worktreePath(root, name) {
  if (!SAFE_NAME.test(name) || name.includes("..")) {
    throw new Error(`unsafe worktree name "${name}": use letters, digits, ".", "_" or "-"`);
  }
  return path.join(root, ".claude", "worktrees", name);
}

function dirtyFiles(wtDir) {
  const raw = git(wtDir, "status", "--porcelain", "--untracked-files=normal");
  if (!raw) return [];
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim().replace(/^\S+\s+/, ""))
    .filter((f) => f && !f.startsWith(".scratch/"));
}

function branchExists(root, name) {
  try {
    git(root, "show-ref", "--verify", "--quiet", `refs/heads/${name}`);
    return true;
  } catch {
    return false;
  }
}

function isMergedInto(root, branch, targetRef) {
  try {
    git(root, "merge-base", "--is-ancestor", branch, targetRef);
    return true;
  } catch {
    return false;
  }
}

export function createWorktree({ root, name, from }) {
  if (!from) throw new Error("create requires --from <ref>");
  const mainRoot = mainCheckout(root);
  const target = worktreePath(mainRoot, name);
  if (fs.existsSync(target)) throw new Error(`worktree folder already exists: ${target}`);
  if (branchExists(mainRoot, name)) throw new Error(`branch already exists: ${name}`);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  git(mainRoot, "worktree", "add", "--no-track", "-b", name, target, from);
  return { name, branch: name, path: target, from };
}

export function listWorktrees({ root }) {
  const mainRoot = mainCheckout(root);
  const wtBase = path.join(mainRoot, ".claude", "worktrees");
  const baseNorm = real(wtBase) + path.sep;
  const raw = git(mainRoot, "worktree", "list", "--porcelain");
  const entries = [];
  let cur = null;
  for (const line of raw.split(/\r?\n/)) {
    if (line.startsWith("worktree ")) {
      if (cur) entries.push(cur);
      cur = { path: line.slice(9).trim(), head: "", branch: "(detached)" };
    } else if (cur && line.startsWith("HEAD ")) {
      cur.head = line.slice(5).trim().slice(0, 7);
    } else if (cur && line.startsWith("branch ")) {
      cur.branch = line.slice(7).trim().replace(/^refs\/heads\//, "");
    }
  }
  if (cur) entries.push(cur);

  return entries
    .filter((e) => real(e.path).startsWith(baseNorm))
    .map((e) => ({
      ...e,
      name: path.basename(e.path),
      dirty: fs.existsSync(e.path) ? dirtyFiles(e.path) : [],
    }));
}

export function cleanupWorktrees({ root, names, mergedInto }) {
  if (!names?.length) throw new Error("cleanup requires at least one <name>");
  if (!mergedInto) throw new Error("cleanup requires --merged-into <ref>");
  const mainRoot = mainCheckout(root);
  const results = [];

  for (const name of names) {
    const target = worktreePath(mainRoot, name);
    const hasDir = fs.existsSync(target);
    const hasBranch = branchExists(mainRoot, name);
    if (!hasDir && !hasBranch) {
      results.push({ name, status: "missing", reason: "no worktree or branch found" });
      continue;
    }
    if (hasDir) {
      const dirty = dirtyFiles(target);
      if (dirty.length) {
        results.push({ name, status: "skipped", reason: `dirty worktree (${dirty[0]})` });
        continue;
      }
    }
    if (hasBranch && !isMergedInto(mainRoot, name, mergedInto)) {
      results.push({ name, status: "skipped", reason: `branch not merged into ${mergedInto}` });
      continue;
    }
    if (hasDir) git(mainRoot, "worktree", "remove", target);
    if (hasBranch) git(mainRoot, "branch", "-D", name);
    results.push({ name, status: "removed", path: target });
  }
  return results;
}

function parseArgs(argv) {
  const [cmd, ...rest] = argv;
  const positional = [];
  const flags = {};
  for (let i = 0; i < rest.length; i++) {
    const tok = rest[i];
    if (tok.startsWith("--")) {
      const key = tok.slice(2);
      const val = rest[i + 1];
      if (!val || val.startsWith("--")) throw new Error(`missing value for --${key}`);
      flags[key] = val;
      i++;
    } else {
      positional.push(tok);
    }
  }
  return { cmd, positional, flags };
}

function main(argv) {
  if (!argv.length) {
    console.error(USAGE);
    return 2;
  }
  const { cmd, positional, flags } = parseArgs(argv);
  const root = path.resolve(flags.root || process.cwd());

  if (cmd === "create") {
    if (positional.length !== 1) throw new Error("create takes exactly one <name>");
    const r = createWorktree({ root, name: positional[0], from: flags.from });
    console.log(r.path);
    return 0;
  }
  if (cmd === "list") {
    const items = listWorktrees({ root });
    if (!items.length) {
      console.log("no factory worktrees");
      return 0;
    }
    for (const w of items) {
      const state = w.dirty.length ? `dirty (${w.dirty.length})` : "clean";
      console.log(`${w.name}\t${w.branch}\t${w.head}\t${state}\t${w.path}`);
    }
    return 0;
  }
  if (cmd === "cleanup") {
    const results = cleanupWorktrees({ root, names: positional, mergedInto: flags["merged-into"] });
    let skipped = 0;
    for (const r of results) {
      if (r.status === "removed") console.log(`REMOVED  ${r.name}`);
      else {
        skipped++;
        console.log(`SKIPPED  ${r.name}  (${r.reason})`);
      }
    }
    return skipped ? 1 : 0;
  }
  console.error(USAGE);
  return 2;
}

if (isEntry(import.meta.url)) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (e) {
    console.error((e.stderr || "").toString().trim() || e.message);
    process.exitCode = 2;
  }
}
