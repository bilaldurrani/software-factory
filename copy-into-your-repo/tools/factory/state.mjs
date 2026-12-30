// Structured run state (state.json, checks/<package>.json, append-only events.jsonl) and deterministic RESUME.md snapshots.
//   node tools/factory/state.mjs init <runDir> --run <name> --lead <lead> --session <id> --go "<text>" [--base <branch>]
//   node tools/factory/state.mjs package <runDir> <pkgName> --status <planned|building|checking|merged|sent-back|dropped> [--branch <bName>] [--level <low|medium|high>] [--round <N>] [--note "<text>"]
//   node tools/factory/state.mjs verdict <runDir> <pkgName> --result <holds|holds-with-fix|partly|revert|needs-owner> [--faults-caught <N> --faults-missed <N>] [--report <file>] [--note "<text>"]
//        the checker records its result; the commit and the time are filled in here. "batch.mjs merge" reads it.
//   node tools/factory/state.mjs lead <runDir> --lead <lead|none> [--session <id>]
//   node tools/factory/state.mjs snapshot <runDir> [--repo <cwd>]
//   node tools/factory/state.mjs summary <runDir>
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { git, isEntry } from "./config.mjs";

export const STATE_FILE = "state.json";
export const EVENTS_FILE = "events.jsonl";
export const RESUME_FILE = "RESUME.md";
export const CHECKS_FOLDER = "checks";
export const STATUSES = Object.freeze(["planned", "building", "checking", "merged", "sent-back", "dropped"]);
export const LEVELS = Object.freeze(["low", "medium", "high"]);
export const RESULTS = Object.freeze(["holds", "holds-with-fix", "partly", "revert", "needs-owner"]);
/** Only these may be merged. */
export const GOOD_RESULTS = Object.freeze(["holds", "holds-with-fix"]);

const STATUS_SET = new Set(STATUSES);
const LEVEL_SET = new Set(LEVELS);

const USAGE = `usage:
  node tools/factory/state.mjs init <runDir> --run <name> --lead <lead> --session <id> --go "<text>" [--base <branch>]
  node tools/factory/state.mjs package <runDir> <pkgName> --status <status> [--branch <bName>] [--level <low|medium|high>] [--round <N>] [--note "<text>"]
  node tools/factory/state.mjs verdict <runDir> <pkgName> --result <holds|holds-with-fix|partly|revert|needs-owner> [--faults-caught <N> --faults-missed <N>] [--report <file>] [--note "<text>"]
  node tools/factory/state.mjs lead <runDir> --lead <lead|none> [--session <id>]
  node tools/factory/state.mjs snapshot <runDir> [--repo <cwd>]
  node tools/factory/state.mjs summary <runDir>`;

function isoNow(now) {
  const value = typeof now === "function" ? now() : now ?? new Date();
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) throw new Error(`invalid timestamp: ${value}`);
  return date.toISOString();
}

/** Windows refuses a file that another process has open at that instant: try again for about a second. */
function patiently(action) {
  for (let left = 20; ; left--) {
    try {
      return action();
    } catch (err) {
      if (!left || !["EPERM", "EACCES", "EBUSY"].includes(err.code)) throw err;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    }
  }
}

/** Atomic write via same-directory temp file + rename so readers never see a half-written file. */
function writeAtomic(filePath, content) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, `${path.basename(filePath)}.${process.pid}.${crypto.randomBytes(4).toString("hex")}.tmp`);
  try {
    fs.writeFileSync(tmp, content, "utf8");
    patiently(() => fs.renameSync(tmp, filePath));
  } catch (err) {
    fs.rmSync(tmp, { force: true });
    throw err;
  }
}

function appendEvent(runDir, event) {
  fs.appendFileSync(path.join(runDir, EVENTS_FILE), `${JSON.stringify(event)}\n`, "utf8");
}

function requireNonEmpty(value, name) {
  if (typeof value !== "string" || !value.trim()) throw new Error(`${name} is required`);
  return value.trim();
}

