import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, mkdirSync, rmSync, readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const harness = `
source scripts/lib/backup-core.sh
supabase() {
  local file
  while (($#)); do
    if [[ "$1" == -f ]]; then file="$2"; break; fi
    shift
  done
  echo "$(basename "$file")" >> "$TRACE"
  [[ "$(basename "$file")" != "$FAIL_FILE" ]] || return 1
  if [[ "$(basename "$file")" == "$EMPTY_FILE" ]]; then : > "$file"; else echo fixture > "$file"; fi
}
age() {
  [[ "$FAIL_ENCRYPT" == 0 ]] || return 1
  while (($#)); do
    if [[ "$1" == -o ]]; then cat > "$2"; return; fi
    shift
  done
  return 1
}
backup_generate fixture-url fixture-recipient "$WORK"
`;
const files = ['roles.sql','schema.sql','data.sql','history_schema.sql','history_data.sql'];
function run(options, check) {
  const work = mkdtempSync(join(tmpdir(),'backup-core-'));
  try {
    mkdirSync(join(work,'encrypted'));
    const trace = join(work,'trace');
    const result = spawnSync('bash',['-c',harness],{encoding:'utf8',env:{...process.env,WORK:work,TRACE:trace,FAIL_FILE:'',EMPTY_FILE:'',FAIL_ENCRYPT:'0',...options}});
    assert.ifError(result.error);
    check(result,work,readFileSync(trace,'utf8').trim().split('\n'));
  } finally { rmSync(work,{recursive:true,force:true}); }
}
test('shared generation emits all five dumps and coverage checksum',()=>run({},(r,w,trace)=>{
  assert.equal(r.status,0,r.stderr);
  assert.deepEqual(trace,files);
  assert.match(readFileSync(join(w,'SHA256SUMS'),'utf8'),/coverage.txt/);
  assert.match(readFileSync(join(w,'encrypted','backup.tar.gz.age.sha256'),'utf8'),/backup.tar.gz.age/);
}));
for(const file of files) test('fails closed on dump failure: '+file,()=>run({FAIL_FILE:file},(r)=>assert.notEqual(r.status,0)));
test('rejects empty dump',()=>run({EMPTY_FILE:'data.sql'},r=>assert.notEqual(r.status,0)));
test('rejects encryption failure',()=>run({FAIL_ENCRYPT:'1'},r=>assert.notEqual(r.status,0)));
