// gcg-evidence 0.1.0: receipts for the checks a build ran, and an assessment of whether that
// evidence still applies. Observe mode only: it blocks nothing and authorizes nothing.
//
// USAGE:  node scripts/gcg-evidence.mjs run <check-id>
//         node scripts/gcg-evidence.mjs record <obligation-id> --artifact <path> [--env k=v]...
//         node scripts/gcg-evidence.mjs record --report <run-id> --outcome pass|fail|inconclusive
//                                              --by <who> --source <reference> [--env k=v]...
//         node scripts/gcg-evidence.mjs assess --boundary release [--mode observe]
//         node scripts/gcg-evidence.mjs status
//         every command: [--root <dir>] (default: the current folder) and [--json]
// READS:  .gcg/contract.json, .gcg/open-items.json, .gcg/runs/, the plans, the design file.
// WRITES: .gcg/runs/<run-id>/ (run, record) and .gcg/assessments/<id>.json (assess). Nothing else.
// OUTPUT: a short text, or with --json exactly one JSON document.
//         Exit 0: run passed, record written, assess or status done (whatever the decision).
//         Exit 1: a run whose outcome is fail or inconclusive.
//         Exit 2: nothing could be run or read: wrong root, malformed contract, unknown id, an
//                 executable that cannot be started, a fault in this script.
// Needs only Node, and scripts/plans-check.mjs beside it. The rules are in the skill's
// reference document on the evidence harness; this file follows it section by section.

import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, realpathSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { homedir, hostname, userInfo } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expandBraces, globToRegExp, readPlans } from './plans-check.mjs';

export const VERSION = 'gcg-evidence 0.1.0';

// Each of these two lines exists so that a test can switch one safeguard off in a copy of this
// file and show that its fixture then fails. They are constants, not settings.
const CHECK_FRESHNESS = true; // mutation-point: freshness
const KEEP_QUALIFICATIONS = true; // mutation-point: qualifications

const ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const ADAPTERS = ['process', 'result', 'artifact'];
const SUBJECTS = ['source', 'harness', 'artifact'];
const OUTCOMES = ['pass', 'fail', 'inconclusive'];
const NEVER_READ = ['.git', 'node_modules'];

/** A fault in what the runner was given: exit 2, never an outcome. */
export class ConfigError extends Error {}

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const sha256 = (data) => createHash('sha256').update(data).digest('hex');
const iso = (date) => date.toISOString();

/** JSON with every object's keys sorted, so equal values give equal digests. */
function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (isObj(value)) return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
  return JSON.stringify(value);
}

function hashFile(file) {
  try {
    if (!statSync(file).isFile()) return null;
    const bytes = readFileSync(file);
    return { sha256: sha256(bytes), bytes: bytes.length };
  } catch {
    return null;
  }
}

function writeJsonAtomic(file, value) {
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n');
  renameSync(tmp, file);
}

function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

function newId(date, name) {
  const stamp = iso(date).replace(/[-:.]/g, '');
  return `${stamp}-${name}-${randomBytes(3).toString('hex')}`;
}

// ---------------------------------------------------------------- the contract

/** A path as the contract may write one: relative, forward slashes, no ".." segment. */
function relPath(value, where) {
  if (typeof value !== 'string' || value === '') throw new ConfigError(`${where}: a path is a string that is not empty`);
  if (value.includes('\\') || value.includes(':') || value.startsWith('/')) {
    throw new ConfigError(`${where}: "${value}" must be relative to the build root, with forward slashes`);
  }
  if (value.split('/').includes('..')) throw new ConfigError(`${where}: "${value}" must not contain a ".." segment`);
  return value;
}

function onlyKeys(obj, allowed, where) {
  if (!isObj(obj)) throw new ConfigError(`${where}: must be an object`);
  for (const key of Object.keys(obj)) {
    if (!allowed.includes(key)) throw new ConfigError(`${where}: unknown key "${key}"`);
  }
}

function strings(value, where, { nonEmpty = false } = {}) {
  if (!Array.isArray(value) || value.some((v) => typeof v !== 'string' || v === '')) throw new ConfigError(`${where}: must be a list of strings`);
  if (nonEmpty && value.length === 0) throw new ConfigError(`${where}: must not be empty`);
  return value;
}

function stringMap(value, where) {
  if (!isObj(value) || Object.values(value).some((v) => typeof v !== 'string')) throw new ConfigError(`${where}: must be an object of strings`);
  return value;
}

function ids(obj, where) {
  if (!isObj(obj)) throw new ConfigError(`${where}: must be an object`);
  for (const id of Object.keys(obj)) {
    if (!ID.test(id)) throw new ConfigError(`${where}: "${id}" is not a valid id`);
  }
  return Object.keys(obj);
}

export function validateContract(c) {
  onlyKeys(c, ['schema', 'requirements', 'inputs', 'checks', 'obligations', 'boundaries'], 'contract');
  if (c.schema !== 'gcg-contract/1') throw new ConfigError(`contract: schema must be "gcg-contract/1"`);
  if (c.requirements !== undefined) {
    onlyKeys(c.requirements, ['source'], 'contract.requirements');
    if (c.requirements.source !== undefined) relPath(c.requirements.source, 'contract.requirements.source');
  }
  const inputs = c.inputs ?? {};
  for (const name of ids(inputs, 'contract.inputs')) {
    const where = `contract.inputs.${name}`;
    onlyKeys(inputs[name], ['include', 'exclude'], where);
    for (const g of strings(inputs[name].include, `${where}.include`, { nonEmpty: true })) relPath(g, `${where}.include`);
    for (const g of strings(inputs[name].exclude ?? [], `${where}.exclude`)) relPath(g, `${where}.exclude`);
  }
  if (c.checks === undefined) throw new ConfigError('contract: "checks" is missing');
  for (const id of ids(c.checks, 'contract.checks')) validateCheck(c.checks[id], `contract.checks.${id}`, inputs);
  if (c.obligations === undefined) throw new ConfigError('contract: "obligations" is missing');
  for (const id of ids(c.obligations, 'contract.obligations')) validateObligation(c.obligations[id], `contract.obligations.${id}`, c.checks);
  if (c.boundaries !== undefined) {
    onlyKeys(c.boundaries, ['release'], 'contract.boundaries');
    if (c.boundaries.release !== undefined) {
      onlyKeys(c.boundaries.release, ['requires'], 'contract.boundaries.release');
      for (const id of strings(c.boundaries.release.requires ?? [], 'contract.boundaries.release.requires')) {
        if (!Object.hasOwn(c.obligations, id)) throw new ConfigError(`contract.boundaries.release.requires: no obligation "${id}"`);
      }
    }
  }
  return c;
}

