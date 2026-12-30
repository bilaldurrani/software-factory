// Merges a batch of finished packages, then runs every check to the end, so one run shows every fault.
//   node tools/factory/batch.mjs merge <integration worktree> <branch>... [--run <run folder>] [--trailer "Co-Authored-By: ..."] [--allow-config-change]
//   node tools/factory/batch.mjs check <integration worktree> [--allow-config-change]
//   node tools/factory/batch.mjs gate  <integration worktree> [--allow-config-change]
// merge: first reads the check result of every branch in the run ("state.mjs verdict"). One without a good result, or changed after its check:
//        nothing is merged. A package that is low by its files needs none. --run names the run; without it the runs that have a lead are searched.
//        Then each branch gets its own merge commit. A conflict, or a red "afterEachMerge" check, stops the batch with that merge left open:
//        resolve it, commit, and run again with the branches that are left. After the last merge every "batch" check runs.
// check: merges nothing, runs every "batch" check: after a change by hand.
// gate:  merges nothing, runs every "gate" check.
// The checks are in factory.config.json: { "name", "run", "mustPrint" (a pattern the output has to hold), "heavy" (false: takes no slot),
//   "timeoutSeconds" (default 600), "requires" (check names that must pass first), "parallel" (true with heavy:false runs adjacent checks concurrently) }.
// It never pushes, and it will not merge into a protected branch. Only the line "BATCH GOOD" or "GATE GREEN" counts.
// Logs: <worktree>/.scratch/factory/. The last line is always "END <exit code>": without it the run was killed and says nothing.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { git, loadConfig, runFolders } from "./config.mjs";
import { levelOf } from "./level.mjs";
import { acquire } from "./slot.mjs";
import { branchOf, mayMerge, readState, STATE_FILE, tipOf } from "./state.mjs";
import { mainCheckout } from "./wt.mjs";

const DEFAULT_TIMEOUT_SECONDS = 600;
const USAGE = `usage: node tools/factory/batch.mjs merge <integration worktree> <branch>... [--run <run folder>] [--trailer "..."] [--allow-config-change]
       node tools/factory/batch.mjs check|gate <integration worktree> [--allow-config-change]`;
const end = (code) => {
  console.log(`END ${code}`);
  process.exit(code);
};
const stop = (why) => {
  console.log(why);
  end(1);
};

// Whatever goes wrong, the last line is END.
process.on("uncaughtException", (e) => stop(`STOPPED: ${(e.stderr || "").toString().trim() || e.message}`));

const argv = process.argv.slice(2);
const at = argv.indexOf("--trailer");
const trailer = at < 0 ? "" : argv.splice(at, 2)[1];
const runAt = argv.indexOf("--run");
const runNamed = runAt < 0 ? null : argv.splice(runAt, 2)[1];
let allowConfigChange = false;
for (let i; (i = argv.indexOf("--allow-config-change")) >= 0; ) {
  allowConfigChange = true;
  argv.splice(i, 1);
}
const [mode, folder, ...branches] = argv;
if (!["merge", "check", "gate"].includes(mode) || !folder || (mode === "merge") !== branches.length > 0 || branches.some((b) => b.startsWith("-")) || trailer === undefined || runNamed === undefined || (runNamed && mode !== "merge")) {
  console.error(USAGE);
  end(2);
}

const wt = path.resolve(folder);
const logs = path.join(wt, ".scratch", "factory");
const dirty = () => git(wt, "status", "--porcelain", "--untracked-files=normal").split("\n").map((l) => l.trim().replace(/^\S+\s+/, "")).filter((f) => f && !f.startsWith(".scratch/"));
const head = () => git(wt, "rev-parse", "--short", "HEAD");

/** Kills a child process and everything it spawned. */
function killTree(child) {
  if (!child.pid) return;
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
  } else {
    try {
      process.kill(-child.pid, "SIGKILL");
    } catch {
      // Process group already gone or not a leader: fall back to the direct child.
    }
  }
  try {
    child.kill("SIGKILL");
  } catch {
    // Already exited.
  }
}

