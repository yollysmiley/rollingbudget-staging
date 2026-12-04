import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const workflow = (name) => readFileSync(new URL('../.github/workflows/' + name, import.meta.url), 'utf8');

test('PostgreSQL CI preserves B3, B1 and B4 assertions in isolated order', () => {
  const ci = workflow('build-staging.yml');
  const database = ci.split('\n  database:')[1].split('\n  postgres-contracts:')[0];
  assert.match(database, /image: postgres:17/);
  assert.match(database, /POSTGRES_DB: migration_replay/);
  assert.ok(database.includes("--health-cmd \"PGPASSWORD=local-replay-only psql -X -w -h 127.0.0.1 -U postgres -d migration_replay -v ON_ERROR_STOP=1 -Atqc 'SELECT 1'\""));
  assert.match(database, /--health-interval 5s\n          --health-timeout 5s\n          --health-retries 10/);
  assert.doesNotMatch(database, /secrets\.|supabase\.co|apply_migration|deploy-pages/);
  const ordered = [
    'bash scripts/verify-b3-upgrade.sh',
    'DROP DATABASE migration_replay WITH (FORCE)',
    'CREATE DATABASE migration_replay',
    'bash scripts/verify-clean-migration-replay.sh',
    'supabase/verification/verify-b4-postgres-contract.sql',
    'bash scripts/verify-b3-account-races.sh',
    'bash tests/verify-staging-write-freeze.sh',
  ];
  let previous = -1;
  for (const step of ordered) {
    const position = database.indexOf(step);
    assert.ok(position > previous, `Missing or incorrectly ordered CI step: ${step}`);
    previous = position;
  }
  assert.equal(ci.match(/bash scripts\/verify-clean-migration-replay\.sh/g)?.length, 1);
  assert.equal(ci.match(/image: postgres:17/g)?.length, 1);

});

test('Primary CI triggers only on main pushes, pull requests and manual dispatch', () => {
  const ci = workflow('build-staging.yml');
  const triggers = ci.split('\non:\n')[1].split('\npermissions:')[0];
  assert.equal(triggers, '  push:\n    branches: [main]\n  pull_request:\n  workflow_dispatch:');
});

test('Primary CI preserves desktop and mobile checks and authenticated test discovery', () => {
  const ci = workflow('build-staging.yml');
  assert.match(ci, /node --test tests\/\*\.test\.mjs tests\/live\/\*\.test\.mjs/);
  assert.match(ci, /npm run test:e2e/);
  assert.match(ci, /npm run test:live-preflight/);
  assert.doesNotMatch(ci, /node --check tests\/live\/authenticated\.spec\.js/);
  assert.match(ci, /cancel-in-progress: \$\{\{ github\.event_name == 'pull_request' \}\}/);
  assert.match(ci, /actions\/deploy-pages@v4/);
  assert.match(ci, /id: ci-mode/);
  assert.match(ci, /Record approved documentation-only exemption/);
});

test('Retired duplicate workflows do not run independently', () => {
  for (const name of [
    'staging-postgres-contracts.yml',
    'b1-migration-replay.yml',
    'b3-populated-upgrade.yml',
    'b4-postgres-contract.yml',
    'authenticated-test-validation.yml',
    'logout-diagnostics.yml',
  ]) {
    assert.equal(existsSync(new URL('../.github/workflows/' + name, import.meta.url)), false, name);
  }
});

test('staging backup regression runs without live credentials in primary CI', () => {
  const ci = workflow('build-staging.yml');
  assert.match(ci, /bash tests\/verify-staging-backup\.sh/);
  assert.match(ci, /bash tests\/verify-staging-cli-restore\.sh/);
});

test('PostgreSQL required gate preserves full execution and explicit exemptions', () => {
  const ci = workflow('build-staging.yml');
  assert.equal(ci.match(/id: ci-mode/g)?.length, 1);
  assert.match(ci, /  build:\n    needs: classify/);
  assert.match(ci, /  database:\n    needs: classify/);
  assert.match(ci, /Enforce successful classification/);
  assert.ok(ci.includes("    if: needs.classify.outputs.mode == 'full'"));
  assert.ok(ci.includes('    needs: [classify, database]'));
  assert.ok(ci.includes('    if: '+ '$' + '{{ always() }}'));
  assert.doesNotMatch(ci.split('\n  live-integration:\n')[0], /secrets\./);
});