function validateCheck(check, where, inputs) {
  onlyKeys(check, ['adapter', 'run', 'cwd', 'timeout_s', 'inputs', 'subject', 'artifact', 'builds_artifact', 'requested', 'policy'], where);
  if (!ADAPTERS.includes(check.adapter)) throw new ConfigError(`${where}.adapter: must be one of ${ADAPTERS.join(', ')}`);
  if (!SUBJECTS.includes(check.subject)) throw new ConfigError(`${where}.subject: must be one of ${SUBJECTS.join(', ')}`);
  if (check.subject === 'artifact') relPath(check.artifact, `${where}.artifact`);
  else if (check.artifact !== undefined) throw new ConfigError(`${where}.artifact: only a check whose subject is "artifact" names one`);
  if (check.builds_artifact !== undefined && typeof check.builds_artifact !== 'boolean') throw new ConfigError(`${where}.builds_artifact: must be true or false`);
  if (check.requested !== undefined) stringMap(check.requested, `${where}.requested`);
  const sets = strings(check.inputs ?? [], `${where}.inputs`);
  for (const name of sets) {
    if (!Object.hasOwn(inputs, name)) throw new ConfigError(`${where}.inputs: no input set "${name}"`);
  }
  const policy = check.policy ?? {};
  if (check.adapter === 'artifact') {
    if (check.subject !== 'artifact') throw new ConfigError(`${where}: an "artifact" check has the subject "artifact"`);
    for (const key of ['run', 'cwd', 'timeout_s']) {
      if (check[key] !== undefined) throw new ConfigError(`${where}.${key}: an "artifact" check runs no command`);
    }
    onlyKeys(policy, ['max_bytes', 'same_as'], `${where}.policy`);
    if (policy.max_bytes !== undefined && !(typeof policy.max_bytes === 'number' && policy.max_bytes >= 0)) throw new ConfigError(`${where}.policy.max_bytes: must be a number, 0 or more`);
    if (policy.same_as !== undefined) relPath(policy.same_as, `${where}.policy.same_as`);
    return;
  }
  strings(check.run, `${where}.run`, { nonEmpty: true });
  if (check.cwd !== undefined) relPath(check.cwd, `${where}.cwd`);
  if (!(typeof check.timeout_s === 'number' && check.timeout_s > 0)) throw new ConfigError(`${where}.timeout_s: must be a number above 0`);
  if (sets.length === 0) throw new ConfigError(`${where}.inputs: a check that runs a command names at least one input set`);
  if (check.adapter === 'process') onlyKeys(policy, [], `${where}.policy`);
  else {
    onlyKeys(policy, ['required_cases', 'permitted_qualifications'], `${where}.policy`);
    strings(policy.required_cases, `${where}.policy.required_cases`, { nonEmpty: true });
    strings(policy.permitted_qualifications ?? [], `${where}.policy.permitted_qualifications`);
  }
}

function validateObligation(ob, where, checks) {
  onlyKeys(ob, ['requirement', 'owner', 'evidence', 'check', 'subject', 'artifact', 'environment'], where);
  if (!(ob.requirement === null || (typeof ob.requirement === 'string' && ID.test(ob.requirement)))) throw new ConfigError(`${where}.requirement: a requirement id, or null`);
  if (!['operator', 'orchestrator'].includes(ob.owner)) throw new ConfigError(`${where}.owner: must be "operator" or "orchestrator"`);
  if (!SUBJECTS.includes(ob.subject)) throw new ConfigError(`${where}.subject: must be one of ${SUBJECTS.join(', ')}`);
  if (ob.evidence === 'check') {
    if (typeof ob.check !== 'string' || !Object.hasOwn(checks, ob.check)) throw new ConfigError(`${where}.check: no check "${ob.check}"`);
  } else if (ob.evidence === 'observation') {
    if (ob.check !== undefined) throw new ConfigError(`${where}.check: an observation names no check`);
  } else throw new ConfigError(`${where}.evidence: must be "check" or "observation"`);
  if (ob.artifact !== undefined) relPath(ob.artifact, `${where}.artifact`);
  if (ob.environment !== undefined) stringMap(ob.environment, `${where}.environment`);
}

function loadContract(root) {
  const file = join(root, '.gcg', 'contract.json');
  if (!existsSync(file)) throw new ConfigError('no .gcg/contract.json under the root: is --root the build folder?');
  const bytes = readFileSync(file);
  let contract;
  try {
    contract = JSON.parse(bytes.toString('utf8'));
  } catch (error) {
    throw new ConfigError(`.gcg/contract.json is not JSON: ${error.message}`);
  }
  return { contract: validateContract(contract), digest: sha256(bytes) };
}

function loadOpenItems(root, contract) {
  const file = join(root, '.gcg', 'open-items.json');
  if (!existsSync(file)) return [];
  let doc;
  try {
    doc = readJson(file);
  } catch (error) {
    throw new ConfigError(`.gcg/open-items.json is not JSON: ${error.message}`);
  }
  onlyKeys(doc, ['schema', 'items'], 'open-items');
  if (doc.schema !== 'gcg-open-items/1') throw new ConfigError('open-items: schema must be "gcg-open-items/1"');
  if (!Array.isArray(doc.items)) throw new ConfigError('open-items.items: must be a list');
  const seen = new Set();
  for (const item of doc.items) {
    const where = `open-items "${isObj(item) ? item.id : '?'}"`;
    onlyKeys(item, ['id', 'obligation', 'question', 'evidence', 'resolves_by', 'owner', 'blocks', 'state', 'resolution', 'destination', 'ref'], where);
    if (typeof item.id !== 'string' || !ID.test(item.id) || seen.has(item.id)) throw new ConfigError(`${where}: the id is missing, malformed or used twice`);
    seen.add(item.id);
    if (!(item.obligation === null || Object.hasOwn(contract.obligations, item.obligation))) throw new ConfigError(`${where}.obligation: an obligation id of the contract, or null`);
    for (const key of ['question', 'evidence', 'resolves_by']) {
      if (typeof item[key] !== 'string' || item[key] === '') throw new ConfigError(`${where}.${key}: is missing`);
    }
    if (!['operator', 'orchestrator'].includes(item.owner)) throw new ConfigError(`${where}.owner: must be "operator" or "orchestrator"`);
    strings(item.blocks, `${where}.blocks`);
    if (!['open', 'resolved', 'deferred'].includes(item.state)) throw new ConfigError(`${where}.state: must be open, resolved or deferred`);
    if (item.state === 'resolved' && !item.resolution) throw new ConfigError(`${where}: a resolved item says how, under "resolution"`);
    if (item.state === 'deferred' && !item.destination) throw new ConfigError(`${where}: a deferred item says where to, under "destination"`);
  }
  return doc.items;
}

