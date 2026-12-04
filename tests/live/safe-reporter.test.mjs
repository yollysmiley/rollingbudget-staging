import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import SafeReporter from './safe-reporter.cjs';

function capture(action) {
  const lines = [];
  const originalLog = console.log;
  const originalError = console.error;
  try {
    console.log = console.error = (...args) => lines.push(args.join(' '));
    action(new SafeReporter());
    return lines;
  } finally {
    console.log = originalLog;
    console.error = originalError;
  }
}

test('reporter recognizes every current authenticated scenario', () => {
  const spec = readFileSync(new URL('./authenticated.spec.js', import.meta.url), 'utf8');
  const titles = [...spec.matchAll(/\btest\('([^']+)', async/g)].map(match => match[1]);
  const dynamic = spec.match(/for \(const view of \['desktop', 'mobile'\]\) \{\s*test\(view \+ '([^']+)'/);
  assert.ok(dynamic);
  titles.push(...['desktop', 'mobile'].map(view => view + dynamic[1]));
  assert.equal(titles.length, 9);
  assert.deepEqual(capture(reporter => {
    for (const title of titles) reporter.onTestEnd({ title }, { status: 'passed' });
  }), titles.map(title => 'PASSED ' + title));
});

test('reporter suppresses unknown titles and raw output', () => {
  assert.deepEqual(capture(reporter => {
    reporter.onTestEnd({ title: 'private fixture title' }, { status: 'private status' });
    reporter.onStdOut('private stdout');
    reporter.onStdErr('private stderr');
    reporter.onError(new Error('private infrastructure detail'));
    reporter.onEnd({ status: 'passed' });
  }), [
    'UNKNOWN [unlisted test]',
    'DIAGNOSTIC UNKNOWN_STATUS; sensitive details suppressed.',
    'Live test infrastructure error; sensitive details suppressed.',
    'Authenticated browser suite: passed'
  ]);
});

test('reporter suppresses arbitrary sensitive error fields and emits fixed diagnostic codes', () => {
  const privateText = 'Bearer synthetic-token sb_publishable_fixture sb_secret_fixture a@example.invalid arbitrary-password private-budget 4321.25 ' + 'x'.repeat(1000);
  const errors = [{ message: privateText, stack: privateText, value: privateText }, { message: 'second error private' }];
  for (const [status, code] of [['failed','TEST_FAILED'], ['timedOut','TEST_TIMEOUT'], ['interrupted','TEST_INTERRUPTED'], ['private status','UNKNOWN_STATUS']]) {
    const lines = capture(reporter => reporter.onTestEnd({ title: 'unknown' }, { status, errors }));
    assert.deepEqual(lines, [
      (status === 'private status' ? 'UNKNOWN' : status.toUpperCase()) + ' [unlisted test]',
      'DIAGNOSTIC ' + code + '; sensitive details suppressed.'
    ]);
  }
});

test('reporter never reads raw error details', () => {
  const result = { status: 'failed', get errors() { throw Error('private error must not be accessed'); } };
  assert.deepEqual(capture(reporter => reporter.onTestEnd({ title: 'unknown' }, result)), [
    'FAILED [unlisted test]', 'DIAGNOSTIC TEST_FAILED; sensitive details suppressed.'
  ]);
});

test('passed and skipped tests do not emit assertion details', () => {
  assert.deepEqual(capture(reporter => {
    for (const status of ['passed', 'skipped']) reporter.onTestEnd({ title: 'unknown' }, { status, errors: [{ message: 'private detail' }] });
  }), ['PASSED [unlisted test]', 'SKIPPED [unlisted test]']);
});

test('reporter emits only allowlisted exact stage annotations for recognized failed scenarios', () => {
  const title = 'desktop credentialed recurring dates and January planning survive reload';
  const annotations = [
    { type: 'safe-live-stage', description: 'FIXTURE_ACCOUNTS_NOT_EMPTY' },
    { type: 'safe-live-stage', description: 'FIXTURE_ACCOUNTS_NOT_EMPTY' },
    { type: 'safe-live-stage', description: 'FIXTURE_CLEANUP_FAILED' },
    { type: 'safe-live-stage', description: 'FIXTURE_SETUP_FAILED secret-token' },
    { type: 'other', description: 'JANUARY_PROJECTION_FAILED' },
    { type: 'safe-live-stage', description: 'private-budget' }
  ];
  const result = { status: 'failed', annotations, get errors() { throw Error('must not read errors'); } };
  assert.deepEqual(capture(reporter => reporter.onTestEnd({ title }, result)), [
    'FAILED ' + title, 'DIAGNOSTIC TEST_FAILED; sensitive details suppressed.',
    'DIAGNOSTIC FIXTURE_ACCOUNTS_NOT_EMPTY; sensitive details suppressed.',
    'DIAGNOSTIC FIXTURE_CLEANUP_FAILED; sensitive details suppressed.'
  ]);
  assert.deepEqual(capture(reporter => reporter.onTestEnd({ title: 'private title' }, result)), [
    'FAILED [unlisted test]', 'DIAGNOSTIC TEST_FAILED; sensitive details suppressed.'
  ]);
  assert.deepEqual(capture(reporter => reporter.onTestEnd({ title }, { ...{ status: 'passed', annotations } })), ['PASSED ' + title]);
});

test('reporter recognizes every fixed failure stage without arbitrary output', () => {
  const title = 'mobile credentialed recurring dates and January planning survive reload';
  const stages = ["FIXTURE_AUTH_FAILED","FIXTURE_YEARS_NOT_EMPTY","FIXTURE_ACCOUNTS_NOT_EMPTY","FIXTURE_RULES_NOT_EMPTY","FIXTURE_CATEGORIES_NOT_EMPTY","FIXTURE_PREFLIGHT_FAILED","FIXTURE_SETUP_FAILED","RECURRING_PERSISTENCE_FAILED","JANUARY_PROJECTION_FAILED","ROUTE_RESTORATION_FAILED","FIXTURE_CLEANUP_FAILED"];
  assert.deepEqual(capture(reporter => reporter.onTestEnd({ title }, {
    status: 'failed', annotations: stages.map(description => ({ type: 'safe-live-stage', description }))
  })), ['FAILED ' + title, 'DIAGNOSTIC TEST_FAILED; sensitive details suppressed.',
    ...stages.map(stage => 'DIAGNOSTIC ' + stage + '; sensitive details suppressed.')]);
});
