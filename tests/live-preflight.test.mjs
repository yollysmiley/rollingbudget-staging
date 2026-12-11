import test from 'node:test';
import assert from 'node:assert/strict';
import { LIVE_TEST_SYNTAX_FILES, runLiveTestPreflight } from '../scripts/validate-live-tests.mjs';


test('one shared preflight checks all thirteen live sources before test discovery', () => {
  assert.deepEqual(LIVE_TEST_SYNTAX_FILES, [
    'playwright.live.config.js',
    'tests/live/authenticated.spec.js',
    'tests/live/safe-reporter.cjs',
    'tests/live/safety.mjs',
    'tests/live/fixture-lifecycle.mjs',
    'tests/live/account-concurrency-fixture.mjs',
    'tests/live/account-concurrency-client.mjs',
    'tests/live/account-concurrency-scenarios.mjs',
    'tests/live/account-concurrency-barrier.mjs',
    'tests/live/account-concurrency-sdk.mjs',
    'tests/live/account-concurrency.mjs',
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
test('preflight aborts immediately on failed syntax checks', () => {
  const commands = [];
  assert.throws(() => runLiveTestPreflight((command,args) => {
    commands.push([command,...args]);
    if (args[1] === 'tests/live/authenticated.spec.js') throw Error('synthetic syntax error');
  }), /synthetic syntax error/);
  assert.deepEqual(commands.at(-1), ['node', '--check', 'tests/live/authenticated.spec.js']);
  assert.equal(commands.length, 2);
});

