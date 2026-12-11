import { createHash } from 'node:crypto';
import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync, realpathSync } from 'node:fs';
import { join, relative, resolve, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';

const NAME = '@supabase/supabase-js';
const BROWSER_PATH = 'dist/umd/supabase.js';
const SDK_PATH = 'node_modules/' + NAME;
const MANIFEST_PATH = 'tests/live/account-concurrency-sdk-integrity.json';
const REPOSITORY = fileURLToPath(new URL('../../', import.meta.url));
const VERSION = /^2\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const SHA256 = /^[a-f0-9]{64}$/;
const SHA512 = /^sha512-[A-Za-z0-9+/]{86}==$/;
const JSON_LIMIT = 2 * 1024 * 1024;
const SDK_LIMIT = 16 * 1024 * 1024;

function requireSafe(condition, code) {
  if (!condition) throw new Error('Account SDK integrity verification failed: ' + code);
}

function readRegular(root, name, limit) {
  // All paths are fixed relative to the repository. Reject symlinked components
  // rather than silently using a different installed package or executable.
  let path = root;
  for (const part of name.split('/')) {
    path = join(path, part);
    requireSafe(!lstatSync(path).isSymbolicLink(), 'UNEXPECTED_PATH');
  }
  const location = relative(root, realpathSync(path));
  requireSafe(location === name.split('/').join(process.platform === 'win32' ? '\\' : '/') && !isAbsolute(location), 'UNEXPECTED_PATH');
  const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const stat = fstatSync(fd);
    requireSafe(stat.isFile() && stat.size > 0 && stat.size <= limit, 'INVALID_FILE');
    const bytes = readFileSync(fd);
    requireSafe(bytes.length === stat.size && bytes.length <= limit, 'INVALID_FILE');
    return bytes;
  } finally { closeSync(fd); }
}

function readJson(root, name) {
  return JSON.parse(readRegular(root, name, JSON_LIMIT).toString('utf8'));
}

// The root parameter is used by credential-free filesystem regressions. The
// protected entry point must use loadVerifiedSdk(), which has no path override.
export function verifySdkAtRoot(repository) {
  try {
    const requested = resolve(repository);
    requireSafe(lstatSync(requested).isDirectory(), 'UNEXPECTED_ROOT');
    const root = realpathSync(requested);
    const expected = readJson(root, MANIFEST_PATH);
    requireSafe(expected && Object.keys(expected).sort().join(',') === 'browserPath,name,packageIntegrity,sha256,sourceCommit,version' &&
      expected.name === NAME && VERSION.test(expected.version) && expected.browserPath === BROWSER_PATH &&
      SHA256.test(expected.sha256) && SHA512.test(expected.packageIntegrity) && /^[a-f0-9]{40}$/.test(expected.sourceCommit), 'INVALID_METADATA');
    const integrity = expected.packageIntegrity.slice(7);
    const decoded = Buffer.from(integrity, 'base64');
    requireSafe(decoded.length === 64 && decoded.toString('base64') === integrity, 'INVALID_METADATA');
    const project = readJson(root, 'package.json');
    requireSafe(project.devDependencies?.[NAME] === expected.version &&
      !['dependencies','optionalDependencies','peerDependencies'].some(field => Object.hasOwn(project[field] ?? {}, NAME)), 'PROJECT_VERSION');
    const lock = readJson(root, 'package-lock.json');
    const locked = lock.packages?.[SDK_PATH];
    requireSafe(lock.lockfileVersion === 3 && lock.packages?.['']?.devDependencies?.[NAME] === expected.version &&
      locked?.version === expected.version && locked.dev === true && !locked.link && !locked.inBundle &&
      !locked.hasInstallScript && locked.integrity === expected.packageIntegrity &&
      locked.resolved === 'https://registry.npmjs.org/@supabase/supabase-js/-/supabase-js-' + expected.version + '.tgz', 'LOCK_MISMATCH');
    const installed = readJson(root, SDK_PATH + '/package.json');
    requireSafe(installed.name === NAME && installed.version === expected.version &&
      [installed.unpkg, installed.jsdelivr].some(value => typeof value === 'string' && value.replace(/^\.\//, '') === BROWSER_PATH), 'INSTALLED_PACKAGE');
    requireSafe(!['preinstall','install','postinstall'].some(hook => installed.scripts?.[hook]), 'INSTALL_SCRIPT');
    const bytes = readRegular(root, SDK_PATH + '/' + BROWSER_PATH, SDK_LIMIT);
    requireSafe(createHash('sha256').update(bytes).digest('hex') === expected.sha256, 'EXECUTABLE_MISMATCH');
    // Serve this exact verified content, not a later filesystem read. The string
    // is immutable; reject encodings that cannot round-trip the verified bytes.
    const script = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    requireSafe(Buffer.from(script, 'utf8').equals(bytes), 'INVALID_ENCODING');
    return Object.freeze({ version: expected.version, sha256: expected.sha256, script });
  } catch (error) {
    if (error instanceof Error && /^Account SDK integrity verification failed: [A-Z_]+$/.test(error.message)) throw error;
    throw new Error('Account SDK integrity verification failed: UNAVAILABLE_OR_INVALID');
  }
}

export function loadVerifiedSdk() {
  return verifySdkAtRoot(REPOSITORY);
}