function parseNonNegInt(value, name) {
  if (typeof value === "string") {
    if (!/^\d+$/.test(value.trim())) throw new Error(`${name} must be a non-negative integer, got "${value}"`);
    return Number(value.trim());
  }
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    throw new Error(`${name} must be a non-negative integer, got ${value}`);
  }
  return value;
}

function realPath(p) {
  let out = path.resolve(p);
  try {
    out = fs.realpathSync.native(out);
  } catch {
    // Compare as resolved if path is not on disk.
  }
  return process.platform === "win32" ? out.toLowerCase() : out;
}

function escapeCell(value) {
  return String(value ?? "-").replace(/\r?\n/g, " ").replace(/\|/g, "\\|");
}

function elapsedMinutes(startIso, endIso) {
  const ms = Math.max(0, Date.parse(endIso) - Date.parse(startIso));
  return ms / 60_000;
}

function readJson(file) {
  try {
    return JSON.parse(patiently(() => fs.readFileSync(file, "utf8")));
  } catch (err) {
    throw new Error(`${path.basename(file)} in ${path.dirname(file)} is not valid JSON: ${err.message}`);
  }
}

/** Each check has a file of its own: checkers finish at the same moment, and in one shared file the last would wipe out the others. */
const checkFile = (runDir, pkgName) => path.join(runDir, CHECKS_FOLDER, `${encodeURIComponent(pkgName)}.json`);

export function readState(runDir) {
  const file = path.join(runDir, STATE_FILE);
  if (!fs.existsSync(file)) throw new Error(`no ${STATE_FILE} in ${runDir}: run init first`);
  const state = readJson(file);
  for (const pkg of Object.values(state.packages)) {
    const recorded = checkFile(runDir, pkg.name);
    pkg.check = fs.existsSync(recorded) ? readJson(recorded) : null;
  }
  return state;
}

function writeState(runDir, state) {
  const packages = Object.fromEntries(Object.entries(state.packages).map(([name, { check, ...pkg }]) => [name, pkg]));
  writeAtomic(path.join(runDir, STATE_FILE), `${JSON.stringify({ ...state, packages }, null, 2)}\n`);
}

export const branchOf = (pkg) => pkg.branch ?? pkg.name;
export const tipOf = (repo, branch) => git(repo, "rev-parse", "--verify", "--quiet", `refs/heads/${branch}^{commit}`);

export function readEvents(runDir) {
  const file = path.join(runDir, EVENTS_FILE);
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, "utf8")
    .split(/\r?\n/)
    .filter((line) => line.trim())
    .map((line, i) => {
      try {
        return JSON.parse(line);
      } catch (err) {
        throw new Error(`${EVENTS_FILE} line ${i + 1} is not valid JSON: ${err.message}`);
      }
    });
}

export function initRun(runDir, { run, lead, session, go, base = null, now } = {}) {
  if (!runDir) throw new Error("runDir is required");
  const statePath = path.join(runDir, STATE_FILE);
  if (fs.existsSync(statePath)) throw new Error(`${STATE_FILE} already exists in ${runDir}`);

  const cleanRun = requireNonEmpty(run, "run");
  const cleanLead = requireNonEmpty(lead, "lead");
  const cleanSession = requireNonEmpty(session, "session");
  const cleanGo = requireNonEmpty(go, "go");
  const cleanBase = base ? String(base).trim() : null;
  const ts = isoNow(now);

  const state = {
    version: 1,
    run: cleanRun,
    base: cleanBase,
    go: cleanGo,
    lead: cleanLead === "none" ? null : cleanLead,
    session: cleanLead === "none" ? null : cleanSession,
    leadSince: ts,
    createdAt: ts,
    updatedAt: ts,
    packages: {},
  };

  writeState(runDir, state);
  appendEvent(runDir, {
    ts,
    type: "init",
    run: state.run,
    lead: state.lead,
    session: state.session,
    go: state.go,
    base: state.base,
  });
  return state;
}

