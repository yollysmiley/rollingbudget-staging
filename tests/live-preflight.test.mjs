import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LIVE_TEST_SYNTAX_FILES, runLiveTestPreflight } from '../scripts/validate-live-tests.mjs';

const source = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('one shared preflight checks all six live sources before test discovery', () => {
  assert.deepEqual(LIVE_TEST_SYNTAX_FILES, [
    'playwright.live.config.js',
    'tests/live/authenticated.spec.js',
    'tests/live/safe-reporter.cjs',
    'tests/live/safety.mjs',
    'scripts/live-staging-tests.mjs',
    'tests/live/b3-account-references.mjs',
  ]);
  const calls = [];
  runLiveTestPreflight((command, args, options) => {
    calls.push([command, args]);
    assert.equal(options.stdio, 'inherit');
  });
  assert.deepEqual(calls.slice(0, LIVE_TEST_SYNTAX_FILES.length), LIVE_TEST_SYNTAX_FILES.map(path => ['node', ['--check', path]]));
  assert.equal(calls.length, LIVE_TEST_SYNTAX_FILES.length + 1);
  assert.deepEqual(calls.at(-1), ['npx', ['playwright', 'test', '--config=playwright.live.config.js', '--list']]);
});
test('primary runs live safety tests once; manual protected workflow retains independent safety preflight', () => {
  const build = source('.github/workflows/build-staging.yml');
  const live = source('.github/workflows/live-staging-tests.yml');
  const pkg = JSON.parse(source('package.json'));
  const script = source('scripts/validate-live-tests.mjs');
  assert.equal(pkg.scripts['test:live-preflight'], 'node scripts/validate-live-tests.mjs');
  assert.equal(build.match(/run: npm run test:live-preflight/g)?.length, 1);
  assert.equal(live.match(/npm run test:live-preflight/g)?.length, 1);
  assert.doesNotMatch(script, /--test/);
  assert.match(build, /node --test tests\/\*\.test\.mjs tests\/live\/\*\.test\.mjs/);
  assert.match(live, /npm run test:live-preflight\n          node --test tests\/live\/safety\.test\.mjs/);
  assert.match(build, /name: Validate authenticated test harness without credentials\n        if: needs\.classify\.outputs\.mode != 'lightweight'/);
  assert.match(live, /environment: staging-live-tests/);
  assert.doesNotMatch(live, /pull_request:/);
  assert.match(live, /if: github\.ref == 'refs\/heads\/main'/);
  assert.match(live, /STAGING_TEST_A_PASSWORD: \$\{\{ secrets\.STAGING_TEST_A_PASSWORD \}\}/);
  assert.doesNotMatch(build, /secrets\./);
});
test('preflight aborts immediately on failed syntax checks', () => {
  const commands = [];
  assert.throws(() => runLiveTestPreflight((command,args) => {
    commands.push([command,...args]);
    if (args[1] === 'tests/live/authenticated.spec.js') throw Error('synthetic syntax error');
  }), /synthetic syntax error/);
  assert.deepEqual(commands.at(-1), ['node', '--check', 'tests/live/authenticated.spec.js']);
  assert.equal(commands.length, 2);
});

test('automatic integration depends on successful same-run build and database gates', () => {
  const build = source('.github/workflows/build-staging.yml');
  const live = source('.github/workflows/live-staging-tests.yml');
  assert.match(build, /  live-integration:\n    needs: \[build, postgres-contracts\]\n    if: github\.event_name == 'push' && github\.ref == 'refs\/heads\/main'\n    uses: \.\/\.github\/workflows\/live-staging-tests\.yml/);
  assert.match(live, /workflow_call:/);
  assert.doesNotMatch(live, /^\s+push:/m);
  assert.match(live, /github\.workflow_ref == format\('\{0\}\/\.github\/workflows\/build-staging\.yml@refs\/heads\/main', github\.repository\)/);
  assert.match(live, /name: Validate authenticated tests without credentials\n        if: github\.event_name == 'workflow_dispatch'\n        run: \|\n          npm run test:live-preflight\n          node --test tests\/live\/safety\.test\.mjs/);
  assert.doesNotMatch(build, /secrets: inherit/);
  assert.match(live, /name: Remove sensitive temporary browser outputs\n        if: always\(\)/);
});
