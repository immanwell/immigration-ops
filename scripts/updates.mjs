/**
 * Says whether this copy is behind the latest release, because rules change and an old copy has
 * old numbers. It asks the git remote for its tags and sends nothing about the person.
 */

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

function remoteTags(cwd) {
  const out = execFileSync('git', ['ls-remote', '--tags', '--refs', 'origin'], {
    cwd,
    encoding: 'utf8',
    timeout: 4000,
    stdio: ['ignore', 'pipe', 'ignore'],
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
  });
  return out.split('\n').map((line) => line.split('refs/tags/')[1]).filter(Boolean);
}

const parts = (version) => /^v?(\d+)\.(\d+)\.(\d+)$/.exec(version)?.slice(1).map(Number);
const compare = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];

/**
 * @param {{ cwd: string, listRemoteTags?: () => string[] }} opts
 * @returns {{ current: string, latest: string|null, behind: boolean }} `latest` is null when it
 *   could not be found out
 */
export function checkUpdates({ cwd, listRemoteTags = () => remoteTags(cwd) }) {
  const current = JSON.parse(readFileSync(join(cwd, 'package.json'), 'utf8')).version;
  let tags = [];
  try {
    tags = listRemoteTags();
  } catch {
    // No connection, no remote or no git. That must never stop an assessment.
  }
  const latest = tags.filter(parts).sort((a, b) => compare(parts(b), parts(a)))[0] ?? null;
  return { current, latest, behind: latest !== null && compare(parts(latest), parts(current)) > 0 };
}