// ---------------------------------------------------------------- fingerprints

const normalGlob = (g) => (g.endsWith('/') ? `${g}**` : g);
const hasWildcard = (s) => /[*?]/.test(s);

/** Whether a folder (as lower-case segments) could hold a file that the glob matches. */
function mayHold(glob, folder) {
  const segs = glob.toLowerCase().split('/');
  let fixed = 0;
  while (fixed < segs.length - 1 && !hasWildcard(segs[fixed])) fixed++;
  for (let i = 0; i < Math.min(fixed, folder.length); i++) {
    if (segs[i] !== folder[i]) return false;
  }
  if (folder.length <= fixed) return true;
  return glob.includes('**') || folder.length <= segs.length - 1;
}

/** Every file under root that the input set names, from the disk, sorted. */
export function inputFiles(root, set) {
  const include = set.include.flatMap(expandBraces).map(normalGlob);
  const exclude = (set.exclude ?? []).flatMap(expandBraces).map(normalGlob).map(globToRegExp);
  const wild = include.filter(hasWildcard);
  const wildRe = wild.map(globToRegExp);
  const found = new Set();
  const keep = (path) => {
    if (!exclude.some((re) => re.test(path))) found.add(path);
  };
  for (const plain of include.filter((g) => !hasWildcard(g))) {
    if (hashFile(join(root, plain))) keep(plain);
  }
  const walk = (rel, segs) => {
    let entries;
    try {
      entries = readdirSync(rel ? join(root, rel) : root, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const path = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (NEVER_READ.includes(entry.name) || path === '.gcg/runs' || path === '.gcg/assessments') continue;
        const next = [...segs, entry.name.toLowerCase()];
        if (wild.some((g) => mayHold(g, next))) walk(path, next);
      } else if (entry.isFile() && wildRe.some((re) => re.test(path))) keep(path);
    }
  };
  if (wild.length) walk('', []);
  return [...found].sort();
}

/** The manifest (one "path<TAB>sha256" line per file) and its digest. */
export function fingerprint(root, set) {
  const lines = inputFiles(root, set).map((path) => `${path}\t${hashFile(join(root, path))?.sha256 ?? 'unreadable'}`);
  return { digest: sha256(lines.join('\n') + '\n'), files: lines.length, manifest: lines };
}

function fingerprintSets(root, contract, names, { allowEmpty }) {
  const out = {};
  for (const name of names) {
    out[name] = fingerprint(root, contract.inputs[name]);
    if (!allowEmpty && out[name].files === 0) throw new ConfigError(`input set "${name}" matches no file: it would fingerprint nothing`);
  }
  return out;
}

const brief = (fp) => Object.fromEntries(Object.entries(fp).map(([name, f]) => [name, { digest: f.digest, files: f.files }]));

/** Up to three paths that differ between two manifests, for a reason a person can act on. */
function manifestDiff(before, after) {
  const a = new Map(before.map((l) => l.split('\t')));
  const b = new Map(after.map((l) => l.split('\t')));
  const changed = [];
  for (const [path, hash] of b) {
    if (!a.has(path)) changed.push(`${path} (added)`);
    else if (a.get(path) !== hash) changed.push(`${path} (changed)`);
  }
  for (const path of a.keys()) {
    if (!b.has(path)) changed.push(`${path} (deleted)`);
  }
  if (changed.length === 0) return '';
  return `: ${changed.slice(0, 3).join(', ')}${changed.length > 3 ? ` and ${changed.length - 3} more` : ''}`;
}

// ---------------------------------------------------------------- scrubbing

/** Replaces the build root, the home folder, the machine's name and the account's name. */
function makeScrubber(root) {
  const pairs = [];
  const add = (text, token, min) => {
    if (typeof text === 'string' && text.length >= min) pairs.push([text, token]);
  };
  const slashes = (p) => [...new Set([p, p.replaceAll('\\', '/'), p.replaceAll('/', '\\')])];
  for (const p of slashes(resolve(root))) add(p, '<root>', 2);
  for (const p of slashes(homedir())) add(p, '<home>', 2);
  add(hostname(), '<host>', 3);
  try {
    add(userInfo().username, '<user>', 3);
  } catch {
    // no account name to be had: nothing to replace
  }
  pairs.sort((x, y) => y[0].length - x[0].length);
  // Then anything that has the form of an absolute path, wherever it points: a drive letter and a
  // slash, or a rooted path of two segments or more. By form only, so it can take a harmless
  // string too; the unscrubbed text stays in the run folder's logs.
  const drivePath = new RegExp('\\b[A-Za-z]:' + '[\\\\/]' + '[^\\s"\'<>|]*', 'g');
  const rootedPath = /(?<![\w:/.<>@-])\/[\w.@+-]+\/[\w.@+-]+(?:\/[\w.@+-]*)*/g;
  let count = 0;
  const swap = (s, re, token) =>
    s.replace(re, (found) => {
      count++;
      // Punctuation that ends a sentence, not a path, stays where it was.
      return token + (token === '<path>' ? /[,.;:)\]]*$/.exec(found)[0] : '');
    });
  const text = (s) => {
    for (const [find, token] of pairs) s = swap(s, new RegExp(find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), token);
    return swap(swap(s, drivePath, '<path>'), rootedPath, '<path>');
  };
  const deep = (v) => {
    if (typeof v === 'string') return text(v);
    if (Array.isArray(v)) return v.map(deep);
    if (isObj(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, deep(x)]));
    return v;
  };
  return { deep, count: () => count };
}