function toLog(command, file, env, timeoutSeconds = DEFAULT_TIMEOUT_SECONDS) {
  return new Promise((resolve) => {
    const out = fs.openSync(file, "w");
    // On POSIX, detached makes the child a process-group leader so -pid kills its whole tree.
    const child = spawn(command, { cwd: wt, shell: true, detached: process.platform !== "win32", stdio: ["ignore", out, out], env });
    let finished = false;
    let timedOut = false;
    const done = (code) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      fs.closeSync(out);
      resolve({ code: code ?? 1, timedOut });
    };
    const timer = setTimeout(() => {
      timedOut = true;
      killTree(child);
    }, timeoutSeconds * 1000);
    child.on("error", () => done(1));
    child.on("close", done);
  });
}

/** Runs one check. Passed means exit 0 and, when the check says so, that its output holds the wanted line: a skipped run can exit 0. */
async function check({ name, run, mustPrint, heavy = true, timeoutSeconds = DEFAULT_TIMEOUT_SECONDS }) {
  const file = path.join(logs, `${name.replace(/[^\w-]+/g, "-")}.txt`);
  // Started inside a slot, this run already has one: waiting for a second could wait for itself.
  const release = heavy && !process.env.HEAVY_SLOT_HELD ? await acquire({ command: run }) : () => {};
  const started = Date.now();
  let code, timedOut;
  try {
    ({ code, timedOut } = await toLog(run, file, heavy ? { ...process.env, HEAVY_SLOT_HELD: "1" } : process.env, timeoutSeconds));
  } finally {
    release();
  }
  const text = fs.readFileSync(file, "utf8");
  const said = !mustPrint || new RegExp(mustPrint, "m").test(text);
  const passed = !timedOut && code === 0 && said;
  const last = text.trim().split("\n").at(-1).trim().slice(0, 120);
  const why = timedOut
    ? `timed out after ${timeoutSeconds}s`
    : code !== 0 ? `exit ${code}: ${last}` : said ? "" : `exit 0, but never printed /${mustPrint}/: counted as not run`;
  const line = `${passed ? "PASS" : "FAIL"} ${String(Math.round((Date.now() - started) / 1000)).padStart(5)}s  ${name}${why ? `  ${why}` : ""}`;
  return { name, passed, line };
}

async function all(checks) {
  const failed = [];
  const failedSet = new Set();
  for (let i = 0; i < checks.length; ) {
    const c = checks[i];
    const badDep = (c.requires || []).find((dep) => failedSet.has(dep));
    if (badDep) {
      console.log(`FAIL ${"0".padStart(5)}s  ${c.name}  SKIPPED (requires ${badDep})`);
      failedSet.add(c.name);
      failed.push(c.name);
      i++;
      continue;
    }
    // Adjacent light checks marked parallel run concurrently when their prerequisites are already done.
    if (c.heavy === false && c.parallel === true) {
      const group = [c];
      const inGroup = new Set([c.name]);
      while (i + group.length < checks.length) {
        const next = checks[i + group.length];
        const deps = next.requires || [];
        if (next.heavy !== false || next.parallel !== true) break;
        if (deps.some((dep) => failedSet.has(dep) || inGroup.has(dep))) break;
        group.push(next);
        inGroup.add(next.name);
      }
      const results = await Promise.all(group.map((item) => check(item)));
      for (const r of results) {
        console.log(r.line);
        if (!r.passed) {
          failedSet.add(r.name);
          failed.push(r.name);
        }
      }
      i += group.length;
      continue;
    }
    const r = await check(c);
    console.log(r.line);
    if (!r.passed) {
      failedSet.add(r.name);
      failed.push(r.name);
    }
    i++;
  }
  return failed;
}

/** Sorts object keys recursively so formatting or key-order changes do not look like check tampering. */
function canonical(v) {
  if (Array.isArray(v)) return v.map(canonical);
  if (v && typeof v === "object") return Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonical(v[k])]));
  return v;
}

