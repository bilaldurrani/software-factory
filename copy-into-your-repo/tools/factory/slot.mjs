// One machine-wide slot for heavy checks: type checks, builds and whole test runs of many agents at once take each other's memory.
//   node tools/factory/slot.mjs -- <command...>     waits for a slot and for free memory (HEAVY_MIN_FREE_GB, 0 to switch that off), runs the command, releases
// One argument is taken as a whole shell line: slot.mjs -- "npm run lint && npm test".
// At most limits.heavyJobsAtOnce of factory.config.json (HEAVY_SLOTS wins; default 3) run at once, across every checkout on this machine; the others wait in the order they came.
// Each holder is one file in <system temp>/factory-heavy-slot with its process id and that process's start time. The next one removes the file of a
// holder that is dead, or whose id now belongs to a process that started at another time.
//
//   node tools/factory/slot.mjs --light on|off|status     light load, for when somebody needs the computer for something else that is heavy
// While it is on, one command runs at a time, whatever HEAVY_SLOTS says; a waiting command sees a change at its next look, a running one is never
// stopped. The switch is one file beside the slot folder, so every checkout on this machine reads it. A copy of this script from before the switch
// does not.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { isEntry, loadConfig } from "./config.mjs";

// 5 GB, or a quarter of a small machine. macOS counts only untouched pages as free, so there the number says nothing and is not used.
const askedGb = Number(process.env.HEAVY_MIN_FREE_GB ?? NaN);
const MIN_FREE_GB = askedGb >= 0 ? askedGb : process.platform === "darwin" ? 0 : Math.min(5, Math.floor(os.totalmem() / 1024 ** 3 / 4));
export const MIN_FREE_BYTES = MIN_FREE_GB * 1024 ** 3;
const DEFAULT_SLOTS = 3;
const POLL_MS = 10_000;
const SLOT_DIR = path.join(os.tmpdir(), "factory-heavy-slot");
const machineStart = () => Date.now() - os.uptime() * 1000;
/** Set for the command that holds a slot, so a second call inside it does not wait for its own parent. */
const HELD = "HEAVY_SLOT_HELD";

export function slotCount(env = process.env) {
  let inConfig;
  try {
    inConfig = loadConfig(process.cwd()).config.limits.heavyJobsAtOnce;
  } catch {
    // not started from the root of a project with the kit
  }
  return [env.HEAVY_SLOTS, inConfig].map(Number).find((n) => Number.isInteger(n) && n > 0) ?? DEFAULT_SLOTS;
}

/** The fields of a Linux process after its name (which may hold spaces and brackets): the state first. */
const linuxStat = (pid, read) => {
  const stat = read(`/proc/${Number(pid)}/stat`, "utf8");
  return stat.slice(stat.lastIndexOf(")") + 2).split(" ");
};

/** Whether a process runs. Linux keeps an ended one in its list until its parent asks for it (state Z, or X for a moment): that one is dead. */
export function processAlive(pid, platform = process.platform, read = fs.readFileSync) {
  try {
    process.kill(pid, 0);
  } catch (e) {
    if (e.code !== "EPERM") return false;
  }
  if (platform !== "linux") return true;
  try {
    return !["Z", "X"].includes(linuxStat(pid, read)[0]);
  } catch (e) {
    return e.code !== "ENOENT"; // it ended since; any other fault says nothing, and a holder is never removed for that
  }
}

/**
 * When the process started, as the system says it: the same text every time for the same process. "" when there is no such process to
 * read, null when the system could not be asked (the query failed or said nothing): a holder is never removed for that.
 */
export function processStart(pid, platform = process.platform, spawned = spawnSync) {
  if (platform === "linux") {
    try {
      return linuxStat(pid, fs.readFileSync)[19] ?? null; // field 22
    } catch (e) {
      return e.code === "ENOENT" ? "" : null;
    }
  }
  if (platform === "win32") return processStarts([pid], platform, spawned).get(Number(pid)) ?? null;
  // ps writes the time in the language and time zone of whoever asks: the same for everyone, or a live holder looks like another process.
  const env = { ...process.env, LC_ALL: "C", TZ: "UTC0" };
  const r = spawned("ps", ["-o", "lstart=", "-p", String(Number(pid))], { encoding: "utf8", timeout: 20_000, windowsHide: true, env });
  if (r.error || r.status !== 0) return null;
  const out = r.stdout.trim();
  if (!out) return null;
  return out === "none" ? "" : out;
}

