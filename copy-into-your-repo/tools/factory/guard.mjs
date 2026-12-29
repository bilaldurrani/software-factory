// EXPERIMENTAL, off by default: a Claude Code PreToolUse hook for the factory's safety boundaries.
// Switch it on by copying the hooks of guard-settings.example.json into .claude/settings.json. Known limits: README.md, "The guard".
// Protocol: reads JSON on stdin; exits 0 to allow, exits 2 with "BLOCKED: <reason>" on stderr to deny.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { git, isEntry, loadConfig } from "./config.mjs";

const WRITE_TOOLS = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);
const FILE_TOOLS = new Set(["Read", ...WRITE_TOOLS]);
const SEARCH_TOOLS = new Set(["Grep", "Glob"]);
const SHELL_TOOLS = new Set(["Bash", "PowerShell"]);
const ALLOWED_ENV_FILES = new Set([".env.example", ".env.sample", ".env.template"]);
const SECRET_READ_CMDS = new Set([
  "cat", "head", "tail", "less", "more", "type", "get-content", "gc",
  "cp", "copy", "copy-item", "cpi", "mv", "move", "move-item",
  "scp", "rsync", "grep", "rg", "awk", "sed", "base64", "xxd",
  "od", "strings", "nl", "tac", "sort", "select-string", "curl", "wget",
]);
const GIT_FLAGS_WITH_VALUE = new Set([
  "-C", "-c", "--git-dir", "--work-tree", "--namespace", "--super-prefix", "--config-env",
]);
const PUSH_FLAGS_WITH_VALUE = new Set(["-o", "--push-option", "--repo", "--receive-pack", "--exec"]);

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Resolves a path (including symlinks in existing ancestor dirs) and normalizes slashes and Windows case. */
function normalizePath(inputPath, cwd, platform = process.platform) {
  const pathApi = platform === "win32" ? path.win32 : path.posix;
  let resolved = pathApi.resolve(cwd, inputPath);

  if (platform === process.platform) {
    resolved = realpathWithAncestors(resolved);
  }

  let out = resolved.replaceAll("\\", "/").replace(/\/+$/, "");
  if (platform === "win32") out = out.toLowerCase();
  if (/^[a-z]:$/.test(out)) out += "/";
  return out || "/";
}

function realpathWithAncestors(target) {
  const tail = [];
  let cur = target;
  while (true) {
    try {
      const real = fs.realpathSync.native(cur);
      return tail.length ? path.join(real, ...tail.reverse()) : real;
    } catch {
      const parent = path.dirname(cur);
      if (parent === cur) return target;
      tail.push(path.basename(cur));
      cur = parent;
    }
  }
}

function isInside(targetNorm, rootNorm) {
  if (!rootNorm) return false;
  if (targetNorm === rootNorm) return true;
  const prefix = rootNorm.endsWith("/") ? rootNorm : `${rootNorm}/`;
  return targetNorm.startsWith(prefix);
}

function relativeTo(targetNorm, rootNorm) {
  if (!rootNorm) return null;
  if (targetNorm === rootNorm) return "";
  const prefix = rootNorm.endsWith("/") ? rootNorm : `${rootNorm}/`;
  return targetNorm.startsWith(prefix) ? targetNorm.slice(prefix.length) : null;
}