export function updatePackage(runDir, pkgName, opts = {}) {
  const name = requireNonEmpty(pkgName, "package name");
  const state = readState(runDir);

  if (!STATUS_SET.has(opts.status)) {
    throw new Error(`invalid status "${opts.status}": expected one of ${STATUSES.join(", ")}`);
  }
  if (opts.level !== undefined && !LEVEL_SET.has(opts.level)) {
    throw new Error(`invalid level "${opts.level}": expected one of ${LEVELS.join(", ")}`);
  }

  const rounds = opts.round !== undefined ? parseNonNegInt(opts.round, "round") : undefined;

  const ts = isoNow(opts.now);
  const existing = state.packages[name];
  const mergedAt = opts.status === "merged" ? existing?.mergedAt ?? ts : null;

  const updated = {
    name,
    status: opts.status,
    branch: opts.branch !== undefined ? opts.branch : existing?.branch ?? null,
    level: opts.level !== undefined ? opts.level : existing?.level ?? null,
    rounds: rounds !== undefined ? rounds : existing?.rounds ?? 0,
    note: opts.note !== undefined ? opts.note : existing?.note ?? null,
    startedAt: existing?.startedAt ?? ts,
    updatedAt: ts,
    mergedAt,
  };

  state.packages[name] = updated;
  state.updatedAt = ts;
  writeState(runDir, state);

  const event = { ts, type: "package", package: name, status: updated.status };
  if (opts.branch !== undefined) event.branch = updated.branch;
  if (opts.level !== undefined) event.level = updated.level;
  if (rounds !== undefined) event.rounds = updated.rounds;
  if (opts.note !== undefined) event.note = updated.note;
  appendEvent(runDir, event);

  return updated;
}

/** The checker's result, tied to the commit it saw. repo: any folder of the project. */
export function recordCheck(runDir, pkgName, { result, faultsCaught, faultsMissed, report, note, repo = process.cwd(), now } = {}) {
  const name = requireNonEmpty(pkgName, "package name");
  const pkg = readState(runDir).packages[name];
  if (!pkg) throw new Error(`no package "${name}" in ${runDir}: the orchestrator records it first`);
  if (pkg.status === "merged" || pkg.status === "dropped") throw new Error(`package "${name}" is already ${pkg.status}`);
  if (!RESULTS.includes(result)) throw new Error(`invalid result "${result}": expected one of ${RESULTS.join(", ")}`);
  if ((faultsCaught === undefined) !== (faultsMissed === undefined)) throw new Error("give both --faults-caught and --faults-missed, or neither");

  // Recorded again without naming one (the owner answered): still the same report.
  const wanted = report ?? pkg.check?.report ?? path.join("handbacks", `check-${name}.md`);
  const inRun = path.resolve(runDir, wanted);
  const reportFile = fs.existsSync(inRun) ? inRun : path.resolve(wanted);
  if (!fs.existsSync(reportFile) || !fs.readFileSync(reportFile, "utf8").trim()) throw new Error(`no report in ${inRun}: write it first, or name it with --report`);

  const branch = branchOf(pkg);
  let commit;
  try {
    commit = tipOf(repo, branch);
  } catch {
    throw new Error(`no branch "${branch}" in the repository of ${repo}`);
  }
  const worktree = parseWorktrees(git(repo, "worktree", "list", "--porcelain")).find((w) => w.branch === branch);
  if (worktree && fs.existsSync(worktree.path) && git(worktree.path, "status", "--porcelain")) throw new Error(`${worktree.path} has changes that are not committed: the result would be for other code`);

  // A fix the checker made anywhere else would be left out of the merge.
  const loose = !git(repo, "branch", "--show-current") || result === "holds-with-fix";
  if (loose && git(repo, "rev-parse", "HEAD") !== commit && git(repo, "merge-base", "HEAD", commit) === commit) {
    throw new Error(`you stand on commits that are not on branch "${branch}": put them there first, or run this from another folder of the project`);
  }

  const ts = isoNow(now);
  const check = {
    package: name,
    result,
    commit,
    faultsCaught: faultsCaught === undefined ? null : parseNonNegInt(faultsCaught, "faults-caught"),
    faultsMissed: faultsMissed === undefined ? null : parseNonNegInt(faultsMissed, "faults-missed"),
    report: path.relative(path.resolve(runDir), reportFile).replace(/\\/g, "/"),
    note: note ?? null,
    at: ts,
  };
  writeAtomic(checkFile(runDir, name), `${JSON.stringify(check, null, 2)}\n`);
  appendEvent(runDir, { ts, type: "check", ...check, at: undefined });
  return check;
}