/**
 * Start times for a batch of process ids, keyed by numeric pid. On Windows every id is asked in one powershell call so polling does not
 * spawn a shell per slot file. Same failure rules as processStart: "" only when absent, null on any read or query error.
 */
export function processStarts(pids, platform = process.platform, spawned = spawnSync) {
  const ids = [...new Set(pids.map(Number).filter((n) => Number.isInteger(n) && n >= 0))];
  const out = new Map(ids.map((id) => [id, null]));
  if (!ids.length) return out;
  if (platform !== "win32") {
    for (const id of ids) out.set(id, processStart(id, platform, spawned));
    return out;
  }
  const script = `foreach ($id in @(${ids.join(",")})) { $p = Get-Process -Id $id -ErrorAction SilentlyContinue; if (!$p) { "$id=none" } else { try { if ($p.StartTime) { "$id=$($p.StartTime.ToFileTimeUtc())" } } catch {} } }`;
  const r = spawned("powershell", ["-NoProfile", "-NonInteractive", "-Command", script], { encoding: "utf8", timeout: 20_000, windowsHide: true });
  if (r.error || r.status !== 0) return out;
  for (const line of (r.stdout || "").split(/\r?\n/)) {
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const id = Number(line.slice(0, eq).trim());
    if (!out.has(id)) continue;
    const val = line.slice(eq + 1).trim();
    if (!val) out.set(id, null);
    else out.set(id, val === "none" ? "" : val);
  }
  return out;
}

/** The live entries, in the order they came. Removes those whose process is gone: each name is used once, so nobody else's is ever removed. */
function entries(dir, own, alive, startOf, bootedAt) {
  const parsed = [];
  for (const name of fs.readdirSync(dir).sort()) {
    const file = path.join(dir, name);
    try {
      parsed.push({ name, file, entry: JSON.parse(fs.readFileSync(file, "utf8")) });
    } catch {
      continue; // being written this moment, or just released
    }
  }
  // A process id from before the machine started belongs to another program now.
  const checked = parsed.map((item) => {
    if (item.name === own) return { ...item, check: false };
    if (item.entry.started < bootedAt || !alive(item.entry.pid)) return { ...item, dead: true };
    return { ...item, check: Boolean(item.entry.born) };
  });
  let lookup = startOf;
  if (startOf === processStart && process.platform === "win32") {
    const pids = checked.filter((c) => c.check).map((c) => c.entry.pid);
    const starts = pids.length ? processStarts(pids) : new Map();
    lookup = (pid) => starts.get(Number(pid)) ?? null;
  }
  const live = [];
  for (const { name, file, entry, dead, check } of checked) {
    const born = check ? lookup(entry.pid) : null;
    if (dead || (check && born !== null && born !== entry.born)) fs.rmSync(file, { force: true });
    else live.push({ ...entry, name });
  }
  return live;
}

// Beside the slot folder, not in it: every file in there is read as a holder, and removed when its process is not alive.
const lightFile = (dir) => `${dir}.light.json`;
const when = (ms) => new Date(ms).toLocaleString("sv-SE").slice(0, 16);

/** Since when light load is on (milliseconds), or null when it is off. A switch from before the machine started counts as off. */
export function lightSince({ dir = SLOT_DIR, bootedAt = machineStart() } = {}) {
  try {
    const { since } = JSON.parse(fs.readFileSync(lightFile(dir), "utf8"));
    return since >= bootedAt ? since : null;
  } catch {
    return null;
  }
}

/** Turns light load on or off and answers since when it is on, or null. On again keeps the first time. */
export function setLight(on, { dir = SLOT_DIR, now = Date.now, bootedAt = machineStart() } = {}) {
  const file = lightFile(dir);
  if (!on) {
    fs.rmSync(file, { force: true });
    return null;
  }
  const already = lightSince({ dir, bootedAt });
  if (already !== null) return already;
  const since = now();
  fs.writeFileSync(`${file}.${process.pid}`, JSON.stringify({ since }));
  fs.renameSync(`${file}.${process.pid}`, file); // whole or not there: a reader never sees half of it
  return since;
}

/** What `--light status` prints: the switch, then what runs and what waits. */
export function statusLines({ dir = SLOT_DIR, alive = processAlive, startOf = processStart, bootedAt = machineStart() } = {}) {
  fs.mkdirSync(dir, { recursive: true });
  const since = lightSince({ dir, bootedAt });
  const all = entries(dir, null, alive, startOf, bootedAt);
  const list = (label, some) => [`${label}: ${some.length}`, ...some.map((e) => `  ${(e.command || "?").slice(0, 60)} (process ${e.pid})`)];
  return [
    since === null ? "light load: off" : `light load: on since ${when(since)}`,
    ...list("running", all.filter((e) => e.running)),
    ...list("waiting", all.filter((e) => !e.running)),
  ];
}

