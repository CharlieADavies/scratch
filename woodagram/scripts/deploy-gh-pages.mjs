import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const woodagramDir = resolve(__dirname, '..');
const repoRoot = resolve(woodagramDir, '..');
const distDir = join(woodagramDir, 'dist');

if (!existsSync(distDir)) {
  throw new Error('dist/ not found. Run "npm run build" first.');
}

const workDir = mkdtempSync(join(tmpdir(), 'woodagram-gh-pages-'));

function git(args, cwd = workDir) {
  return execFileSync('git', args, { cwd, stdio: 'pipe', encoding: 'utf8' }).trim();
}

try {
  const remoteUrl = git(['remote', 'get-url', 'origin'], repoRoot);
  const headSha = git(['rev-parse', '--short', 'HEAD'], repoRoot);
  const objectFormat = git(['rev-parse', '--show-object-format'], repoRoot) || 'sha1';

  git(['init', `--object-format=${objectFormat}`, '-b', 'gh-pages']);
  git(['remote', 'add', 'origin', remoteUrl]);

  // Disable Jekyll processing on GitHub Pages
  writeFileSync(join(workDir, '.nojekyll'), '');

  // Copy Woodagram static bundle into /woodagram/
  const targetWoodagramDir = join(workDir, 'woodagram');
  mkdirSync(targetWoodagramDir, { recursive: true });
  cpSync(distDir, targetWoodagramDir, { recursive: true });

  // Friendly root landing/redirect page at / -> ./woodagram/
  writeFileSync(
    join(workDir, 'index.html'),
    `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta http-equiv="refresh" content="0; url=./woodagram/" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Woodagram — Redirecting…</title>
    <script>window.location.replace('./woodagram/' + window.location.search + window.location.hash);</script>
  </head>
  <body style="font-family: system-ui, sans-serif; background: #FAF7F0; color: #221F1B; padding: 2rem;">
    <p>Opening <a href="./woodagram/">Woodagram</a>…</p>
  </body>
</html>
`
  );

  git(['add', '-A']);
  git(['commit', '-m', `Deploy Woodagram to GitHub Pages (from ${headSha})`]);
  git(['push', '--force', 'origin', 'gh-pages:gh-pages']);
  console.log(`Published Woodagram (${headSha}) to origin/gh-pages.`);
} finally {
  rmSync(workDir, { recursive: true, force: true });
}