function finalize(root, dir, receipt) {
  const scrub = makeScrubber(root);
  const clean = scrub.deep(receipt);
  clean.scrubbed = scrub.count();
  writeJsonAtomic(join(dir, 'receipt.json'), clean);
  return clean;
}

// ---------------------------------------------------------------- running a check

function gitContext(root) {
  const head = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8', windowsHide: true });
  if (head.status !== 0) return null;
  const status = spawnSync('git', ['status', '--porcelain'], { cwd: root, encoding: 'utf8', windowsHide: true });
  return { commit: head.stdout.trim(), dirty: status.status === 0 ? status.stdout.trim() !== '' : null };
}

const runnerEnvironment = () => ({ platform: process.platform, arch: process.arch, node: process.version });

/** Ends the process and everything it started. */
function killTree(child) {
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true });
    return;
  }
  try {
    process.kill(-child.pid, 'SIGKILL');
  } catch {
    child.kill('SIGKILL');
  }
}

/** Starts the command without a shell and waits for it, or for the timeout. */
function execute(root, check, dir, id) {
  return new Promise((done) => {
    const [exe, ...args] = check.run;
    const out = openSync(join(dir, 'stdout.log'), 'w');
    const err = openSync(join(dir, 'stderr.log'), 'w');
    const state = { exit: null, signal: null, timed_out: false, spawn_error: null, interrupted: false };
    let child;
    let timer;
    let settled = false;
    const interrupt = () => {
      state.interrupted = true;
      if (child?.pid) killTree(child);
    };
    const settle = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      process.off('SIGINT', interrupt);
      process.off('SIGTERM', interrupt);
      closeSync(out);
      closeSync(err);
      done(state);
    };
    try {
      child = spawn(exe === 'node' ? process.execPath : exe, args, {
        cwd: join(root, check.cwd ?? '.'),
        env: { ...process.env, GCG_RESULT: join(dir, 'result.json'), GCG_RUN_ID: id },
        stdio: ['ignore', out, err],
        detached: process.platform !== 'win32',
        windowsHide: true,
        shell: false,
      });
    } catch (error) {
      state.spawn_error = error.code ?? error.message;
      settle();
      return;
    }
    process.on('SIGINT', interrupt);
    process.on('SIGTERM', interrupt);
    child.on('error', (error) => {
      state.spawn_error = error.code ?? error.message;
      settle();
    });
    child.on('exit', (code, signal) => {
      state.exit = code;
      state.signal = signal;
      settle();
    });
    timer = setTimeout(() => {
      state.timed_out = true;
      killTree(child);
      setTimeout(settle, 5000).unref();
    }, check.timeout_s * 1000);
  });
}

/** What a result file holds, or why it cannot be used. */
function readResult(dir) {
  const file = join(dir, 'result.json');
  if (!existsSync(file)) return { problem: 'the check wrote no result file' };
  let doc;
  try {
    doc = readJson(file);
  } catch {
    return { problem: 'the result file is not JSON' };
  }
  if (!isObj(doc)) return { problem: 'the result file is not an object' };
  if (doc.schema !== 'gcg-result/1') return { problem: `the result file's schema is ${JSON.stringify(doc.schema)}, not "gcg-result/1"` };
  if (!Array.isArray(doc.cases)) return { problem: 'the result file has no list of cases' };
  const environment = doc.environment ?? {};
  if (!isObj(environment) || Object.values(environment).some((v) => typeof v !== 'string')) return { problem: 'the result file\'s environment is not an object of strings' };
  const cases = [];
  const seen = new Set();
  for (const c of doc.cases) {
    if (!isObj(c) || typeof c.id !== 'string' || c.id === '' || seen.has(c.id)) return { problem: 'a case has no id, or an id used twice' };
    seen.add(c.id);
    if (!['pass', 'fail', 'skip'].includes(c.outcome)) return { problem: `case "${c.id}" has no valid outcome` };
    const qualifications = c.qualifications ?? [];
    if (!Array.isArray(qualifications) || qualifications.some((q) => typeof q !== 'string')) return { problem: `case "${c.id}": qualifications must be a list of strings` };
    const attempts = c.attempts ?? [];
    if (!Array.isArray(attempts) || attempts.some((a) => !isObj(a) || !['pass', 'fail'].includes(a.outcome) || (a.note !== undefined && typeof a.note !== 'string'))) {
      return { problem: `case "${c.id}": a malformed attempt` };
    }
    cases.push({ id: c.id, outcome: c.outcome, qualifications, attempts: attempts.map((a) => (a.note === undefined ? { outcome: a.outcome } : { outcome: a.outcome, note: a.note })) });
  }
  return { environment, cases };
}

/** The outcome of a run that had a process: the first rule that applies. */
function judge(check, state, result) {
  if (state.spawn_error) return ['inconclusive', [`the executable could not be started (${state.spawn_error}); checks are started without a shell, so name node and a script`]];
  if (state.timed_out) return ['inconclusive', [`the timeout of ${check.timeout_s} s was reached and the process tree was ended`]];
  if (state.interrupted) return ['inconclusive', ['the runner was interrupted']];
  if (state.exit === null) return ['inconclusive', [`the process was ended by ${state.signal ?? 'a signal'}`]];
  if (state.exit !== 0) return ['fail', [`the process exited ${state.exit}`]];
  if (check.adapter === 'process') return ['pass', ['the process exited 0; that is all a "process" check establishes']];
  if (result.problem) return ['inconclusive', [result.problem]];
  const policy = check.policy ?? {};
  const failed = result.cases.filter((c) => c.outcome === 'fail').map((c) => c.id);
  if (failed.length) return ['fail', [`failed: ${failed.join(', ')}`]];
  const byId = new Map(result.cases.map((c) => [c.id, c]));
  const missing = policy.required_cases.filter((id) => !byId.has(id));
  if (missing.length) return ['inconclusive', [`required and not reported: ${missing.join(', ')}`]];
  const skipped = policy.required_cases.filter((id) => byId.get(id).outcome === 'skip');
  if (skipped.length) return ['inconclusive', [`required and skipped: ${skipped.join(', ')}`]];
  const permitted = policy.permitted_qualifications ?? [];
  const notPermitted = result.cases.flatMap((c) => c.qualifications.filter((q) => !permitted.includes(q)).map((q) => `${c.id}: ${q}`));
  if (notPermitted.length) return ['inconclusive', [`a qualification the policy does not permit: ${notPermitted.join('; ')}`]];
  return ['pass', [`all ${policy.required_cases.length} required cases passed`]];
}