/** Waits for a slot and the memory, and answers the function that releases it. */
export async function acquire({
  dir = SLOT_DIR, slots = slotCount(), pid = process.pid, command = "",
  now = Date.now, alive = processAlive, bootedAt = machineStart(), freeBytes = os.freemem,
  startOf = processStart, sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)), log = console.log,
} = {}) {
  fs.mkdirSync(dir, { recursive: true });
  const started = now();
  const name = `${String(started).padStart(15, "0")}-${pid}.json`, file = path.join(dir, name);
  const born = startOf(pid);
  const write = (running) => fs.writeFileSync(file, JSON.stringify({ pid, born, started, command, running }));
  const release = () => fs.rmSync(file, { force: true });
  write(false);
  const others = () => entries(dir, name, alive, startOf, bootedAt).filter((e) => e.name !== name);
  const lightNow = () => lightSince({ dir, bootedAt }); // read at every look, so a waiting command obeys a change
  const limitFor = (light) => (light === null ? slots : 1);
  let said = -Infinity;
  for (;;) {
    // Ahead of me: every running command, and the waiting ones that came before me.
    const ahead = others().filter((e) => e.running || e.name < name);
    const free = freeBytes();
    const light = lightNow();
    const limit = limitFor(light);
    if (ahead.length < limit && free >= MIN_FREE_BYTES) {
      write(true);
      // Look again: another may have taken the place since the first look. Of two that arrive together at least one sees the other here and steps
      // back; when both do, the one that came first gets the place at the next look.
      if (others().filter((e) => e.running).length < limitFor(lightNow())) return release;
      write(false);
    }
    if (now() - said >= 60_000) {
      said = now();
      const why = ahead.length >= limit ? `${ahead.length} ahead (${ahead.map((e) => `${(e.command || "?").slice(0, 60)}, process ${e.pid}`).join("; ")})` : `${(free / 1024 ** 3).toFixed(1)} GB free, ${MIN_FREE_GB} needed (HEAVY_MIN_FREE_GB=0 switches this off)`;
      const note = light === null ? "" : `light load is on since ${when(light)} (one heavy command at a time), `;
      log(`slot: waiting, ${note}${why}.`);
    }
    await sleep(POLL_MS);
  }
}

/** One argument as the shell must get it (npm is a .cmd file on Windows, so the command goes through a shell). */
function quoted(a) {
  if (/^[\w./:=@,+-]+$/.test(a)) return a;
  if (process.platform !== "win32") return `'${a.replaceAll("'", "'\\''")}'`;
  // A quote is doubled, so cmd does not take it for the end; backslashes before a quote are doubled too, or they would escape it.
  return `"${a.replace(/(\\*)("|$)/g, (_, slashes, quote) => slashes + slashes + quote + quote)}"`;
}

function run(command, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, { stdio: "inherit", shell: true, env });
    child.on("error", reject);
    child.on("close", (status) => resolve(status ?? 1));
  });
}

const USAGE = `usage: node tools/factory/slot.mjs -- <command...>
       node tools/factory/slot.mjs --light on|off|status`;

function light(word) {
  if (word === "status") console.log(statusLines().join("\n"));
  else if (word === "on") console.log(`slot: light load on since ${when(setLight(true))}. One heavy command runs at a time on this machine.`);
  else if (word === "off") {
    setLight(false);
    console.log("slot: light load off.");
  } else {
    console.error(USAGE);
    return 2;
  }
  return 0;
}

async function main(argv) {
  if (argv[0] === "--light") return light(argv[1]);
  const words = argv[0] === "--" ? argv.slice(1) : argv;
  if (!words.length) {
    console.error(USAGE);
    return 2;
  }
  const command = words.length === 1 ? words[0] : words.map(quoted).join(" ");
  if (process.env[HELD]) return run(command, process.env);
  const release = await acquire({ command: words.join(" ") });
  process.on("exit", release);
  // Ctrl-C ends the command; this process stays to release.
  for (const signal of ["SIGINT", "SIGBREAK", "SIGTERM"]) process.on(signal, () => {});
  try {
    return await run(command, { ...process.env, [HELD]: "1" });
  } finally {
    release();
  }
}

if (isEntry(import.meta.url)) process.exitCode = await main(process.argv.slice(2));
