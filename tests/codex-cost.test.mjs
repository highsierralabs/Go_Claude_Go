import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../.agents/skills/go-codex-go/scripts/build-cost.mjs', import.meta.url));
const at = minute => '2026-12-15T08:' + String(minute).padStart(2, '0') + ':00Z';
const row = (type, payload, minute = 0) => ({ type, payload, timestamp: at(minute) });
const turn = (turn_id, model) => row('turn_context', { turn_id, model });
const response = (response_id, minute = 1, turn_id = 'turn', thread_id = 'private-main') =>
  row('token_usage_record', { response_id, turn_id, thread_id,
    usage: { input_tokens: 60, cached_input_tokens: 20, output_tokens: 10, reasoning_output_tokens: 4 } }, minute);
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'codex usage '));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  function write(id, records, session_id = 'private-session') {
    const path = join(dir, 'rollout-example-' + id + '.jsonl');
    const meta = row('session_meta', { id, session_id, base_instructions: 'private-content',
      ...(id === 'private-worker' ? { parent_thread_id: 'private-main', thread_source: 'subagent' } : {}) });
    writeFileSync(path, [meta, ...records].map(r => JSON.stringify(r)).join('\n') + '\n');
    return path;
  }
  function run(...args) {
    const result = spawnSync(process.execPath, [script, '--sessions', dir, ...args],
      { encoding: 'utf8', env: { ...process.env, CODEX_THREAD_ID: 'private-main' } });
    assert.doesNotMatch(result.stdout + result.stderr, /private-|codex usage /);
    return result;
  }
  return { write, run };
}

test('Codex cost isolates the exact thread family and window, deduplicates and splits models', t => {
  const { write, run } = fixture(t);
  const main = write('private-main', [turn('turn', 'alpha'), response('early', 0), response('one'), response('one'),
    row('response_item', { text: 'private-message' }), turn('second', 'beta'), response('two', 2, 'second'),
    response('late', 3), row('event_msg', { type: 'token_count', rate_limits: {
      primary: { window_minutes: 300, used_percent: 99 }, secondary: { window_minutes: 10080, used_percent: 17 } } }, 1)]);
  write('private-worker', [turn('turn', 'alpha'), response('inherited'), response('three', 1, 'turn', 'private-worker')]);
  write('private-unrelated', [turn('turn', 'other'), response('outside', 1, 'turn', 'private-unrelated')], 'another');
  const window = ['--from', '2026-12-15T00:01:00-08:00', '--until', at(2)];
  const result = run('--current', ...window);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(run(main, ...window).stdout, result.stdout);
  assert.ok(result.stdout.includes('| **All agents** | alpha | 2 | 80 | 40 | 20 | 8 |'));
  assert.ok(result.stdout.includes('| Main | beta | 1 | 40 | 20 | 10 | 4 |'));
  assert.match(result.stdout, /Recorded responses: 3. Output tokens: 30/);
  assert.match(result.stdout, /Weekly account meter: 17%/);
  assert.doesNotMatch(result.stdout, /99%|other/);
  assert.match(result.stdout, /Metered cost: not metered/);
});

test('Codex cost refuses guessed sessions, worker roots, invalid windows and unavailable counts', t => {
  const { write, run } = fixture(t);
  const worker = write('private-worker', [response('one', 1, 'turn', 'private-worker')]);
  assert.equal(run('--current').status, 1);
  assert.equal(run(worker).status, 1);
  const main = write('private-main', [row('event_msg', { type: 'token_count' })]);
  assert.equal(run(main).status, 1);
  assert.match(run(main, '--from', at(4), '--until', at(2)).stderr, /invalid time window/);
  assert.match(run(main, '--until', 'yesterday').stderr, /invalid time window/);
});

test('Codex cost flags partial records instead of filling missing usage with zero', t => {
  const { write, run } = fixture(t);
  const broken = response('two');
  delete broken.payload.usage.output_tokens;
  write('private-main', [response('one'), broken]);
  const result = run('--current');
  assert.equal(result.status, 2);
  assert.match(result.stderr, /Partial coverage/);
  assert.match(result.stdout, /Recorded responses: 1/);
  assert.match(result.stdout, /Weekly account meter: not readable/);
});
