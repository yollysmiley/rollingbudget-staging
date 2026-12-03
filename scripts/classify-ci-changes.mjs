/** Exact-path documentation classification used by the trusted immutable-diff resolver. */
import { readFileSync } from 'node:fs';

// Exact names only. New documents, renamed documents, and workflow/test changes
// deliberately require full validation until their effects are reviewed.
export const LIGHTWEIGHT_DOC_PATHS = Object.freeze(new Set([
  'CHANGELOG.md',
  'README.md',
  'STAGING.md',
  'docs/ARCHITECTURE.md',
  'docs/B1_MIGRATION_REPLAY.md',
  'docs/B3_ACCOUNT_REFERENCE_PROTECTION.md',
  'docs/CI_RESPONSIBILITIES.md',
  'docs/DYNAMIC_ACCOUNT_MANAGEMENT_PLAN.md',
  'docs/FEATURE_SPECIFICATIONS.md',
  'docs/FINANCIAL_WRITE_CONTRACT.md',
  'docs/ISSUE_92_ALIGNMENT.md',
  'docs/STAGING_BACKUP.md',
  'docs/authenticated-desktop-review-fixes.md',
  'docs/authenticated-desktop-tests.md',
  'docs/browser-tests.md',
  'docs/category-based-expense-cards-implementation-plan.md',
  'docs/live-staging-tests.md',
  'docs/release1-validation.md',
  'docs/release2-status.md',
  'docs/release2-summary-refresh.md',
]));

const VALID_STATUSES = new Set(['modified', 'added', 'removed', 'renamed', 'copied', 'changed']);
const SAFE_PATH = /^(?!\/)(?!.*(?:^|\/)\.\.?\/)[a-zA-Z0-9_.\/-]+$/;

export function classifyCiChanges({ eventName, files, complete = false } = {}) {
  if (eventName !== 'pull_request') {
    return { mode: 'full', reason: 'non-pull-request event' };
  }
  if (complete !== true || !Array.isArray(files) || files.length === 0) {
    return { mode: 'full', reason: 'incomplete or empty change list' };
  }
  const seen = new Set();
  for (const file of files) {
    if (!file || typeof file !== 'object' || Array.isArray(file)) {
      return { mode: 'full', reason: 'invalid change record' };
    }
    const { filename, status, previous_filename: previousFilename } = file;
    if (typeof filename !== 'string' || !SAFE_PATH.test(filename) ||
        typeof status !== 'string' || !VALID_STATUSES.has(status)) {
      return { mode: 'full', reason: 'invalid path or status' };
    }
    if (seen.has(filename)) return { mode: 'full', reason: 'duplicate change record' };
    seen.add(filename);
    if (status === 'renamed' || status === 'copied' ||
        (previousFilename !== undefined && previousFilename !== null)) {
      return { mode: 'full', reason: 'renamed, copied or ambiguous path' };
    }
    if (status !== 'modified' || !LIGHTWEIGHT_DOC_PATHS.has(filename)) {
      return { mode: 'full', reason: 'change requires validation' };
    }
  }
  return { mode: 'lightweight', reason: 'all changes are modifications to explicitly allowlisted documentation' };
}

// Standalone JSON interface; the workflow uses the immutable Git resolver instead.
if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  try {
    if (process.argv.length !== 3) throw new Error('Expected one JSON input filename');
    const input = JSON.parse(readFileSync(process.argv[2], 'utf8'));
    process.stdout.write(`${JSON.stringify(classifyCiChanges(input))}\n`);
  } catch {
    process.stdout.write(`${JSON.stringify({ mode: 'full', reason: 'classification input unavailable or invalid' })}\n`);
    process.exitCode = 1;
  }
}