/** May this package be merged at this commit? { ok, why } */
export function mayMerge(pkg, tip, level) {
  const { check } = pkg;
  if (pkg.status === "dropped") return { ok: false, why: "was dropped" };
  if (pkg.status === "sent-back" && !(check?.at > pkg.updatedAt)) return { ok: false, why: "was sent back, and not checked since" };
  if (!check) {
    if (level !== "low") return { ok: false, why: `no check recorded (${level})` };
    if (pkg.status === "checking") return { ok: false, why: "its check was started, but no result is recorded" };
    return { ok: true, why: "low: automatic checks only" };
  }
  const short = (id) => id.slice(0, 7);
  if (!GOOD_RESULTS.includes(check.result)) return { ok: false, why: `the check says ${check.result}` };
  if (check.commit !== tip) return { ok: false, why: `changed after its check (checked ${short(check.commit)}, now ${short(tip)})` };
  return { ok: true, why: `${check.result} at ${short(tip)}` };
}

export function setLead(runDir, { lead, session, now } = {}) {
  const cleanLead = requireNonEmpty(lead, "lead");
  const state = readState(runDir);
  const ts = isoNow(now);
  const previousLead = state.lead;
  const previousSession = state.session;

  if (cleanLead === "none") {
    state.lead = null;
    state.session = null;
  } else {
    state.lead = cleanLead;
    state.session = session ? String(session).trim() : null;
  }
  state.leadSince = ts;
  state.updatedAt = ts;

  writeState(runDir, state);
  appendEvent(runDir, {
    ts,
    type: "lead",
    lead: state.lead,
    session: state.session,
    previousLead,
    previousSession,
  });
  return state;
}

function parseWorktrees(porcelain) {
  if (!porcelain) return [];
  return porcelain
    .trim()
    .split(/\r?\n\r?\n/)
    .filter(Boolean)
    .map((block) => {
      const entry = { path: "", head: "", branch: null, detached: false, bare: false };
      for (const line of block.split(/\r?\n/)) {
        if (line.startsWith("worktree ")) entry.path = line.slice("worktree ".length).trim();
        else if (line.startsWith("HEAD ")) entry.head = line.slice("HEAD ".length).trim();
        else if (line.startsWith("branch ")) entry.branch = line.slice("branch ".length).trim().replace(/^refs\/heads\//, "");
        else if (line === "detached") entry.detached = true;
        else if (line === "bare") entry.bare = true;
      }
      return entry;
    });
}

function inspectGit(repo) {
  const branch = git(repo, "branch", "--show-current") || "(detached)";
  let head = "(unborn)";
  let unborn = false;
  try {
    head = git(repo, "rev-parse", "--short", "HEAD");
  } catch {
    unborn = true;
  }
  const worktrees = parseWorktrees(git(repo, "worktree", "list", "--porcelain"));
  const localBranches = new Set(
    git(repo, "branch", "--format=%(refname:short)")
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean)
  );
  const mergedBranches = unborn
    ? new Set()
    : new Set(
        git(repo, "branch", "--merged", "HEAD", "--format=%(refname:short)")
          .split(/\r?\n/)
          .map((s) => s.trim())
          .filter(Boolean)
      );
  return { branch, head, worktrees, localBranches, mergedBranches };
}

