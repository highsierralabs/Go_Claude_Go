// run-clock 1.0: writes a line of the run log's Clock section with the time it reads itself.
//
// USAGE:  node scripts/run-clock.mjs "<what was reached>" [--idle <minutes>] [--usage <text>]
//                                    [--log <file>]
//         node scripts/run-clock.mjs --now
//           "<what was reached>"  one line: the unit boundary this reading belongs to
//           --idle <minutes>      the whole of the time, so far, that the run stood idle
//                                 waiting on the operator; it is taken out of the active time
//           --usage <text>        the usage figure as read, with its source; left out if absent
//           --log <file>          the run log; default docs/RUN_LOG.md
//           --now                 print the time and write nothing, for a time that goes
//                                 into another table of the log
// The line is "- YYYY-MM-DD HH:MM, <what>, NN active minutes (...)[, usage ...]". Minutes
// are counted from the first "YYYY-MM-DD HH:MM" in the log's "Started" row. Times are local,
// as that row is read; when the row says UTC, it is read as UTC and every time this script
// writes or prints is UTC and says so. A start that lies ahead of the clock is reported, not
// counted as zero: it means the row is in another time zone than it says.
// It goes after the last line of the Clock section's list, before "Waits on the operator".
// OUTPUT: the line it wrote, or with --now the time. Exit 0 when written, 2 on bad usage or
//         a log it cannot place the line in. Nobody types a time into the Clock section:
//         a time written from memory or ahead of its event is the commonest fault of a run log.
// Needs only Node. It writes the run log and nothing else.

import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const pad = (n) => String(n).padStart(2, '0');

/** "YYYY-MM-DD HH:MM" in local time, or "YYYY-MM-DD HH:MM UTC". */
export function stamp(date = new Date(), utc = false) {
  if (utc) return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())} UTC`;
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

const startedRow = (log) => /^\|\s*Started\s*\|([^\n]*)$/m.exec(log)?.[1] ?? '';

/** Whether the log keeps its times in UTC: its "Started" row says so. */
export function keepsUtc(log) {
  return /\bUTC\b/.test(startedRow(log));
}

/** The start of the run, from the "Started" row of the kickoff table. Null when it has no time yet. */
export function startedAt(log) {
  const m = /(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(startedRow(log));
  if (!m) return null;
  const [y, mo, d, h, mi] = m.slice(1).map(Number);
  return keepsUtc(log) ? new Date(Date.UTC(y, mo - 1, d, h, mi)) : new Date(y, mo - 1, d, h, mi);
}

/** The Clock line for this moment. */
export function clockLine(log, what, { idle = null, usage = null, now = new Date() } = {}) {
  const start = startedAt(log);
  let minutes = 'active minutes not worked out: the Started row has no time';
  if (start) {
    const since = Math.round((now.getTime() - start.getTime()) / 60000);
    if (since < 0) minutes = 'active minutes not worked out: the Started row is ahead of the clock (check its time zone)';
    else if (idle === null) minutes = `${since} active minutes (${since} since the start, no idle time taken out)`;
    else if (idle > since) minutes = `active minutes not worked out: ${idle} idle minutes are more than the ${since} since the start`;
    else minutes = `${since - idle} active minutes (${since} since the start, ${idle} idle taken out)`;
  }
  return `- ${stamp(now, keepsUtc(log))}, ${what}, ${minutes}${usage ? `, usage ${usage}` : ''}`;
}

/** The log with the line added to its Clock section. Throws when there is no such section. */
export function addClockLine(log, line) {
  const eol = log.includes('\r\n') ? '\r\n' : '\n';
  const lines = log.split(/\r?\n/);
  const head = lines.findIndex((l) => /^## Clock\s*$/.test(l));
  if (head === -1) throw new Error('the run log has no "## Clock" section');
  let end = lines.findIndex((l, i) => i > head && /^## /.test(l));
  if (end === -1) end = lines.length;
  const waits = lines.findIndex((l, i) => i > head && i < end && l.startsWith('**Waits on the operator.'));
  const stop = waits === -1 ? end : waits;
  // The template's own example line is not a reading: it goes when the first reading comes.
  for (let i = head + 1; i < stop; i++) {
    if (/^- HH:MM, /.test(lines[i])) {
      lines.splice(i, 1, line);
      return lines.join(eol);
    }
  }
  let at = stop;
  for (let i = stop - 1; i > head; i--) {
    if (lines[i].startsWith('- ')) {
      at = i + 1;
      break;
    }
  }
  if (at === stop) {
    // No list yet: put the line before the trailing blank lines of the section's text.
    while (at > head + 1 && lines[at - 1].trim() === '') at--;
    lines.splice(at, 0, '', line);
  } else lines.splice(at, 0, line);
  return lines.join(eol);
}

function main(argv) {
  let what = null;
  let idle = null;
  let usage = null;
  let file = 'docs/RUN_LOG.md';
  let onlyNow = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--now') onlyNow = true;
    else if (arg === '--idle' && /^\d+$/.test(argv[i + 1] ?? '')) idle = Number(argv[++i]);
    else if (arg === '--usage' && argv[i + 1]) usage = argv[++i];
    else if (arg === '--log' && argv[i + 1]) file = argv[++i];
    else if (!arg.startsWith('--') && what === null) what = arg;
    else {
      console.error('usage: node scripts/run-clock.mjs "<what was reached>" [--idle <minutes>] [--usage <text>] [--log <file>] | --now');
      return 2;
    }
  }
  if (onlyNow) {
    console.log(stamp(new Date(), existsSync(file) && keepsUtc(readFileSync(file, 'utf8'))));
    return 0;
  }
  if (what === null || what.trim() === '' || /[\r\n]/.test(what)) {
    console.error('say in one line what was reached');
    return 2;
  }
  if (!existsSync(file)) {
    console.error(`no run log at ${file}`);
    return 2;
  }
  const log = readFileSync(file, 'utf8');
  const line = clockLine(log, what.trim(), { idle, usage });
  try {
    writeFileSync(file, addClockLine(log, line));
  } catch (error) {
    console.error(error.message);
    return 2;
  }
  console.log(line);
  return 0;
}

function isMain() {
  if (!process.argv[1]) return false;
  const real = (p) => {
    try {
      return realpathSync(p).toLowerCase();
    } catch {
      return resolve(p).toLowerCase();
    }
  };
  return real(process.argv[1]) === real(fileURLToPath(import.meta.url));
}

if (isMain()) process.exit(main(process.argv.slice(2)));
