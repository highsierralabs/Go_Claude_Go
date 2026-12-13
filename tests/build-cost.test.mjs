// Tests for the skill's build-cost script.   node --test
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const script = join(here, '..', '.claude', 'skills', 'go-claude-go', 'scripts', 'build-cost.mjs');

// One transcript line: an assistant response with its usage, as Claude Code writes it.
function reply(id, at, model, output, extra = {}) {
  return JSON.stringify({
    type: 'assistant',
    timestamp: at,
    uuid: `u-${id}-${output}`,
    message: { id, model, content: [{ type: 'text', text: 'SECRET TRANSCRIPT TEXT' }], usage: { input_tokens: 2, output_tokens: output, cache_creation_input_tokens: 100, cache_read_input_tokens: 1000, ...extra } },
  });
}
const said = (at) => JSON.stringify({ type: 'user', timestamp: at, message: { content: 'SECRET TRANSCRIPT TEXT' } });

function session(files) {
  const root = mkdtempSync(join(tmpdir(), 'build-cost-'));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

function run(...args) {
  const res = spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
  return { code: res.status, out: res.stdout, err: res.stderr };
}

function withSession(files, fn) {
  const root = session(files);
  try {
    return fn(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const row = (out, name) => out.split('\n').find((l) => l.startsWith(`| ${name} |`));
const cells = (line) => line.split('|').slice(1, -1).map((c) => c.trim());

const FILES = {
  's1.jsonl': [
    said('2026-01-02T10:00:00.000Z'),
    // One response written on three lines, as a transcript does: counted once, at its last output count.
    reply('m1', '2026-01-02T10:00:05.000Z', 'model-a', 10),
    reply('m1', '2026-01-02T10:00:06.000Z', 'model-a', 40),
    reply('m1', '2026-01-02T10:00:07.000Z', 'model-a', 40),
    reply('m2', '2026-01-02T10:30:00.000Z', 'model-a', 60),
    'not json at all',
    reply('m3', '2026-01-02T12:00:00.000Z', 'model-a', 500),
    '',
  ].join('\n'),
  // The later subagent sorts first by file name: the table goes by start time.
  's1/subagents/agent-aaa.jsonl': [reply('s2', '2026-01-02T11:00:00.000Z', 'model-b', 7), reply('s3', '2026-01-02T11:10:00.000Z', 'model-b', 8), ''].join('\n'),
  's1/subagents/agent-aaa.meta.json': JSON.stringify({ description: 'Second | task' }),
  's1/subagents/agent-zzz.jsonl': [reply('s1', '2026-01-02T10:10:00.000Z', 'model-b', 5), reply('s1b', '2026-01-02T10:25:00.000Z', 'model-c', 3), ''].join('\n'),
  's1/subagents/agent-zzz.meta.json': JSON.stringify({ description: 'First task' }),
  // No meta file, and nothing in it that counts: it gets no row.
  's1/subagents/agent-empty.jsonl': `${said('2026-01-02T10:11:00.000Z')}\n`,
  'meter.json': JSON.stringify({ ts_utc: '2026-01-02T12:05:00.000Z', cost: { total_cost_usd: 12.345, total_duration_ms: 7500000, total_api_duration_ms: 3600000 }, rate_limits: { seven_day: { used_percentage: 41 } } }),
  'meter.jsonl': [
    JSON.stringify({ ts_utc: '2026-01-02T10:40:00.000Z', cost: { total_cost_usd: 3 }, rate_limits: { seven_day: { used_percentage: 12 } } }),
    JSON.stringify({ ts_utc: '2026-01-02T12:05:00.000Z', cost: { total_cost_usd: 12.345 } }),
    '',
  ].join('\n'),
};

test('each API response is counted once, for each agent and model, and the run is summed', () => {
  withSession(FILES, (root) => {
    const r = run(join(root, 's1.jsonl'));
    assert.equal(r.code, 0, r.err);
    assert.deepEqual(cells(row(r.out, 'Main session')), ['Main session', '`model-a`', '3', '6', '600', '300', '3,000', '120 min']);
    assert.deepEqual(cells(row(r.out, 'Subagent: First task')).slice(1, 5), ['`model-b`', '1', '2', '5']);
    assert.deepEqual(cells(row(r.out, 'Subagent: Second / task')), ['Subagent: Second / task', '`model-b`', '2', '4', '15', '200', '2,000', '10 min']);
    const lines = r.out.split('\n');
    const at = (s) => lines.findIndex((l) => l.includes(s));
    assert.ok(at('First task') < at('Second / task'), 'subagents are in the order they started, not by file name');
    assert.equal(lines.filter((l) => l.startsWith('| Subagent: First task |')).length, 2, 'a subagent that used two models has a row for each');
    assert.doesNotMatch(r.out, /agent-empty/, 'a transcript with no response has no row');
    assert.match(r.out, /^\| \*\*All agents\*\* \| `model-b` \| 3 \| 6 \| 20 \| 300 \| 3,000 \| \|$/m);
    assert.match(r.out, /^\| \*\*The run\*\* \| all models \| 7 \| 14 \| 623 \| 700 \| 7,000 \| \|$/m);
    assert.match(r.out, /^transcript spans 2026-01-02T10:00:00\.000Z to 2026-01-02T12:00:00\.000Z$/m);
    assert.doesNotMatch(r.out, /meter/, 'no usage log, no meter line');
  });
});

test('nothing of the transcript text or the folder it is in is printed', () => {
  withSession(FILES, (root) => {
    const r = run(join(root, 's1.jsonl'), join(root, 'meter.json'));
    assert.equal(r.code, 0, r.err);
    assert.doesNotMatch(r.out, /SECRET/);
    assert.ok(!r.out.includes(root), 'no path');
    assert.doesNotMatch(r.out, /s1\.jsonl|u-m1/);
  });
});

test('--from and --until leave out what is outside the run', () => {
  withSession(FILES, (root) => {
    const r = run(join(root, 's1.jsonl'), '--from', '2026-01-02T10:20:00Z', '--until', '2026-01-02T11:05:00Z');
    assert.equal(r.code, 0, r.err);
    assert.deepEqual(cells(row(r.out, 'Main session')).slice(2, 5), ['1', '2', '60']);
    assert.deepEqual(cells(row(r.out, 'Subagent: First task')).slice(1, 5), ['`model-c`', '1', '2', '3']);
    assert.deepEqual(cells(row(r.out, 'Subagent: Second / task')).slice(2, 5), ['1', '2', '7']);
    assert.match(r.out, /^\| \*\*The run\*\* \| all models \| 3 \| 6 \| 70 \|/m);
  });
});

test('the meter is read from a snapshot or from a log of them, and never worked out', () => {
  withSession(FILES, (root) => {
    const one = run(join(root, 's1.jsonl'), join(root, 'meter.json'));
    assert.match(one.out, /^meter at 2026-01-02T12:05:00\.000Z: cost \$12\.35, wall 125 min, API 60 min, weekly 41%$/m);
    assert.doesNotMatch(one.out, /later than --until/);

    const late = run(join(root, 's1.jsonl'), join(root, 'meter.json'), '--until', '2026-01-02T11:00:00Z');
    assert.match(late.out, /this snapshot is later than --until, so its figures cover more than the table/);

    const log = run(join(root, 's1.jsonl'), join(root, 'meter.jsonl'), '--until', '2026-01-02T11:00:00Z');
    assert.match(log.out, /^meter at 2026-01-02T10:40:00\.000Z: cost \$3\.00, wall unknown, API unknown, weekly 12%$/m, 'the last snapshot inside the window');

    const partial = run(join(root, 's1.jsonl'), join(root, 'meter.jsonl'));
    assert.match(partial.out, /cost \$12\.35, wall unknown, API unknown, weekly unknown$/m, 'a figure the snapshot lacks is unknown, not zero');

    const none = run(join(root, 's1.jsonl'), join(root, 'no-such.json'));
    assert.equal(none.code, 0);
    assert.match(none.out, /^meter: no usage log at the path given; write "not metered"$/m);
  });
});

test('bad usage and a missing transcript exit 1 without a table', () => {
  withSession(FILES, (root) => {
    for (const args of [[], [join(root, 's1.jsonl'), '--until'], [join(root, 's1.jsonl'), '--nope'], [join(root, 's1.jsonl'), 'a', 'b']]) {
      const r = run(...args);
      assert.equal(r.code, 1, args.join(' '));
      assert.match(r.err, /^usage: node build-cost\.mjs/);
      assert.equal(r.out, '');
    }
    const missing = run(join(root, 'gone.jsonl'));
    assert.equal(missing.code, 1);
    assert.match(missing.err, /no such transcript/);
    assert.ok(!missing.err.includes(root), 'no path in the message');
  });
});
