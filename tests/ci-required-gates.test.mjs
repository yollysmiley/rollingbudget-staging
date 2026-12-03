import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
const ci = readFileSync(new URL('../.github/workflows/build-staging.yml', import.meta.url), 'utf8');
function gate(name) {
  const section = ci.split('      - name: '+name+'\n')[1];
  assert.ok(section, name);
  const body = section.split('        run: |\n')[1];
  assert.ok(body, name);
  return body.split('\n').filter((_,i,lines)=>i < (lines.findIndex(l=>!l.startsWith('          ')) < 0 ? lines.length : lines.findIndex(l=>!l.startsWith('          ')))).map(l=>l.slice(10)).join('\n');
}
const statuses = ['success','failure','cancelled','skipped',''];
const modes = ['full','lightweight','presentation','backup','unknown',''];
function execute(script, env) {
  const result = spawnSync('bash',['-e','-c',script],{env:{...process.env,GITHUB_STEP_SUMMARY:'/dev/null',...env},encoding:'utf8'});
  assert.ifError(result.error);
  assert.equal(result.signal,null);
  return result.status;
}
test('build gate accepts only successful recognized classification',()=>{
  const script=gate('Enforce successful classification');
  assert.ok(script.includes('CLASSIFICATION'));
  for(const CLASSIFICATION of statuses) for(const MODE of modes) {
    assert.equal(execute(script,{CLASSIFICATION,MODE}),CLASSIFICATION==='success' && modes.slice(0,4).includes(MODE)?0:1,JSON.stringify({CLASSIFICATION,MODE}));
  }
});
test('database gate rejects every unexpected result',()=>{
  const script=gate('Enforce required PostgreSQL result');
  assert.ok(script.includes('DATABASE'));
  for(const CLASSIFICATION of statuses) for(const MODE of modes) for(const DATABASE of statuses) {
    const expected=CLASSIFICATION==='success' && (MODE==='full'?DATABASE==='success':modes.slice(1,4).includes(MODE)&&DATABASE==='skipped');
    assert.equal(execute(script,{CLASSIFICATION,MODE,DATABASE}),expected?0:1,JSON.stringify({CLASSIFICATION,MODE,DATABASE}));
  }
});

test('required gates bind exact upstream results and run despite failed dependencies', () => {
  const build = ci.split('\n  build:\n')[1].split('\n  database:')[0];
  const database = ci.split('\n  database:\n')[1].split('\n  postgres-contracts:')[0];
  const postgres = ci.split('\n  postgres-contracts:\n')[1].split('\n  deploy:')[0];
  const expression = value => '$'+'{{ '+value+' }}';
  for (const [job, needs, bindings] of [
    [build,'classify',{CLASSIFICATION:'needs.classify.result',MODE:'needs.classify.outputs.mode'}],
    [postgres,'[classify, database]',{CLASSIFICATION:'needs.classify.result',MODE:'needs.classify.outputs.mode',DATABASE:'needs.database.result'}],
  ]) {
    assert.ok(job.startsWith('    needs: '+needs+'\n    if: '+expression('always()')+'\n'));
    const first = job.split('\n      - name: ')[1].split('\n        run:')[0];
    const env = first.split('\n        env:\n')[1];
    assert.ok(env);
    assert.deepEqual(env.trim().split('\n').map(line=>line.trim()),Object.entries(bindings).map(([key,value])=>key+': '+expression(value)));
    assert.doesNotMatch(first, /continue-on-error|^\s+if:/m);
  }
  assert.ok(database.startsWith("    needs: classify\n    if: needs.classify.outputs.mode == 'full'\n"));
});
