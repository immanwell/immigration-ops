import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkUpdates } from './updates.mjs';

async function at(t, version) {
  const cwd = await mkdtemp(join(tmpdir(), 'updates-'));
  t.after(() => rm(cwd, { recursive: true }));
  await writeFile(join(cwd, 'package.json'), JSON.stringify({ version }));
  return cwd;
}

test('the newest release is found by number, not by order', async (t) => {
  const cwd = await at(t, '0.1.0');
  const check = (tags) => checkUpdates({ cwd, listRemoteTags: () => tags });
  assert.deepEqual(check(['v0.1.0', 'v0.2.1', 'v0.2.0']), { current: '0.1.0', latest: 'v0.2.1', behind: true });
  assert.deepEqual(check(['v0.9.0', 'v0.10.0']).latest, 'v0.10.0');
  assert.deepEqual(check(['v0.1.0']), { current: '0.1.0', latest: 'v0.1.0', behind: false });
  assert.deepEqual(check(['nightly', 'v1.0.0-beta.1']), { current: '0.1.0', latest: null, behind: false });
});

test('with no connection or no remote it says nothing and never throws', async (t) => {
  const cwd = await at(t, '0.1.0');
  const quiet = { current: '0.1.0', latest: null, behind: false };
  assert.deepEqual(checkUpdates({ cwd, listRemoteTags: () => { throw new Error('offline'); } }), quiet);
  assert.deepEqual(checkUpdates({ cwd }), quiet);
});
