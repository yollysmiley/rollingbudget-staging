import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, renameSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadVerifiedSdk, verifySdkAtRoot } from './account-concurrency-sdk.mjs';

const name = '@supabase/supabase-js';
const version = '2.99.0';
const browserPath = 'dist/umd/supabase.js';
const sdkPath = 'node_modules/' + name;
const metaPath = 'tests/live/account-concurrency-sdk-integrity.json';
const script = '\ufeffwindow.supabase = {}; // synthetic \u2713\r\n';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const packageIntegrity = 'sha512-' + createHash('sha512').update('synthetic tarball').digest('base64');

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'account-sdk-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'tests/live'), { recursive: true });
  mkdirSync(join(root, sdkPath, 'dist/umd'), { recursive: true });
  const put = (file, value) => writeFileSync(join(root, file), JSON.stringify(value));
  const edit = (file, change) => {
    const value = JSON.parse(readFileSync(join(root, file), 'utf8'));
    change(value);
    put(file, value);
  };
  put(metaPath, { name, version, browserPath, sha256: hash(script), packageIntegrity, sourceCommit: 'a'.repeat(40) });
  put('package.json', { devDependencies: { [name]: version } });
  put('package-lock.json', { lockfileVersion: 3, packages: {
    '': { devDependencies: { [name]: version } },
    [sdkPath]: { version, dev: true, integrity: packageIntegrity,
      resolved: 'https://registry.npmjs.org/@supabase/supabase-js/-/supabase-js-' + version + '.tgz' }
  } });
  put(sdkPath + '/package.json', { name, version, unpkg: browserPath });
  const browser = join(root, sdkPath, browserPath);
  writeFileSync(browser, script);
  return { root, browser, edit };
}

const rejects = (root, code) => assert.throws(() => verifySdkAtRoot(root), { message: 'Account SDK integrity verification failed: ' + code });

test('synthetic SDK verifies exact bytes and retains immutable verified content', t => {
  const f = fixture(t);
  const loaded = verifySdkAtRoot(f.root);
  assert.deepEqual(loaded, { version, sha256: hash(script), script });
  assert.ok(Object.isFrozen(loaded));
  writeFileSync(f.browser, 'changed after verification');
  assert.equal(loaded.script, script);
  rejects(f.root, 'EXECUTABLE_MISMATCH');
});

test('synthetic SDK rejects a missing file', t => {
  const f = fixture(t);
  rmSync(f.browser);
  rejects(f.root, 'UNAVAILABLE_OR_INVALID');
});

test('synthetic SDK rejects invalid metadata, path and floating version', async t => {
  for (const [key, value] of [['sha256', 'bad'], ['packageIntegrity', 'sha512-bad'], ['browserPath', '../elsewhere.js'], ['version', '^2.99.0'], ['name', 'other'], ['sourceCommit', 'bad']]) {
    await t.test(key, st => { const f = fixture(st); f.edit(metaPath, data => { data[key] = value; }); rejects(f.root, 'INVALID_METADATA'); });
  }
});

test('synthetic SDK rejects malformed metadata JSON', t => {
  const f = fixture(t);
  writeFileSync(join(f.root, metaPath), '{');
  rejects(f.root, 'UNAVAILABLE_OR_INVALID');
});

test('synthetic SDK must be an exact development-only project dependency', async t => {
  for (const change of [data => { data.devDependencies[name] = '2'; }, data => { data.dependencies = { [name]: version }; }]) {
    await t.test('invalid project dependency', st => { const f = fixture(st); f.edit('package.json', change); rejects(f.root, 'PROJECT_VERSION'); });
  }
});

test('synthetic SDK rejects wrong locked version, integrity, origin or lifecycle', async t => {
  for (const patch of [{ version: '2.98.0' }, { integrity: 'sha512-bad' }, { resolved: 'https://cdn.invalid/package.tgz' }, { dev: false }, { link: true }, { hasInstallScript: true }]) {
    await t.test(Object.keys(patch)[0], st => { const f = fixture(st); f.edit('package-lock.json', data => Object.assign(data.packages[sdkPath], patch)); rejects(f.root, 'LOCK_MISMATCH'); });
  }
});

test('synthetic SDK rejects mismatched lockfile root dependency', t => {
  const f = fixture(t);
  f.edit('package-lock.json', data => { data.packages[''].devDependencies[name] = '2.98.0'; });
  rejects(f.root, 'LOCK_MISMATCH');
});

test('synthetic SDK rejects mismatched installed package identity or browser entry', async t => {
  for (const patch of [{ name: 'other' }, { version: '2.98.0' }, { unpkg: 'dist/other.js' }]) {
    await t.test(Object.keys(patch)[0], st => { const f = fixture(st); f.edit(sdkPath + '/package.json', data => Object.assign(data, patch)); rejects(f.root, 'INSTALLED_PACKAGE'); });
  }
});

test('synthetic SDK rejects installed lifecycle hooks', t => {
  const f = fixture(t);
  f.edit(sdkPath + '/package.json', data => { data.scripts = { postinstall: 'unexpected' }; });
  rejects(f.root, 'INSTALL_SCRIPT');
});

test('synthetic SDK rejects a symlinked executable even with correct bytes', t => {
  const f = fixture(t);
  renameSync(f.browser, join(f.root, 'alternate.js'));
  symlinkSync(join(f.root, 'alternate.js'), f.browser, 'file');
  rejects(f.root, 'UNEXPECTED_PATH');
});

test('synthetic SDK rejects a symlinked package directory', t => {
  const f = fixture(t);
  renameSync(join(f.root, sdkPath), join(f.root, 'alternate-package'));
  symlinkSync(join(f.root, 'alternate-package'), join(f.root, sdkPath), process.platform === 'win32' ? 'junction' : 'dir');
  rejects(f.root, 'UNEXPECTED_PATH');
});

test('synthetic SDK rejects empty or non-regular executable', async t => {
  await t.test('empty', st => { const f = fixture(st); writeFileSync(f.browser, ''); rejects(f.root, 'INVALID_FILE'); });
  await t.test('directory', st => { const f = fixture(st); rmSync(f.browser); mkdirSync(f.browser); rejects(f.root, 'INVALID_FILE'); });
});

test('synthetic SDK rejects invalid UTF-8 even when the hash matches', t => {
  const f = fixture(t);
  const bytes = Buffer.from([0xff, 0xfe]);
  writeFileSync(f.browser, bytes);
  f.edit(metaPath, data => { data.sha256 = hash(bytes); });
  rejects(f.root, 'UNAVAILABLE_OR_INVALID');
});

test('installed pinned SDK matches the reviewed browser executable', () => {
  // Mandatory in full hosted CI after npm ci; no staging credentials or browser execution.
  const expected = JSON.parse(readFileSync(new URL('./account-concurrency-sdk-integrity.json', import.meta.url), 'utf8'));
  const loaded = loadVerifiedSdk();
  assert.equal(loaded.version, expected.version);
  assert.equal(loaded.sha256, expected.sha256);
  assert.equal(hash(loaded.script), expected.sha256);
  assert.ok(loaded.script.length > 0);
});
