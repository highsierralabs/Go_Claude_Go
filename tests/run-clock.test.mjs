// Tests for the skill's run-clock script.   node --test tests/
// Seven of the first thirteen builds logged a time written from memory or ahead of its event,
// against a rule their own run log stated. The Clock lines are now written by a script that
// reads the clock itself.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const skill = join(here, '..', '.claude', 'skills', 'go-claude-go');
const script = join(skill, 'scripts', 'run-clock.mjs');
const { addClockLine, clockLine, keepsUtc, stamp, startedAt } = await import('file://' + script.replaceAll('\\', '/'));
const template = readFileSync(join(skill, 'assets', 'run-log-template.md'), 'utf8');

function withLog(text, fn) {
  const root = mkdtempSync(join(tmpdir(), 'run-clock-'));
  try {
    mkdirSync(join(root, 'docs'));
    writeFileSync(join(root, 'docs', 'RUN_LOG.md'), text);
    return fn(root, () => readFileSync(join(root, 'docs', 'RUN_LOG.md'), 'utf8'));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function run(root, ...args) {
  const res = spawnSync(process.execPath, [script, ...args], { cwd: root, encoding: 'utf8' });
  return { code: res.status, out: res.stdout + res.stderr };
}

const clockSection = (log) => /\n## Clock\n([\s\S]*?)\n## /.exec(log)[1];

test('stamp is local time to the minute, and the start is read from the Started row', () => {
  assert.equal(stamp(new Date(2026, 11, 8, 9, 5)), '2026-12-08 09:05');
  assert.equal(startedAt(template), null, 'the template has no time yet');
  const started = startedAt('| Started | 2026-12-08 13:32 (Pacific, PST) |\n');
  assert.equal(stamp(started), '2026-12-08 13:32');
});

test('a line counts the minutes since the start and takes the idle time out', () => {
  const log = '| Started | 2026-12-08 13:32 (PST) |\n';
  const now = new Date(2026, 11, 8, 15, 2);
  assert.equal(clockLine(log, 'wave 1 landed', { now }), '- 2026-12-08 15:02, wave 1 landed, 90 active minutes (90 since the start, no idle time taken out)');
  assert.equal(
    clockLine(log, 'round 1 sent', { now, idle: 12, usage: '41% (session file)' }),
    '- 2026-12-08 15:02, round 1 sent, 78 active minutes (90 since the start, 12 idle taken out), usage 41% (session file)',
  );
  assert.match(clockLine(template, 'the first reading', { now }), /active minutes not worked out: the Started row has no time$/);
});

test('a log that says UTC in its Started row is read and written in UTC, and says so', () => {
  const log = '| Started | 2026-12-15 23:30:41 UTC |\n';
  assert.equal(keepsUtc(log), true);
  assert.equal(keepsUtc('| Started | 2026-12-08 13:32 (Pacific, PST) |\n'), false);
  const now = new Date(Date.UTC(2026, 11, 16, 0, 40));
  assert.equal(clockLine(log, 'review sent', { now }), '- 2026-12-16 00:40 UTC, review sent, 70 active minutes (70 since the start, no idle time taken out)');
  assert.equal(stamp(now, true), '2026-12-16 00:40 UTC');
});

test('a start ahead of the clock, or more idle time than time, is reported and not counted as zero', () => {
  const now = new Date(2026, 11, 8, 10, 0);
  const ahead = clockLine('| Started | 2026-12-08 17:00 (local) |\n', 'x', { now });
  assert.match(ahead, /active minutes not worked out: the Started row is ahead of the clock \(check its time zone\)$/);
  const idle = clockLine('| Started | 2026-12-08 09:30 (local) |\n', 'x', { now, idle: 45 });
  assert.match(idle, /active minutes not worked out: 45 idle minutes are more than the 30 since the start$/);
});

test("the first reading replaces the template's example line; later ones follow it, before the waits", () => {
  const first = addClockLine(template, '- 2026-12-08 13:40, design started, 8 active minutes');
  assert.doesNotMatch(first, /^- HH:MM, /m, 'the example line is gone');
  const second = addClockLine(first, '- 2026-12-08 14:10, design committed, 38 active minutes');
  const lines = clockSection(second).split('\n');
  const a = lines.indexOf('- 2026-12-08 13:40, design started, 8 active minutes');
  const b = lines.indexOf('- 2026-12-08 14:10, design committed, 38 active minutes');
  const waits = lines.findIndex((l) => l.startsWith('**Waits on the operator.'));
  assert.ok(a !== -1 && b === a + 1, 'in the order they were read');
  assert.ok(waits > b, 'before the waits');
  assert.equal(lines[b + 1], '', 'a blank line still separates the list from the waits');
});

test('a Clock section with no list and no waits still takes a line, and a log without the section does not', () => {
  const bare = '# Run log\n\n## Clock\n\nReadings.\n\n## Reviews\n\n| Round |\n';
  const out = addClockLine(bare, '- 2026-12-08 13:40, x, 1 active minutes');
  assert.match(out, /\n## Clock\n\nReadings\.\n\n- 2026-12-08 13:40, x, 1 active minutes\n\n## Reviews\n/);
  assert.throws(() => addClockLine('# Run log\n\n## Reviews\n', '- x'), /no "## Clock" section/);
});

test('the command writes the line into docs/RUN_LOG.md with the time it read, and prints it', () => {
  const now = new Date();
  const start = new Date(now.getTime() - 95 * 60000);
  const log = template.replace('| Started | YYYY-MM-DD HH:MM (time zone) |', `| Started | ${stamp(start)} (local) |`);
  withLog(log, (root, read) => {
    const r = run(root, 'T00 done; gate green', '--idle', '5', '--usage', '23%');
    assert.equal(r.code, 0, r.out);
    const m = /^- (\d{4}-\d{2}-\d{2} \d{2}:\d{2}), T00 done; gate green, (\d+) active minutes \((\d+) since the start, 5 idle taken out\), usage 23%\n$/.exec(r.out);
    assert.ok(m, r.out);
    const written = new Date(m[1].replace(' ', 'T') + ':00');
    assert.ok(Math.abs(written.getTime() - now.getTime()) < 3 * 60000, 'the time is the clock now, not an argument');
    assert.ok(Number(m[3]) >= 94 && Number(m[3]) <= 97, `about 95 minutes since the start, got ${m[3]}`);
    assert.equal(Number(m[2]), Number(m[3]) - 5);
    assert.ok(clockSection(read()).includes(r.out.trim()), 'the same line is in the log');
    assert.doesNotMatch(read(), /\r/, 'LF stays LF');
  });
});

test('--now prints the time and writes nothing; bad usage and a missing log exit 2', () => {
  withLog(template, (root, read) => {
    const r = run(root, '--now');
    assert.equal(r.code, 0);
    assert.match(r.out, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}\n$/);
    assert.equal(read(), template);
    assert.equal(run(root).code, 2, 'nothing to say');
    assert.equal(run(root, 'x', '--idle', 'soon').code, 2, 'idle is a number of minutes');
    assert.equal(run(root, 'x', '--log', 'docs/NONE.md').code, 2, 'no such log');
    assert.equal(read(), template, 'nothing was written by a refused command');
  });
});

test('there is no way to pass the time in', () => {
  const text = readFileSync(script, 'utf8');
  assert.doesNotMatch(text, /--(at|time|when)\b/, 'a flag for the time would bring the typed time back');
});
