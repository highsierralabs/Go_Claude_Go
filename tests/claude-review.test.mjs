// Offline tests. Never start Claude or send a packet to a service.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, readdirSync,
  rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { run } from '../.agents/skills/go-codex-go/scripts/claude-review.mjs';

const model = 'claude-opus-5-5';
const usage = { canonicalModel: model, outputTokens: 25 };
const reply = (changes = {}) => ({
  status: 0, stderr: '', stdout: JSON.stringify({
    type: 'result', subtype: 'success', stop_reason: 'end_turn', is_error: false,
    result: 'Inspected range.js:1. No findings.', duration_api_ms: 10, num_turns: 2,
    permission_denials: [], modelUsage: { [model]: usage }, ...changes
  })
});

function fixture(t, n = 1) {
  const dir = mkdtempSync(join(tmpdir(), 'gcg review '));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const packet = join(dir, 'packet-' + n);
  const request = join(dir, 'review-' + n + '.md');
  const record = join(dir, 'review-' + n + '.attempt-1.json');
  mkdirSync(packet);
  writeFileSync(join(packet, 'range.js'), 'export const inside = n => n < 7;');
  writeFileSync(request, 'Read range.js for R1. Unicode test: seven = \u4e03.');
  const argv = [n === 1 ? 'review' : 'confirm', '--model', model, '--packet', packet, '--timeout', '37'];
  return { dir, packet, request, record, argv };
}

test('probe uses an empty disposable directory and checks the answer and model', () => {
  let folder;
  const verified = run(['probe'], (_, args, options) => {
    folder = options.cwd;
    assert.deepEqual(readdirSync(folder), []);
    assert.equal(args[args.indexOf('--tools') + 1], '');
    assert.equal(args[args.indexOf('--model') + 1], 'opus');
    return reply({ result: 'ok', num_turns: 1 });
  });
  assert.equal(verified.verified, true);
  assert.deepEqual(verified.reported, [model]);
  assert.equal(existsSync(folder), false);
  assert.equal(run(['probe'], () => reply()).verified, false);
  assert.equal(run(['probe', '--model', 'claude-opus-4-6'], () => reply({ result: 'ok' })).verified, false);
});

test('one isolated call per round, with UTF-8 input and preserved attempts outside the packet', t => {
  for (const n of [1, 2, 3]) {
    const { packet, request, record, argv } = fixture(t, n);
    let count = 0;
    const fake = (_, args, options) => {
      count++;
      assert.equal(options.cwd, packet);
      assert.equal(options.timeout, 37000);
      assert.equal(options.shell, false);
      assert.ok(options.input.endsWith(readFileSync(request, 'utf8')));
      assert.match(options.input, n === 1 ? /concrete defects/ : /only the supplied repairs/);
      assert.deepEqual(args, ['-p', '--restricted', '--safe-mode', '--strict-mcp-config',
        '--disable-slash-commands', '--no-session-persistence', '--permission-mode', 'plan',
        '--tools', 'Read,Grep,Glob', '--model', model, '--output-format', 'json']);
      return reply();
    };
    const summary = run(argv, fake);
    assert.equal(summary.verified, true);
    assert.equal(summary.output, record);
    const before = readFileSync(record, 'utf8');
    const saved = JSON.parse(before);
    assert.deepEqual(saved.files, ['range.js']);
    assert.equal(saved.response.result, summary.result);
    assert.deepEqual(readdirSync(packet), ['range.js']);
    assert.throws(() => run(argv, fake), /EEXIST/);
    assert.equal(count, 1);
    assert.equal(readFileSync(record, 'utf8'), before);
  }
});

test('unverified or incomplete replies never become findings, and failed attempts remain available', t => {
  const { argv, record } = fixture(t);
  const failures = [
    reply({ modelUsage: { 'claude-sonnet-5': { outputTokens: 42 } } }),
    reply({ modelUsage: { [model]: usage, other: usage } }),
    reply({ modelUsage: { [model]: { ...usage, canonicalModel: 'another' } } }),
    reply({ modelUsage: {} }), reply({ duration_api_ms: 0 }), reply({ num_turns: 1 }),
    reply({ modelUsage: { [model]: { ...usage, outputTokens: 0 } } }),
    reply({ stop_reason: 'max_tokens' }), reply({ is_error: true }), reply({ result: '  ' }),
    reply({ permission_denials: [{}] }), reply({ safety_stops: [{}] }),
    { ...reply(), status: 1 }, { ...reply(), stdout: 'not JSON' },
    { status: null, error: { code: 'ETIMEDOUT' }, stderr: 'timeout' }
  ];
  let calls = 0;
  for (const [i, failure] of failures.entries()) {
    const summary = run([...argv, '--attempt', String(i + 1)], () => { calls++; return failure; });
    assert.equal(summary.verified, false);
    assert.ok(summary.error);
    assert.equal(summary.result, undefined);
    assert.equal(JSON.parse(readFileSync(summary.output, 'utf8')).verified, false);
  }
  assert.equal(calls, failures.length);
  assert.equal(JSON.parse(readFileSync(record, 'utf8')).error, 'Wrong reviewer model.');
});

test('reject unsafe or ambiguous inputs before starting a reviewer', t => {
  const { argv, packet, request, record } = fixture(t);
  const never = () => assert.fail('unexpected dispatch');
  for (const extra of [['--timeout', '0'], ['--timeout=-1'], ['--attempt', '../1'],
    ['--model', 'opus'], ['--model', 'other'], ['--tools', 'Bash']]) {
    assert.throws(() => run([...argv, ...extra], never), /Use probe|Invalid packet|Unknown option/);
  }
  assert.throws(() => run(['confirm', ...argv.slice(1)], never), /round one/);
  writeFileSync(request, '   ');
  assert.throws(() => run(argv, never), /Empty review request/);
  assert.equal(existsSync(record), false);
  for (const item of ['.git', '.env', 'plans', 'review-1.md', 'RUN_LOG.md', 'triage.md']) {
    const f = fixture(t);
    mkdirSync(join(f.packet, 'docs'));
    writeFileSync(join(f.packet, 'docs', item), 'private');
    assert.throws(() => run(f.argv, never), /review history/);
    assert.equal(existsSync(f.record), false);
  }
  linkSync(request, join(packet, 'hidden.txt'));
  assert.throws(() => run(argv, never), /link/);
});
