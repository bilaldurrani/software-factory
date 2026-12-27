// Merges a batch of finished packages, then runs every check to the end, so one run shows every fault.
//   node tools/factory/batch.mjs merge <integration worktree> <branch>... [--trailer "Co-Authored-By: ..."]
//   node tools/factory/batch.mjs check <integration worktree>
//   node tools/factory/batch.mjs gate  <integration worktree>
// merge: each branch gets its own merge commit. A conflict, or a red "afterEachMerge" check, stops the batch with that merge left open:
//        resolve it, commit, and run again with the branches that are left. After the last merge every "batch" check runs.
// check: merges nothing, runs every "batch" check: after a change by hand.
// gate:  merges nothing, runs every "gate" check.
// The checks are in factory.config.json: { "name", "run", "mustPrint" (a pattern the output has to hold), "heavy" (false: takes no slot) }.
// It never pushes, and it will not merge into a protected branch. Only the line "BATCH GOOD" or "GATE GREEN" counts.
// Logs: <worktree>/.scratch/factory/. The last line is always "END <exit code>": without it the run was killed and says nothing.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { git, loadConfig } from "./config.mjs";
import { acquire } from "./slot.mjs";

const USAGE = `usage: node tools/factory/batch.mjs merge <integration worktree> <branch>... [--trailer "..."]
       node tools/factory/batch.mjs check|gate <integration worktree>`;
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
const [mode, folder, ...branches] = argv;
if (!["merge", "check", "gate"].includes(mode) || !folder || (mode === "merge") !== branches.length > 0 || branches.some((b) => b.startsWith("-")) || trailer === undefined) {
  console.error(USAGE);
  end(2);
}

const wt = path.resolve(folder);
const logs = path.join(wt, ".scratch", "factory");
const dirty = () => git(wt, "status", "--porcelain", "--untracked-files=normal").split("\n").map((l) => l.trim().replace(/^\S+\s+/, "")).filter((f) => f && !f.startsWith(".scratch/"));
const head = () => git(wt, "rev-parse", "--short", "HEAD");

function toLog(command, file, env) {
  return new Promise((resolve) => {
    const out = fs.openSync(file, "w");
    const child = spawn(command, { cwd: wt, shell: true, stdio: ["ignore", out, out], env });
    const done = (code) => {
      fs.closeSync(out);
      resolve(code ?? 1);
    };
    child.on("error", () => done(1));
    child.on("close", done);
  });
}

/** Runs one check. Passed means exit 0 and, when the check says so, that its output holds the wanted line: a skipped run can exit 0. */
async function check({ name, run, mustPrint, heavy = true }) {
  const file = path.join(logs, `${name.replace(/[^\w-]+/g, "-")}.txt`);
  // Started inside a slot, this run already has one: waiting for a second could wait for itself.
  const release = heavy && !process.env.HEAVY_SLOT_HELD ? await acquire({ command: run }) : () => {};
  const started = Date.now();
  let code;
  try {
    code = await toLog(run, file, heavy ? { ...process.env, HEAVY_SLOT_HELD: "1" } : process.env);
  } finally {
    release();
  }
  const text = fs.readFileSync(file, "utf8");
  const said = !mustPrint || new RegExp(mustPrint, "m").test(text);
  const passed = code === 0 && said;
  const last = text.trim().split("\n").at(-1).trim().slice(0, 120);
  const why = code !== 0 ? `exit ${code}: ${last}` : said ? "" : `exit 0, but never printed /${mustPrint}/: counted as not run`;
  console.log(`${passed ? "PASS" : "FAIL"} ${String(Math.round((Date.now() - started) / 1000)).padStart(5)}s  ${name}${why ? `  ${why}` : ""}`);
  return passed;
}

async function all(checks) {
  const failed = [];
  for (const c of checks) if (!(await check(c))) failed.push(c.name);
  return failed;
}

function merge(branch, into) {
  const r = spawnSync("git", ["merge", "--no-ff", "--no-commit", branch], { cwd: wt, encoding: "utf8", env: { ...process.env, LC_ALL: "C" } });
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
const checks = config.checks || {};
const wanted = checks[mode === "gate" ? "gate" : "batch"] || [];
if (!wanted.length) stop(`factory.config.json names no "${mode === "gate" ? "gate" : "batch"}" checks: nothing was checked`);
for (const c of [...(checks.afterEachMerge || []), ...wanted]) {
  if (!c.name || !c.run) stop(`a check in factory.config.json has no name or no run: ${JSON.stringify(c)}`);
  new RegExp(c.mustPrint || ""); // a wrong pattern stops here, not later with a merge left open
}
fs.mkdirSync(logs, { recursive: true });
if (dirty().length) stop(`worktree not clean:\n${dirty().slice(0, 5).join("\n")}`);

if (mode === "merge") {
  const into = git(wt, "branch", "--show-current");
  if (!into) stop("no branch is checked out there");
  // Any case: on a Mac or Windows disk "git switch MAIN" is main.
  if ((config.protectedBranches || ["main", "master"]).some((b) => b.toLowerCase() === into.toLowerCase())) stop(`will not merge into ${into}: use an integration branch`);
  for (const b of branches) {
    const commit = merge(b, into);
    if (typeof commit === "string") {
      console.log(`${b}: ${commit}`);
      continue;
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
