import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { resolveCiMode, parseRawDiff } from '../scripts/resolve-ci-mode.mjs';
const base='a'.repeat(40), head='b'.repeat(40), merge='c'.repeat(40);
const doc=':100644 100644 abc def M\0README.md\0';
const params={eventName:'pull_request',base,head,merge};
const git=(diff=doc,parents=[merge,base,head].join(' '),second=diff)=>args=>{
  if(args[0]==='rev-parse') return base+'\n';
  if(args[0]==='rev-list') return parents+'\n';
  return args.includes(base+'...'+head)?diff:second;
};
test('immutable matching revisions permit documentation only',()=>assert.equal(resolveCiMode({...params,git:git()}).mode,'lightweight'));
test('stale or mismatched merge parents fail closed',()=>assert.equal(resolveCiMode({...params,git:git(doc,[merge,base,base].join(' '))}).mode,'full'));
test('both PR and merge diffs must qualify',()=>assert.equal(resolveCiMode({...params,git:git(doc,undefined,doc.replace('README.md','app.js'))}).mode,'full'));
test('duplicates, mode changes, additions, malformed records fail closed',()=>{
  for(const raw of [doc+doc,doc.replace('100644 100644','100644 100755'),doc.replace(' M',' A'),doc.slice(0,-1),'']) {
    assert.equal(resolveCiMode({...params,git:git(raw)}).mode,'full');
  }
});
test('main, manual, missing revisions and git failure require full',()=>{
  for(const input of [{eventName:'push'},{eventName:'workflow_dispatch'},{head:''},{git:()=>{throw Error('missing')}}]) assert.equal(resolveCiMode({...params,git:git(),...input}).mode,'full');
});
test('raw diff preserves filenames without shell interpretation',()=>assert.deepEqual(parseRawDiff(doc),[{filename:'README.md',status:'modified'}]));

test('impact exemptions require matching immutable diffs',()=>{
  const css=doc.replace('README.md','styles/brand.css');
  const backup=doc.replace('README.md','scripts/export-staging-backup.sh');
  assert.equal(resolveCiMode({...params,git:git(css)}).mode,'presentation');
  assert.equal(resolveCiMode({...params,git:git(backup)}).mode,'backup');
  for(const other of [backup,doc,css+doc]) assert.equal(resolveCiMode({...params,git:git(css,undefined,other)}).mode,'full');
});

test('impact modes reject unsafe records and non-PR events',()=>{
  for(const path of ['styles/brand.css','scripts/export-staging-backup.sh']) {
    const raw=doc.replace('README.md',path);
    for(const diff of [raw+raw,raw.replace('100644 100644','100644 100755'),raw.replace(' M',' A'),raw+doc]) assert.equal(resolveCiMode({...params,git:git(diff)}).mode,'full');
    for(const eventName of ['push','workflow_dispatch']) assert.equal(resolveCiMode({...params,eventName,git:git(raw)}).mode,'full');
  }
});

test('real Git merge fixtures exercise immutable classification', () => {
  const root = mkdtempSync(join(tmpdir(), 'ci-resolver-'));
  try {
    const run = args => execFileSync('git', ['-C', root, ...args], {encoding:'utf8', stdio:['ignore','pipe','pipe']});
    const put = (path, value) => {
      mkdirSync(dirname(join(root,path)), {recursive:true});
      writeFileSync(join(root,path), value);
    };
    run(['init','-b','main']);
    run(['config','user.name','CI fixture']);
    run(['config','user.email','fixture@example.invalid']);
    run(['config','commit.gpgsign','false']);
    run(['config','core.filemode','true']);
    const paths = ['README.md','styles/brand.css','scripts/export-staging-backup.sh','app.js'];
    for (const path of paths) put(path,'original\n');
    run(['add','.']); run(['commit','-m','base']);
    const base = run(['rev-parse','HEAD']).trim();
    const cases = [
      ['docs','lightweight',()=>put('README.md','updated\n')],
      ['css','presentation',()=>put('styles/brand.css','updated\n')],
      ['backup','backup',()=>put('scripts/export-staging-backup.sh','updated\n')],
      ['app','full',()=>put('app.js','updated\n')],
      ['mixed','full',()=>{put('README.md','updated\n');put('styles/brand.css','updated\n');}],
      ['added','full',()=>put('docs/new.md','new\n')],
      ['deleted','full',()=>rmSync(join(root,'README.md'))],
      ['renamed','full',()=>run(['mv','README.md','renamed.md'])],
      ['mode','full',()=>chmodSync(join(root,'README.md'),0o755)],
    ];
    for (const [name, expected, change] of cases) {
      run(['checkout','-b','fixture-'+name,base]);
      change(); run(['add','-A']); run(['commit','-m',name]);
      const head = run(['rev-parse','HEAD']).trim();
      run(['checkout','--detach',base]);
      run(['merge','--no-ff','--no-edit',head]);
      const merge = run(['rev-parse','HEAD']).trim();
      run(['checkout','--detach',base]);
      const input = {eventName:'pull_request',base,head,merge,git:run};
      assert.equal(resolveCiMode(input).mode,expected,name);
      assert.equal(resolveCiMode({...input,merge:head}).mode,'full',name+' invalid merge');
    }
  } finally { rmSync(root,{recursive:true,force:true}); }
});
