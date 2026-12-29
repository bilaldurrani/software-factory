// Tests for guard.mjs (an opt-in PreToolUse hook) and guard-settings.example.json.
// Run: node --test tools/factory/guard.test.mjs
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { evaluate } from "./guard.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const guardScript = path.join(here, "guard.mjs");
const settingsFile = path.join(here, "guard-settings.example.json");

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "factory-guard-test-"));
after(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));

const git = (cwd, ...args) =>
  execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

const write = (file, content) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
};

// Build a real throwaway git repo + a builder worktree under .claude/worktrees/pkg-1
const mainRepo = path.join(tmpRoot, "repo");
const outsideDir = path.join(tmpRoot, "outside");
const siblingPrefixDir = path.join(tmpRoot, "repo-evil");
fs.mkdirSync(mainRepo, { recursive: true });
fs.mkdirSync(outsideDir, { recursive: true });
fs.mkdirSync(siblingPrefixDir, { recursive: true });

git(mainRepo, "init", "-q", "-b", "main");
fs.appendFileSync(
  path.join(mainRepo, ".git", "config"),
  `[user]\n  name = test\n  email = test@example.com\n[commit]\n  gpgsign = false\n`,
);
const baseConfig = {
  protectedBranches: ["main", "master"],
  runsFolder: ".factory/runs",
  secrets: ["secrets/**", "*.p12", "config/creds.json"],
  levels: {
    holdout: ["tests/holdout"],
  },
};
write(path.join(mainRepo, "factory.config.json"), JSON.stringify(baseConfig, null, 2));
write(path.join(mainRepo, "src", "app.js"), "export const x = 1;\n");
write(path.join(mainRepo, ".env"), "SECRET=top-secret\n");
write(path.join(mainRepo, ".env.example"), "SECRET=changeme\n");
write(path.join(mainRepo, "tests", "holdout", "secret.test.mjs"), "export const h = 1;\n");
write(path.join(mainRepo, "tests", "unit", "app.test.mjs"), "export const u = 1;\n");
git(mainRepo, "add", "-A");
git(mainRepo, "commit", "-q", "-m", "init");

const builderWt = path.join(mainRepo, ".claude", "worktrees", "pkg-1");
git(mainRepo, "worktree", "add", "-q", "-b", "pkg-1", builderWt, "main");

const integrationWt = path.join(mainRepo, ".claude", "worktrees", "integration");
git(mainRepo, "worktree", "add", "-q", "-b", "integration", integrationWt, "main");

describe("Guard 1: Worktree Boundary Guard", () => {
  test("blocks Edit, Write, MultiEdit, NotebookEdit outside active worktree", () => {
    const outsideFile = path.join(outsideDir, "escape.js");
    for (const tool_name of ["Edit", "Write", "MultiEdit", "NotebookEdit"]) {
      const input = tool_name === "NotebookEdit" ? { notebook_path: outsideFile } : { file_path: outsideFile };
      const res = evaluate({ tool_name, tool_input: input, cwd: builderWt }, { env: {} });
      assert.equal(res.allow, false, `${tool_name} outside worktree must be blocked`);
      assert.match(res.reason, /worktree/i);
    }
  });

  test("blocks sibling directory sharing path prefix", () => {
    const res = evaluate(
      { tool_name: "Write", tool_input: { file_path: path.join(siblingPrefixDir, "pwn.js") }, cwd: mainRepo },
      { env: {} },
    );
    assert.equal(res.allow, false);
    assert.match(res.reason, /worktree/i);
  });

  test("allows Edit and Write inside active worktree", () => {
    const res = evaluate(
      { tool_name: "Edit", tool_input: { file_path: path.join(builderWt, "src", "app.js") }, cwd: builderWt },
      { env: {} },
    );
    assert.equal(res.allow, true);
  });

  test("allows writes inside configured runsFolder in main repo and FACTORY_HANDBACK_PATH", () => {
    const runLog = path.join(mainRepo, ".factory", "runs", "run-1", "LOG.md");
    const r1 = evaluate(
      { tool_name: "Write", tool_input: { file_path: runLog }, cwd: builderWt },
      { env: {} },
    );
    assert.equal(r1.allow, true);

    const handback = path.join(outsideDir, "handback.md");
    const r2 = evaluate(
      { tool_name: "Write", tool_input: { file_path: handback }, cwd: builderWt },
      { env: { FACTORY_HANDBACK_PATH: handback } },
    );
    assert.equal(r2.allow, true);
  });

  test("normalizes Windows drive and path casing", () => {
    const allowed = evaluate(
      { tool_name: "Edit", tool_input: { file_path: "c:\\Repo\\SRC\\app.js" }, cwd: "C:\\Repo" },
      { worktreeRoot: "C:\\Repo", branch: "main", config: {}, env: {}, platform: "win32" },
    );
    assert.equal(allowed.allow, true);

    const blocked = evaluate(
      { tool_name: "Edit", tool_input: { file_path: "D:\\Other\\app.js" }, cwd: "C:\\Repo" },
      { worktreeRoot: "C:\\Repo", branch: "main", config: {}, env: {}, platform: "win32" },
    );
    assert.equal(blocked.allow, false);
  });
});

