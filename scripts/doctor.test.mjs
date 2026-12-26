import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { chmod, cp, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import * as doctor from './doctor.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const run = promisify(execFile);
// The version is given, so these tests say the same on any machine.
const runDoctor = (opts) => doctor.runDoctor({ nodeVersion: '20.0.0', ...opts });

/** A small copy of the project in a git repository of its own. */
async function project(t, { git = true, profile = true } = {}) {
  const cwd = await mkdtemp(join(tmpdir(), 'doctor-'));
  t.after(() => rm(cwd, { recursive: true }));
  for (const name of ['engine', 'scripts', 'templates', 'package.json', '.gitignore']) {
    await cp(join(root, name), join(cwd, name), { recursive: true });
  }
  await symlink(join(root, 'node_modules'), join(cwd, 'node_modules'));
  if (profile) {
    await mkdir(join(cwd, 'config'));
    await cp(join(root, 'templates/profile.example.yml'), join(cwd, 'config/profile.yml'));
    await chmod(join(cwd, 'config/profile.yml'), 0o600);
  }
  const gitIn = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.org', ...args], { cwd, stdio: 'pipe' });
  if (git) gitIn('init', '-q');
  return { cwd, git: gitIn };
}
const found = (checks, level) => checks.filter((c) => c.level === level).map((c) => c.text);

test('a healthy copy has no errors and no warnings', async (t) => {
  const { cwd } = await project(t);
  const checks = await runDoctor({ cwd });
  assert.deepEqual(found(checks, 'error'), []);
  assert.deepEqual(found(checks, 'warning'), []);
});

test('no profile yet is a warning with the command to make one', async (t) => {
  const { cwd } = await project(t, { profile: false });
  const checks = await runDoctor({ cwd });
  assert.deepEqual(found(checks, 'error'), []);
  assert.match(found(checks, 'warning').join(), /cp templates\/profile\.example\.yml config\/profile\.yml/);
});

test('a profile with a mistake is an error that names the field', async (t) => {
  const { cwd } = await project(t);
  await writeFile(join(cwd, 'config/profile.yml'), 'person: { date_of_birth: 1994 }\n');
  assert.match(found(await runDoctor({ cwd }), 'error').join(), /person\/date_of_birth/);
});

test('a profile or report that other accounts can read is a warning with the command to close it', { skip: process.platform === 'win32' }, async (t) => {
  const { cwd } = await project(t);
  await mkdir(join(cwd, 'reports'));
  await writeFile(join(cwd, 'reports/001-a.md'), 'x');
  await chmod(join(cwd, 'reports/001-a.md'), 0o644);
  const warnings = found(await runDoctor({ cwd }), 'warning');
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /chmod 600 reports\/001-a\.md$/);
});

test('a personal file that git tracks is an error that names it', async (t) => {
  const { cwd, git } = await project(t);
  git('add', '-f', 'config/profile.yml');
  const errors = found(await runDoctor({ cwd }), 'error');
  assert.equal(errors.length, 1);
  assert.match(errors[0], /config\/profile\.yml.*git rm --cached/s);
});

test('a personal file removed from git but still in its history is an error', async (t) => {
  const { cwd, git } = await project(t);
  git('add', '-f', 'config/profile.yml');
  git('commit', '-q', '-m', 'oops');
  git('rm', '-q', '--cached', 'config/profile.yml');
  git('commit', '-q', '-m', 'removed');
  const errors = found(await runDoctor({ cwd }), 'error');
  assert.equal(errors.length, 1);
  assert.match(errors[0], /config\/profile\.yml.*history/s);
});

test('a fork without the ignore rules is caught before anything is committed', async (t) => {
  const { cwd } = await project(t);
  await writeFile(join(cwd, '.gitignore'), 'node_modules/\n');
  const errors = found(await runDoctor({ cwd }), 'error').join('\n');
  assert.match(errors, /config\/.*not ignored/);
  assert.match(errors, /documents\/.*not ignored/);
});

test('outside a git repository there is nothing to leak through git', async (t) => {
  const { cwd } = await project(t, { git: false });
  assert.deepEqual(found(await runDoctor({ cwd }), 'error'), []);
});

test('an old Node and missing packages are named', async (t) => {
  const { cwd } = await project(t);
  assert.match(found(await runDoctor({ cwd, nodeVersion: '16.20.0' }), 'error').join(), /Node 20.*16\.20\.0/);
  await rm(join(cwd, 'node_modules'));
  const errors = found(await runDoctor({ cwd }), 'error');
  assert.equal(errors.length, 1);
  assert.match(errors[0], /npm ci/);
});

test('the command exits 1 on an error and 0 otherwise', { skip: Number(process.versions.node.split('.')[0]) < 20 }, async (t) => {
  const { cwd, git } = await project(t);
  const command = () => run(process.execPath, [join(cwd, 'scripts/doctor.mjs')]);
  assert.match((await command()).stdout, /ok .*profile/i);
  git('add', '-f', 'config/profile.yml');
  await assert.rejects(command(), (e) => e.code === 1 && /config\/profile\.yml/.test(e.stdout));
});