function measure(root, check) {
  const policy = check.policy ?? {};
  const file = hashFile(join(root, check.artifact));
  const measurement = { bytes: file?.bytes ?? null, sha256: file?.sha256 ?? null };
  if (policy.max_bytes !== undefined) measurement.max_bytes = policy.max_bytes;
  let same;
  if (policy.same_as !== undefined) {
    same = hashFile(join(root, policy.same_as));
    measurement.same_as = { path: policy.same_as, bytes: same?.bytes ?? null, sha256: same?.sha256 ?? null };
  }
  if (!file) return { file, measurement, verdict: ['inconclusive', [`${check.artifact} is missing`]] };
  const reasons = [];
  if (policy.max_bytes !== undefined && file.bytes > policy.max_bytes) reasons.push(`${file.bytes} bytes is over the ${policy.max_bytes} allowed`);
  if (same && same.sha256 !== file.sha256) reasons.push(`not the same bytes as ${policy.same_as}`);
  if (reasons.length) return { file, measurement, verdict: ['fail', reasons] };
  if (policy.same_as !== undefined && !same) return { file, measurement, verdict: ['inconclusive', [`${policy.same_as} is missing, so the two cannot be compared`]] };
  return { file, measurement, verdict: ['pass', [`${file.bytes} bytes, measured`]] };
}

function outputDigests(dir) {
  const out = {};
  for (const name of ['stdout.log', 'stderr.log', 'result.json', 'inputs.json', 'handover.json']) {
    const h = hashFile(join(dir, name));
    if (h) out[name] = h;
  }
  return out;
}

function makeRunDir(root, id) {
  mkdirSync(join(root, '.gcg', 'runs'), { recursive: true });
  const dir = join(root, '.gcg', 'runs', id);
  mkdirSync(dir);
  return dir;
}

async function runCheck(root, checkId) {
  const { contract, digest } = loadContract(root);
  if (!Object.hasOwn(contract.checks, checkId ?? '')) throw new ConfigError(`no check "${checkId}" in the contract`);
  const check = contract.checks[checkId];
  const { policy = {}, ...definition } = check;
  const sets = check.inputs ?? [];
  const before = fingerprintSets(root, contract, sets, { allowEmpty: false });
  const artifactBefore = check.subject === 'artifact' ? hashFile(join(root, check.artifact)) : null;

  const started = new Date();
  const id = newId(started, checkId);
  const dir = makeRunDir(root, id);
  writeFileSync(join(dir, 'started.json'), JSON.stringify({ schema: 'gcg-started/1', id, kind: 'check', check: checkId, started: iso(started) }, null, 2) + '\n');

  const receipt = {
    schema: 'gcg-receipt/1',
    runner: VERSION,
    id,
    kind: 'check',
    check: checkId,
    adapter: check.adapter,
    definition_digest: sha256(canonical(definition)),
    policy_digest: sha256(canonical(policy)),
    contract_digest: digest,
    command: check.run ?? null,
    cwd: check.cwd ?? '.',
  };
  const qualifications = [];
  let outcome;
  let reasons;
  let after = before;
  let artifactAfter = artifactBefore;
  let observed = {};
  let exitCode = null;

  if (check.adapter === 'artifact') {
    const m = measure(root, check);
    [outcome, reasons] = m.verdict;
    receipt.measurement = m.measurement;
    receipt.termination = null;
    artifactAfter = m.file;
  } else {
    const state = await execute(root, check, dir, id);
    after = fingerprintSets(root, contract, sets, { allowEmpty: true });
    if (check.subject === 'artifact') artifactAfter = hashFile(join(root, check.artifact));
    const result = check.adapter === 'result' ? readResult(dir) : {};
    [outcome, reasons] = judge(check, state, result);
    receipt.termination = { exit: state.exit, signal: state.signal, timed_out: state.timed_out, spawn_error: state.spawn_error };
    if (state.spawn_error) exitCode = 2;
    if (result.cases) {
      observed = result.environment;
      for (const c of result.cases) for (const q of c.qualifications) qualifications.push(`${c.id}: ${q}`);
      receipt.cases = KEEP_QUALIFICATIONS ? result.cases : result.cases.map((c) => ({ id: c.id, outcome: c.outcome }));
    }
  }

  const finished = new Date();
  const stable = sets.every((name) => before[name].digest === after[name].digest);
  if (!stable) qualifications.push('runner: the inputs changed during the run');
  if (check.adapter !== 'artifact' && check.subject === 'artifact' && !check.builds_artifact && artifactBefore && artifactBefore.sha256 !== artifactAfter?.sha256) {
    qualifications.push('runner: the artifact changed during the run');
  }
  writeFileSync(join(dir, 'inputs.json'), JSON.stringify({ before: Object.fromEntries(sets.map((n) => [n, before[n].manifest])), after: Object.fromEntries(sets.map((n) => [n, after[n].manifest])) }, null, 2) + '\n');

  Object.assign(receipt, {
    started: iso(started),
    finished: iso(finished),
    duration_ms: finished - started,
    subject: check.subject,
    artifact: check.subject === 'artifact' ? { path: check.artifact, before: artifactBefore, after: artifactAfter } : null,
    inputs: Object.fromEntries(sets.map((n) => [n, { before: brief(before)[n], after: brief(after)[n] }])),
    inputs_stable: stable,
    environment: { requested: check.requested ?? {}, observed, runner: runnerEnvironment() },
    git: gitContext(root),
    outcome,
    reasons,
    qualifications: KEEP_QUALIFICATIONS ? qualifications : [],
    output: outputDigests(dir),
  });
  const written = finalize(root, dir, receipt);
  return { receipt: written, exitCode: exitCode ?? (outcome === 'pass' ? 0 : 1) };
}

// ---------------------------------------------------------------- human observations

