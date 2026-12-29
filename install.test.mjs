import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.dirname(fileURLToPath(import.meta.url));
const INSTALLER = path.join(REPO_ROOT, "install.mjs");
const KIT_DIR = path.join(REPO_ROOT, "copy-into-your-repo");
const PRESETS_DIR = path.join(REPO_ROOT, "presets");
const PRESET_NAMES = ["typescript-node", "python", "go", "java-gradle"];

function runInstaller(args) {
  return spawnSync(process.execPath, [INSTALLER, ...args], {
    cwd: REPO_ROOT,
    encoding: "utf8",
  });
}

function makeTempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sf-install-test-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test("first-time install copies the kit into a new directory", (t) => {
  const target = path.join(makeTempDir(t), "my-app");
  const res = runInstaller([target]);
  assert.equal(res.status, 0, res.stderr || res.stdout);

  assert.ok(fs.existsSync(path.join(target, "FACTORY.md")));
  assert.ok(fs.existsSync(path.join(target, "factory.config.json")));
  assert.ok(fs.existsSync(path.join(target, "tools", "factory", "batch.mjs")));
  assert.ok(fs.existsSync(path.join(target, "tools", "factory", "guard.mjs")));
  assert.ok(fs.existsSync(path.join(target, "tools", "factory", "state.mjs")));
  assert.ok(!fs.existsSync(path.join(target, ".claude", "settings.json")), "the guard is opt-in: the installer adds no hook");
  assert.ok(fs.existsSync(path.join(target, ".claude", "rules", "factory-words.md")));
  assert.ok(fs.existsSync(path.join(target, ".claude", "skills", "factory", "SKILL.md")));
  assert.ok(fs.existsSync(path.join(target, ".claude", "agents", "factory-builder.md")));

  const defaultCfg = fs.readFileSync(path.join(KIT_DIR, "factory.config.json"), "utf8");
  assert.equal(fs.readFileSync(path.join(target, "factory.config.json"), "utf8"), defaultCfg);
  assert.match(res.stdout, /added.*updated.*kept/i);
});

test("first-time install with --preset writes chosen preset as factory.config.json", (t) => {
  const target = makeTempDir(t);
  const res = runInstaller([target, "--preset", "python"]);
  assert.equal(res.status, 0, res.stderr || res.stdout);

  const expected = fs.readFileSync(path.join(PRESETS_DIR, "python.json"), "utf8");
  const actual = fs.readFileSync(path.join(target, "factory.config.json"), "utf8");
  assert.equal(actual, expected);
});

test("install without --upgrade never overwrites existing files and skips preset if config exists", (t) => {
  const target = makeTempDir(t);
  fs.mkdirSync(path.join(target, "tools", "factory"), { recursive: true });
  fs.writeFileSync(path.join(target, "FACTORY.md"), "# custom project\n", "utf8");
  fs.writeFileSync(path.join(target, "factory.config.json"), '{"custom":true}\n', "utf8");
  fs.writeFileSync(path.join(target, "tools", "factory", "batch.mjs"), "// custom batch\n", "utf8");

  const res = runInstaller([target, "--preset", "go"]);
  assert.equal(res.status, 0, res.stderr || res.stdout);

  assert.match(res.stdout, /SKIP \(exists\): FACTORY\.md/);
  assert.match(res.stdout, /SKIP \(exists\): factory\.config\.json/);
  assert.match(res.stdout, /SKIP \(exists\): tools\/factory\/batch\.mjs/);

  assert.equal(fs.readFileSync(path.join(target, "FACTORY.md"), "utf8"), "# custom project\n");
  assert.equal(fs.readFileSync(path.join(target, "factory.config.json"), "utf8"), '{"custom":true}\n');
  assert.equal(fs.readFileSync(path.join(target, "tools", "factory", "batch.mjs"), "utf8"), "// custom batch\n");
  // Missing files are still copied.
  assert.ok(fs.existsSync(path.join(target, "tools", "factory", "guard.mjs")));
  assert.ok(!fs.existsSync(path.join(target, ".claude", "settings.json")), "the guard is opt-in: the installer adds no hook");
});

