// PURPOSE: Sum what a Claude Code session spent on a build: API responses and tokens for each
//          agent and each model, from the session's transcript and its subagents' transcripts,
//          and the session meter's cost and times from a usage-log snapshot. Each API response
//          is counted once (a transcript repeats a response's usage on every content block).
//          Only counts, model ids, timestamps and each subagent's short description are read;
//          no transcript text is printed.
// USAGE:   node build-cost.mjs <session transcript .jsonl> [<usage log .json or .jsonl>]
//               [--from <ISO time>] [--until <ISO time>]
//          Run it where it is, in the skill's folder: it is not copied into a build.
//          The subagents' transcripts are looked for in "<transcript without .jsonl>/subagents".
//          --from leaves out anything earlier (conversation before the run began);
//          --until leaves out anything later (conversation after the closeout).
// OUTPUT:  a Markdown table with a row for each agent and model, in the order the agents
//          started; a total for each model and for the run; the span of the transcript; and,
//          with a usage log, the meter's figures. Exit 1 on bad usage or a missing transcript.
// VERSION HISTORY:
//   1.0  2026-12-12  From tools/build-cost.mjs 1.1 of the End of week challenge repository.
//                    Added --from, the order by start time and the row for the whole run.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const args = process.argv.slice(2);
const take = (flag) => {
  const at = args.indexOf(flag);
  return at >= 0 ? args.splice(at, 2)[1] ?? '' : null;
};
const from = take('--from');
const until = take('--until');
const [transcript, snapshot] = args;
const usage = 'usage: node build-cost.mjs <transcript.jsonl> [<usage log .json or .jsonl>] [--from <ISO time>] [--until <ISO time>]';
if (!transcript || args.length > 2 || from === '' || until === '' || args.some((a) => a.startsWith('--'))) {
  console.error(usage);
  process.exit(1);
}
if (!existsSync(transcript)) {
  console.error('build-cost: no such transcript');
  process.exit(1);
}

const inWindow = (t) => (!from || t >= from) && (!until || t <= until);

function scan(path) {
  const seen = new Map();
  let first = null;
  let last = null;
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    if (!line) continue;
    let e;
    try { e = JSON.parse(line); } catch { continue; }
    if (e.timestamp && !inWindow(e.timestamp)) continue;
    if (e.timestamp) { first ??= e.timestamp; last = e.timestamp; }
    const u = e.message?.usage;
    if (e.type !== 'assistant' || !u) continue;
    const key = e.message.id ?? e.uuid;
    const rec = { model: e.message.model ?? '?', input: u.input_tokens ?? 0, output: u.output_tokens ?? 0, write: u.cache_creation_input_tokens ?? 0, read: u.cache_read_input_tokens ?? 0 };
    // Later lines for the same response carry its final output count.
    const prev = seen.get(key);
    if (!prev || rec.output >= prev.output) seen.set(key, rec);
  }
  const byModel = new Map();
  for (const r of seen.values()) {
    const t = byModel.get(r.model) ?? { responses: 0, input: 0, output: 0, write: 0, read: 0 };
    t.responses++;
    t.input += r.input;
    t.output += r.output;
    t.write += r.write;
    t.read += r.read;
    byModel.set(r.model, t);
  }
  return { byModel, first, last };
}

const n = (v) => v.toLocaleString('en-US');
const minutes = (a, b) => (a && b ? `${((new Date(b) - new Date(a)) / 60000).toFixed(0)} min` : '');
const cell = (s) => String(s).replace(/\|/g, '/').replace(/\s+/g, ' ').trim();
const zero = () => ({ responses: 0, input: 0, output: 0, write: 0, read: 0 });
const totals = new Map();
const all = zero();
const rows = [];
const add = (name, s) => {
  for (const [model, t] of s.byModel) {
    rows.push(`| ${name} | \`${model}\` | ${n(t.responses)} | ${n(t.input)} | ${n(t.output)} | ${n(t.write)} | ${n(t.read)} | ${minutes(s.first, s.last)} |`);
    const g = totals.get(model) ?? zero();
    for (const k of Object.keys(g)) { g[k] += t[k]; all[k] += t[k]; }
    totals.set(model, g);
  }
};

const main = scan(transcript);
add('Main session', main);
const subDir = join(transcript.replace(/\.jsonl$/, ''), 'subagents');
if (existsSync(subDir)) {
  const subs = [];
  for (const f of readdirSync(subDir).filter((x) => x.endsWith('.jsonl'))) {
    let name = f.replace(/\.jsonl$/, '');
    try { name = JSON.parse(readFileSync(join(subDir, f.replace(/\.jsonl$/, '.meta.json')), 'utf8')).description ?? name; } catch { /* no meta file */ }
    const s = scan(join(subDir, f));
    if (s.byModel.size) subs.push({ name: cell(name), s });
  }
  subs.sort((a, b) => (a.s.first ?? '').localeCompare(b.s.first ?? '') || a.name.localeCompare(b.name));
  for (const { name, s } of subs) add(`Subagent: ${name}`, s);
}

console.log('| Agent | Model | API responses | Input (uncached) | Output | Cache writes | Cache reads | First to last response |');
console.log('|---|---|---:|---:|---:|---:|---:|---:|');
for (const r of rows) console.log(r);
for (const [model, t] of totals) console.log(`| **All agents** | \`${model}\` | ${n(t.responses)} | ${n(t.input)} | ${n(t.output)} | ${n(t.write)} | ${n(t.read)} | |`);
console.log(`| **The run** | all models | ${n(all.responses)} | ${n(all.input)} | ${n(all.output)} | ${n(all.write)} | ${n(all.read)} | |`);
console.log(`\ntranscript spans ${main.first ?? 'nothing'} to ${main.last ?? 'nothing'}`);

if (snapshot) {
  if (!existsSync(snapshot)) {
    console.log('meter: no usage log at the path given; write "not metered"');
  } else {
    // A single snapshot, or a log of them (one JSON object per line): take the last one in the window.
    const parse = (l) => { try { return JSON.parse(l); } catch { return null; } };
    const list = snapshot.endsWith('.jsonl')
      ? readFileSync(snapshot, 'utf8').split('\n').filter(Boolean).map(parse).filter((x) => x && (!until || !x.ts_utc || x.ts_utc <= until))
      : [parse(readFileSync(snapshot, 'utf8'))].filter(Boolean);
    const s = list[list.length - 1];
    if (!s) {
      console.log('meter: the usage log holds no snapshot in the window; write "not metered"');
    } else {
      const c = s.cost ?? {};
      const min = (ms) => (typeof ms === 'number' ? `${(ms / 60000).toFixed(0)} min` : 'unknown');
      const cost = typeof c.total_cost_usd === 'number' ? `$${c.total_cost_usd.toFixed(2)}` : 'unknown';
      const weekly = s.rate_limits?.seven_day?.used_percentage;
      console.log(`meter at ${s.ts_utc ?? 'an unknown time'}: cost ${cost}, wall ${min(c.total_duration_ms)}, API ${min(c.total_api_duration_ms)}, weekly ${weekly ?? 'unknown'}${weekly === undefined ? '' : '%'}`);
      if (until && s.ts_utc && s.ts_utc > until) console.log('meter: this snapshot is later than --until, so its figures cover more than the table');
    }
  }
}
