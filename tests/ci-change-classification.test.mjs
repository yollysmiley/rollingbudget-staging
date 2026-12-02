import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyCiChanges, LIGHTWEIGHT_DOC_PATHS } from '../scripts/classify-ci-changes.mjs';

const pr = (files, overrides = {}) => classifyCiChanges({ eventName: 'pull_request', files, complete: true, ...overrides });
const modified = (filename) => ({ filename, status: 'modified' });
const mode = (result) => result.mode;

test('explicitly allowlisted documentation modifications qualify for lightweight validation', () => {
  assert.ok(LIGHTWEIGHT_DOC_PATHS.has('README.md'));
  assert.equal(mode(pr([modified('README.md'), modified('docs/CI_RESPONSIBILITIES.md')])), 'lightweight');
});

test('all application, database, security, test, and workflow changes require full validation', () => {
  for (const path of [
    'rollover-budget-app.html', 'styles.css', 'scripts/live-staging-tests.mjs',
    'supabase/migrations/20260101.sql', 'tests/ci-workflows.test.mjs',
    '.github/workflows/build-staging.yml', 'package-lock.json',
    'docs/unknown.md', 'docs/NEW_GUIDE.md',
  ]) {
    assert.equal(mode(pr([modified(path)])), 'full', path);
  }
});

test('mixed change requires full validation even with allowlisted documentation', () => {
  assert.equal(mode(pr([modified('README.md'), modified('tests/ci-workflows.test.mjs')])), 'full');
});

test('additions, deletions, renames and copies do not qualify for lightweight mode', () => {
  for (const entry of [
    { filename: 'README.md', status: 'added' },
    { filename: 'README.md', status: 'removed' },
    { filename: 'README.md', status: 'renamed', previous_filename: 'old.md' },
    { filename: 'README.md', status: 'copied', previous_filename: 'old.md' },
    { filename: 'README.md', status: 'modified', previous_filename: 'old.md' },
  ]) {
    assert.equal(mode(pr([entry])), 'full', JSON.stringify(entry));
  }
});

test('missing, empty, incomplete or malformed changes default to full validation', () => {
  for (const value of [undefined, [], null, {}, [null], [modified('../README.md')],
    [{ filename: 'README.md' }], [{ filename: 'README.md', status: 'mystery' }]]) {
    assert.equal(mode(pr(value)), 'full');
  }
  assert.equal(mode(pr([modified('README.md')], { complete: false })), 'full');
  assert.equal(mode(classifyCiChanges()), 'full');
});

test('main pushes, other pushes, and manual dispatch always require full validation', () => {
  for (const eventName of ['push', 'workflow_dispatch', 'schedule', undefined]) {
    assert.equal(mode(pr([modified('README.md')], { eventName })), 'full');
  }
});

test('malformed paths and ambiguous records fail closed', () => {
  for (const path of ['/README.md', './README.md', 'docs/../README.md', 'README.md\\n', 'README md']) {
    assert.equal(mode(pr([modified(path)])), 'full');
  }
  assert.equal(mode(pr([{ filename: 'README.md', status: 'modified', previous_filename: null }])), 'lightweight');
});

 test('reviewed documentation allowlist excludes executable and test-content dependencies', () => {
  const expected = ["CHANGELOG.md","README.md","STAGING.md","docs/ARCHITECTURE.md","docs/B1_MIGRATION_REPLAY.md","docs/B3_ACCOUNT_REFERENCE_PROTECTION.md","docs/CI_RESPONSIBILITIES.md","docs/DYNAMIC_ACCOUNT_MANAGEMENT_PLAN.md","docs/FEATURE_SPECIFICATIONS.md","docs/FINANCIAL_WRITE_CONTRACT.md","docs/ISSUE_92_ALIGNMENT.md","docs/STAGING_BACKUP.md","docs/authenticated-desktop-review-fixes.md","docs/authenticated-desktop-tests.md","docs/browser-tests.md","docs/category-based-expense-cards-implementation-plan.md","docs/live-staging-tests.md","docs/release1-validation.md","docs/release2-status.md","docs/release2-summary-refresh.md"];
  assert.deepEqual([...LIGHTWEIGHT_DOC_PATHS].sort(), expected.sort());
  for (const path of expected) assert.equal(mode(pr([modified(path)])), 'lightweight', path);
  for (const path of ["docs/BRAND_GUIDELINES.md","docs/STAGING_WRITE_FREEZE.md"]) {
    assert.equal(mode(pr([modified(path)])), 'full', path);
    assert.equal(mode(pr([modified('README.md'), modified(path)])), 'full', path);
  }
});

test('duplicate documentation records fail closed', () => {
  assert.equal(mode(pr([modified('README.md'), modified('README.md')])), 'full');
});
