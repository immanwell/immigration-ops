/**
 * Checks that the tool can run and that no personal file can reach a repository:
 *
 *   npm run doctor
 *
 * Exits 1 when something has to be fixed. It uses nothing from node_modules at the start, so it
 * can say when that is missing.
 */

import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { USER_PATHS } from '../engine/paths.mjs';

const MIN_NODE = 20;
const PROFILE = 'config/profile.yml';

/** Output lines of a git command, or null when git fails. */
function gitLines(cwd, ...args) {
  try {
    const out = execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    return out.split('\n').filter(Boolean);
  } catch {
    return null;
  }
}

function checkGit(cwd, report) {
  if (gitLines(cwd, 'rev-parse', '--git-dir') === null) {
    report('ok', 'Not a git repository, so nothing can be committed by accident');
    return;
  }
  const tracked = gitLines(cwd, 'ls-files', '--', ...USER_PATHS) ?? [];
  for (const file of tracked) {
    report('error', `${file} is tracked by git, so the next commit or push can publish it. Run:\n         git rm --cached ${file}`);
  }

  const everCommitted = new Set(gitLines(cwd, 'log', '--all', '--pretty=format:', '--name-only', '--', ...USER_PATHS) ?? []);
  for (const file of [...everCommitted].filter((f) => !tracked.includes(f))) {
    report('error', `${file} is still in the git history. Do not push this repository anywhere public until it is removed from the history`);
  }

  const open = USER_PATHS.filter((path) => {
    const probe = path.endsWith('/') ? `${path}anything` : path;
    return gitLines(cwd, 'check-ignore', '--no-index', probe) === null;
  });
  for (const path of open) {
    report('error', `${path} is not ignored by git. Put the user layer rules back in .gitignore, see DATA_CONTRACT.md`);
  }
  if (!tracked.length && !everCommitted.size && !open.length) report('ok', 'Git ignores your personal files, and none was ever committed');
}

/** Files another account on this computer could open. Windows has no such permission bits. */
function checkPermissions(cwd, report) {
  if (process.platform === 'win32') return;
  const open = ['config', 'reports'].flatMap((dir) => {
    const folder = join(cwd, dir);
    if (!existsSync(folder)) return [];
    return readdirSync(folder, { withFileTypes: true })
      .filter((entry) => entry.isFile() && statSync(join(folder, entry.name)).mode & 0o077)
      .map((entry) => `${dir}/${entry.name}`);
  });
  if (open.length) report('warning', `Other accounts on this computer can read ${open.join(', ')}. Run:\n         chmod 600 ${open.join(' ')}`);
}

async function checkProfile(cwd, report) {
  const file = join(cwd, PROFILE);
  if (!existsSync(file)) {
    report('warning', `No profile yet. Start from the template:\n         mkdir -p config && cp templates/profile.example.yml ${PROFILE}`);
    return;
  }
  const { parse } = await import('yaml');
  const { validateProfile } = await import('../engine/profile.mjs');
  let problems;
  try {
    problems = validateProfile(parse(readFileSync(file, 'utf8')));
  } catch (error) {
    problems = [`${PROFILE} is not valid YAML: ${error.message}`];
  }
  for (const problem of problems) report('error', problem);
  if (problems.length === 0) report('ok', 'Your profile can be read');
}

/**
 * @param {{ cwd: string, nodeVersion?: string }} opts
 * @returns {Promise<Array<{ level: 'ok'|'warning'|'error', text: string }>>}
 */
export async function runDoctor({ cwd, nodeVersion = process.versions.node }) {
  const checks = [];
  const report = (level, text) => checks.push({ level, text });

  const newEnough = Number(nodeVersion.split('.')[0]) >= MIN_NODE;
  report(newEnough ? 'ok' : 'error', newEnough ? `Node ${nodeVersion}` : `Node ${MIN_NODE} or later is needed, and this is ${nodeVersion}`);

  const { dependencies = {} } = JSON.parse(readFileSync(join(cwd, 'package.json'), 'utf8'));
  const absent = Object.keys(dependencies).filter((name) => !existsSync(join(cwd, 'node_modules', name)));
  report(absent.length ? 'error' : 'ok', absent.length ? `Packages are missing: ${absent.join(', ')}. Run: npm ci` : 'Packages are installed');

  checkGit(cwd, report);
  checkPermissions(cwd, report);
  if (!absent.length) await checkProfile(cwd, report);
  return checks;
}

async function main() {
  const checks = await runDoctor({ cwd: fileURLToPath(new URL('..', import.meta.url)) });
  for (const { level, text } of checks) console.log(`${level.padEnd(8)} ${text}`);
  if (checks.some(({ level }) => level === 'error')) process.exitCode = 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
