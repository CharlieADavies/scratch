import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Builds the app into its own folder on the gh-pages branch, leaving the other apps there alone.
// With --dry-run, stops short of pushing and leaves the result on disk.

const FOLDER = "lap-tracker";
const BASE = `/scratch/${FOLDER}`;

const app = join(import.meta.dirname, "..");
const dryRun = process.argv.includes("--dry-run");
const site = join(mkdtempSync(join(tmpdir(), "gh-pages-")), "site");

const run = (command, args, cwd = app) => execFileSync(command, args, { cwd, stdio: ["ignore", "pipe", "inherit"], encoding: "utf8" }).trim();

run("git", ["fetch", "origin", "gh-pages"]);
run("git", ["worktree", "add", "--detach", site, "FETCH_HEAD"]);
try {
  // Without this file, GitHub Pages leaves out folders like _astro whose names start with an underscore.
  if (!existsSync(join(site, ".nojekyll"))) throw new Error("gh-pages has no .nojekyll file");

  rmSync(join(site, FOLDER), { recursive: true, force: true });
  run("bunx", ["astro", "build", "--base", BASE, "--outDir", join(site, FOLDER)]);
  run("git", ["add", "-A", FOLDER], site);
  console.log(run("git", ["diff", "--cached", "--stat"], site) || "Nothing has changed.");

  if (dryRun) {
    console.log(`Not pushed. The site is in ${site}; remove it with: git worktree remove --force ${site}`);
  } else if (run("git", ["status", "--porcelain"], site)) {
    const sha = run("git", ["rev-parse", "--short", "HEAD"]);
    run("git", ["commit", "-m", `Deploy lap-tracker-web to GitHub Pages (from ${sha})`], site);
    run("git", ["push", "origin", "HEAD:gh-pages"], site);
    console.log(`Published ${sha} to gh-pages, under ${BASE}/`);
  }
} finally {
  if (!dryRun) run("git", ["worktree", "remove", "--force", site]);
}