const source = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const liveWorkflow = workflow('live-staging-tests.yml');
test('primary runs live safety tests once; manual protected workflow retains independent safety preflight', () => {
  const build = source('.github/workflows/build-staging.yml');
  const live = source('.github/workflows/live-staging-tests.yml');
  const pkg = JSON.parse(source('package.json'));
  const script = source('scripts/validate-live-tests.mjs');
  assert.equal(pkg.scripts['test:live-preflight'], 'node scripts/validate-live-tests.mjs');
  assert.equal(build.match(/run: npm run test:live-preflight/g)?.length, 1);
  assert.equal(live.match(/npm run test:live-preflight/g)?.length, 1);
  assert.doesNotMatch(script, /--test/);
  assert.match(build, /name: Validate authenticated test harness without credentials\n        if: needs\.classify\.outputs\.mode == 'full' \\|\\| needs\\.classify\\.outputs\\.mode == 'presentation'/);
  assert.match(live, /environment: staging-live-tests/);
  assert.doesNotMatch(live, /pull_request:/);
  assert.match(live, /if: github\.ref == 'refs\/heads\/main'/);
  assert.match(live, /STAGING_TEST_A_PASSWORD: \$\{\{ secrets\.STAGING_TEST_A_PASSWORD \}\}/);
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
test('live workflow builds from the checked-out staging revision only', () => {
  assert.match(liveWorkflow, /node scripts\/build-staging\.mjs/);
  assert.doesNotMatch(liveWorkflow, /yollysmiley\/rollingbudget/);
  assert.doesNotMatch(liveWorkflow, /upstream\//);
});

// Guard the live acceptance harness against reintroducing guest-first protected-page assumptions.

test('live integration permits trusted main caller and manual dispatch but no PR branch credentials', () => {
  assert.match(liveWorkflow, /workflow_dispatch:/);
  assert.doesNotMatch(liveWorkflow, /refs\/heads\/fix\/phase2b-confirm-logout-dialog/);
  assert.doesNotMatch(liveWorkflow, /refs\/heads\/audit\/b4-rls-schema-contract/);
});

test('protected integration runs credential-free preflight while isolating credentials', () => {
  assert.match(liveWorkflow, /node scripts\/live-staging-tests\.mjs/);
  assert.match(liveWorkflow, /node tests\/live\/b3-account-references\.mjs/);
});

test('protected integration guard and credential scope cannot drift silently', () => {
  const job = liveWorkflow.split('\n  integration:\n')[1];
  assert.ok(job);
  const header = job.split('\n    steps:\n')[0];
  assert.deepEqual(header.split('\n').filter(line => /^    if:/.test(line)), ["    if: github.ref == 'refs/heads/main' && (github.event_name == 'workflow_dispatch' || (github.event_name == 'push' && github.workflow_ref == format('{0}/.github/workflows/build-staging.yml@refs/heads/main', github.repository)))"]);
  assert.match(header, /^    environment: staging-live-tests$/m);
  assert.doesNotMatch(liveWorkflow.split('\njobs:\n')[0], /^env:/m);
  const steps = job.split('\n      - ');
  const credentialed = steps.filter(step => /secrets\./.test(step));
  assert.deepEqual(credentialed.map(step => step.split('\n')[0]), [
    'name: Test real authentication and current-table ownership policies',
    'name: Test credentialed B3 account references and owner isolation',
    'name: Run authenticated desktop and mobile acceptance',
  ]);
  for (const step of credentialed) {
    assert.match(step, /\n        env:\n/);
    assert.deepEqual([...step.matchAll(/secrets\.([A-Z_]+)/g)].map(match => match[1]), [
      'STAGING_PUBLISHABLE_KEY', 'STAGING_TEST_A_EMAIL', 'STAGING_TEST_A_PASSWORD',
      'STAGING_TEST_B_EMAIL', 'STAGING_TEST_B_PASSWORD',
      ...(step.startsWith('name: Run authenticated desktop and mobile acceptance') ?
        ['STAGING_TEST_C_EMAIL', 'STAGING_TEST_C_PASSWORD'] : []),
    ]);
  }
});

test('primary CI retains only deployment packaging and browser failure artifacts', () => {
  const ci = workflow('build-staging.yml');
  const build = ci.split('\n  build:\n')[1].split('\n  database:')[0];
  const steps = build.split('\n      - ');
  const uploads = steps.filter(step => /uses: actions\/upload-(?:pages-)?artifact@/.test(step));
  assert.equal(uploads.length, 2);
  assert.doesNotMatch(ci, /staging-frontend|Upload static staging build/);
  assert.match(uploads[0], /^name: Retain browser reports and failure evidence\n        if: failure\(\) && steps\.browser-acceptance\.outcome == 'failure'\n        uses: actions\/upload-artifact@v4\n/);
  assert.match(uploads[0], /name: browser-test-results-\$\{\{ github.run_id \}\}-\$\{\{ github.run_attempt \}\}/);
  assert.match(uploads[0], /path: \|\n            playwright-report\/\n            test-results\/\n          retention-days: 7\n          if-no-files-found: ignore/);
  assert.match(uploads[1], /^name: Package Pages artifact\n        if: github\.ref == 'refs\/heads\/main' && github\.event_name != 'pull_request'\n        uses: actions\/upload-pages-artifact@v3\n        with:\n          path: dist\n?$/);
});

test('protected live acceptance does not upload or enable sensitive diagnostic captures', () => {
  assert.doesNotMatch(liveWorkflow, /upload-(?:pages-)?artifact|--trace[= ]on|TRACE_DIAGNOSTICS_PASSPHRASE/);
  const config = source('playwright.live.config.js');
  for (const setting of ['trace', 'screenshot', 'video']) {
    assert.ok(config.includes(setting + ": 'off'"), setting);
  }
  assert.match(liveWorkflow, /name: Remove sensitive temporary browser outputs\n        if: always\(\)/);
});

test('Pages deployment requires both successful same-run validation gates and main-only eligibility', () => {
  const ci = workflow('build-staging.yml');
  const deploy = ci.split('\n  deploy:\n')[1].split('\n  live-integration:')[0];
  assert.deepEqual(deploy.split('\n').filter(line => /^    (if|needs):/.test(line)), [
    "    if: success() && github.ref == 'refs/heads/main' && github.event_name != 'pull_request'",
    '    needs: [build, postgres-contracts]',
  ]);
  assert.match(deploy, /^      pages: write$/m);
  assert.match(deploy, /^      id-token: write$/m);
  assert.match(deploy, /^      name: github-pages$/m);
  assert.match(deploy, /uses: actions\/deploy-pages@v4/);
  assert.doesNotMatch(deploy, /always\(\)|continue-on-error|secrets\./);
});

test('reusable integration forwards only the seven required environment secret names', () => {
  const ci = workflow('build-staging.yml');
  const caller = ci.split('\n  live-integration:\n')[1];
  const names = ["STAGING_PUBLISHABLE_KEY","STAGING_TEST_A_EMAIL","STAGING_TEST_A_PASSWORD","STAGING_TEST_B_EMAIL","STAGING_TEST_B_PASSWORD","STAGING_TEST_C_EMAIL","STAGING_TEST_C_PASSWORD"];
  const expected = names.map(name => '      ' + name + ': $' + '{{ secrets.' + name + ' }}');
  assert.equal(caller.trimEnd(), [
    '    needs: [build, postgres-contracts]',
    "    if: github.event_name == 'push' && github.ref == 'refs/heads/main'",
    '    uses: ./.github/workflows/live-staging-tests.yml',
    '    secrets:',
    ...expected
  ].join('\n'));
  const triggers = liveWorkflow.split('\non:\n')[1].split('\npermissions:')[0];
  assert.equal(triggers, ['  workflow_call:', '    secrets:', ...names.flatMap(name => ['      ' + name + ':', '        required: true']), '  workflow_dispatch:'].join('\n'));
  assert.doesNotMatch(ci, /secrets: inherit/);
  assert.doesNotMatch(caller, /environment:|runs-on:|steps:/);
  assert.match(liveWorkflow, /^    environment: staging-live-tests$/m);
});

test('release C secrets are step scoped and never exposed to PR validation', () => {
  const ci = workflow('build-staging.yml');
  const live = workflow('live-staging-tests.yml');
  assert.doesNotMatch(ci.split('\n  live-integration:\n')[0], /STAGING_TEST_C_/);
  const job = live.split('\n  integration:\n')[1];
  assert.doesNotMatch(job.split('\n    steps:\n')[0], /STAGING_TEST_C_/);
  const steps = job.split('\n      - ');
  assert.equal(steps.filter(step => /STAGING_TEST_C_/.test(step)).length, 1);
  const browser = steps.find(step => step.startsWith('name: Run authenticated desktop and mobile acceptance'));
  for (const name of ['STAGING_TEST_C_EMAIL','STAGING_TEST_C_PASSWORD']) {
    assert.ok(browser.includes(name + ': $' + '{{ secrets.' + name + ' }}'));
  }
});