function parseEnv(pairs) {
  const env = {};
  for (const pair of pairs) {
    const at = pair.indexOf('=');
    if (at < 1) throw new ConfigError(`--env takes key=value, not "${pair}"`);
    env[pair.slice(0, at)] = pair.slice(at + 1);
  }
  return env;
}

function recordHandover(root, obligationId, opts) {
  const { contract } = loadContract(root);
  const ob = contract.obligations[obligationId];
  if (!Object.hasOwn(contract.obligations, obligationId ?? '')) throw new ConfigError(`no obligation "${obligationId}" in the contract`);
  if (ob.evidence !== 'observation') throw new ConfigError(`obligation "${obligationId}" takes a check, not an observation`);
  const path = relPath(opts.artifact, '--artifact');
  const file = hashFile(join(root, path));
  if (!file) throw new ConfigError(`${path} is missing: there is nothing to hand over`);
  const now = new Date();
  const id = newId(now, obligationId);
  const dir = makeRunDir(root, id);
  const handover = { schema: 'gcg-handover/1', id, kind: 'observation', obligation: obligationId, artifact: { path, ...file }, environment: { reported: parseEnv(opts.env) }, handed_over: iso(now) };
  writeJsonAtomic(join(dir, 'handover.json'), handover);
  return handover;
}

function recordReport(root, runId, opts) {
  const { digest } = loadContract(root);
  if (typeof runId !== 'string' || !ID.test(runId)) throw new ConfigError('--report takes a run id');
  const dir = join(root, '.gcg', 'runs', runId);
  if (!existsSync(join(dir, 'handover.json'))) throw new ConfigError(`no pending observation "${runId}"`);
  if (existsSync(join(dir, 'receipt.json'))) throw new ConfigError(`observation "${runId}" already has its report; a receipt is not rewritten`);
  if (!OUTCOMES.includes(opts.outcome)) throw new ConfigError(`--outcome must be one of ${OUTCOMES.join(', ')}`);
  if (!opts.by || !opts.source) throw new ConfigError('a report needs --by (who reported) and --source (where their words are recorded)');
  const handover = readJson(join(dir, 'handover.json'));
  const now = new Date();
  const file = { sha256: handover.artifact.sha256, bytes: handover.artifact.bytes };
  const receipt = {
    schema: 'gcg-receipt/1',
    runner: VERSION,
    id: runId,
    kind: 'observation',
    obligation: handover.obligation,
    contract_digest: digest,
    started: handover.handed_over,
    finished: iso(now),
    subject: 'artifact',
    artifact: { path: handover.artifact.path, before: file, after: file },
    environment: { requested: {}, observed: {}, reported: { ...handover.environment.reported, ...parseEnv(opts.env) }, runner: runnerEnvironment() },
    git: gitContext(root),
    outcome: opts.outcome,
    reasons: ['reported by a person; the runner cannot know the test was done'],
    qualifications: [],
    observation: { by: opts.by, source: opts.source, handed_over: handover.handed_over, reported: iso(now) },
    output: outputDigests(dir),
  };
  return finalize(root, dir, receipt);
}

// ---------------------------------------------------------------- the assessment

function readRuns(root) {
  const runs = { receipts: [], incomplete: [], pending: [], invalid: [] };
  const folder = join(root, '.gcg', 'runs');
  if (!existsSync(folder)) return runs;
  for (const name of readdirSync(folder).sort()) {
    const dir = join(folder, name);
    if (!statSync(dir).isDirectory()) continue;
    if (existsSync(join(dir, 'receipt.json'))) {
      let r = null;
      try {
        r = readJson(join(dir, 'receipt.json'));
      } catch {
        // counted as invalid below
      }
      const ok = isObj(r) && r.schema === 'gcg-receipt/1' && r.id === name && ['check', 'observation'].includes(r.kind) && OUTCOMES.includes(r.outcome) && typeof r.finished === 'string';
      if (ok) runs.receipts.push({ ...r, dir });
      else runs.invalid.push(name);
    } else if (existsSync(join(dir, 'handover.json'))) runs.pending.push(name);
    else if (existsSync(join(dir, 'started.json'))) runs.incomplete.push(name);
    else runs.invalid.push(name);
  }
  return runs;
}

function integrityOf(receipt) {
  let state = 'ok';
  const reasons = [];
  for (const [name, digest] of Object.entries(receipt.output ?? {})) {
    const now = hashFile(join(receipt.dir, name));
    if (!now) {
      if (state === 'ok') state = 'output_missing';
      reasons.push(`${name} is no longer in the run folder; the receipt holds its digest only`);
    } else if (now.sha256 !== digest.sha256) {
      state = 'failed';
      reasons.push(`${name} is not the file the receipt recorded: its digest differs`);
    }
  }
  return { state, reasons };
}