/** Checks that a candidate config keeps the same baseBranch and checks as baseConfig. */
function assertConfigMatchesBase(candidate, baseConfig, baseBranch, label) {
  if (label && candidate.baseBranch !== baseBranch) {
    stop(`STOPPED: ${label} changes baseBranch in factory.config.json (was ${baseBranch}); pass --allow-config-change if intentional`);
  }
  if (JSON.stringify(canonical(candidate.checks || {})) !== JSON.stringify(canonical(baseConfig.checks || {}))) {
    stop(`STOPPED: checks in factory.config.json${label ? ` (${label})` : ""} differ from ${baseBranch}; pass --allow-config-change if intentional`);
  }
}

function verifyChecksUnchanged(config) {
  if (!config.baseBranch || allowConfigChange) return null;
  let ref = config.baseBranch;
  try {
    // Compare against the branch's merge-base with baseBranch so honest branches aren't blocked when main updates its checks.
    ref = git(wt, "merge-base", config.baseBranch, "HEAD");
  } catch {
    // Fall back to baseBranch directly if merge-base is unavailable.
  }
  let baseText;
  try {
    baseText = git(wt, "show", `${ref}:factory.config.json`);
  } catch {
    return null; // baseBranch ref does not exist or has no factory.config.json
  }
  let baseConfig;
  try {
    baseConfig = JSON.parse(baseText.trim());
  } catch (e) {
    stop(`STOPPED: factory.config.json in ${config.baseBranch} is not valid JSON: ${e.message}`);
  }
  assertConfigMatchesBase(config, baseConfig, config.baseBranch, "");
  return baseConfig;
}

function isBaseBranchRef(branch, baseBranch) {
  if (!baseBranch) return false;
  // A tag may have the same name as a branch: the branch is meant.
  const commitOf = (name) => {
    try {
      return tipOf(wt, name);
    } catch {
      return git(wt, "rev-parse", `${name}^{commit}`);
    }
  };
  try {
    return commitOf(branch) === commitOf(baseBranch);
  } catch {
    return false;
  }
}

function loadRefConfig(ref) {
  try {
    return JSON.parse(git(wt, "show", `${ref}:factory.config.json`).trim());
  } catch {
    return null;
  }
}

function verifyBranchConfig(branch, baseConfig, baseBranch, commit = branch) {
  try {
    git(wt, "rev-parse", "--verify", "--quiet", `${commit}^{commit}`);
  } catch {
    return; // unknown ref: let merge() report "could not merge <branch>"
  }
  // Merging baseBranch itself into the integration branch to catch up with main's updated checks is always allowed.
  if (isBaseBranchRef(branch, baseBranch)) return;
  let text;
  try {
    text = git(wt, "show", `${commit}:factory.config.json`);
  } catch {
    stop(`STOPPED: branch ${branch} deletes factory.config.json; pass --allow-config-change if intentional`);
  }
  let branchConfig;
  try {
    branchConfig = JSON.parse(text.trim());
  } catch (e) {
    stop(`STOPPED: factory.config.json in ${branch} is not valid JSON: ${e.message}`);
  }
  assertConfigMatchesBase(branchConfig, baseConfig, baseBranch, `branch ${branch}`);
}

function verifyWorkingConfig(baseConfig, baseBranch, branch) {
  const file = path.join(wt, "factory.config.json");
  if (!fs.existsSync(file)) stop(`STOPPED: merging ${branch} deleted factory.config.json; pass --allow-config-change if intentional`);
  let mergedConfig;
  try {
    mergedConfig = JSON.parse(fs.readFileSync(file, "utf8").trim());
  } catch (e) {
    stop(`STOPPED: factory.config.json after merging ${branch} is not valid JSON: ${e.message}`);
  }
  assertConfigMatchesBase(mergedConfig, baseConfig, baseBranch, `after merging ${branch}`);
}

const contains = (commit, older) => git(wt, "merge-base", older, commit) === older;
const localBranches = () => new Set(git(wt, "for-each-ref", "--format=%(refname:lstrip=2)", "refs/heads").split("\n"));

