// Summarize recorded Codex responses without printing paths, ids or message text.
// Run in the skill folder. Rollouts are an internal format, so fail on unknown usage.
import { createReadStream, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { parseArgs } from 'node:util';

const usage = 'node build-cost.mjs (--current | <main rollout.jsonl>) [--sessions <dir>] [--from <ISO time>] [--until <ISO time>]';
function fail(message) {
  console.error('build-cost: ' + message);
  process.exit(1);
}
const options = { current: { type: 'boolean' }, sessions: { type: 'string' },
  from: { type: 'string' }, until: { type: 'string' } };
let args;
try { args = parseArgs({ options, allowPositionals: true }); } catch { fail(usage); }
const { current, sessions, from, until } = args.values;
if (args.positionals.length !== (current ? 0 : 1)) fail(usage);
const time = (s) => typeof s === 'string' && /(?:Z|[+-]\d{2}:\d{2})$/i.test(s) ? Date.parse(s) : NaN;
const start = from === undefined ? -Infinity : time(from);
const end = until === undefined ? Infinity : time(until);
if (!(start <= end)) fail('invalid time window. ' + usage);
const root = resolve(sessions ?? join(process.env.CODEX_HOME || join(homedir(), '.codex'), 'sessions'));
const thread = process.env.CODEX_THREAD_ID;
if (current && !thread) fail('no CODEX_THREAD_ID. Supply an exact main rollout.');
const number = (n) => n.toLocaleString('en-US');
const iso = (n) => new Date(n).toISOString();

async function* lines(file) {
  const stream = createReadStream(file, { encoding: 'utf8' });
  try {
    for await (const line of createInterface({ input: stream, crlfDelay: Infinity })) {
      if (line.trim()) yield line;
    }
  } finally { stream.destroy(); }
}

// Read only the first record to identify related threads. Never search message text.
async function header(file) {
  for await (const line of lines(file)) {
    const row = JSON.parse(line);
    return row.type === 'session_meta' ? row.payload : null;
  }
}
const seen = new Set();
const totals = new Map();
const rows = [];
const weekly = [];
let partial = false;
function add(groups, model, u, t) {
  const g = groups.get(model) ?? { calls: 0, input: 0, cached: 0, output: 0, reasoning: 0, first: t, last: t };
  g.calls++;
  g.input += u.input_tokens - u.cached_input_tokens;
  g.cached += u.cached_input_tokens;
  g.output += u.output_tokens;
  g.reasoning += u.reasoning_output_tokens;
  g.first = Math.min(g.first, t);
  g.last = Math.max(g.last, t);
  groups.set(model, g);
}

async function scan(file, meta, label) {
  const turns = new Map();
  const groups = new Map();
  let hasUsage = false;
  for await (const line of lines(file)) {
    let event;
    try { event = JSON.parse(line); } catch { partial = true; continue; }
    const { type, payload: p, timestamp } = event;
    if (type === 'turn_context') {
      turns.set(p.turn_id, p.model);
      continue;
    }
    const t = time(timestamp);
    if (type === 'event_msg' && p?.type === 'token_count' && t >= start && t <= end) {
      const rates = p.rate_limits;
      if (rates?.limit_id && rates.limit_id !== 'codex') continue;
      for (const w of [rates?.primary, rates?.secondary]) {
        if (w?.window_minutes === 10080 && Number.isFinite(w.used_percent)) {
          weekly.push({ t, used: w.used_percent, reset: w.resets_at });
        }
      }
    }
    if (type !== 'token_usage_record') continue;
    if (p?.thread_id && p.thread_id !== meta.id) continue; // inherited history
    if (p?.session_id && p.session_id !== (meta.session_id ?? meta.id)) continue;
    hasUsage = true;
    if (t < start || t > end) continue;
    const u = p?.usage;
    const counts = ['input_tokens', 'cached_input_tokens', 'output_tokens', 'reasoning_output_tokens'];
    if (!Number.isFinite(t) || !p?.response_id ||
        !counts.every(k => Number.isSafeInteger(u?.[k]) && u[k] >= 0) ||
        u.cached_input_tokens > u.input_tokens || u.reasoning_output_tokens > u.output_tokens) {
      partial = true;
      continue;
    }
    if (seen.has(p.response_id)) continue;
    seen.add(p.response_id);
    const id = turns.get(p.turn_id);
    const model = typeof id === 'string' && /^[\w.:-]+$/.test(id) ? id : 'unknown';
    add(groups, model, u, t);
    add(totals, model, u, t);
  }
  if (!hasUsage && !(time(meta.timestamp) > end)) partial = true;
  for (const [model, g] of groups) rows.push([label, model, g]);
  return groups.size;
}

async function run() {
  const files = readdirSync(root, { recursive: true, withFileTypes: true })
    .filter(e => e.isFile() && /^rollout-.*\.jsonl$/.test(e.name))
    .map(e => join(e.parentPath, e.name)).sort();
  const candidates = current ? files.filter(f => f.endsWith('-' + thread + '.jsonl')) : args.positionals.map(f => resolve(f));
  if (candidates.length !== 1) fail('cannot identify a unique current rollout.');
  const main = candidates[0];
  const meta = await header(main);
  if (!meta?.id || meta.parent_thread_id || ['subagent', 'guardian_review'].includes(meta.thread_source) ||
      (current && meta.id !== thread)) fail('expected the main Codex thread.');
  if (!await scan(main, meta, 'Main')) fail('no usable token_usage_record entries for the main thread in this window.');
  let agent = 0;
  for (const file of files) {
    if (file === main) continue;
    let child;
    try { child = await header(file); } catch { partial = true; continue; }
    if (!child?.id || child.id === meta.id || child.session_id !== (meta.session_id ?? meta.id)) continue;
    const label = child.thread_source === 'guardian_review' ? 'Approval reviewer' : 'Worker ' + (++agent);
    await scan(file, child, label);
  }
  console.log('| Agent | Model | API responses | Uncached input | Cached input | Output | Of which reasoning | First to last response |');
  console.log('|---|---|---:|---:|---:|---:|---:|---:|');
  for (const [model, g] of totals) rows.push(['**All agents**', model, g]);
  for (const [label, model, g] of rows) {
    const cells = [g.calls, g.input, g.cached, g.output, g.reasoning].map(number);
    const span = label === '**All agents**' ? '' : Math.round((g.last - g.first) / 60000) + ' min';
    console.log('| ' + [label, model, ...cells, span].join(' | ') + ' |');
  }
  console.log('\nRecorded responses: ' + number(seen.size) + '. Output tokens: ' +
    number([...totals.values()].reduce((n, g) => n + g.output, 0)) + '. Metered cost: not metered.');
  weekly.sort((a, b) => a.t - b.t);
  if (!weekly.length) console.log('Weekly account meter: not readable.');
  for (const w of new Set([weekly[0], weekly.at(-1)])) {
    if (w) console.log('Weekly account meter: ' + w.used + '% at ' + iso(w.t) +
      ', resets ' + (Number.isFinite(w.reset) ? iso(w.reset * 1000) : 'unknown') + '.');
  }
  if (partial) {
    console.error('Partial coverage: missing or unreadable records. Report these counts as incomplete.');
    process.exitCode = 2;
  }
}
run().catch(() => fail('could not read Codex session records. Check the rollout, directory and format.'));