function findDiscrepancies(state, gitInfo, repo) {
  const issues = [];
  const pkgs = Object.values(state.packages).sort((a, b) => a.name.localeCompare(b.name));

  if (state.base && gitInfo.branch !== "(detached)" && state.base !== gitInfo.branch) {
    issues.push(`state.json base branch is "${state.base}", but repo HEAD is on "${gitInfo.branch}".`);
  }

  for (const pkg of pkgs) {
    if (!pkg.branch) continue;
    if ((pkg.status === "building" || pkg.status === "checking") && !gitInfo.localBranches.has(pkg.branch)) {
      issues.push(`Package "${pkg.name}" is "${pkg.status}" in state.json, but branch "${pkg.branch}" does not exist in git.`);
    }
    if (pkg.status === "merged" && gitInfo.localBranches.has(pkg.branch) && !gitInfo.mergedBranches.has(pkg.branch)) {
      issues.push(`Package "${pkg.name}" is "merged" in state.json, but branch "${pkg.branch}" is not merged into HEAD (${gitInfo.branch}).`);
    }
    if (pkg.status === "merged" && !pkg.check && pkg.level !== "low") {
      issues.push(`Package "${pkg.name}" is "merged" in state.json, but no check is recorded and its level is ${pkg.level ?? "not set"}.`);
    }
    if (pkg.status !== "merged" && pkg.check && gitInfo.localBranches.has(pkg.branch) && tipOf(repo, pkg.branch) !== pkg.check.commit) {
      issues.push(`Package "${pkg.name}" changed after its check (checked ${pkg.check.commit.slice(0, 7)}).`);
    }
    if (pkg.status === "merged" || pkg.status === "dropped") {
      for (const wt of gitInfo.worktrees) {
        if (wt.branch === pkg.branch) {
          issues.push(`Package "${pkg.name}" is "${pkg.status}" in state.json, but worktree "${wt.path}" is still checked out on "${pkg.branch}".`);
        }
      }
    }
  }

  const repoReal = realPath(repo);
  const trackedBranches = new Set(pkgs.map((p) => p.branch).filter(Boolean));
  for (const wt of gitInfo.worktrees) {
    if (!wt.branch) continue;
    if (realPath(wt.path) === repoReal) continue;
    if (wt.branch === state.base || wt.branch === gitInfo.branch) continue;
    if (!trackedBranches.has(wt.branch)) {
      issues.push(`Worktree "${wt.path}" on branch "${wt.branch}" is not tracked in state.json.`);
    }
  }

  return issues;
}

export function snapshot(runDir, { repo, now } = {}) {
  const state = readState(runDir);
  const ts = isoNow(now);
  const gitInfo = repo ? inspectGit(repo) : null;
  const discrepancies = gitInfo ? findDiscrepancies(state, gitInfo, repo) : [];

  const leadLabel = state.lead ?? "none";
  const sessionLabel = state.session ?? "none";
  const leadLine = `Lead: ${leadLabel} (session ${sessionLabel}) since ${state.leadSince}`;
  const stateLines = [
    "<!-- factory:state:start -->",
    `# Resume: ${state.run}`,
    "",
    `Generated: ${ts}${state.base ? ` | Base: \`${state.base}\`` : ""}`,
    "Where this note disagrees with git, git is right.",
    "",
    "## The Go",
    ...state.go.split(/\r?\n/).map((line) => `> ${line}`),
    "",
    "## Live Git State",
  ];

  if (gitInfo) {
    stateLines.push(`- Current branch: \`${gitInfo.branch}\``);
    stateLines.push(`- HEAD: \`${gitInfo.head}\``);
    stateLines.push("- Active worktrees:");
    for (const wt of gitInfo.worktrees) {
      const ref = wt.branch ? `\`${wt.branch}\`` : wt.detached ? "(detached)" : "(bare)";
      const wtHead = wt.head && !/^0+$/.test(wt.head) ? wt.head.slice(0, 7) : "(unborn)";
      stateLines.push(`  - ${wt.path} — ${ref} @ \`${wtHead}\``);
    }
  } else {
    stateLines.push("_Not inspected (run snapshot with --repo <path>)._");
  }

  stateLines.push("", "## Packages");
  const pkgs = Object.values(state.packages).sort((a, b) => a.name.localeCompare(b.name));
  if (pkgs.length === 0) {
    stateLines.push("_No packages recorded yet._");
  } else {
    stateLines.push("| Package | Status | Level | Check | Branch | Rounds | Faults (caught/missed) | Elapsed (min) | Note |");
    stateLines.push("|---|---|---|---|---|---:|---|---:|---|");
    for (const pkg of pkgs) {
      const endIso = pkg.status === "merged" && pkg.mergedAt ? pkg.mergedAt : ts;
      const mins = elapsedMinutes(pkg.startedAt, endIso).toFixed(1);
      const c = pkg.check;
      const checked = c ? `${c.result} @ ${c.commit.slice(0, 7)}` : "-";
      const faults = c && c.faultsCaught !== null ? `${c.faultsCaught}/${c.faultsMissed}` : "-";
      stateLines.push(
        `| ${escapeCell(pkg.name)} | ${escapeCell(pkg.status)} | ${escapeCell(pkg.level ?? "-")} | ${checked} | ${escapeCell(pkg.branch ?? "-")} | ${pkg.rounds} | ${faults} | ${mins} | ${escapeCell(pkg.note ?? "-")} |`
      );
    }
  }

  stateLines.push("", "## Discrepancies");
  if (!gitInfo) {
    stateLines.push("_Not checked (run snapshot with --repo <path>)._");
  } else if (discrepancies.length === 0) {
    stateLines.push("None.");
  } else {
    for (const item of discrepancies) stateLines.push(`- ${item}`);
  }
  stateLines.push("<!-- factory:state:end -->");

  const block = stateLines.join("\n");
  const file = path.join(runDir, RESUME_FILE);
  let markdown;
  if (fs.existsSync(file)) {
    let existing = fs.readFileSync(file, "utf8");
    existing = /^Lead:.*$/m.test(existing) ? existing.replace(/^Lead:.*$/m, leadLine) : `${leadLine}\n\n${existing}`;
    const startTag = "<!-- factory:state:start -->";
    const endTag = "<!-- factory:state:end -->";
    const sIdx = existing.indexOf(startTag);
    const eIdx = existing.indexOf(endTag);
    if (sIdx !== -1 && eIdx !== -1 && eIdx > sIdx) {
      markdown = `${existing.slice(0, sIdx)}${block}${existing.slice(eIdx + endTag.length)}`;
    } else {
      markdown = `${existing.trimEnd()}\n\n${block}\n`;
    }
  } else {
    markdown = `${leadLine}\n\n${block}\n`;
  }
  writeAtomic(file, markdown);
  return { file, markdown, git: gitInfo, discrepancies };
}