describe("Guard 2: Secrets Guard", () => {
  test("blocks Read/Edit/Write on .env, .env.*, *.pem, *.key, and config.secrets", () => {
    const blockedPaths = [
      ".env",
      ".env.local",
      ".env.production",
      "sub/.env",
      "certs/server.pem",
      "keys/private.key",
      "secrets/db/password.txt",
      "bundle.p12",
      "config/creds.json",
    ];
    for (const rel of blockedPaths) {
      for (const tool_name of ["Read", "Edit", "Write"]) {
        const res = evaluate(
          { tool_name, tool_input: { file_path: path.join(mainRepo, rel) }, cwd: mainRepo },
          { env: {} },
        );
        assert.equal(res.allow, false, `${tool_name} on ${rel} must be blocked`);
        assert.match(res.reason, /secret/i);
      }
    }
  });

  test("allows .env.example, .env.sample, .env.template and normal files", () => {
    for (const rel of [".env.example", ".env.sample", ".env.template", "src/app.js"]) {
      const res = evaluate(
        { tool_name: "Read", tool_input: { file_path: path.join(mainRepo, rel) }, cwd: mainRepo },
        { env: {} },
      );
      assert.equal(res.allow, true, `Read on ${rel} should be allowed`);
    }
  });

  test("blocks Bash commands directly printing or copying secrets", () => {
    const badCmds = [
      "cat .env",
      "Get-Content .env",
      "cp .env /tmp/leak",
      "echo hi && cat .env.local",
      "head -n 5 certs/server.pem",
      "type keys\\private.key",
      "cat secrets/token.txt",
    ];
    for (const command of badCmds) {
      const res = evaluate({ tool_name: "Bash", tool_input: { command }, cwd: mainRepo }, { env: {} });
      assert.equal(res.allow, false, `Bash "${command}" must be blocked`);
      assert.match(res.reason, /secret/i);
    }
  });

  test("allows project scripts and reading .env.example via Bash", () => {
    for (const command of ["npm test", "node src/app.js", "cat .env.example", "Get-Content .env.template"]) {
      const res = evaluate({ tool_name: "Bash", tool_input: { command }, cwd: mainRepo }, { env: {} });
      assert.equal(res.allow, true, `Bash "${command}" should be allowed`);
    }
  });
});

describe("Guard 3: Builder Boundary Guard", () => {
  test("blocks git push, git stash, and git reset --hard when FACTORY_ROLE=builder", () => {
    for (const command of [
      "git push",
      "git push origin pkg-1",
      "git -C . push origin main",
      "git stash",
      "git stash pop",
      "git reset --hard",
      "git reset --hard HEAD~1",
      "git status && git push",
    ]) {
      const res = evaluate(
        { tool_name: "Bash", tool_input: { command }, cwd: mainRepo },
        { env: { FACTORY_ROLE: "builder" } },
      );
      assert.equal(res.allow, false, `Builder "${command}" must be blocked`);
      assert.match(res.reason, /builder/i);
    }
  });

  test("allows safe git commands for builders", () => {
    for (const command of [
      "git status",
      "git diff",
      'git commit -m "fix git push guard"',
      "git reset --soft HEAD~1",
      "git add src/app.js",
    ]) {
      const res = evaluate(
        { tool_name: "Bash", tool_input: { command }, cwd: builderWt },
        { env: { FACTORY_ROLE: "builder" } },
      );
      assert.equal(res.allow, true, `Builder "${command}" should be allowed`);
    }
  });

  test("blocks Edit/Write to kit and governance files for builders", () => {
    const kitFiles = [
      "tools/factory/guard.mjs",
      "factory.config.json",
      "FACTORY.md",
      ".claude/settings.json",
      "CLAUDE.md",
      "AGENTS.md",
    ];
    for (const rel of kitFiles) {
      const res = evaluate(
        { tool_name: "Edit", tool_input: { file_path: path.join(builderWt, rel) }, cwd: builderWt },
        { env: {} }, // auto-detected builder via .claude/worktrees/pkg-1
      );
      assert.equal(res.allow, false, `Builder edit of ${rel} must be blocked`);
      assert.match(res.reason, /builder|governance|kit/i);
    }
  });

  test("allows governance edits and git stash on integration branch or lead role", () => {
    const onIntegration = evaluate(
      { tool_name: "Edit", tool_input: { file_path: path.join(integrationWt, "FACTORY.md") }, cwd: integrationWt },
      { env: {} },
    );
    assert.equal(onIntegration.allow, true);

    const asLead = evaluate(
      { tool_name: "Bash", tool_input: { command: "git stash" }, cwd: builderWt },
      { env: { FACTORY_ROLE: "lead" } },
    );
    assert.equal(asLead.allow, true);
  });
});

