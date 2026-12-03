import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const ci = readFileSync(new URL('../.github/workflows/build-staging.yml', import.meta.url), 'utf8');

test('change-aware build uses base-SHA trusted code and immutable PR diffs, failing closed', () => {
  assert.doesNotMatch(ci, /GH_API_TOKEN/);
  assert.match(ci, /id: trusted-base[\s\S]*?ref: \$\{\{ github\.event\.pull_request\.base\.sha \}\}/);
  assert.match(ci, /persist-credentials: false/);
  assert.match(ci, /rm -rf -- \.ci-trusted/);
  assert.match(ci, /git -C \.ci-trusted rev-parse HEAD/);
  assert.match(ci, /"\$TRUSTED_SHA" == "\$BASE_SHA"/);
  assert.match(ci, /steps\.trusted-base\.outcome.*success/);
  assert.ok(ci.includes('HEAD_SHA:'));
  assert.ok(ci.includes('MERGE_SHA:'));
  assert.match(ci, /node \.ci-trusted\/scripts\/resolve-ci-mode\.mjs/);
  assert.match(ci, /MODE=full/);
  assert.ok(ci.includes('case "$MODE" in lightweight|presentation|backup|full) ;; *) MODE=full ;; esac'));
});

test('documentation-only build exemption is explicit and substantial gates remain active for full validation', () => {
  for (const item of [
    'Install pinned test runner',
    'Validate authenticated test harness without credentials',
    'Install Chromium',
    'Build redesigned UI with staging-only configuration',
    'Run unit, security, and rendering regression tests',
    'Run desktop and mobile acceptance tests',
  ]) {
    const section = ci.slice(ci.indexOf(`      - name: ${item}`));
    const id = item === 'Run desktop and mobile acceptance tests' ? '        id: browser-acceptance\n' : '';
    assert.ok(section.startsWith(`      - name: ${item}\n${id}        if: needs.classify.outputs.mode == 'full' || needs.classify.outputs.mode == 'presentation'\n`), item);
  }
  assert.match(ci, /if: github\.ref == 'refs\/heads\/main' && github\.event_name != 'pull_request'/);
});

test('only full and backup modes execute synthetic backup restore',()=>{
  for(const step of ['- uses: supabase/setup-cli@v1','- name: Synthetic backup and restore regression']) assert.ok(ci.includes(step+"\n        if: needs.classify.outputs.mode == 'full' || needs.classify.outputs.mode == 'backup'"));
});

 test('backup-only mode retains checkout, Node, targeted security and synthetic restore without frontend setup', () => {
  const build = ci.split('\n  build:\n')[1].split('\n  database:')[0];
  const steps = build.split('\n      - ');
  const step = name => { const result = steps.find(s => s.startsWith(name+'\n')); assert.ok(result, name); return result; };
  for (const name of ['uses: actions/checkout@v5','uses: actions/setup-node@v5']) assert.ok(step(name).includes("if: needs.classify.outputs.mode != 'lightweight'"));
  assert.ok(step('name: Run targeted backup security regression').includes("if: needs.classify.outputs.mode == 'backup'\n        run: node --test tests/staging-backup.test.mjs tests/fixture-postgres-readiness.test.mjs tests/backup-core.test.mjs"));
  assert.ok(step('name: Synthetic backup and restore regression').includes('for script in scripts/lib/backup-core.sh scripts/export-staging-backup.sh tests/verify-staging-backup.sh tests/verify-staging-cli-restore.sh tests/fixture-postgres-readiness.sh; do bash -n "$script"; done'));
  for (const command of ['bash tests/verify-staging-backup.sh','bash tests/verify-staging-cli-restore.sh']) assert.ok(step('name: Synthetic backup and restore regression').includes(command));
  assert.doesNotMatch(build, /secrets\\./);
});
