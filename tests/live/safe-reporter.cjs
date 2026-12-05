const TESTS = new Set([
  "authenticated cloud save survives a fresh browser context",
  "account switching loads only the selected account budget",
  "UI logout clears the signed-in budget before another account is loaded",
  "authenticated mobile navigation and owner isolation survive reload",
  "desktop recurring manager logout discards private form and budget state",
  "mobile recurring manager logout discards private form and budget state",
  "UI logout propagates to another tab without retaining account budget",
  "desktop credentialed recurring dates and January planning survive reload",
  "mobile credentialed recurring dates and January planning survive reload"
]);
const STATUSES = new Set(['passed', 'failed', 'timedOut', 'skipped', 'interrupted']);
const STAGES = new Set(["FIXTURE_AUTH_FAILED","FIXTURE_YEARS_NOT_EMPTY","FIXTURE_ACCOUNTS_NOT_EMPTY","FIXTURE_RULES_NOT_EMPTY","FIXTURE_CATEGORIES_NOT_EMPTY","FIXTURE_PREFLIGHT_FAILED","FIXTURE_SETUP_FAILED","ACCOUNT_CONCURRENCY_FAILED","RECURRING_PERSISTENCE_FAILED","JANUARY_PROJECTION_FAILED","ROUTE_RESTORATION_FAILED","FIXTURE_CLEANUP_FAILED"]);

// Never serialize error messages, stacks or received values from credentialed tests.
const DIAGNOSTICS = Object.freeze({
  failed: 'TEST_FAILED',
  timedOut: 'TEST_TIMEOUT',
  interrupted: 'TEST_INTERRUPTED'
});

module.exports = class SafeReporter {
  onTestEnd(test, result) {
    const status = STATUSES.has(result.status) ? result.status.toUpperCase() : 'UNKNOWN';
    const title = TESTS.has(test.title) ? test.title : '[unlisted test]';
    console.log(status + ' ' + title);
    if (result.status !== 'passed' && result.status !== 'skipped') {
      const code = Object.hasOwn(DIAGNOSTICS, result.status) ? DIAGNOSTICS[result.status] : 'UNKNOWN_STATUS';
      console.log('DIAGNOSTIC ' + code + '; sensitive details suppressed.');
      // Result annotations are explicit test metadata, never raw assertion errors.
      if (TESTS.has(test.title)) {
        const annotations = Array.isArray(result.annotations) ? result.annotations : [];
        const stages = new Set(annotations
          .filter(item => item?.type === 'safe-live-stage' && STAGES.has(item.description))
          .map(item => item.description));
        for (const stage of stages) console.log('DIAGNOSTIC ' + stage + '; sensitive details suppressed.');
      }
    }
  }
  onStdOut() {}
  onStdErr() {}
  onError() { console.error('Live test infrastructure error; sensitive details suppressed.'); }
  onEnd(result) {
    console.log('Authenticated browser suite: ' + (STATUSES.has(result.status) ? result.status : 'unknown'));
  }
};