describe("Guard 4: Holdout Scenarios Guard", () => {
  test("blocks builder from reading, editing, or bash-accessing holdout paths", () => {
    const holdoutFile = path.join(builderWt, "tests", "holdout", "secret.test.mjs");
    for (const tool_name of ["Read", "Edit", "Write"]) {
      const res = evaluate(
        { tool_name, tool_input: { file_path: holdoutFile }, cwd: builderWt },
        { env: { FACTORY_ROLE: "builder" } },
      );
      assert.equal(res.allow, false, `Builder ${tool_name} on holdout must be blocked`);
      assert.match(res.reason, /holdout/i);
    }

    for (const command of [
      "cat tests/holdout/secret.test.mjs",
      "ls tests/holdout",
      "node --test tests\\holdout\\secret.test.mjs",
      `cat "${path.join(mainRepo, "tests", "holdout", "secret.test.mjs")}"`,
    ]) {
      const res = evaluate(
        { tool_name: "Bash", tool_input: { command }, cwd: builderWt },
        { env: { FACTORY_ROLE: "builder" } },
      );
      assert.equal(res.allow, false, `Builder Bash "${command}" on holdout must be blocked`);
      assert.match(res.reason, /holdout/i);
    }
  });

  test("blocks builder in worktree from reading holdout files via mainRepoRoot", () => {
    const mainHoldoutFile = path.join(mainRepo, "tests", "holdout", "secret.test.mjs");
    const res = evaluate(
      { tool_name: "Read", tool_input: { file_path: mainHoldoutFile }, cwd: builderWt },
      { env: { FACTORY_ROLE: "builder" } },
    );
    assert.equal(res.allow, false, "Builder Read of mainRepoRoot holdout file must be blocked");
    assert.match(res.reason, /holdout/i);
  });

  test("allows builder on non-holdout tests and allows checker/lead on holdouts", () => {
    const unitFile = path.join(builderWt, "tests", "unit", "app.test.mjs");
    assert.equal(
      evaluate({ tool_name: "Read", tool_input: { file_path: unitFile }, cwd: builderWt }, { env: { FACTORY_ROLE: "builder" } }).allow,
      true,
    );

    const holdoutFile = path.join(builderWt, "tests", "holdout", "secret.test.mjs");
    for (const role of ["checker", "lead"]) {
      assert.equal(
        evaluate({ tool_name: "Read", tool_input: { file_path: holdoutFile }, cwd: builderWt }, { env: { FACTORY_ROLE: role } }).allow,
        true,
        `${role} should be allowed to read holdouts`,
      );
      assert.equal(
        evaluate({ tool_name: "Bash", tool_input: { command: "node --test tests/holdout/secret.test.mjs" }, cwd: builderWt }, { env: { FACTORY_ROLE: role } }).allow,
        true,
        `${role} should be allowed to run holdouts`,
      );
    }
  });
});

