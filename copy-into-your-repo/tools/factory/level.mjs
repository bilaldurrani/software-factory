// The risk level of a package, worked out from the files it changed. Nobody can talk a package down a level.
//   node tools/factory/level.mjs <base> <tip>     prints low, medium or high, and the files that decided it
//   node tools/factory/level.mjs --pick <N>       is low package number N one of those that get the full check?
// The lists are in factory.config.json ("levels"), as git path patterns, and are read from <base>.
//   high     any file here makes the whole package high
//   low      low only when every file is here, or is a new test (levels.newTests)
//   neverLow wins over low
//   everything else is medium
import { CONFIG, git, isEntry, loadConfig } from "./config.mjs";

/** What agents obey and what judges them is never low, whatever the lists say. */
const ALWAYS_CHECKED = [CONFIG, "FACTORY.md", "CLAUDE.md", "AGENTS.md", ".claude", "tools/factory", ":(glob)**/CLAUDE.md"];

const changed = (cwd, base, tip, patterns) => {
  if (patterns && !patterns.length) return [];
  const out = git(cwd, "-c", "core.quotePath=false", "diff", "--no-renames", "--name-status", `${base}...${tip}`, "--", ...(patterns || []));
  return out ? out.split("\n").map((l) => ({ status: l[0], file: l.slice(l.indexOf("\t") + 1) })) : [];
};

export function levelOf(cwd, base, tip) {
  const { config, from } = loadConfig(cwd, base);
  const lists = config.levels || {};
  const all = changed(cwd, base, tip);
  if (!all.length) throw new Error(`nothing changed between ${base} and ${tip}`);
  const names = (patterns) => new Set(changed(cwd, base, tip, patterns || []).map((c) => c.file));

  const high = [...names(lists.high)];
  if (high.length) return { level: "high", because: high, from };

  const low = names(lists.low), never = names([...(lists.neverLow || []), ...ALWAYS_CHECKED]), tests = names(lists.newTests);
  const notLow = all.filter((c) => never.has(c.file) || !(low.has(c.file) || (c.status === "A" && tests.has(c.file)))).map((c) => c.file);
  return notLow.length ? { level: "medium", because: notLow, from } : { level: "low", because: all.map((c) => c.file), from };
}

export const picked = (n, every = 5) => (n - 1) % every === 0;

function main(argv) {
  if (argv[0] === "--pick") {
    const n = Number(argv[1]);
    if (!Number.isInteger(n) || n < 1) throw new Error("--pick needs a number from 1");
    const every = loadConfig(git(process.cwd(), "rev-parse", "--show-toplevel")).config.limits?.checkOneLowPackageIn ?? 5;
    console.log(picked(n, every) ? `low package ${n}: full check` : `low package ${n}: automatic checks only`);
    return;
  }
  if (argv.length !== 2) throw new Error("usage: node tools/factory/level.mjs <base> <tip>  |  --pick <N>");
  const root = git(process.cwd(), "rev-parse", "--show-toplevel");
  const r = levelOf(root, argv[0], argv[1]);
  console.log(`${r.level}  (lists read from ${r.from})`);
  if (r.from === "the working folder") console.log(`  WARNING: ${argv[0]} holds no ${CONFIG}, so this branch could have changed its own lists. Commit the kit to the base branch.`);
  for (const f of r.because.slice(0, 20)) console.log(`  ${f}`);
  if (r.because.length > 20) console.log(`  and ${r.because.length - 20} more`);
}

if (isEntry(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  } catch (e) {
    console.error(e.message);
    process.exitCode = 2;
  }
}
