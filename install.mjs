// Cross-platform installer and upgrader for the Software Factory kit.
//   node install.mjs <targetDir> [--preset typescript-node|python|go|java-gradle] [--upgrade]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.dirname(fileURLToPath(import.meta.url));
const KIT_DIR = path.join(REPO_ROOT, "copy-into-your-repo");
const PRESETS_DIR = path.join(REPO_ROOT, "presets");

export const PRESETS = Object.freeze(["typescript-node", "python", "go", "java-gradle"]);
const PRESET_SET = new Set(PRESETS);

const KIT_OWNED_PREFIXES = ["tools/factory/", ".claude/rules/", ".claude/skills/"];
const USER_OWNED_FILES = new Set(["FACTORY.md", "factory.config.json", ".claude/settings.json"]);

const USAGE = `usage: node install.mjs <targetDir> [--preset ${PRESETS.join("|")}] [--upgrade]`;

export function isKitOwned(relPath) {
  const norm = relPath.replaceAll("\\", "/");
  if (USER_OWNED_FILES.has(norm)) return false;
  return KIT_OWNED_PREFIXES.some((prefix) => norm.startsWith(prefix));
}

export function parseArgs(argv) {
  let targetDir = null;
  let preset = null;
  let upgrade = false;
  let help = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") {
      help = true;
    } else if (arg === "--upgrade") {
      upgrade = true;
    } else if (arg === "--preset") {
      const value = argv[++i];
      if (!value || value.startsWith("-")) {
        throw new Error(`--preset needs a value (${PRESETS.join(", ")})`);
      }
      if (!PRESET_SET.has(value)) {
        throw new Error(`unknown preset "${value}". Valid presets: ${PRESETS.join(", ")}`);
      }
      preset = value;
    } else if (arg.startsWith("-")) {
      throw new Error(`unknown option "${arg}"\n${USAGE}`);
    } else if (targetDir === null) {
      targetDir = arg;
    } else {
      throw new Error(`unexpected argument "${arg}"\n${USAGE}`);
    }
  }

  if (!help && !targetDir) {
    throw new Error(`missing target directory\n${USAGE}`);
  }

  return { targetDir, preset, upgrade, help };
}

function walkFiles(dir, base = dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...walkFiles(full, base));
    } else if (entry.isFile()) {
      files.push(path.relative(base, full).replaceAll("\\", "/"));
    }
  }
  return files;
}

function real(file) {
  let out = path.resolve(file);
  try {
    out = fs.realpathSync.native(out);
  } catch {
    // Not on disk yet: compare as resolved.
  }
  return process.platform === "win32" ? out.toLowerCase() : out;
}

export function install({ targetDir, preset = null, upgrade = false, log = console.log }) {
  const target = path.resolve(targetDir);
  if (real(target) === real(KIT_DIR)) {
    throw new Error("target directory cannot be copy-into-your-repo itself");
  }
  if (fs.existsSync(target) && !fs.statSync(target).isDirectory()) {
    throw new Error(`target "${targetDir}" exists and is not a directory`);
  }
  fs.mkdirSync(target, { recursive: true });

  const presetFile = preset ? path.join(PRESETS_DIR, `${preset}.json`) : null;
  if (presetFile && !fs.existsSync(presetFile)) {
    throw new Error(`preset file not found: ${presetFile}`);
  }

  const relFiles = walkFiles(KIT_DIR);
  let added = 0;
  let updated = 0;
  let kept = 0;

  for (const rel of relFiles) {
    const src = rel === "factory.config.json" && presetFile ? presetFile : path.join(KIT_DIR, rel);
    const dest = path.join(target, ...rel.split("/"));
    const exists = fs.existsSync(dest);

    if (!exists) {
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(src, dest);
      log(`ADD: ${rel}`);
      added++;
      continue;
    }

    if (!upgrade) {
      log(`SKIP (exists): ${rel}`);
      if (rel === ".claude/settings.json") {
        log(`HINT: .claude/settings.json already exists; to enable factory PreToolUse hooks, merge copy-into-your-repo/.claude/settings.json into it.`);
      }
      kept++;
      continue;
    }

    if (!isKitOwned(rel)) {
      log(`KEEP (user): ${rel}`);
      if (rel === ".claude/settings.json") {
        log(`HINT: .claude/settings.json kept; to enable or update factory PreToolUse hooks, merge copy-into-your-repo/.claude/settings.json into it.`);
      }
      kept++;
      continue;
    }

    const srcBuf = fs.readFileSync(src);
    const destBuf = fs.readFileSync(dest);
    if (srcBuf.equals(destBuf)) {
      log(`KEEP (unchanged): ${rel}`);
      kept++;
      continue;
    }

    fs.copyFileSync(src, dest);
    log(`UPDATE: ${rel}`);
    updated++;
  }

  log(`Done: ${added} added, ${updated} updated, ${kept} kept.`);
  return { added, updated, kept };
}

const isEntry = Boolean(process.argv[1]) && real(process.argv[1]) === real(fileURLToPath(import.meta.url));
if (isEntry) {
  try {
    const parsed = parseArgs(process.argv.slice(2));
    if (parsed.help) {
      console.log(USAGE);
      process.exit(0);
    }
    install(parsed);
  } catch (err) {
    console.error(`ERROR: ${err.message}`);
    process.exit(1);
  }
}
