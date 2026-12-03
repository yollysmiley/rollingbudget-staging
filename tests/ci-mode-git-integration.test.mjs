import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, chmodSync, renameSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { resolveCiMode } from '../scripts/resolve-ci-mode.mjs';

const paths = ['README.md', 'styles/brand.css', 'styles/settings.css', 'styles/homepage.css', 'scripts/export-staging-backup.sh', 'rollover-budget-app.html', 'supabase/migrations/example.sql'];
function fixture(t, change, mergeChange) {
  const cwd = mkdtempSync(join(tmpdir(), 'rb-ci-git-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = args => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const write = (path, value = 'changed\n') => { const file = join(cwd, path); mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, value); };
  git(['init', '--object-format=sha1', '-b', 'base']);
  for (const [key, value] of [['user.name','Synthetic CI'], ['user.email','ci@example.invalid'], ['commit.gpgsign','false'], ['core.filemode','true'], ['core.hooksPath','/dev/null']]) git(['config', key, value]);
  for (const path of [...paths, 'docs/live-staging-tests.md', 'docs/STAGING_BACKUP.md', 'docs/BRAND_GUIDELINES.md', 'docs/STAGING_WRITE_FREEZE.md']) { write(path, 'original\n'); chmodSync(join(cwd,path), 0o644); }
  git(['add','.']); git(['commit','-m','base']);
  const base = git(['rev-parse','HEAD']).trim();
  git(['checkout','-b','candidate']);
  change({write,cwd});
  git(['add','-A']); git(['commit','--allow-empty','-m','candidate']);
  const head = git(['rev-parse','HEAD']).trim();
  git(['checkout','base']); git(['merge','--no-ff','--no-commit',head]);
  if (mergeChange) { mergeChange({write,cwd}); git(['add','-A']); }
  git(['commit','-m','merge']);
  const merge = git(['rev-parse','HEAD']).trim();
  git(['checkout','--detach',base]);
  return { git, base, head, merge, eventName:'pull_request' };
}
for (const [name, change, expected] of [
  ['operational documentation', ({write})=>{write('docs/live-staging-tests.md');write('docs/STAGING_BACKUP.md');}, 'lightweight'],
  ['branding contract', ({write})=>write('docs/BRAND_GUIDELINES.md'), 'full'],
  ['write freeze SQL', ({write})=>write('docs/STAGING_WRITE_FREEZE.md'), 'full'],
  ['documentation', ({write})=>write('README.md'), 'lightweight'],
  ['presentation', ({write})=>paths.slice(1,4).forEach(p=>write(p)), 'presentation'],
  ['backup', ({write})=>write(paths[4]), 'backup'],
  ['application', ({write})=>write(paths[5]), 'full'],
  ['migration', ({write})=>write(paths[6]), 'full'],
  ['mixed', ({write})=>{write(paths[0]);write(paths[1]);}, 'full'],
  ['addition', ({write})=>write('docs/new.md'), 'full'],
  ['deletion', ({cwd})=>rmSync(join(cwd,paths[0])), 'full'],
  ['rename', ({cwd})=>renameSync(join(cwd,paths[0]),join(cwd,'renamed.md')), 'full'],
  ['single CSS modification', ({write})=>write(paths[1]), 'presentation'],
  ['documentation permission', ({cwd})=>chmodSync(join(cwd,paths[0]),0o755), 'full'],
  ['permission', ({cwd})=>chmodSync(join(cwd,paths[4]),0o755), 'full'],
  ['symlink', ({cwd})=>{rmSync(join(cwd,paths[0]));symlinkSync(paths[5],join(cwd,paths[0]));}, 'full'],
]) test('real Git: '+name, t=>{
  const input = fixture(t,change);
  assert.equal(resolveCiMode(input).mode,expected);
  assert.equal(resolveCiMode({...input,merge:input.head}).mode,'full');
});

test('real Git: unexpected merge content fails closed', t=>assert.equal(resolveCiMode(fixture(t,({write})=>write(paths[0]),({write})=>write(paths[5]))).mode,'full'));
test('real Git: wrong parents, checkout and non-PR events fail closed', t=>{
  const input=fixture(t,({write})=>write(paths[0]));
  assert.equal(resolveCiMode({...input,merge:input.head}).mode,'full');
  for(const eventName of ['push','workflow_dispatch']) assert.equal(resolveCiMode({...input,eventName}).mode,'full');
  input.git(['checkout','--detach',input.head]);
  assert.equal(resolveCiMode(input).mode,'full');
});