export function summary(runDir, { now } = {}) {
  const state = readState(runDir);
  const ts = isoNow(now);
  const pkgs = Object.values(state.packages);

  const byStatus = Object.fromEntries(STATUSES.map((s) => [s, 0]));
  let totalRounds = 0;
  let totalFaultsCaught = 0;
  let totalFaultsMissed = 0;
  const mergedDurations = [];

  for (const pkg of pkgs) {
    if (pkg.status in byStatus) byStatus[pkg.status] += 1;
    totalRounds += pkg.rounds || 0;
    totalFaultsCaught += pkg.check?.faultsCaught || 0;
    totalFaultsMissed += pkg.check?.faultsMissed || 0;
    if (pkg.status === "merged" && pkg.mergedAt && pkg.startedAt) {
      mergedDurations.push(elapsedMinutes(pkg.startedAt, pkg.mergedAt));
    }
  }

  const runElapsed = elapsedMinutes(state.createdAt, ts);
  const avgMergedMinutes =
    mergedDurations.length > 0 ? mergedDurations.reduce((a, b) => a + b, 0) / mergedDurations.length : null;

  const statusLine = STATUSES.map((s) => `${s}=${byStatus[s]}`).join(" ");
  const text = [
    `Run:            ${state.run} (lead: ${state.lead ?? "none"})`,
    `Elapsed:        ${runElapsed.toFixed(1)}m`,
    `Packages (${pkgs.length}):   ${statusLine}`,
    `Checker rounds: ${totalRounds}`,
    `Faults:         ${totalFaultsCaught} caught, ${totalFaultsMissed} missed`,
    `Avg merged:     ${avgMergedMinutes === null ? "n/a" : `${avgMergedMinutes.toFixed(1)}m`}`,
  ].join("\n");

  return {
    text,
    metrics: {
      run: state.run,
      lead: state.lead,
      elapsedMinutes: runElapsed,
      totalPackages: pkgs.length,
      byStatus,
      totalRounds,
      totalFaultsCaught,
      totalFaultsMissed,
      avgMergedMinutes,
    },
  };
}