test("--upgrade updates kit-owned files and preserves FACTORY.md and factory.config.json", (t) => {
  const target = makeTempDir(t);
  const init = runInstaller([target, "--preset", "typescript-node"]);
  assert.equal(init.status, 0, init.stderr || init.stdout);

  // User edits project-owned files (including .claude/settings.json permissions/hooks).
  const userFactoryMd = "# My Real Product\nOwner: Alice\n";
  const userConfig = JSON.stringify({ baseBranch: "origin/develop", custom: 1 }, null, 2) + "\n";
  const userSettings = JSON.stringify({ permissions: { allow: ["Bash(npm test)"] } }, null, 2) + "\n";
  fs.writeFileSync(path.join(target, "FACTORY.md"), userFactoryMd, "utf8");
  fs.writeFileSync(path.join(target, "factory.config.json"), userConfig, "utf8");
  fs.writeFileSync(path.join(target, ".claude", "settings.json"), userSettings, "utf8");

  // Simulate older kit-owned files and one missing new script.
  fs.writeFileSync(path.join(target, "tools", "factory", "batch.mjs"), "// old batch\n", "utf8");
  fs.writeFileSync(path.join(target, ".claude", "rules", "factory-words.md"), "# old rule\n", "utf8");
  fs.writeFileSync(path.join(target, ".claude", "skills", "factory", "SKILL.md"), "# old skill\n", "utf8");
  fs.writeFileSync(path.join(target, ".claude", "agents", "factory-builder.md"), "# old agent\n", "utf8");
  fs.rmSync(path.join(target, "tools", "factory", "state.mjs"));

  const res = runInstaller([target, "--upgrade", "--preset", "go"]);
  assert.equal(res.status, 0, res.stderr || res.stdout);

  // User-owned files are untouched (including .claude/settings.json).
  assert.equal(fs.readFileSync(path.join(target, "FACTORY.md"), "utf8"), userFactoryMd);
  assert.equal(fs.readFileSync(path.join(target, "factory.config.json"), "utf8"), userConfig);
  assert.equal(fs.readFileSync(path.join(target, ".claude", "settings.json"), "utf8"), userSettings);

  // Kit-owned files are updated to match source.
  for (const rel of [
    "tools/factory/batch.mjs",
    "tools/factory/state.mjs",
    ".claude/rules/factory-words.md",
    ".claude/skills/factory/SKILL.md",
    ".claude/agents/factory-builder.md",
  ]) {
    const expected = fs.readFileSync(path.join(KIT_DIR, rel), "utf8");
    const actual = fs.readFileSync(path.join(target, rel), "utf8");
    assert.equal(actual, expected, `${rel} should match kit source after --upgrade`);
  }

  assert.match(res.stdout, /1 added, 4 updated, \d+ kept/);
});

test("CLI rejects missing target, unknown preset, and unknown flag", (t) => {
  const target = makeTempDir(t);

  const noArgs = runInstaller([]);
  assert.notEqual(noArgs.status, 0);

  const badPreset = runInstaller([target, "--preset", "cobol"]);
  assert.notEqual(badPreset.status, 0);
  assert.match(badPreset.stderr, /typescript-node/);

  const badFlag = runInstaller([target, "--unknown"]);
  assert.notEqual(badFlag.status, 0);
});

test("all presets and default factory.config.json are valid JSON with required keys", () => {
  const files = [
    { name: "default", file: path.join(KIT_DIR, "factory.config.json") },
    ...PRESET_NAMES.map((name) => ({ name, file: path.join(PRESETS_DIR, `${name}.json`) })),
  ];

  for (const { name, file } of files) {
    assert.ok(fs.existsSync(file), `missing config file: ${file}`);
    const cfg = JSON.parse(fs.readFileSync(file, "utf8"));

    for (const key of ["baseBranch", "protectedBranches", "runsFolder", "models", "limits", "secrets", "levels", "checks"]) {
      assert.ok(key in cfg, `${name}: missing top-level key "${key}"`);
    }
    assert.ok(Array.isArray(cfg.protectedBranches) && cfg.protectedBranches.length > 0, `${name}: protectedBranches must be non-empty array`);
    assert.ok(Array.isArray(cfg.secrets) && cfg.secrets.length > 0, `${name}: secrets must be non-empty array`);

    for (const levelKey of ["high", "highTests", "holdout", "low", "neverLow", "newTests"]) {
      assert.ok(Array.isArray(cfg.levels[levelKey]), `${name}: levels.${levelKey} must be an array`);
    }

    for (const phase of ["package", "afterEachMerge", "batch", "gate"]) {
      assert.ok(Array.isArray(cfg.checks[phase]) && cfg.checks[phase].length > 0, `${name}: checks.${phase} must be non-empty array`);
    }

    const allChecks = Object.values(cfg.checks).flat();
    assert.ok(allChecks.some((c) => typeof c.timeoutSeconds === "number"), `${name}: should include timeoutSeconds example`);
    assert.ok(allChecks.some((c) => Array.isArray(c.requires) && c.requires.length > 0), `${name}: should include requires example`);
    assert.ok(allChecks.some((c) => c.parallel === true), `${name}: should include parallel example`);
    assert.ok(allChecks.some((c) => typeof c.mustPrint === "string" && c.mustPrint.length > 0), `${name}: should include mustPrint example`);
  }
});