/** Nothing is merged unless every branch has a good check. Returns the commit that was looked at for each name: that one is merged, whatever is added meanwhile. */
function verifyChecked(names, config) {
  const inRun = (dir) => fs.existsSync(path.join(dir, STATE_FILE));
  if (runNamed && !inRun(runNamed)) stop(`no ${STATE_FILE} in ${runNamed}`);
  const folders = runNamed ? [path.resolve(runNamed)] : runFolders(mainCheckout(wt), wt, config.runsFolder).filter(inRun);
  const runs = folders.map(readState).filter((s) => runNamed || s.lead);
  const packages = runs.flatMap((s) => Object.values(s.packages));
  const known = localBranches();
  const commits = new Map(), held = [];
  let ready = [];
  const inBase = (commit) => known.has(config.baseBranch) && contains(tipOf(wt, config.baseBranch), commit);
  const judge = (branch, tip, batch) => {
    // Two runs may know the same name: the newest run counts, and in it the package that took over.
    const own = runs.map((s) => Object.values(s.packages).filter((p) => branchOf(p) === branch));
    const pkg = own.map((list) => list.findLast((p) => p.status !== "dropped")).find(Boolean) ?? own.flat()[0];
    if (!pkg && runNamed) return { ok: false, why: "is not a package of this run" };
    // A branch built on another one brings that one in with it. Not when the other was dropped, or has no work of its own yet.
    const hidden = packages.find((p) => {
      const other = branchOf(p);
      if (p.status === "dropped" || other === branch || batch.includes(other) || !known.has(other)) return false;
      const itsTip = tipOf(wt, other);
      return itsTip !== tip && contains(tip, itsTip) && !contains("HEAD", itsTip) && !inBase(itsTip);
    });
    if (hidden) return { ok: false, why: `would bring in ${branchOf(hidden)}, which is not in this batch` };
    if (!pkg) return null;
    const changes = () => git(wt, "diff", "--name-only", "--ignore-submodules=none", `HEAD...${tip}`);
    return mayMerge(pkg, tip, pkg.check ? null : changes() ? levelOf(wt, "HEAD", tip).level : "low");
  };
  for (const branch of names) {
    if (isBaseBranchRef(branch, config.baseBranch)) continue;
    let tip;
    if (known.has(branch)) tip = tipOf(wt, branch);
    else if (runs.length) stop(`could not merge ${branch}: no such branch. Name it exactly as "git branch" shows it`);
    else continue; // no run: merge() says what is wrong with an unknown name
    commits.set(branch, tip);
    if (contains("HEAD", tip)) continue; // merge() says "already in"
    const verdict = judge(branch, tip, names);
    if (!verdict) {
      console.log(`NOTE   ${branch}  belongs to no run with a lead: nobody looked for its check`);
      continue;
    }
    const { ok, why } = verdict;
    console.log(`${ok ? "READY" : "STOP "}  ${branch}  ${why}`);
    (ok ? ready : held).push(branch);
  }
  // Without the ones held back, a branch built on one of them is not ready either.
  for (let before = -1; held.length && before !== ready.length; ) {
    before = ready.length;
    ready = ready.filter((b) => judge(b, commits.get(b), ready).ok);
  }
  if (held.length) stop(`NOTHING MERGED: ${held.length} not ready.${ready.length ? ` Run again with: ${ready.join(" ")}` : ""}`);
  return commits;
}

function merge(branch, into, commit = branch) {
  const r = spawnSync("git", ["merge", "--no-ff", "--no-commit", "-m", `Merge '${branch}' into ${into}`, commit], { cwd: wt, encoding: "utf8", env: { ...process.env, LC_ALL: "C" } });
  if (/Already up to date/.test(r.stdout)) return "already in";
  const conflicts = git(wt, "diff", "--name-only", "--diff-filter=U");
  if (conflicts) stop(`CONFLICTS in ${branch}, merge left open:\n${conflicts}`);
  if (r.status !== 0) stop(`could not merge ${branch}:\n${r.stdout}${r.stderr}`);
  return () => {
    const message = [`Merge '${branch}' into ${into}`, ...(trailer ? [trailer] : [])].flatMap((m) => ["-m", m]);
    try {
      git(wt, "commit", "-q", ...message);
    } catch (e) {
      stop(`git refused the merge commit of ${branch} (a hook?), merge left open:\n${e.stderr}${e.stdout}`);
    }
    if (git(wt, "log", "-1", "--format=%p").split(" ").length !== 2) stop(`the merge of ${branch} has not two parents`);
  };
}