describe("Guard 5: Lead Lock Guard", () => {
  test("blocks batch.mjs merge and protected-branch push when another session holds Lead lock in RESUME.md", () => {
    const runDir = path.join(tmpRoot, "run-resume");
    write(path.join(runDir, "RESUME.md"), "Lead: primary (session lead-111) since 2026-12-29 10:00\n");

    const blockedMerge = evaluate(
      { tool_name: "Bash", tool_input: { command: "node tools/factory/batch.mjs merge . p1" }, cwd: mainRepo, session_id: "intruder-222" },
      { env: { FACTORY_RUN_DIR: runDir } },
    );
    assert.equal(blockedMerge.allow, false);
    assert.match(blockedMerge.reason, /lead lock/i);

    const blockedPush = evaluate(
      { tool_name: "Bash", tool_input: { command: "git push origin HEAD:main" }, cwd: mainRepo, session_id: "intruder-222" },
      { env: { FACTORY_RUN_DIR: runDir } },
    );
    assert.equal(blockedPush.allow, false);
    assert.match(blockedPush.reason, /lead lock/i);

    // Matching session is allowed (via event.session_id or CLAUDE_CODE_SESSION_ID)
    assert.equal(
      evaluate(
        { tool_name: "Bash", tool_input: { command: "node tools/factory/batch.mjs merge . p1" }, cwd: mainRepo, session_id: "lead-111" },
        { env: { FACTORY_RUN_DIR: runDir } },
      ).allow,
      true,
    );
    assert.equal(
      evaluate(
        { tool_name: "Bash", tool_input: { command: "git push origin main" }, cwd: mainRepo },
        { env: { FACTORY_RUN_DIR: runDir, CLAUDE_CODE_SESSION_ID: "lead-111" } },
      ).allow,
      true,
    );

    // Pushing to a non-protected branch is allowed
    assert.equal(
      evaluate(
        { tool_name: "Bash", tool_input: { command: "git push origin feature-x" }, cwd: mainRepo, session_id: "intruder-222" },
        { env: { FACTORY_RUN_DIR: runDir } },
      ).allow,
      true,
    );
  });

  test("reads Lead lock from state.json and allows when Lead is none", () => {
    const stateDir = path.join(tmpRoot, "run-state");
    write(path.join(stateDir, "state.json"), JSON.stringify({ leadSessionId: "lead-json-9" }));

    assert.equal(
      evaluate(
        { tool_name: "Bash", tool_input: { command: "node tools/factory/batch.mjs merge . p1" }, cwd: mainRepo, session_id: "other" },
        { env: { FACTORY_RUN_DIR: stateDir } },
      ).allow,
      false,
    );
    assert.equal(
      evaluate(
        { tool_name: "Bash", tool_input: { command: "node tools/factory/batch.mjs merge . p1" }, cwd: mainRepo, session_id: "lead-json-9" },
        { env: { FACTORY_RUN_DIR: stateDir } },
      ).allow,
      true,
    );

    const noneDir = path.join(tmpRoot, "run-none");
    write(path.join(noneDir, "RESUME.md"), "Lead: none since 2026-12-29 12:00\n");
    assert.equal(
      evaluate(
        { tool_name: "Bash", tool_input: { command: "node tools/factory/batch.mjs merge . p1" }, cwd: mainRepo, session_id: "anyone" },
        { env: { FACTORY_RUN_DIR: noneDir } },
      ).allow,
      true,
    );
  });
});

describe("CLI end-to-end and guard-settings.example.json", () => {
  test("CLI exits 0 on allowed event and exits 2 with BLOCKED: on stderr for blocked event", () => {
    const ok = spawnSync(process.execPath, [guardScript], {
      input: JSON.stringify({ tool_name: "Read", tool_input: { file_path: path.join(mainRepo, "src", "app.js") }, cwd: mainRepo }),
      encoding: "utf8",
      env: { ...process.env, FACTORY_ROLE: "" },
    });
    assert.equal(ok.status, 0);
    assert.equal(ok.stderr, "");

    const blocked = spawnSync(process.execPath, [guardScript], {
      input: JSON.stringify({ tool_name: "Read", tool_input: { file_path: path.join(mainRepo, ".env") }, cwd: mainRepo }),
      encoding: "utf8",
      env: { ...process.env, FACTORY_ROLE: "" },
    });
    assert.equal(blocked.status, 2);
    assert.match(blocked.stderr, /^BLOCKED: /);
  });

  test("guard-settings.example.json wires the PreToolUse hook to guard.mjs", () => {
    const raw = fs.readFileSync(settingsFile, "utf8");
    const settings = JSON.parse(raw);
    const rules = settings?.hooks?.PreToolUse;
    assert.ok(Array.isArray(rules) && rules.length > 0, "hooks.PreToolUse must be a non-empty array");
    const entry = rules.find((r) => r.matcher === "Read|Edit|Write|MultiEdit|NotebookEdit|Grep|Glob|Bash|PowerShell");
    assert.ok(entry, "matcher must cover Read, Edit, Write, MultiEdit, NotebookEdit, Grep, Glob, Bash, and PowerShell");
    assert.ok(
      entry.hooks.some((h) => h.type === "command" && h.command === 'node "$CLAUDE_PROJECT_DIR/tools/factory/guard.mjs"'),
      'hook must run node "$CLAUDE_PROJECT_DIR/tools/factory/guard.mjs"',
    );
  });
});
