import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const helper = fileURLToPath(new URL('./fixture-postgres-readiness.sh', import.meta.url));
const harness = `
source "$1"
calls=0
timeout() {
  shift
  [[ "$*" == *' -h 127.0.0.1 '* && "$*" == *'SELECT 1'* ]] || return 99
  ((calls+=1))
  [[ "$calls" -ge "$READY_AT" ]]
}
docker() {
  if [[ "$*" == *State.Running* ]]; then echo "$RUNNING"; else echo 'status=exited exit=1'; fi
}
sleep() { :; }
wait_for_fixture_postgres fixture
result=$?
echo "$calls"
exit "$result"
`;
for (const [name, ready, running, status, calls] of [
  ['immediate SQL readiness', 1, 'true', 0, 1],
  ['temporary startup and delayed SQL readiness', 4, 'true', 0, 4],
  ['SQL never succeeds', 61, 'true', 1, 60],
  ['container terminates', 61, 'false', 1, 1],
]) {
  test(name, () => {
    const result = spawnSync('bash', ['-c', harness, 'test', helper], {
      encoding: 'utf8', env: {...process.env, READY_AT: String(ready), RUNNING: running},
    });
    assert.ifError(result.error);
    assert.equal(result.status, status, result.stderr);
    assert.equal(result.stdout.trim(), String(calls));
    if (status) assert.match(result.stderr, /Synthetic PostgreSQL readiness failed: fixture/);
  });
}