function assessObligation(root, contract, id, runs, cache) {
  const ob = contract.obligations[id];
  const check = ob.evidence === 'check' ? contract.checks[ob.check] : null;
  const all = runs.receipts
    .filter((r) => (check ? r.kind === 'check' && r.check === ob.check : r.kind === 'observation' && r.obligation === id))
    .sort((a, b) => (a.finished < b.finished ? -1 : a.finished > b.finished ? 1 : a.id < b.id ? -1 : 1));
  const entry = { id, requirement: ob.requirement, evidence: ob.evidence, outcome: 'not_run', applicability: 'none', integrity: 'ok', reasons: [], receipt: null, qualifications: [], earlier: [] };
  if (all.length === 0) {
    entry.reasons.push(check ? `no receipt for the check "${ob.check}"` : 'no reported observation');
    return entry;
  }
  const chosen = all[all.length - 1];
  const earlier = all.slice(0, -1);
  entry.outcome = chosen.outcome;
  entry.receipt = chosen.id;
  entry.earlier = earlier.map((r) => ({ id: r.id, outcome: r.outcome }));

  const scope = [];
  if (check && check.subject !== ob.subject) scope.push(`the check is about ${check.subject}, the obligation about ${ob.subject}: evidence does not transfer`);
  const seen = check ? chosen.environment?.observed ?? {} : chosen.environment?.reported ?? {};
  const word = check ? 'observed' : 'reported';
  for (const [key, want] of Object.entries(ob.environment ?? {})) {
    if (!Object.hasOwn(seen, key)) scope.push(`environment ${key}: "${want}" is required and nothing was ${word} (unknown does not match)`);
    else if (seen[key] !== want) scope.push(`environment ${key}: "${want}" is required, "${seen[key]}" was ${word}`);
  }

  const stale = [];
  if (check && CHECK_FRESHNESS) {
    const { policy = {}, ...definition } = check;
    if (chosen.definition_digest !== sha256(canonical(definition))) stale.push('the check\'s definition has changed since the receipt');
    if (chosen.policy_digest !== sha256(canonical(policy))) stale.push('the check\'s acceptance policy has changed since the receipt');
    for (const name of check.inputs ?? []) {
      if (!cache.has(name)) cache.set(name, fingerprint(root, contract.inputs[name]));
      const now = cache.get(name);
      const then = chosen.inputs?.[name]?.after?.digest;
      if (then === undefined) stale.push(`the receipt has no fingerprint of the input set "${name}"`);
      else if (then !== now.digest) {
        let detail = '';
        try {
          detail = manifestDiff(readJson(join(chosen.dir, 'inputs.json')).after[name], now.manifest);
        } catch {
          // the manifest is scratch; without it the reason names the set only
        }
        stale.push(`the input set "${name}" has changed since the receipt${detail}`);
      }
    }
  }
  if (check && chosen.inputs_stable === false) stale.push('the inputs changed during the run: the receipt is about no one state of the tree');
  if (check && check.adapter !== 'artifact' && !check.builds_artifact && chosen.artifact?.before && chosen.artifact.before.sha256 !== chosen.artifact.after?.sha256) {
    stale.push('the artifact changed during a run that does not build it');
  }
  if (ob.artifact !== undefined) {
    const now = hashFile(join(root, ob.artifact));
    const about = chosen.artifact?.after?.sha256;
    if (!now) stale.push(`${ob.artifact} is missing`);
    else if (!about) stale.push('the receipt records no file, so it cannot be about this one');
    else if (about !== now.sha256) stale.push(`${ob.artifact} is not the file the receipt is about (the receipt: ${chosen.artifact.path}, sha256 ${about.slice(0, 12)}; now ${now.sha256.slice(0, 12)})`);
  }

  entry.applicability = scope.length ? 'out_of_scope' : stale.length ? 'stale' : 'current';
  const integrity = integrityOf(chosen);
  entry.integrity = integrity.state;
  entry.reasons = [...(chosen.reasons ?? []), ...scope, ...stale, ...integrity.reasons];

  if (KEEP_QUALIFICATIONS) {
    entry.qualifications = [...(chosen.qualifications ?? [])];
    const same = (r) => (check ? r.definition_digest === chosen.definition_digest && canonical(r.inputs) === canonical(chosen.inputs) : r.artifact?.after?.sha256 === chosen.artifact?.after?.sha256);
    for (const r of earlier) {
      if (r.outcome !== chosen.outcome && same(r)) entry.qualifications.push(`runner: an earlier ${check ? 'run on the same inputs' : 'report on the same file'} ended ${r.outcome} (${r.id})`);
    }
  }
  return entry;
}

function coverageOf(root, contract) {
  const source = contract.requirements?.source ?? 'architecture.md';
  const used = [...new Set(Object.values(contract.obligations).map((o) => o.requirement).filter((r) => r !== null))];
  if (!existsSync(join(root, source))) return { source, coverage: null, used };
  const design = [...new Set([...readFileSync(join(root, source), 'utf8').matchAll(/^\|\s*(R\d+)\s*\|/gm)].map((m) => m[1]))];
  return {
    source,
    used,
    coverage: { covered: used.filter((r) => design.includes(r)), manual: design.filter((r) => !used.includes(r)), unknown: used.filter((r) => !design.includes(r)) },
  };
}

export function evaluate(root) {
  const { contract } = loadContract(root);
  const items = loadOpenItems(root, contract);
  const runs = readRuns(root);
  const required = contract.boundaries?.release?.requires ?? [];
  const cache = new Map();
  const obligations = Object.keys(contract.obligations).map((id) => ({ ...assessObligation(root, contract, id, runs, cache), required: required.includes(id) }));
  const { source, coverage } = coverageOf(root, contract);
  const plans = existsSync(join(root, 'plans')) ? readPlans(root) : null;
  const open = items.filter((i) => i.state === 'open');

  const blockers = [];
  if (required.length === 0) blockers.push('the release boundary requires no obligation: nothing can be eligible');
  for (const o of obligations.filter((x) => x.required)) {
    if (o.outcome !== 'pass' || o.applicability !== 'current' || o.integrity === 'failed') {
      blockers.push(`${o.id}: outcome ${o.outcome}, evidence ${o.applicability}${o.integrity === 'failed' ? ', integrity failed' : ''}`);
    }
  }
  if (coverage === null) blockers.push(`${source} was not found: the requirement ids cannot be cross-checked`);
  else for (const r of coverage.unknown) blockers.push(`the contract names requirement ${r}, which ${source} does not have`);
  for (const p of plans ?? []) {
    if (p.problems.length) blockers.push(`${p.file}: ${p.problems.join('; ')}`);
    else if (!['done', 'abandoned'].includes(p.status)) blockers.push(`plan ${p.id} is ${p.status}`);
  }
  for (const i of open) {
    if (i.blocks.includes('release')) blockers.push(`open item ${i.id} blocks the release: ${i.question}`);
  }

  return {
    assessed: iso(new Date()),
    boundary: 'release',
    mode: 'observe',
    enforced: false,
    decision: blockers.length ? 'blocked' : 'ready',
    eligible: blockers.length === 0,
    blockers,
    obligations,
    receipts: obligations.filter((o) => o.required && o.receipt).map((o) => o.receipt),
    exceptions: [],
    coverage,
    open_items: open,
    plans: plans ? plans.map((p) => ({ id: p.id ?? p.file, status: p.status ?? null })) : null,
    incomplete_runs: runs.incomplete,
    pending_observations: runs.pending,
    invalid_receipts: runs.invalid,
  };
}

function assess(root) {
  const now = new Date();
  const doc = { schema: 'gcg-assessment/1', id: newId(now, 'release'), ...evaluate(root) };
  mkdirSync(join(root, '.gcg', 'assessments'), { recursive: true });
  writeJsonAtomic(join(root, '.gcg', 'assessments', `${doc.id}.json`), doc);
  return doc;
}

