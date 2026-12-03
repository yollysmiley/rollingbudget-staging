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
    }
  }
  onStdOut() {}
  onStdErr() {}
  onError() { console.error('Live test infrastructure error; sensitive details suppressed.'); }
  onEnd(result) {
    console.log('Authenticated browser suite: ' + (STATUSES.has(result.status) ? result.status : 'unknown'));
  }
};