if (!fs.existsSync(wt)) stop(`no folder ${wt}`);
// The empty folder of a removed worktree lies inside the main checkout, and git would work on that one.
if (git(wt, "rev-parse", "--show-prefix")) stop(`${wt} is not the top folder of a worktree`);
const { config } = loadConfig(wt, "HEAD");
const baseConfig = verifyChecksUnchanged(config);
const checks = config.checks || {};
const wanted = checks[mode === "gate" ? "gate" : "batch"] || [];
if (!wanted.length) stop(`factory.config.json names no "${mode === "gate" ? "gate" : "batch"}" checks: nothing was checked`);
for (const c of [...(checks.afterEachMerge || []), ...wanted]) {
  if (!c.name || !c.run) stop(`a check in factory.config.json has no name or no run: ${JSON.stringify(c)}`);
  if (c.timeoutSeconds !== undefined && (typeof c.timeoutSeconds !== "number" || !Number.isFinite(c.timeoutSeconds) || c.timeoutSeconds <= 0)) {
    stop(`check "${c.name}" has invalid timeoutSeconds: ${JSON.stringify(c.timeoutSeconds)}`);
  }
  if (c.requires !== undefined && (!Array.isArray(c.requires) || c.requires.some((r) => typeof r !== "string"))) {
    stop(`check "${c.name}" has invalid requires: ${JSON.stringify(c.requires)}`);
  }
  new RegExp(c.mustPrint || ""); // a wrong pattern stops here, not later with a merge left open
}
fs.mkdirSync(logs, { recursive: true });
if (dirty().length) stop(`worktree not clean:\n${dirty().slice(0, 5).join("\n")}`);

if (mode === "merge") {
  const into = git(wt, "branch", "--show-current");
  if (!into) stop("no branch is checked out there");
  // Any case: on a Mac or Windows disk "git switch MAIN" is main.
  if ((config.protectedBranches || ["main", "master"]).some((b) => b.toLowerCase() === into.toLowerCase())) stop(`will not merge into ${into}: use an integration branch`);
  const commits = verifyChecked(branches, config);
  let expectedConfig = baseConfig;
  if (expectedConfig) for (const b of branches) verifyBranchConfig(b, expectedConfig, config.baseBranch, commits.get(b));
  for (const b of branches) {
    const commit = merge(b, into, commits.get(b));
    if (typeof commit === "string") {
      console.log(`${b}: ${commit}`);
      continue;
    }
    if (expectedConfig) {
      if (isBaseBranchRef(b, config.baseBranch)) {
        const updatedBase = loadRefConfig(config.baseBranch);
        if (updatedBase) expectedConfig = updatedBase;
      }
      verifyWorkingConfig(expectedConfig, config.baseBranch, b);
    }
    const red = await all(checks.afterEachMerge || []);
    if (red.length) stop(`RED after ${b}: ${red.join(", ")}. The merge is left open.`);
    commit();
    console.log(`merged ${b} at ${head()}`);
  }
}

const tip = head();
const failed = await all(wanted);
if (dirty().length) failed.push(`the checks changed files (${dirty()[0]})`);
if (head() !== tip) failed.push("a commit was added while the checks ran");
const name = mode === "gate" ? "GATE" : "BATCH";
console.log(failed.length ? `${name} NOT GOOD at ${tip}, ${failed.length} red: ${failed.join(", ")}` : `${name === "GATE" ? "GATE GREEN" : "BATCH GOOD"} at ${tip}`);
end(failed.length ? 1 : 0);