// ---------------------------------------------------------------- text output

const cell = (s) => String(s).replaceAll('|', '/').replace(/\s+/g, ' ');

function table(doc) {
  const lines = [];
  lines.push(`# Evidence: the ${doc.boundary} boundary`);
  lines.push('');
  lines.push(`Observe mode: this ${doc.id ? 'assessment' : 'status'} blocks nothing and authorizes nothing.`);
  lines.push(`Decision: ${doc.decision} (eligible: ${doc.eligible})`);
  lines.push('');
  lines.push('| Obligation | Requirement | Needed | Outcome | Evidence | Receipt | Notes |');
  lines.push('|---|---|---|---|---|---|---|');
  for (const o of doc.obligations) {
    const notes = [...o.qualifications.map((q) => `qualified: ${q}`), ...o.reasons, ...(o.earlier.length ? [`earlier: ${o.earlier.map((e) => `${e.outcome} (${e.id})`).join(', ')}`] : [])];
    lines.push(`| ${cell(o.id)} | ${o.requirement ?? '-'} | ${o.required ? 'yes' : 'no'} | ${o.outcome} | ${o.applicability}${o.integrity === 'ok' ? '' : `, integrity ${o.integrity}`} | ${o.receipt ?? '-'} | ${cell(notes.join('; ') || '-')} |`);
  }
  lines.push('');
  if (doc.coverage) {
    lines.push(`Requirements with an obligation: ${doc.coverage.covered.join(', ') || 'none'}.`);
    lines.push(`Requirements the receipts say nothing about (the manual procedure covers them): ${doc.coverage.manual.join(', ') || 'none'}.`);
    if (doc.coverage.unknown.length) lines.push(`Requirement ids the design does not have: ${doc.coverage.unknown.join(', ')}.`);
  }
  if (doc.blockers.length) {
    lines.push('');
    lines.push('Why the decision is not ready:');
    for (const b of doc.blockers) lines.push(`- ${b}`);
  }
  for (const [label, list] of [['Incomplete runs', doc.incomplete_runs], ['Observations awaiting a report', doc.pending_observations], ['Receipts that could not be read', doc.invalid_receipts]]) {
    if (list.length) lines.push('', `${label}: ${list.join(', ')}.`);
  }
  if (doc.open_items.length) {
    lines.push('', 'Open items:');
    for (const i of doc.open_items) lines.push(`- ${i.id} (${i.owner}; blocks ${i.blocks.join(', ') || 'nothing'}): ${i.question} Resolves by: ${i.resolves_by}`);
  }
  return lines.join('\n');
}

// ---------------------------------------------------------------- the command line

function parseArgs(argv) {
  const opts = { positional: [], env: [], root: '.', json: false };
  const valued = ['root', 'artifact', 'report', 'outcome', 'by', 'source', 'boundary', 'mode'];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--json') opts.json = true;
    else if (arg === '--env') {
      if (argv[i + 1] === undefined) throw new ConfigError('--env needs a value');
      opts.env.push(argv[++i]);
    } else if (arg.startsWith('--')) {
      const name = arg.slice(2);
      if (!valued.includes(name)) throw new ConfigError(`unknown option ${arg}`);
      if (argv[i + 1] === undefined) throw new ConfigError(`${arg} needs a value`);
      opts[name] = argv[++i];
    } else opts.positional.push(arg);
  }
  return opts;
}

async function main(argv) {
  const json = argv.includes('--json');
  const say = (doc, text) => console.log(json ? JSON.stringify(doc, null, 2) : text);
  try {
    const opts = parseArgs(argv);
    const [command, name] = opts.positional;
    const root = resolve(opts.root);
    if (!existsSync(root) || !statSync(root).isDirectory()) throw new ConfigError('--root is not a folder');
    if (command === 'run') {
      const { receipt, exitCode } = await runCheck(root, name);
      const text = `${receipt.outcome}  ${receipt.check}  ${receipt.reasons.join('; ')}\nreceipt .gcg/runs/${receipt.id}/receipt.json`;
      if (exitCode === 2) say({ error: receipt.reasons.join('; '), receipt }, text);
      else say(receipt, text);
      return exitCode;
    }
    if (command === 'record') {
      if (opts.report !== undefined) {
        const receipt = recordReport(root, opts.report, opts);
        say(receipt, `${receipt.outcome}  observation for ${receipt.obligation}, reported by ${receipt.observation.by}\nreceipt .gcg/runs/${receipt.id}/receipt.json`);
      } else {
        if (opts.artifact === undefined) throw new ConfigError('record needs --artifact <path>, or --report <run-id>');
        const handover = recordHandover(root, name, opts);
        say(handover, `handed over  ${handover.artifact.path}  sha256 ${handover.artifact.sha256}\nreport it with: record --report ${handover.id} --outcome ... --by ... --source ...`);
      }
      return 0;
    }
    if (command === 'assess' || command === 'status') {
      if (command === 'assess') {
        if (opts.boundary !== 'release') throw new ConfigError('assess needs --boundary release');
        if ((opts.mode ?? 'observe') === 'enforce') throw new ConfigError('enforce mode is not built in this version; an assessment here authorizes nothing');
        if ((opts.mode ?? 'observe') !== 'observe') throw new ConfigError('--mode is observe');
      }
      const doc = command === 'assess' ? assess(root) : { schema: 'gcg-status/1', ...evaluate(root) };
      say(doc, table(doc));
      return 0;
    }
    throw new ConfigError('usage: gcg-evidence.mjs run <check-id> | record ... | assess --boundary release | status   [--root <dir>] [--json]');
  } catch (error) {
    const message = error instanceof ConfigError ? error.message : `runner fault: ${error.stack ?? error}`;
    if (json) console.log(JSON.stringify({ error: message }, null, 2));
    console.error(`gcg-evidence: ${message}`);
    return 2;
  }
}

function isMain() {
  if (!process.argv[1]) return false;
  const real = (p) => {
    try {
      return realpathSync(resolve(p));
    } catch {
      return resolve(p);
    }
  };
  return real(process.argv[1]) === real(fileURLToPath(import.meta.url));
}

if (isMain()) process.exit(await main(process.argv.slice(2)));