/** Matches a simple glob (*, **, ?) or directory prefix against a repo-relative path or basename. */
function matchGlob(pattern, relPath, basename) {
  const pat = String(pattern || "").replaceAll("\\", "/").replace(/^\.\//, "").replace(/\/+$/, "").toLowerCase();
  if (!pat) return false;
  const rel = (relPath || "").replaceAll("\\", "/").replace(/^\.\//, "").toLowerCase();
  const base = (basename || "").toLowerCase();

  const hasGlob = /[*?]/.test(pat);
  if (!hasGlob) {
    if (!pat.includes("/")) return base === pat || rel === pat || rel.startsWith(`${pat}/`);
    return rel === pat || rel.startsWith(`${pat}/`);
  }

  const reStr = pat
    .split("**")
    .map((part) => part.split("*").map((s) => s.split("?").map(escapeRe).join("[^/]")).join("[^/]*"))
    .join(".*");
  const re = new RegExp(`^${reStr}$`, "i");
  return pat.includes("/") ? re.test(rel) : re.test(base) || re.test(rel);
}

function isSecretFile(rawPath, relPath, config) {
  const clean = String(rawPath || "").replaceAll("\\", "/").replace(/\/+$/, "");
  const base = path.posix.basename(clean).toLowerCase();
  if (!base) return false;
  if (base === ".env") return true;
  if (base.startsWith(".env.") && !ALLOWED_ENV_FILES.has(base)) return true;
  if (base.endsWith(".pem") || base.endsWith(".key")) return true;

  const extras = Array.isArray(config?.secrets) ? config.secrets : [];
  for (const pat of extras) {
    if (matchGlob(pat, relPath || clean, base)) return true;
  }
  return false;
}

/** Splits a shell command line into subcommands on unquoted ;, &&, ||, |, and newlines. */
function splitCommands(cmd) {
  const parts = [];
  let cur = "";
  let quote = null;
  for (let i = 0; i < cmd.length; i++) {
    const ch = cmd[i];
    if (quote) {
      cur += ch;
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      cur += ch;
      continue;
    }
    if (ch === "\n" || ch === "\r" || ch === ";") {
      if (cur.trim()) parts.push(cur.trim());
      cur = "";
      continue;
    }
    if ((ch === "&" && cmd[i + 1] === "&") || (ch === "|" && cmd[i + 1] === "|")) {
      if (cur.trim()) parts.push(cur.trim());
      cur = "";
      i++;
      continue;
    }
    if (ch === "|") {
      if (cur.trim()) parts.push(cur.trim());
      cur = "";
      continue;
    }
    cur += ch;
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

/** Extracts inner commands from $(...) and backtick `...` command substitutions so nested reads are checked too. */
function extractSubshells(cmd) {
  const found = [];
  for (let i = 0; i < cmd.length; i++) {
    if (cmd[i] === "$" && cmd[i + 1] === "(") {
      let depth = 1;
      let j = i + 2;
      let quote = null;
      while (j < cmd.length && depth > 0) {
        const ch = cmd[j];
        if (quote) {
          if (ch === quote) quote = null;
        } else if (ch === "'" || ch === '"') {
          quote = ch;
        } else if (ch === "(") {
          depth++;
        } else if (ch === ")") {
          depth--;
        }
        j++;
      }
      if (depth === 0) {
        const inner = cmd.slice(i + 2, j - 1).trim();
        if (inner) found.push(...splitCommands(inner), ...extractSubshells(inner));
      }
    } else if (cmd[i] === "`") {
      const end = cmd.indexOf("`", i + 1);
      if (end > i + 1) {
        const inner = cmd.slice(i + 1, end).trim();
        if (inner) found.push(...splitCommands(inner));
        i = end;
      }
    }
  }
  return found;
}

/** Tokenizes one subcommand preserving quotes boundaries without stripping Windows backslashes. */
function tokenize(subcmd) {
  const tokens = [];
  let cur = "";
  let quote = null;
  for (let i = 0; i < subcmd.length; i++) {
    const ch = subcmd[i];
    if (quote) {
      if (ch === quote) quote = null;
      else cur += ch;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      continue;
    }
    if (/\s/.test(ch)) {
      if (cur) {
        tokens.push(cur);
        cur = "";
      }
      continue;
    }
    cur += ch;
  }
  if (cur) tokens.push(cur);
  return tokens;
}

/** Strips leading KEY=VAL env assignments from a token list. */
function stripEnvPrefix(tokens) {
  let i = 0;
  while (i < tokens.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(tokens[i])) i++;
  return tokens.slice(i);
}

function commandBase(token) {
  return path.posix.basename(String(token || "").replaceAll("\\", "/")).replace(/\.exe$/i, "").toLowerCase();
}

/** Parses a git subcommand and its arguments, skipping global git flags. */
function parseGitCommand(tokens) {
  const list = stripEnvPrefix(tokens);
  if (!list.length || commandBase(list[0]) !== "git") return null;
  let i = 1;
  while (i < list.length && list[i].startsWith("-")) {
    const flag = list[i];
    i++;
    if (GIT_FLAGS_WITH_VALUE.has(flag) && i < list.length) i++;
  }
  if (i >= list.length) return null;
  return { sub: list[i].toLowerCase(), args: list.slice(i + 1) };
}

function isGovernanceFile(relPath) {
  if (!relPath) return false;
  const rel = relPath.replaceAll("\\", "/").replace(/^\.\//, "").toLowerCase();
  if (rel === "tools/factory" || rel.startsWith("tools/factory/")) return true;
  if (rel === "factory.config.json" || rel === "factory.md") return true;
  if (rel === ".claude" || rel.startsWith(".claude/") || rel.includes("/.claude/")) return true;
  if (rel === "claude.md" || rel.endsWith("/claude.md")) return true;
  if (rel === "agents.md" || rel.endsWith("/agents.md")) return true;
  return false;
}

function isIntegrationBranch(branch, config, env) {
  if (!branch) return false;
  if (env.FACTORY_INTEGRATION_BRANCH && branch === env.FACTORY_INTEGRATION_BRANCH) return true;
  if (config?.integrationBranch && branch === config.integrationBranch) return true;
  return branch === "integration" || /(?:^|\/)integration(?:\/|$)/i.test(branch);
}

/** An agent the lead started runs in the lead's folder, with the lead's session id and environment. So its agent_id decides first, never its folder. */
function isBuilderRole({ isSubagent, isChecker, isLeadSession, worktreeRootNorm, branch, config, env }) {
  if (isSubagent) return !isChecker;
  const role = (env.FACTORY_ROLE || "").trim().toLowerCase();
  if (role === "builder") return true;
  if (role === "lead" || role === "checker" || isLeadSession) return false;
  const inWorktrees = /(?:^|\/)\.claude\/worktrees(?:\/|$)/i.test(worktreeRootNorm || "");
  return inWorktrees && !isIntegrationBranch(branch, config, env);
}

/** The checkout a path lies in: the nearest folder above it with a .git entry. `linked` is true for a worktree of this project. */
function checkoutOf(targetNorm, mainRepoNorm) {
  for (let dir = targetNorm; ; dir = path.dirname(dir)) {
    const dotGit = path.join(dir, ".git");
    if (fs.existsSync(dotGit)) {
      let linked = false;
      if (mainRepoNorm && fs.statSync(dotGit).isFile()) {
        const gitdir = fs.readFileSync(dotGit, "utf8").match(/^gitdir:\s*(.+)$/m)?.[1].trim();
        linked = Boolean(gitdir) && isInside(normalizePath(gitdir, dir), `${mainRepoNorm}/.git/worktrees`);
      }
      return { root: normalizePath(dir, dir), linked };
    }
    if (path.dirname(dir) === dir) return null;
  }
}

/** The lead's own worktrees are named after the run: <run> to merge in, <run>-w2, <run>-w3 for the chats after a handover (SKILL.md, section 1). */
function isLeadsWorktree(rootNorm, run) {
  if (!run) return false;
  const family = run.toLowerCase().replace(/-w\d+$/, "");
  return new RegExp(`^${escapeRe(family)}(-w\\d+)?$`).test(path.posix.basename(rootNorm).toLowerCase());
}

/** Extracts an active Lead session ID from RESUME.md or state.json in a run directory, or null if none. */
function readLeadFromDir(dir) {
  if (!dir || !fs.existsSync(dir)) return null;

  const stateFile = path.join(dir, "state.json");
  if (fs.existsSync(stateFile)) {
    try {
      const state = JSON.parse(fs.readFileSync(stateFile, "utf8"));
      if (state?.lead === null || (typeof state?.lead === "string" && state.lead.toLowerCase() === "none")) {
        return null;
      }
      const id =
        state?.session ||
        state?.leadSessionId ||
        state?.lead?.sessionId ||
        state?.lead?.session_id ||
        (typeof state?.lead === "string" && state.lead.toLowerCase() !== "none" ? state.lead : null);
      if (id && String(id).trim() && String(id).trim().toLowerCase() !== "none") {
        return String(id).trim();
      }
    } catch {
      // Ignore unreadable state.json.
    }
  }

  const resumeFile = path.join(dir, "RESUME.md");
  if (fs.existsSync(resumeFile)) {
    try {
      const text = fs.readFileSync(resumeFile, "utf8");
      const m = text.match(/^Lead:\s*(.+)$/im);
      if (m) {
        const line = m[1].trim();
        if (/^none\b/i.test(line)) return null;
        const sess = line.match(/\(\s*session\s+([^\s)]+)\s*\)/i);
        if (sess) return sess[1].trim();
        const single = line.split(/\s+/)[0];
        if (single && single.toLowerCase() !== "none") return single;
      }
    } catch {
      // Ignore unreadable RESUME.md.
    }
  }

  return null;
}

/** From state.json, else from the folder's name, <date>-<run>. */
function runName(dir) {
  try {
    const { run } = JSON.parse(fs.readFileSync(path.join(dir, "state.json"), "utf8"));
    if (typeof run === "string" && run.trim()) return run.trim();
  } catch {
    // No state.json, or not readable: the folder's name says it too.
  }
  return path.basename(dir).replace(/^\d{4}-\d{2}-\d{2}-/, "");
}

/** Every run that has a lead now, newest first by its dated folder name: { lead: <session id>, run: <name> }. */
function findLedRuns(env, config, mainRepoRoot, worktreeRoot) {
  const read = (dir) => {
    const lead = readLeadFromDir(dir);
    return lead ? [{ lead, run: runName(dir) }] : [];
  };
  if (env.FACTORY_RUN_DIR) return read(env.FACTORY_RUN_DIR);

  const direct = [];
  const dated = [];
  const roots = new Set([mainRepoRoot, worktreeRoot].filter(Boolean));
  const worktrees = path.join(mainRepoRoot || "", ".claude", "worktrees"); // a background lead keeps its run folder in one of these
  if (mainRepoRoot && fs.existsSync(worktrees)) for (const name of fs.readdirSync(worktrees)) roots.add(path.join(worktrees, name));
  for (const root of roots) {
    const base = path.resolve(root, config?.runsFolder || ".factory/runs");
    direct.push(...read(base));
    try {
      for (const e of fs.readdirSync(base, { withFileTypes: true })) if (e.isDirectory()) dated.push(path.join(base, e.name));
    } catch {
      // No runs folder here.
    }
  }
  dated.sort((x, y) => path.basename(y).localeCompare(path.basename(x)));
  return [...direct, ...dated.flatMap(read)];
}

function isProtectedPush(gitCmd, currentBranch, config) {
  if (!gitCmd || gitCmd.sub !== "push") return false;
  const protectedList = (Array.isArray(config?.protectedBranches) ? config.protectedBranches : ["main", "master"]).map(
    (b) => b.toLowerCase(),
  );
  const positional = [];
  for (let i = 0; i < gitCmd.args.length; i++) {
    const arg = gitCmd.args[i];
    if (arg === "--") {
      positional.push(...gitCmd.args.slice(i + 1));
      break;
    }
    if (arg.startsWith("-")) {
      if (PUSH_FLAGS_WITH_VALUE.has(arg)) i++;
      continue;
    }
    positional.push(arg);
  }

  const refspecs = positional.slice(1);
  if (refspecs.length === 0) {
    return Boolean(currentBranch && protectedList.includes(currentBranch.toLowerCase()));
  }
  for (const spec of refspecs) {
    const dest = (spec.includes(":") ? spec.split(":").at(-1) : spec).replace(/^\+/, "").replace(/^refs\/heads\//i, "");
    if (dest && protectedList.includes(dest.toLowerCase())) return true;
  }
  return false;
}

function isBatchMerge(tokens) {
  const list = stripEnvPrefix(tokens);
  const batchIdx = list.findIndex((t) => /(?:^|[\\/])batch\.mjs$/i.test(t));
  return batchIdx >= 0 && list[batchIdx + 1]?.toLowerCase() === "merge";
}

function detectGitContext(cwd, options, platform) {
  let worktreeRoot = options.worktreeRoot;
  let mainRepoRoot = options.mainRepoRoot;
  let branch = options.branch;

  if (worktreeRoot === undefined && platform === process.platform) {
    try {
      worktreeRoot = git(cwd, "rev-parse", "--show-toplevel");
    } catch {
      worktreeRoot = null;
    }
  }
  if (mainRepoRoot === undefined && worktreeRoot && platform === process.platform) {
    try {
      const common = path.resolve(worktreeRoot, git(worktreeRoot, "rev-parse", "--git-common-dir"));
      mainRepoRoot = path.basename(common).toLowerCase() === ".git" ? path.dirname(common) : worktreeRoot;
    } catch {
      mainRepoRoot = worktreeRoot;
    }
  }
  if (branch === undefined && worktreeRoot && platform === process.platform) {
    try {
      branch = git(worktreeRoot, "rev-parse", "--abbrev-ref", "HEAD");
    } catch {
      branch = "";
    }
  }
  return { worktreeRoot, mainRepoRoot: mainRepoRoot || worktreeRoot, branch: branch || "" };
}

/** Evaluates a Claude Code PreToolUse event against all 5 factory guards. */
export function evaluate(event, options = {}) {
  if (!event || typeof event !== "object") return { allow: true };
  const toolName = event.tool_name || "";
  const toolInput = event.tool_input && typeof event.tool_input === "object" ? event.tool_input : {};
  const env = options.env || process.env;
  const platform = options.platform || process.platform;
  const cwd = event.cwd || process.cwd();

  const { worktreeRoot, mainRepoRoot, branch } = detectGitContext(cwd, options, platform);
  let config = options.config;
  if (config === undefined) {
    try {
      config = loadConfig(worktreeRoot || cwd).config;
    } catch {
      config = {};
    }
  }

  const worktreeNorm = worktreeRoot ? normalizePath(worktreeRoot, cwd, platform) : null;
  const mainRepoNorm = mainRepoRoot ? normalizePath(mainRepoRoot, cwd, platform) : null;
  const currentSession = event.session_id || env.CLAUDE_CODE_SESSION_ID || "";
  const isSubagent = Boolean(event.agent_id && String(event.agent_id).trim());
  const isChecker = /\bchecker\b/i.test(String(event.agent_type || ""));
  const ledRuns = findLedRuns(env, config, mainRepoRoot, worktreeRoot);
  const activeLead = ledRuns[0]?.lead ?? null; // the newest run holds the lock
  const ownRun = ledRuns.find((r) => r.lead === currentSession); // an agent has its lead's session id
  const activeRun = ownRun ?? ledRuns[0];
  const isLeadSession = !isSubagent && Boolean(ownRun);
  const builder = isBuilderRole({ isSubagent, isChecker, isLeadSession, worktreeRootNorm: worktreeNorm, branch, config, env });

  // Extract file path for file-based and search tools
  const rawFilePath = toolInput.file_path || toolInput.notebook_path || toolInput.path || "";
  const targetNorm = (FILE_TOOLS.has(toolName) || SEARCH_TOOLS.has(toolName)) && rawFilePath ? normalizePath(rawFilePath, cwd, platform) : null;
  // The checkout the file lies in, which for a subagent is not the folder it runs in.
  const target = targetNorm && platform === process.platform ? checkoutOf(targetNorm, mainRepoNorm) : null;
  const targetRoot = target?.linked ? target.root : worktreeNorm;
  const relPath = targetNorm && targetRoot ? relativeTo(targetNorm, targetRoot) : null;
  const mainRelPath = targetNorm && mainRepoNorm ? relativeTo(targetNorm, mainRepoNorm) : null;

  // Guard 1: Worktree Boundary Guard
  const inLeadsWorktree = Boolean(target?.linked) && (isLeadsWorktree(target.root, activeRun?.run) || isIntegrationBranch(path.posix.basename(target.root), config, env));
  let inOwnPlace;
  if (isSubagent && activeRun) inOwnPlace = Boolean(target?.linked) && !inLeadsWorktree;
  else inOwnPlace = isInside(targetNorm || "", worktreeNorm) || (Boolean(target?.linked) && (isSubagent || isLeadSession));
  if (WRITE_TOOLS.has(toolName) && targetNorm && worktreeNorm && !inOwnPlace) {
    const runsFolder = config?.runsFolder || ".factory/runs";
    const allowedRoots = [];
    if (mainRepoRoot) {
      allowedRoots.push(normalizePath(runsFolder, mainRepoRoot, platform));
      allowedRoots.push(normalizePath(".scratch", mainRepoRoot, platform));
    }
    allowedRoots.push(normalizePath(runsFolder, worktreeRoot, platform));
    if (target) allowedRoots.push(normalizePath(runsFolder, target.root, platform));
    allowedRoots.push(normalizePath(path.join(os.tmpdir(), "claude"), cwd, platform));
    if (env.FACTORY_HANDBACK_PATH) allowedRoots.push(normalizePath(env.FACTORY_HANDBACK_PATH, cwd, platform));
    // Allow Claude Code's own user-level memory/config directory (~/.claude)
    const claudeHome = env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude");
    if (claudeHome) allowedRoots.push(normalizePath(claudeHome, cwd, platform));

    const inAllowed = allowedRoots.some((root) => isInside(targetNorm, root));
    if (!inAllowed) {
      const reason = isSubagent && activeRun
        ? `"${rawFilePath}" is not in a package worktree; write only in the worktree your brief names, by its absolute path`
        : `target path "${rawFilePath}" is outside active worktree "${worktreeRoot}"`;
      return { allow: false, reason };
    }
  }

  // Guard 2: Secrets Guard (file & search tools)
  if (FILE_TOOLS.has(toolName) && rawFilePath) {
    if (isSecretFile(rawFilePath, relPath, config)) {
      return { allow: false, reason: `secret file access blocked: "${rawFilePath}"` };
    }
  }
  if (SEARCH_TOOLS.has(toolName)) {
    const searchTargets = [toolInput.path, toolInput.glob, toolInput.pattern].filter((v) => typeof v === "string" && v.trim());
    for (const st of searchTargets) {
      const candidateRel = st === toolInput.path ? relPath : st;
      if (isSecretFile(st, candidateRel, config)) {
        return { allow: false, reason: `secret file search blocked in ${toolName}: "${st}"` };
      }
    }
  }

  // Guard 3: Builder Boundary Guard (file tools)
  if (builder && WRITE_TOOLS.has(toolName) && relPath !== null && isGovernanceFile(relPath)) {
    return { allow: false, reason: `builder cannot modify kit/governance file "${relPath}"` };
  }

  // Guard 4: Holdout Scenarios Guard (blocks builders; a subagent whose type has the word "checker" may read them)
  const holdouts = Array.isArray(config?.levels?.holdout) ? config.levels.holdout : [];
  if (builder && holdouts.length > 0 && (FILE_TOOLS.has(toolName) || SEARCH_TOOLS.has(toolName)) && (targetNorm || rawFilePath)) {
    const candidates = [relPath, mainRelPath].filter((p) => p !== null).map((p) => p.toLowerCase());
    for (const h of holdouts) {
      const prefix = String(h).replaceAll("\\", "/").replace(/^\.\//, "").replace(/\/+$/, "").toLowerCase();
      if (!prefix) continue;
      if (candidates.some((c) => c === prefix || c.startsWith(`${prefix}/`))) {
        return { allow: false, reason: `builder cannot access holdout scenario path "${rawFilePath}"` };
      }
      if (
        targetNorm &&
        ((worktreeRoot && isInside(targetNorm, normalizePath(prefix, worktreeRoot, platform))) ||
          (mainRepoRoot && isInside(targetNorm, normalizePath(prefix, mainRepoRoot, platform))))
      ) {
        return { allow: false, reason: `builder cannot access holdout scenario path "${rawFilePath}"` };
      }
    }
  }

  // Shell guards: Bash & PowerShell (Guards 2, 3, 4, 5)
  if (SHELL_TOOLS.has(toolName) && typeof toolInput.command === "string" && toolInput.command.trim()) {
    const command = toolInput.command;
    const subcommands = [...splitCommands(command), ...extractSubshells(command)];

    for (const sub of subcommands) {
      const tokens = tokenize(sub);
      if (!tokens.length) continue;

      // Guard 2: Secrets Guard (shell)
      const list = stripEnvPrefix(tokens);
      const cmd = commandBase(list[0]);
      if (SECRET_READ_CMDS.has(cmd)) {
        for (const arg of list.slice(1)) {
          if (arg.startsWith("-")) continue;
          const cleanArg = arg.replace(/^<+/, "");
          if (isSecretFile(cleanArg, cleanArg, config)) {
            return { allow: false, reason: `secret file access blocked in ${toolName} command: "${cleanArg}"` };
          }
        }
      }
      for (let i = 0; i < tokens.length; i++) {
        if (tokens[i] === "<" && tokens[i + 1] && isSecretFile(tokens[i + 1], tokens[i + 1], config)) {
          return { allow: false, reason: `secret file redirection blocked in ${toolName} command: "${tokens[i + 1]}"` };
        }
        if (tokens[i].startsWith("<") && tokens[i].length > 1) {
          const target = tokens[i].slice(1);
          if (isSecretFile(target, target, config)) {
            return { allow: false, reason: `secret file redirection blocked in ${toolName} command: "${target}"` };
          }
        }
      }

      // Guard 3: Builder Boundary Guard (shell)
      const gitCmd = parseGitCommand(tokens);
      if ((builder || isChecker) && gitCmd) {
        const who = builder ? "builder" : "checker";
        if (gitCmd.sub === "push") return { allow: false, reason: `${who} cannot run git push` };
        if (gitCmd.sub === "stash") return { allow: false, reason: `${who} cannot run git stash` };
        if (builder && gitCmd.sub === "reset" && gitCmd.args.includes("--hard")) {
          return { allow: false, reason: "builder cannot run git reset --hard" };
        }
      }

      // Guard 5: Lead Lock Guard (shell)
      if (isBatchMerge(tokens) || isProtectedPush(gitCmd, branch, config)) {
        if (isSubagent) {
          return {
            allow: false,
            reason: `subagent "${event.agent_id}" cannot run merge or protected push (lead only)`,
          };
        }
        if (activeLead && currentSession !== activeLead) {
          return {
            allow: false,
            reason: `lead lock is held by session "${activeLead}"; current session "${currentSession || "none"}" cannot run merge or protected push`,
          };
        }
      }
    }

    // Guard 4: Holdout Scenarios Guard (shell)
    if (builder && holdouts.length > 0) {
      const normalizedCmd = command.replaceAll("\\", "/");
      for (const h of holdouts) {
        const prefix = String(h).replaceAll("\\", "/").replace(/^\.\//, "").replace(/\/+$/, "");
        if (!prefix) continue;
        const re = new RegExp(`(?:^|[\\s"'=:/(\\[])(?:\\.\\/)?${escapeRe(prefix)}(?:$|[/\\s"':)\\]])`, "i");
        if (re.test(normalizedCmd)) {
          return { allow: false, reason: `builder cannot access holdout scenario path "${prefix}" in ${toolName}` };
        }
      }
    }
  }

  return { allow: true };
}

function main() {
  const raw = fs.readFileSync(0, "utf8").trim();
  if (!raw) process.exit(0);
  let event;
  try {
    event = JSON.parse(raw);
  } catch (e) {
    process.stderr.write(`BLOCKED: invalid JSON hook input (${e.message})\n`);
    process.exit(2);
  }
  const result = evaluate(event);
  if (!result.allow) {
    process.stderr.write(`BLOCKED: ${result.reason}\n`);
    process.exit(2);
  }
  process.exit(0);
}

if (isEntry(import.meta.url)) main();