function parseFlags(args, allowed) {
  const allowedSet = new Set(allowed);
  const flags = {};
  for (let i = 0; i < args.length; i += 2) {
    const flag = args[i];
    if (!flag.startsWith("--")) throw new Error(`unexpected argument: ${flag}`);
    const key = flag.slice(2);
    if (!allowedSet.has(key)) throw new Error(`unknown option: ${flag}`);
    if (i + 1 >= args.length) throw new Error(`missing value for ${flag}`);
    flags[key] = args[i + 1];
  }
  return flags;
}

function main(argv) {
  const [cmd, ...rest] = argv;
  if (!cmd || cmd === "--help" || cmd === "-h") {
    console.log(USAGE);
    return;
  }

  if (cmd === "init") {
    const [runDir, ...flagArgs] = rest;
    if (!runDir || runDir.startsWith("--")) throw new Error("init requires <runDir>");
    const f = parseFlags(flagArgs, ["run", "lead", "session", "go", "base"]);
    const state = initRun(runDir, { run: f.run, lead: f.lead, session: f.session, go: f.go, base: f.base });
    console.log(`Initialized run "${state.run}" in ${runDir}`);
    return;
  }

  if (cmd === "package") {
    const [runDir, pkgName, ...flagArgs] = rest;
    if (!runDir || runDir.startsWith("--") || !pkgName || pkgName.startsWith("--")) {
      throw new Error("package requires <runDir> <pkgName>");
    }
    const f = parseFlags(flagArgs, ["status", "branch", "level", "round", "note"]);
    const pkg = updatePackage(runDir, pkgName, {
      status: f.status,
      branch: f.branch,
      level: f.level,
      round: f.round,
      note: f.note,
    });
    console.log(`Updated package "${pkg.name}" -> ${pkg.status}`);
    return;
  }

  if (cmd === "verdict") {
    const [runDir, pkgName, ...flagArgs] = rest;
    if (!runDir || runDir.startsWith("--") || !pkgName || pkgName.startsWith("--")) throw new Error("verdict requires <runDir> <pkgName>");
    const f = parseFlags(flagArgs, ["result", "faults-caught", "faults-missed", "report", "note"]);
    const before = readState(runDir).packages[pkgName]?.check;
    const c = recordCheck(runDir, pkgName, { result: f.result, faultsCaught: f["faults-caught"], faultsMissed: f["faults-missed"], report: f.report, note: f.note });
    console.log(`Recorded "${c.package}": ${c.result} at ${c.commit.slice(0, 7)}`);
    if (before && before.commit !== c.commit) console.log(`  The result before this one was for ${before.commit.slice(0, 7)}. Did you look at what came after it?`);
    return;
  }

  if (cmd === "lead") {
    const [runDir, ...flagArgs] = rest;
    if (!runDir || runDir.startsWith("--")) throw new Error("lead requires <runDir>");
    const f = parseFlags(flagArgs, ["lead", "session"]);
    const state = setLead(runDir, { lead: f.lead, session: f.session });
    console.log(`Lead set to ${state.lead ?? "none"}${state.session ? ` (session ${state.session})` : ""}`);
    return;
  }

  if (cmd === "snapshot") {
    const [runDir, ...flagArgs] = rest;
    if (!runDir || runDir.startsWith("--")) throw new Error("snapshot requires <runDir>");
    const f = parseFlags(flagArgs, ["repo"]);
    const res = snapshot(runDir, { repo: f.repo });
    console.log(`Wrote ${res.file}${res.discrepancies.length ? ` (${res.discrepancies.length} discrepancies)` : ""}`);
    return;
  }

  if (cmd === "summary") {
    const [runDir, ...flagArgs] = rest;
    if (!runDir || runDir.startsWith("--")) throw new Error("summary requires <runDir>");
    parseFlags(flagArgs, []);
    console.log(summary(runDir).text);
    return;
  }

  throw new Error(`unknown command "${cmd}"\n${USAGE}`);
}

if (isEntry(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  } catch (err) {
    console.error(err.message);
    process.exitCode = 2;
  }
}
