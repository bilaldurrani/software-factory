// Reads factory.config.json: from a commit when one is given (so a branch cannot change the rules it is judged by), else from the folder.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const CONFIG = "factory.config.json";

export const git = (cwd, ...args) =>
  execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 ** 2 }).trim();

export function loadConfig(cwd, commit) {
  let text, from = "the working folder";
  if (commit) {
    try {
      text = git(cwd, "show", `${commit}:${CONFIG}`);
      from = `commit ${git(cwd, "rev-parse", "--short", commit)}`;
    } catch {
      // Not in that commit yet: the first run after the kit was copied in.
    }
  }
  if (text === undefined) {
    const file = path.join(cwd, CONFIG);
    if (!fs.existsSync(file)) throw new Error(`no ${CONFIG} in ${cwd}: run /factory setup first`);
    text = fs.readFileSync(file, "utf8").trim(); // trim also takes the mark some Windows editors put in front
  }
  try {
    return { config: JSON.parse(text), from };
  } catch (e) {
    throw new Error(`${CONFIG} in ${from} is not valid JSON: ${e.message}`);
  }
}

function real(file) {
  let out = path.resolve(file);
  try {
    out = fs.realpathSync.native(out);
  } catch {
    // Not on disk: compared as written.
  }
  return process.platform === "win32" ? out.toLowerCase() : out;
}

/** Was this file the one node was started with? By real path: a tool started through a linked folder must not do nothing and exit 0. */
export const isEntry = (url) => Boolean(process.argv[1]) && real(process.argv[1]) === real(fileURLToPath(url));
