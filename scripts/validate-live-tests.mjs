import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export const LIVE_TEST_SYNTAX_FILES = Object.freeze([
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

export function runLiveTestPreflight(run = execFileSync) {
  for (const file of LIVE_TEST_SYNTAX_FILES) {
    run('node', ['--check', file], { stdio: 'inherit' });
  }
  run('npx', ['playwright', 'test', '--config=playwright.live.config.js', '--list'], { stdio: 'inherit' });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runLiveTestPreflight();
}
