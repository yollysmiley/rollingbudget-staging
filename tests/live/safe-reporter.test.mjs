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
  assert.equal(titles.length, 7);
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
    'ASSERTION No assertion detail available',
    'Live test infrastructure error; sensitive details suppressed.',
    'Authenticated browser suite: passed'
  ]);
});

test('reporter redacts known credential patterns and bounds assertion output', () => {
  const lines = capture(reporter => reporter.onTestEnd({ title: 'unknown' }, {
    status: 'failed',
    errors: [{ message: 'Bearer synthetic-token sb_publishable_fixture sb_secret_fixture a@example.invalid ' + 'x'.repeat(1000) }, { message: 'second error private' }]
  }));
  assert.equal(lines[0], 'FAILED [unlisted test]');
  assert.match(lines[1], /^ASSERTION Bearer \[redacted\] \[redacted key\] \[redacted key\] \[redacted email\]/);
  assert.equal(lines[1].length, 810);
  assert.doesNotMatch(lines.join('\n'), /synthetic-token|sb_publishable_fixture|sb_secret_fixture|a@example.invalid|second error private/);
});

test('passed and skipped tests do not emit assertion details', () => {
  assert.deepEqual(capture(reporter => {
    for (const status of ['passed', 'skipped']) reporter.onTestEnd({ title: 'unknown' }, { status, errors: [{ message: 'private detail' }] });
  }), ['PASSED [unlisted test]', 'SKIPPED [unlisted test]']);
});
