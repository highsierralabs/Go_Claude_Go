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
import { closeSync, existsSync, lstatSync, mkdirSync, openSync, readFileSync, readdirSync, realpathSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir, hostname, userInfo } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expandBraces, globToRegExp, readPlans } from './plans-check.mjs';

export const VERSION = 'gcg-evidence 0.4.0';

// Each of these four lines exists so that a test can switch one safeguard off in a copy of this
// file and show that its fixture then fails. They are constants, not settings.
const CHECK_FRESHNESS = true; // mutation-point: freshness
const KEEP_QUALIFICATIONS = true; // mutation-point: qualifications
const CASES_MUST_BE_HELD = true; // mutation-point: missing-cases
const ATTEMPTS_COUNT = true; // mutation-point: attempts

const ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const ADAPTERS = ['process', 'result', 'artifact'];
const SUBJECTS = ['source', 'harness', 'artifact'];
const OUTCOMES = ['pass', 'fail', 'inconclusive'];
const NEVER_READ = ['.git', 'node_modules'];
const MAX_TIMEOUT_S = 2147483; // setTimeout takes a 32-bit count of milliseconds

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
  const tmp = `${file}.${randomBytes(4).toString('hex')}.tmp`;
  writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n');
  renameSync(tmp, file);
}

/** Writes a file that must not exist yet: whole or not at all, and never over another writer's. */
function writeJsonNew(file, value, what) {
  // A lock file made exclusively is the one thing every file system refuses to make twice. Under
  // it: look, write a temporary file, rename it into place.
  const lock = `${file}.lock`;
  let held;
  try {
    held = openSync(lock, 'wx');
  } catch (error) {
    if (error.code === 'EEXIST') throw new ConfigError(`${what} is being written by another process, or one that stopped left its lock beside it`);
    throw error;
  }
  try {
    if (existsSync(file)) throw new ConfigError(`${what} is already written; it is not rewritten`);
    const tmp = `${file}.${randomBytes(4).toString('hex')}.tmp`;
    writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n');
    renameSync(tmp, file);
  } finally {
    closeSync(held);
    unlinkSync(lock);
  }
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
    // Each alternative of a brace is a path of its own: "{..,src}/x" must not hide a "..".
    for (const g of strings(inputs[name].include, `${where}.include`, { nonEmpty: true })) {
      for (const one of expandBraces(g)) relPath(one, `${where}.include`);
      if (expandBraces(g).some(entersNeverRead)) throw new ConfigError(`${where}.include: "${g}" points into a folder that is never read (.git, node_modules, .gcg/runs, .gcg/assessments)`);
    }
    for (const g of strings(inputs[name].exclude ?? [], `${where}.exclude`)) {
      for (const one of expandBraces(g)) relPath(one, `${where}.exclude`);
    }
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
  // A check about a file names it. So may a check that reports cases, some of which can be about
  // a file though the check as a whole is not.
  if (check.subject === 'artifact' || (check.adapter === 'result' && check.artifact !== undefined)) relPath(check.artifact, `${where}.artifact`);
  else if (check.artifact !== undefined) throw new ConfigError(`${where}.artifact: only a check whose subject is "artifact", or one that reports cases, names one`);
  if (check.builds_artifact !== undefined && typeof check.builds_artifact !== 'boolean') throw new ConfigError(`${where}.builds_artifact: must be true or false`);
  if (check.requested !== undefined) plainKeys(stringMap(check.requested, `${where}.requested`), `${where}.requested`);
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
  // The executable is a bare name found on the path, or a file of the build: never a rooted path.
  if (/[\\/:]/.test(check.run[0])) relPath(check.run[0], `${where}.run`);
  if (check.cwd !== undefined) relPath(check.cwd, `${where}.cwd`);
  if (!(typeof check.timeout_s === 'number' && check.timeout_s > 0)) throw new ConfigError(`${where}.timeout_s: must be a number above 0`);
  if (check.timeout_s > MAX_TIMEOUT_S) throw new ConfigError(`${where}.timeout_s: at most ${MAX_TIMEOUT_S} (a longer wait does not fit a timer)`);
  if (sets.length === 0) throw new ConfigError(`${where}.inputs: a check that runs a command names at least one input set`);
  if (check.adapter === 'process') onlyKeys(policy, [], `${where}.policy`);
  else {
    onlyKeys(policy, ['required_cases', 'permitted_qualifications'], `${where}.policy`);
    strings(policy.required_cases, `${where}.policy.required_cases`, { nonEmpty: true });
    strings(policy.permitted_qualifications ?? [], `${where}.policy.permitted_qualifications`);
  }
}

function validateObligation(ob, where, checks) {
  onlyKeys(ob, ['requirement', 'owner', 'evidence', 'check', 'cases', 'subject', 'artifact', 'environment'], where);
  if (ob.cases !== undefined) {
    // The cases an obligation rests on are cases its check must report and pass.
    const check = ob.evidence === 'check' && typeof ob.check === 'string' && Object.hasOwn(checks, ob.check) ? checks[ob.check] : null;
    if (!check || check.adapter !== 'result') throw new ConfigError(`${where}.cases: only an obligation on a check that reports cases (the "result" adapter) names them`);
    for (const id of strings(ob.cases, `${where}.cases`, { nonEmpty: true })) {
      if (!(check.policy?.required_cases ?? []).includes(id)) throw new ConfigError(`${where}.cases: "${id}" is not among the cases the check "${ob.check}" requires`);
    }
  }
  if (!(ob.requirement === null || (typeof ob.requirement === 'string' && ID.test(ob.requirement)))) throw new ConfigError(`${where}.requirement: a requirement id, or null`);
  if (!['operator', 'orchestrator'].includes(ob.owner)) throw new ConfigError(`${where}.owner: must be "operator" or "orchestrator"`);
  if (!SUBJECTS.includes(ob.subject)) throw new ConfigError(`${where}.subject: must be one of ${SUBJECTS.join(', ')}`);
  if (ob.evidence === 'check') {
    if (typeof ob.check !== 'string' || !Object.hasOwn(checks, ob.check)) throw new ConfigError(`${where}.check: no check "${ob.check}"`);
  } else if (ob.evidence === 'observation') {
    if (ob.check !== undefined) throw new ConfigError(`${where}.check: an observation names no check`);
    if (ob.subject !== 'artifact') throw new ConfigError(`${where}.subject: an observation is about a file that was handed over, so the subject is "artifact"`);
  } else throw new ConfigError(`${where}.evidence: must be "check" or "observation"`);
  if (ob.artifact !== undefined) {
    relPath(ob.artifact, `${where}.artifact`);
    // Evidence about a harness or the source says nothing about a file's bytes, whatever else
    // the same check hashed.
    if (ob.subject !== 'artifact') throw new ConfigError(`${where}.artifact: only an obligation whose subject is "artifact" names a file`);
  }
  if (ob.environment !== undefined) plainKeys(stringMap(ob.environment, `${where}.environment`), `${where}.environment`);
}

/** An environment key is a plain name, like an id: never a path, never free text. */
function plainKeys(map, where) {
  for (const key of Object.keys(map)) {
    if (!ID.test(key)) throw new ConfigError(`${where}: the key "${key}" must be a plain name (letters, digits, ".", "_", "-")`);
  }
  return map;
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
  validateContract(contract);
  // A key is written as it is, never scrubbed, so one that names this machine is refused here,
  // where the root is known, as it is in a result file and after --env.
  const scrub = makeScrubber(root);
  const maps = [...Object.entries(contract.checks).map(([id, c]) => [`contract.checks.${id}.requested`, c.requested]), ...Object.entries(contract.obligations).map(([id, o]) => [`contract.obligations.${id}.environment`, o.environment])];
  for (const [where, map] of maps) {
    for (const key of Object.keys(map ?? {})) {
      if (scrub.text(key) !== key) throw new ConfigError(`${where}: a key holds something private (the machine's or the account's name); use a plain name`);
    }
  }
  return { contract, digest: sha256(bytes) };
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
    for (const key of ['resolution', 'destination', 'ref']) {
      if (item[key] !== undefined && typeof item[key] !== 'string') throw new ConfigError(`${where}.${key}: must be text`);
    }
    if (item.state === 'resolved' && !item.resolution) throw new ConfigError(`${where}: a resolved item says how, under "resolution"`);
    if (item.state === 'deferred' && !item.destination) throw new ConfigError(`${where}: a deferred item says where to, under "destination"`);
  }
  return doc.items;
}

// ---------------------------------------------------------------- fingerprints

/** A glob as it is matched: "./" and "/./" dropped, "folder/" read as "folder/**". */
const normalGlob = (glob) => {
  const g = glob.split('/').filter((s) => s !== '.').join('/');
  if (g === '') return '**'; // "./" is the whole build
  return g.endsWith('/') ? `${g}**` : g;
};
const hasWildcard = (s) => /[*?]/.test(s);
const neverReadPath = (path) => ['.gcg/runs', '.gcg/assessments'].includes(path.toLowerCase());

/** Whether a glob names, without a wildcard, a folder that is never read. */
function entersNeverRead(glob) {
  const segs = normalGlob(glob).toLowerCase().split('/');
  if (segs.some((s) => NEVER_READ.includes(s))) return true;
  return neverReadPath(segs.slice(0, 2).join('/'));
}

/**
 * Whether a folder (its path as segments) could hold a file that the glob matches. Each segment
 * is tested with the rule that matches files, so the two cannot disagree about case or script.
 */
export function mayHold(glob, folder) {
  const segs = glob.split('/');
  for (let i = 0; i < folder.length; i++) {
    if (i < segs.length && segs[i].includes('**')) {
      // "**" crosses folders, so anything below can match, provided this folder's name starts
      // the way the segment does before its "**" ("source**" rules out "vendor").
      const before = segs[i].slice(0, segs[i].indexOf('**'));
      return before === '' || globToRegExp(`${before}*`).test(folder[i]);
    }
    if (i >= segs.length - 1) return false; // the glob has no folder this deep
    if (!globToRegExp(segs[i]).test(folder[i])) return false;
  }
  return true;
}

/** Every file under root that the input set names, from the disk, sorted. */
export function inputFiles(root, set) {
  // A path with no wildcard goes the same way as any glob: found by walking, matched without
  // regard to case, so the answer does not depend on how the disk treats case.
  const include = set.include.flatMap(expandBraces).map(normalGlob);
  const includeRe = include.map(globToRegExp);
  const exclude = (set.exclude ?? []).flatMap(expandBraces).map(normalGlob).map(globToRegExp);
  const flat = (p) => realpathSync(p).replaceAll('\\', '/').toLowerCase().replace(/\/+$/, '');
  const base = flat(root);
  /** Whether a real path lies in a folder of this build that is never read. */
  const realNeverRead = (real, kind) => {
    if (real !== base && !real.startsWith(`${base}/`)) return false;
    const inside = real.slice(base.length + 1).split('/');
    // A folder called node_modules counts wherever it stands, the link's own target included; a
    // file of that name is just a file.
    const folders = kind === 'folder' ? inside : inside.slice(0, -1);
    return inside.includes('.git') || folders.includes('node_modules') || neverReadPath(inside.slice(0, 2).join('/'));
  };
  const found = [];
  // `trail` holds the real path of every folder between the root and here, so that a link back
  // to one of them is seen and not walked round again.
  const walk = (rel, segs, trail) => {
    let entries;
    try {
      entries = readdirSync(rel ? join(root, rel) : root, { withFileTypes: true });
    } catch (error) {
      throw new ConfigError(`cannot read the folder ${rel || '.'} (${error.code ?? error.message}): its files cannot be fingerprinted`);
    }
    for (const entry of entries) {
      const path = rel ? `${rel}/${entry.name}` : entry.name;
      const lower = entry.name.toLowerCase();
      const next = [...segs, entry.name];
      const named = includeRe.some((re) => re.test(path)) && !exclude.some((re) => re.test(path));
      const below = include.some((g) => mayHold(g, next));
      // A link is read as what it leads to: a file as that file, a folder as that folder, so
      // that includes and excludes mean for its contents what they mean anywhere else.
      let kind = entry.isDirectory() ? 'folder' : entry.isFile() ? 'file' : 'other';
      let real = null;
      if (entry.isSymbolicLink()) {
        try {
          kind = statSync(join(root, path)).isDirectory() ? 'folder' : 'file';
          real = flat(join(root, path));
        } catch (error) {
          if (named || below) throw new ConfigError(`cannot read the input ${path}: it is a link that cannot be followed (${error.code ?? error.message})`);
          continue;
        }
      }
      // Git's own (a folder, or the one-line file a linked worktree has) is never read. Nor is a
      // node_modules folder, nor the build's own run and assessment folders.
      if (lower === '.git' || (kind === 'folder' && lower === 'node_modules') || neverReadPath(path)) continue;
      if (real && realNeverRead(real, kind)) {
        if (kind === 'file' && named) throw new ConfigError(`${path} is a link to a file in a folder that is never read`);
        continue;
      }
      if (kind === 'folder') {
        if (!below) continue;
        const here = real ?? flat(join(root, path));
        if (trail.includes(here)) continue; // a link back to a folder already on the way
        walk(path, next, [...trail, here]);
      } else if (kind === 'file' && named) found.push(path);
    }
  };
  walk('', [], [base]);
  return found.sort();
}

/** The manifest (one "path<TAB>sha256" line per file) and its digest. */
export function fingerprint(root, set) {
  const lines = inputFiles(root, set).map((path) => {
    const file = hashFile(join(root, path));
    if (!file) throw new ConfigError(`cannot read the input ${path}: a file that cannot be read cannot be fingerprinted`);
    return `${path}\t${file.sha256}`;
  });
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

/** The names this machine would give away: its home folder, its own name, the account's. */
function machineNames() {
  let user = '';
  try {
    user = userInfo().username;
  } catch {
    // no account name to be had: nothing to replace
  }
  return { home: homedir(), host: hostname(), user };
}

const SCRUB_TOKEN = /(<(?:root|home|host|user|path)>)/;

/**
 * Replaces the build root, the home folder, the machine's name and the account's name, and
 * anything else that has the form of an absolute path. Values only: a key is a name the schema
 * or a check chose, and rewriting one would break whatever reads it. Applying it twice gives the
 * same text as applying it once. `names` is a parameter so that a test can stand in for a machine.
 */
export function makeScrubber(root, names = machineNames()) {
  let count = 0;
  /** One pass that replaces any of the given texts, longest first, so no token is rescanned. */
  const replacer = (pairs) => {
    const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const list = pairs
      .filter(([plain, , min]) => typeof plain === 'string' && plain.length >= min)
      .sort((x, y) => y[0].length - x[0].length)
      .map(([plain, token, min]) => [plain, token, min, new RegExp(`^(?:${esc(plain)})$`, 'i')]);
    if (list.length === 0) return (s) => s;
    const re = new RegExp(list.map(([plain]) => esc(plain)).join('|'), 'gi');
    return (s) =>
      s.replace(re, (found) => {
        count++;
        // Found by the same case-blind rule that matched it; lower-casing both does not always agree.
        return list.find(([, , , one]) => one.test(found))?.[1] ?? list[0][1];
      });
  };
  const slashes = (p) => [...new Set([p, p.replaceAll('\\', '/'), p.replaceAll('/', '\\')])];
  const folders = replacer([...slashes(resolve(root)).map((p) => [p, '<root>', 2]), ...slashes(names.home ?? '').map((p) => [p, '<home>', 2])]);
  const people = replacer([
    [names.host, '<host>', 3],
    [names.user, '<user>', 3],
  ]);
  // The forms of an absolute path, wherever it points: a drive letter and a slash; a file: URL; a
  // network share; a rooted path of two segments or more. By form only, so each can take a
  // harmless string too; the unscrubbed text stays in the run folder's logs. A file: URL has a
  // slash after its colon: the letters alone are the end of an ordinary word ("profile:", an id
  // such as "release-file:"), and with no slash there is no absolute path to hide.
  const forms = [
    new RegExp('\\b[A-Za-z]:' + '[\\\\/]' + '[^\\s"\'<>|]*', 'g'),
    new RegExp('file:' + '[\\\\/]+' + '[^\\s"\'<>|]*', 'gi'),
    new RegExp('\\\\\\\\' + '[^\\s"\'<>|]+', 'g'),
    /(?<![:/\p{L}\p{N}_.<>@-])\/\/[^\s"'<>|/][^\s"'<>|]*/gu,
    /(?<![\p{L}\p{M}\p{N}_/.<>@-])\/[\p{L}\p{M}\p{N}_.@+-]+\/[\p{L}\p{M}\p{N}_.@+-]+(?:\/[\p{L}\p{M}\p{N}_.@+-]*)*/gu,
  ];
  const asPath = (s, re) =>
    s.replace(re, (found) => {
      count++;
      // Punctuation that ends a sentence, not a path, stays where it was.
      return '<path>' + /[,.;:)\]]*$/.exec(found)[0];
    });
  // A token an earlier stage or an earlier scrub wrote is left alone, so that an account named
  // "user", "root" or "path" cannot turn "<root>" into "<<user>>".
  const outsideTokens = (s, fn) =>
    s
      .split(SCRUB_TOKEN)
      .map((part, i) => (i % 2 ? part : fn(part)))
      .join('');
  // In this order: the two known folders; then any other path, whole, before a name inside it
  // could break it up and leave its other segments standing; then the two names.
  // The path forms run once more at the end: taking a name out can leave a path standing free
  // that was glued to it, and a second scrub must find nothing the first did not.
  const text = (s) => forms.reduce(asPath, outsideTokens(forms.reduce(asPath, outsideTokens(s, folders)), people));
  const deep = (v) => {
    if (typeof v === 'string') return text(v);
    if (Array.isArray(v)) return v.map(deep);
    if (isObj(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, deep(x)]));
    return v;
  };
  return { text, deep, count: () => count };
}

// What a receipt holds that a check, a person or a command line supplied. The rest is the runner's
// own (ids, digests, times, relative paths from the contract) and is written as it is: scrubbing
// an id would cut the receipt loose from its own folder.
const RECEIPT_FREE_TEXT = ['command', 'environment', 'reasons', 'qualifications', 'observation'];

function finalize(root, dir, receipt) {
  const scrub = makeScrubber(root);
  const clean = { ...receipt };
  for (const key of RECEIPT_FREE_TEXT) {
    if (clean[key] !== undefined && clean[key] !== null) clean[key] = scrub.deep(clean[key]);
  }
  // A case's id, outcome and subject are what an assessment looks it up by and are written as
  // they are (an id the scrub would change was refused when the result was read). Only what the
  // check said in words is scrubbed.
  if (Array.isArray(clean.cases)) {
    clean.cases = clean.cases.map((c) => ({ ...c, ...(c.qualifications ? { qualifications: scrub.deep(c.qualifications) } : {}), ...(c.attempts ? { attempts: scrub.deep(c.attempts) } : {}) }));
  }
  clean.scrubbed = scrub.count();
  writeJsonNew(join(dir, 'receipt.json'), clean, 'this receipt');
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
      // A file of the build is named from the build root, whatever the check's own folder is.
      const program = exe === 'node' ? process.execPath : exe.includes('/') ? join(root, exe) : exe;
      child = spawn(program, args, {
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
function readResult(dir, scrub) {
  let bytes;
  try {
    bytes = readFileSync(join(dir, 'result.json'));
  } catch {
    return { problem: 'the check wrote no result file' };
  }
  // The file is read once. The digest is of the bytes that were judged, so a file rewritten
  // after this moment cannot pass for them: its digest will not be the receipt's.
  const digest = { sha256: sha256(bytes), bytes: bytes.length };
  let doc;
  try {
    doc = JSON.parse(bytes.toString('utf8'));
  } catch {
    return { problem: 'the result file is not JSON', digest };
  }
  if (!isObj(doc)) return { problem: 'the result file is not an object', digest };
  if (doc.schema !== 'gcg-result/1') return { problem: `the result file's schema is ${JSON.stringify(doc.schema)}, not "gcg-result/1"`, digest };
  if (!Array.isArray(doc.cases)) return { problem: 'the result file has no list of cases', digest };
  // An optional field is one that is absent. A null in its place is a malformed shape.
  let problem = null;
  const environment = doc.environment === undefined ? {} : doc.environment;
  if (!isObj(environment) || Object.values(environment).some((v) => typeof v !== 'string')) problem = 'the result file\'s environment is not an object of strings';
  else if (Object.keys(environment).some((k) => !ID.test(k) || scrub.text(k) !== k)) problem = 'an environment key in the result file is not a plain name, or is one the scrub would replace';
  const cases = [];
  const failed = [];
  const seen = new Set();
  // Every case is read even after a malformed one, so that a failure the check did report is
  // not lost behind it.
  for (const c of doc.cases) {
    let fault = null;
    const qualifications = isObj(c) && c.qualifications !== undefined ? c.qualifications : [];
    const attempts = isObj(c) && c.attempts !== undefined ? c.attempts : [];
    if (!isObj(c) || typeof c.id !== 'string' || c.id === '' || seen.has(c.id)) fault = 'a case has no id, or an id used twice';
    else if (scrub.text(c.id) !== c.id) fault = `a case id has the form of a path or holds a private name (it would be written "${scrub.text(c.id)}"): give the case a plain id`;
    else if (!['pass', 'fail', 'skip'].includes(c.outcome)) fault = `case "${c.id}" has no valid outcome`;
    else if (c.subject !== undefined && !SUBJECTS.includes(c.subject)) fault = `case "${c.id}": its subject must be one of ${SUBJECTS.join(', ')}`;
    else if (!Array.isArray(qualifications) || qualifications.some((q) => typeof q !== 'string')) fault = `case "${c.id}": qualifications must be a list of strings`;
    else if (!Array.isArray(attempts) || attempts.some((a) => !isObj(a) || !['pass', 'fail'].includes(a.outcome) || (a.note !== undefined && typeof a.note !== 'string'))) fault = `case "${c.id}": a malformed attempt`;
    const hasId = isObj(c) && typeof c.id === 'string' && c.id !== '';
    if (hasId) seen.add(c.id);
    // A failure counts whether or not its case could be named.
    if (isObj(c) && c.outcome === 'fail') failed.push(hasId ? c.id : '(a case with no id)');
    if (fault) problem ??= fault;
    else cases.push({ id: c.id, outcome: c.outcome, ...(c.subject === undefined ? {} : { subject: c.subject }), qualifications, attempts: attempts.map((a) => (a.note === undefined ? { outcome: a.outcome } : { outcome: a.outcome, note: a.note })) });
  }
  if (problem) return { problem, failed, digest };
  return { environment, cases, failed, digest };
}

/** The outcome of a run that had a process: the first rule that applies. */
function judge(check, state, result) {
  if (state.spawn_error) return ['inconclusive', [`the executable could not be started (${state.spawn_error}); checks are started without a shell, so name node and a script`]];
  if (state.timed_out) return ['inconclusive', [`the timeout of ${check.timeout_s} s was reached and the process tree was ended`]];
  if (state.interrupted) return ['inconclusive', ['the runner was interrupted']];
  if (state.exit === null) return ['inconclusive', [`the process was ended by ${state.signal ?? 'a signal'}`]];
  // The exit status decides; the cases a result file reported as failed are named beside it, so
  // that the receipt says what failed and not only that something did.
  if (state.exit !== 0 && check.adapter === 'process') return ['fail', [`the process exited ${state.exit}; a "process" check cannot say whether the product or what it ran on was the cause`]];
  if (state.exit !== 0) return ['fail', [`the process exited ${state.exit}${result.failed?.length ? `; failed: ${result.failed.join(', ')}` : ''}`]];
  if (check.adapter === 'process') return ['pass', ['the process exited 0; that is all a "process" check establishes']];
  if (result.failed?.length) return ['fail', [`failed: ${result.failed.join(', ')}${result.problem ? `; and ${result.problem}` : ''}`]];
  if (result.problem) return ['inconclusive', [result.problem]];
  const policy = check.policy ?? {};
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

function outputDigests(dir, known = {}) {
  const out = {};
  for (const name of ['stdout.log', 'stderr.log', 'result.json', 'inputs.json', 'handover.json']) {
    // A digest already taken from the bytes that were judged is kept; the file is not read again.
    // For a result check this is the digest of what was judged, or nothing when no file was
    // there to judge: one that appears afterwards is not the result.
    const h = name in known ? known[name] : hashFile(join(dir, name));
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
  // A measurement reads its file once, when it measures. Any other check on a file hashes it
  // before and after.
  let artifactBefore = check.artifact !== undefined && check.adapter !== 'artifact' ? hashFile(join(root, check.artifact)) : null;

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
  let resultDigest = null;

  if (check.adapter === 'artifact') {
    const m = measure(root, check);
    [outcome, reasons] = m.verdict;
    receipt.measurement = m.measurement;
    receipt.termination = null;
    // A measurement is of one moment: the file as measured is the receipt's whole subject.
    artifactBefore = m.file;
    artifactAfter = m.file;
    after = fingerprintSets(root, contract, sets, { allowEmpty: true });
  } else {
    const state = await execute(root, check, dir, id);
    after = fingerprintSets(root, contract, sets, { allowEmpty: true });
    if (check.artifact !== undefined) artifactAfter = hashFile(join(root, check.artifact));
    const result = check.adapter === 'result' ? readResult(dir, makeScrubber(root)) : {};
    resultDigest = result.digest ?? null;
    [outcome, reasons] = judge(check, state, result);
    receipt.termination = { exit: state.exit, signal: state.signal, timed_out: state.timed_out, spawn_error: state.spawn_error };
    if (state.spawn_error) exitCode = 2;
    if (result.cases) {
      observed = result.environment;
      for (const c of result.cases) {
        for (const q of c.qualifications) qualifications.push(`${c.id}: ${q}`);
        // A pass that took more than one try says so, whether or not the check thought to.
        const tries = c.attempts.filter((a) => a.outcome === 'fail').length;
        if (c.outcome === 'pass' && tries > 0) qualifications.push(`runner: ${c.id}: passed after ${tries} failed attempt${tries === 1 ? '' : 's'}`);
      }
      receipt.cases = KEEP_QUALIFICATIONS ? result.cases : result.cases.map((c) => ({ id: c.id, outcome: c.outcome, ...(c.subject === undefined ? {} : { subject: c.subject }) }));
    }
  }

  const finished = new Date();
  const stable = sets.every((name) => before[name].digest === after[name].digest);
  if (!stable) qualifications.push('runner: the inputs changed during the run');
  // Appearing or vanishing during the run is a change too.
  if (check.adapter !== 'artifact' && check.artifact !== undefined && !check.builds_artifact && (artifactBefore?.sha256 ?? null) !== (artifactAfter?.sha256 ?? null)) {
    qualifications.push('runner: the artifact changed during the run');
  }
  writeFileSync(join(dir, 'inputs.json'), JSON.stringify({ before: Object.fromEntries(sets.map((n) => [n, before[n].manifest])), after: Object.fromEntries(sets.map((n) => [n, after[n].manifest])) }, null, 2) + '\n');

  Object.assign(receipt, {
    started: iso(started),
    finished: iso(finished),
    duration_ms: finished - started,
    subject: check.subject,
    artifact: check.artifact !== undefined ? { path: check.artifact, before: artifactBefore, after: artifactAfter } : null,
    inputs: Object.fromEntries(sets.map((n) => [n, { before: brief(before)[n], after: brief(after)[n] }])),
    inputs_stable: stable,
    environment: { requested: check.requested ?? {}, observed, runner: runnerEnvironment() },
    git: gitContext(root),
    outcome,
    reasons,
    qualifications: KEEP_QUALIFICATIONS ? qualifications : [],
    output: outputDigests(dir, check.adapter === 'result' ? { 'result.json': resultDigest } : {}),
  });
  const written = finalize(root, dir, receipt);
  return { receipt: written, exitCode: exitCode ?? (outcome === 'pass' ? 0 : 1) };
}

// ---------------------------------------------------------------- human observations

function parseEnv(pairs, scrub) {
  const env = {};
  for (const pair of pairs) {
    const at = pair.indexOf('=');
    if (at < 1) throw new ConfigError(`--env takes key=value, not "${pair}"`);
    const key = pair.slice(0, at);
    if (!ID.test(key) || scrub.text(key) !== key) throw new ConfigError(`--env: the key "${scrub.text(key)}" must be a plain name (letters, digits, ".", "_", "-") that holds nothing private`);
    env[key] = pair.slice(at + 1);
  }
  return scrub.deep(env);
}

function recordHandover(root, obligationId, opts) {
  const { contract } = loadContract(root);
  const ob = contract.obligations[obligationId];
  if (!Object.hasOwn(contract.obligations, obligationId ?? '')) throw new ConfigError(`no obligation "${obligationId}" in the contract`);
  if (ob.evidence !== 'observation') throw new ConfigError(`obligation "${obligationId}" takes a check, not an observation`);
  const path = relPath(opts.artifact, '--artifact');
  const file = hashFile(join(root, path));
  if (!file) throw new ConfigError(`${path} is missing: there is nothing to hand over`);
  // Everything that can be refused is checked before the folder is made.
  for (const name of ['outcome', 'by', 'source']) {
    if (opts[name] !== undefined) throw new ConfigError(`--${name} belongs to the report (record --report <run-id>), not to the handover`);
  }
  const reported = parseEnv(opts.env, makeScrubber(root));
  const now = new Date();
  const id = newId(now, obligationId);
  const dir = makeRunDir(root, id);
  const handover = { schema: 'gcg-handover/1', id, kind: 'observation', obligation: obligationId, artifact: { path, ...file }, environment: { reported }, handed_over: iso(now) };
  writeJsonNew(join(dir, 'handover.json'), handover, 'this handover');
  return handover;
}

function recordReport(root, runId, opts) {
  const { digest } = loadContract(root);
  if (typeof runId !== 'string' || !ID.test(runId)) throw new ConfigError('--report takes a run id');
  const dir = join(root, '.gcg', 'runs', runId);
  if (!existsSync(join(dir, 'handover.json'))) throw new ConfigError(`no pending observation "${runId}"`);
  // The exact id: a disk that ignores case would find the folder under another spelling, and the
  // receipt would then carry an id that is not its folder's.
  if (!readdirSync(join(root, '.gcg', 'runs')).includes(runId)) throw new ConfigError(`no pending observation "${runId}": a run id is written exactly, capitals included`);
  if (existsSync(join(dir, 'receipt.json'))) throw new ConfigError(`observation "${runId}" already has its report; a receipt is not rewritten`);
  if (!OUTCOMES.includes(opts.outcome)) throw new ConfigError(`--outcome must be one of ${OUTCOMES.join(', ')}`);
  if (typeof opts.by !== 'string' || opts.by.trim() === '' || typeof opts.source !== 'string' || opts.source.trim() === '') {
    throw new ConfigError('a report needs --by (who reported) and --source (where their words are recorded), each in words');
  }
  if (opts.artifact !== undefined || opts.positional.length > 1) throw new ConfigError('a report is about the file and the obligation of its handover: it takes neither --artifact nor an obligation id');
  const scrub = makeScrubber(root);
  const reportedNow = parseEnv(opts.env, scrub);
  // The handover is read as untrusted as a result file: it may be old, moved or edited.
  let handover = null;
  try {
    handover = readJson(join(dir, 'handover.json'));
  } catch {
    // refused below
  }
  const hex = (v) => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v);
  const told = handover?.environment?.reported;
  if (!isObj(handover) || handover.schema !== 'gcg-handover/1' || handover.id !== runId || typeof handover.obligation !== 'string' || !isObj(handover.artifact) || typeof handover.artifact.path !== 'string' || !hex(handover.artifact.sha256) || typeof handover.handed_over !== 'string' || !isObj(told) || Object.values(told).some((v) => typeof v !== 'string')) {
    throw new ConfigError(`the handover in "${runId}" is not one this runner wrote for that id`);
  }
  if (Object.keys(told).some((k) => !ID.test(k) || scrub.text(k) !== k)) throw new ConfigError(`the handover in "${runId}" has an environment key that is not a plain name, or that holds something private`);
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
    environment: { requested: {}, observed: {}, reported: { ...handover.environment.reported, ...reportedNow }, runner: runnerEnvironment() },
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

/** Whether a receipt holds what its kind must hold. One that does not is listed and not counted. */
function validReceipt(r, name) {
  const str = (v) => typeof v === 'string' && v !== '';
  const hex = (v) => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v);
  const strList = (v) => Array.isArray(v) && v.every((x) => typeof x === 'string');
  const strMap = (v) => isObj(v) && Object.values(v).every((x) => typeof x === 'string');
  const hashOrNull = (v) => v === null || v === undefined || (isObj(v) && hex(v.sha256));
  if (!isObj(r) || r.schema !== 'gcg-receipt/1' || r.id !== name || !OUTCOMES.includes(r.outcome)) return false;
  // A time is the runner's own form of a real moment: anything else could sort out of order.
  if (!str(r.finished) || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(r.finished)) return false;
  const moment = new Date(r.finished);
  if (Number.isNaN(moment.getTime()) || moment.toISOString() !== r.finished) return false;
  if (!hex(r.contract_digest) || !strList(r.reasons) || !strList(r.qualifications)) return false;
  const isAttempt = (a) => isObj(a) && ['pass', 'fail'].includes(a.outcome) && (a.note === undefined || typeof a.note === 'string');
  const isCase = (c) =>
    isObj(c) && str(c.id) && ['pass', 'fail', 'skip'].includes(c.outcome) && (c.subject === undefined || SUBJECTS.includes(c.subject)) && (c.qualifications === undefined || strList(c.qualifications)) && (c.attempts === undefined || (Array.isArray(c.attempts) && c.attempts.every(isAttempt)));
  if (r.cases !== undefined && !(Array.isArray(r.cases) && r.cases.every(isCase) && new Set(r.cases.map((c) => c.id)).size === r.cases.length)) return false;
  if (!isObj(r.output) || !Object.values(r.output).every((o) => isObj(o) && hex(o.sha256))) return false;
  if (!isObj(r.environment)) return false;
  if (r.artifact !== null && r.artifact !== undefined && !(isObj(r.artifact) && str(r.artifact.path) && hashOrNull(r.artifact.before) && hashOrNull(r.artifact.after))) return false;
  if (r.kind === 'check') {
    if (!str(r.check) || !hex(r.definition_digest) || !hex(r.policy_digest) || !strMap(r.environment.observed)) return false;
    const print = (f) => isObj(f) && hex(f.digest) && Number.isInteger(f.files) && f.files >= 0;
    return isObj(r.inputs) && Object.values(r.inputs).every((i) => isObj(i) && print(i.before) && print(i.after));
  }
  if (r.kind === 'observation') return str(r.obligation) && hex(r.artifact?.after?.sha256) && str(r.observation?.by) && str(r.observation?.source) && strMap(r.environment.reported);
  return false;
}

/**
 * What a run folder's started.json says, when it is one the runner wrote for that folder: the
 * check and the moment the run began. Anything else is null: the folder cannot be tied to a check.
 */
function startOf(dir, name) {
  let s = null;
  try {
    s = readJson(join(dir, 'started.json'));
  } catch {
    return null;
  }
  if (!isObj(s) || s.schema !== 'gcg-started/1' || s.id !== name || s.kind !== 'check' || typeof s.check !== 'string' || !ID.test(s.check)) return null;
  if (Number.isNaN(momentOf(s.started))) return null;
  // The runner names a run folder from the same moment and the same check (newId): a record
  // that says another check or another moment than its folder does is not the runner's.
  const prefix = `${s.started.replace(/[-:.]/g, '')}-${s.check}-`;
  if (!name.startsWith(prefix) || !/^[0-9a-f]{6}$/.test(name.slice(prefix.length))) return null;
  return { id: name, check: s.check, started: s.started };
}

/** The milliseconds of a time written in the runner's own form, or NaN. Nothing else is compared as a time. */
function momentOf(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) return Number.NaN;
  const moment = new Date(value);
  return Number.isNaN(moment.getTime()) || moment.toISOString() !== value ? Number.NaN : moment.getTime();
}

/** When a finished run began: by its receipt, or else by the start record in its folder. NaN when neither says. */
function beganAt(receipt) {
  const own = momentOf(receipt.started);
  if (!Number.isNaN(own)) return own;
  const record = startOf(receipt.dir, receipt.id);
  return record ? momentOf(record.started) : Number.NaN;
}

function isFile(path) {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

function readRuns(root) {
  // attempts: runs of a check that began and left no receipt that can be read. untied: folders
  // that hold no receipt, no handover and no start record that says which check they were.
  const runs = { receipts: [], incomplete: [], pending: [], invalid: [], attempts: [], untied: [] };
  const folder = join(root, '.gcg', 'runs');
  if (!existsSync(folder)) return runs;
  for (const name of readdirSync(folder).sort()) {
    const dir = join(folder, name);
    let folderThere = false;
    try {
      folderThere = statSync(dir).isDirectory();
    } catch {
      // a link that leads nowhere: listed as invalid, and the other runs are still read. What
      // it led to could have been any run, so it is tied to no check.
      runs.invalid.push(name);
      runs.untied.push(name);
    }
    if (!folderThere) continue;
    const handedOver = isFile(join(dir, 'handover.json'));
    let state = null;
    if (existsSync(join(dir, 'receipt.json'))) {
      let r = null;
      try {
        r = readJson(join(dir, 'receipt.json'));
      } catch {
        // counted as invalid below
      }
      if (validReceipt(r, name)) {
        runs.receipts.push({ ...r, dir });
        continue;
      }
      runs.invalid.push(name);
      state = 'its receipt cannot be read';
    } else if (handedOver) {
      runs.pending.push(name);
      continue;
    } else if (existsSync(join(dir, 'started.json'))) {
      runs.incomplete.push(name);
      state = 'it has no receipt';
    } else {
      runs.invalid.push(name);
      state = 'it has no receipt';
    }
    // A person's report has a handover and no start record: it is no run of a check, and an
    // unreadable one is listed as before.
    if (handedOver) continue;
    const begun = startOf(dir, name);
    if (begun) runs.attempts.push({ ...begun, state });
    else runs.untied.push(name);
  }
  return runs;
}

function integrityOf(receipt) {
  let state = 'ok';
  const reasons = [];
  for (const [name, digest] of Object.entries(receipt.output ?? {})) {
    const now = hashFile(join(receipt.dir, name));
    // lstat sees a link that leads nowhere, which a plain existence test takes for nothing.
    let entry = null;
    try {
      entry = lstatSync(join(receipt.dir, name));
    } catch {
      // nothing by that name
    }
    if (!now && entry) {
      state = 'failed';
      reasons.push(`${name} is there and cannot be read as the file the receipt recorded`);
    } else if (!now) {
      if (state === 'ok') state = 'output_missing';
      reasons.push(`${name} is no longer in the run folder; the receipt holds its digest only`);
    } else if (now.sha256 !== digest.sha256) {
      state = 'failed';
      reasons.push(`${name} is not the file the receipt recorded: its digest differs`);
    }
  }
  return { state, reasons };
}

function assessObligation(root, contract, id, runs, cache, scrub) {
  const ob = contract.obligations[id];
  const check = ob.evidence === 'check' ? contract.checks[ob.check] : null;
  const all = runs.receipts
    .filter((r) => (check ? r.kind === 'check' && r.check === ob.check : r.kind === 'observation' && r.obligation === id))
    .sort((a, b) => Date.parse(a.finished) - Date.parse(b.finished) || (a.id < b.id ? -1 : 1));
  const entry = { id, requirement: ob.requirement, evidence: ob.evidence, outcome: 'not_run', receipt_outcome: null, missing_cases: [], attempt: null, applicability: 'none', integrity: 'ok', reasons: [], receipt: null, qualifications: [], earlier: [] };
  // A run of the check that began and has no receipt to read: begun no earlier than the chosen receipt's
  // run began, it is the latest attempt, and the receipt is not. By the moment each began, so
  // that a run that finishes late does not hide one begun after it. The newest such is named.
  // An attempt at the same instant counts: the records cannot say which of the two was last.
  // A finished run of the check begun after an attempt answers it, whichever receipt is chosen.
  const laterAttempt = (since) => {
    if (!check || !ATTEMPTS_COUNT) return null;
    const after = Number.isNaN(since) ? -Infinity : since;
    const answered = (a) => all.some((r) => beganAt(r) > momentOf(a.started));
    const later = runs.attempts.filter((a) => a.check === ob.check && momentOf(a.started) >= after && !answered(a)).sort((a, b) => momentOf(a.started) - momentOf(b.started) || (a.id < b.id ? -1 : 1));
    return later.length ? later[later.length - 1] : null;
  };
  const sayAttempt = (a) => `a run of the check begun at ${a.started} (${a.id}) left no receipt that can be read: ${a.state}`;
  if (all.length === 0) {
    entry.reasons.push(check ? `no receipt for the check "${ob.check}"` : 'no reported observation');
    const attempt = laterAttempt(Number.NaN);
    if (attempt) {
      entry.attempt = { id: attempt.id, started: attempt.started, state: attempt.state };
      entry.reasons.push(sayAttempt(attempt));
    }
    return entry;
  }
  const chosen = all[all.length - 1];
  const earlier = all.slice(0, -1);
  entry.outcome = chosen.outcome;
  entry.receipt_outcome = chosen.outcome;
  entry.receipt = chosen.id;
  entry.earlier = earlier.map((r) => ({ id: r.id, outcome: r.outcome }));

  const scope = [];
  if (check) {
    // A case is about what it said it was about, or else about what its check is about.
    const reported = chosen.cases ?? [];
    const about = (c) => c.subject ?? check.subject;
    if (ob.cases !== undefined) {
      for (const caseId of ob.cases) {
        const c = reported.find((x) => x.id === caseId);
        if (c && about(c) !== ob.subject) scope.push(`the case "${caseId}" is about ${about(c)}, the obligation about ${ob.subject}: evidence does not transfer`);
      }
      if (ob.subject === 'artifact' && check.artifact === undefined) scope.push('the check names no artifact, so a case about one cannot be tied to a file');
    } else if (check.subject !== ob.subject) {
      scope.push(`the check is about ${check.subject}, the obligation about ${ob.subject}: evidence does not transfer`);
    } else {
      const others = reported.filter((c) => about(c) !== ob.subject).map((c) => c.id);
      if (others.length) scope.push(`the check also reported cases about something else (${others.slice(0, 3).join(', ')}${others.length > 3 ? ', ...' : ''}): an obligation on the whole of it rests on no one thing; name the cases it rests on`);
    }
  }
  const seen = check ? chosen.environment?.observed ?? {} : chosen.environment?.reported ?? {};
  const word = check ? 'observed' : 'reported';
  // The receipt holds its values scrubbed, so what the obligation requires is scrubbed the same
  // way before the two are compared.
  for (const [rawKey, rawWant] of Object.entries(ob.environment ?? {})) {
    const key = scrub.text(rawKey);
    const want = scrub.text(rawWant);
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
    // A file measured against another: the other is part of what was measured.
    if (check.adapter === 'artifact' && policy.same_as !== undefined) {
      const other = hashFile(join(root, policy.same_as));
      const then = chosen.measurement?.same_as?.sha256 ?? null;
      // Missing then and missing now is no change: the receipt already says so in its outcome.
      if ((other?.sha256 ?? null) !== then) stale.push(`${policy.same_as}, which the file was measured against, has ${other ? 'changed' : 'gone'} since the receipt`);
    }
  }
  if (check && chosen.inputs_stable === false) stale.push('the inputs changed during the run: the receipt is about no one state of the tree');
  if (check && check.adapter !== 'artifact' && !check.builds_artifact && chosen.artifact && (chosen.artifact.before?.sha256 ?? null) !== (chosen.artifact.after?.sha256 ?? null)) {
    stale.push('the artifact changed, appeared or vanished during a run that does not build it');
  }
  // Evidence about a file is about bytes that were hashed. A run that found no file to hash, or a
  // case the receipt does not hold, is evidence about nothing.
  if (check && ob.subject === 'artifact' && !scope.length && !chosen.artifact?.after?.sha256) stale.push('the receipt hashed no file, so it is evidence about none');
  if (check && ob.cases !== undefined) {
    const held = (caseId) => (chosen.cases ?? []).find((c) => c.id === caseId);
    const missing = ob.cases.filter((caseId) => !held(caseId));
    if (missing.length) {
      stale.push(`the receipt does not hold the case${missing.length === 1 ? '' : 's'} ${missing.join(', ')}`);
      // The receipt's outcome is its own. An obligation whose cases it does not hold has not
      // been run, or not all of it: a pass about other cases is no pass here. A failure that
      // was seen in one of its cases stays a failure, whatever else is missing.
      if (CASES_MUST_BE_HELD) {
        entry.missing_cases = missing;
        const present = ob.cases.filter((caseId) => held(caseId));
        entry.outcome = present.some((caseId) => held(caseId).outcome === 'fail') ? 'fail' : present.length ? 'inconclusive' : 'not_run';
      }
    }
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
  // A receipt with no record of when its run began is older than nothing: any attempt counts.
  const chosenBegan = beganAt(chosen);
  const attempt = laterAttempt(chosenBegan);
  if (attempt) {
    entry.attempt = { id: attempt.id, started: attempt.started, state: attempt.state };
    entry.reasons.push(Number.isNaN(chosenBegan) ? `${sayAttempt(attempt)}; this receipt holds no record of when its own run began, so which of the two came last is not known` : `${sayAttempt(attempt)}; this receipt is not the latest attempt`);
    // A pass is no longer the last word. A failure, or a check not run, stays what it is.
    if (entry.outcome === 'pass') entry.outcome = 'inconclusive';
  }

  if (KEEP_QUALIFICATIONS) {
    entry.qualifications = [...(chosen.qualifications ?? [])];
    const same = (r) => (check ? r.definition_digest === chosen.definition_digest && canonical(r.inputs) === canonical(chosen.inputs) : r.artifact?.after?.sha256 === chosen.artifact?.after?.sha256);
    for (const r of earlier) {
      if (r.outcome !== chosen.outcome && same(r)) entry.qualifications.push(`runner: an earlier ${check ? 'run on the same inputs' : 'report on the same file'} ended ${r.outcome} (${r.id})`);
    }
  }
  return entry;
}

/**
 * The requirement ids of a design: the first cell, "R" and digits, of a table's data rows. Not a
 * header row (the row a separator line follows), and not a row inside a code fence, which is an
 * example of a row. A fence closes on a line of the same mark at least as long as its opener.
 */
export function requirementIds(text) {
  // The common cases of a Markdown table, read strictly: a header row with a delimiter row of
  // the same number of columns right under it, then data rows until a blank line, a line with
  // no pipe, a heading or a quotation; outer pipes optional. Nothing inside an HTML comment or a
  // code fence; a fence opens on at most three spaces of indent and closes on a line of the same
  // mark at least as long. Not a full Markdown parser: the reference says what it leaves out.
  const lines = text.replace(/<!--[\s\S]*?(?:-->|$)/g, '').split(/\r?\n/);
  const isDelimiter = (line) => /^ {0,3}\|?[ \t]*:?-+:?[ \t]*(\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/.test(line) && line.includes('-');
  const columns = (line) => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').length;
  const ids = [];
  let fence = null;
  let inTable = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const mark = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence) {
      if (mark && mark[1][0] === fence[0] && mark[1].length >= fence.length && mark[2].trim() === '') fence = null;
      continue;
    }
    if (mark) {
      fence = mark[1];
      inTable = false;
      continue;
    }
    if (!inTable) {
      const under = lines[i + 1] ?? '';
      if (line.includes('|') && isDelimiter(under) && columns(line) === columns(under)) {
        inTable = true;
        i++; // the header row is not data; the delimiter row is skipped with it
      }
      continue;
    }
    if (line.trim() === '' || !line.includes('|') || /^ {0,3}(#{1,6}[ \t]|>)/.test(line)) {
      inTable = false;
      continue;
    }
    const row = /^ {0,3}\|?[ \t]*(R\d+)[ \t]*\|/.exec(line);
    if (row && !ids.includes(row[1])) ids.push(row[1]);
  }
  return ids;
}

function coverageOf(root, contract) {
  const source = contract.requirements?.source ?? 'architecture.md';
  const used = [...new Set(Object.values(contract.obligations).map((o) => o.requirement).filter((r) => r !== null))];
  if (!existsSync(join(root, source))) return { source, coverage: null, used };
  const design = requirementIds(readFileSync(join(root, source), 'utf8'));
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
  const scrub = makeScrubber(root);
  const obligations = Object.keys(contract.obligations).map((id) => ({ ...assessObligation(root, contract, id, runs, cache, scrub), required: required.includes(id) }));
  const { source, coverage } = coverageOf(root, contract);
  const found = readPlans(root);
  const plans = found.length ? found : null;
  const open = items.filter((i) => i.state === 'open');

  const blockers = [];
  if (required.length === 0) blockers.push('the release boundary requires no obligation: nothing can be eligible');
  for (const o of obligations.filter((x) => x.required)) {
    if (o.outcome !== 'pass' || o.applicability !== 'current' || o.integrity === 'failed') {
      blockers.push(`${o.id}: outcome ${o.outcome}, evidence ${o.applicability}${o.integrity === 'failed' ? ', integrity failed' : ''}${o.missing_cases.length ? `, ${o.missing_cases.length} of its cases not in the receipt` : ''}${o.attempt ? `, a later run (${o.attempt.id}): ${o.attempt.state}` : ''}`);
    }
  }
  // A folder among the runs that says nothing of which check it was could be the latest attempt
  // at any of them.
  if (ATTEMPTS_COUNT) {
    for (const name of runs.untied) blockers.push(`the run folder ${name} holds no receipt that can be read and no record of which check it was: it could be the latest attempt at any`);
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
    // Free text is scrubbed here as it is in a receipt; ids are left as they are.
    blockers: scrub.deep(blockers),
    obligations: obligations.map((o) => ({ ...o, reasons: scrub.deep(o.reasons), qualifications: scrub.deep(o.qualifications), missing_cases: scrub.deep(o.missing_cases), attempt: scrub.deep(o.attempt) })),
    // Each receipt once, in the order the obligations first name it: a receipt many obligations
    // rest on is still one receipt to keep.
    receipts: [...new Set(obligations.filter((o) => o.required && o.receipt).map((o) => o.receipt))],
    exceptions: [],
    coverage,
    open_items: open.map((i) => ({ ...scrub.deep(i), id: i.id, obligation: i.obligation })),
    plans: plans ? scrub.deep(plans.map((p) => ({ id: p.id ?? p.file, status: p.status ?? null }))) : null,
    // A name here is a folder's, and a folder nobody but the runner should have made can still
    // be called anything.
    incomplete_runs: scrub.deep(runs.incomplete),
    pending_observations: scrub.deep(runs.pending),
    invalid_receipts: scrub.deep(runs.invalid),
    untied_runs: scrub.deep(runs.untied),
  };
}

function assess(root) {
  const now = new Date();
  const doc = { schema: 'gcg-assessment/2', id: newId(now, 'release'), ...evaluate(root) };
  mkdirSync(join(root, '.gcg', 'assessments'), { recursive: true });
  writeJsonAtomic(join(root, '.gcg', 'assessments', `${doc.id}.json`), doc);
  return doc;
}

// ---------------------------------------------------------------- text output

const cell = (s) => String(s).replaceAll('|', '/').replace(/\s+/g, ' ');

const NOTE_KINDS = [['Q', 'qualified'], ['N', null], ['H', 'earlier']];

/** The notes of one row by kind: its qualifications, its reasons, and its earlier receipts as one line. */
function rowNotes(o) {
  return { Q: o.qualifications, N: o.reasons, H: o.earlier.length ? [o.earlier.map((e) => `${e.outcome} (${e.id})`).join(', ')] : [] };
}

/** "Q1-Q3, Q5": runs of consecutive numbers under one letter. */
function labelRuns(letter, numbers) {
  const out = [];
  for (let i = 0; i < numbers.length; i++) {
    let j = i;
    while (j + 1 < numbers.length && numbers[j + 1] === numbers[j] + 1) j++;
    out.push(j > i ? `${letter}${numbers[i]}-${letter}${numbers[j]}` : `${letter}${numbers[i]}`);
    i = j;
  }
  return out.join(', ');
}

/**
 * The notes that two or more rows of one receipt carry in exactly the same words, so that the
 * table can name each by a short label and print it once underneath. Shared means the same
 * receipt and the same text: the same words under another receipt are that receipt's, and stay
 * apart. This is how the text is laid out and nothing else; the document is not changed.
 */
function sharedNotes(doc) {
  const byReceipt = new Map();
  for (const o of doc.obligations) {
    if (!o.receipt) continue;
    if (!byReceipt.has(o.receipt)) byReceipt.set(o.receipt, { rows: [], notes: new Map() });
    const group = byReceipt.get(o.receipt);
    group.rows.push(o.id);
    const mine = rowNotes(o);
    for (const [letter] of NOTE_KINDS) {
      for (const text of mine[letter]) {
        const key = `${letter}\n${text}`;
        if (!group.notes.has(key)) group.notes.set(key, { letter, text, rows: [] });
        // A row that says a thing twice is one row: shared means carried by two rows or more.
        const rows = group.notes.get(key).rows;
        if (!rows.includes(o.id)) rows.push(o.id);
      }
    }
  }
  const next = { Q: 0, N: 0, H: 0 };
  const labels = new Map(); // receipt id -> Map(kind and text -> number)
  const sections = [];
  for (const [receipt, group] of byReceipt) {
    const shared = [...group.notes.entries()].filter(([, n]) => n.rows.length > 1);
    if (!shared.length) continue;
    labels.set(receipt, new Map());
    const section = { receipt, items: [] };
    for (const [letter] of NOTE_KINDS) {
      for (const [key, n] of shared.filter(([, x]) => x.letter === letter)) {
        const number = ++next[letter];
        labels.get(receipt).set(key, number);
        section.items.push({ ...n, number, all: n.rows.length === group.rows.length });
      }
    }
    sections.push(section);
  }
  return { labels, sections };
}

function table(doc) {
  // Under the table a note is one line of a list: a line break would end it, and nothing else
  // in it is touched. (A table cell also has to give up its pipes and runs of spaces.)
  const oneLine = (s) => String(s).replace(/[\r\n]+/g, ' ');
  const { labels, sections } = sharedNotes(doc);
  const lines = [];
  lines.push(`# Evidence: the ${doc.boundary} boundary`);
  lines.push('');
  lines.push(`Observe mode: this ${doc.id ? 'assessment' : 'status'} blocks nothing and authorizes nothing.`);
  lines.push(`Decision: ${doc.decision} (eligible: ${doc.eligible})`);
  lines.push('');
  lines.push('| Obligation | Requirement | Needed | Outcome | Evidence | Receipt | Notes |');
  lines.push('|---|---|---|---|---|---|---|');
  for (const o of doc.obligations) {
    const mine = rowNotes(o);
    const known = labels.get(o.receipt) ?? new Map();
    const refs = [];
    const own = [];
    for (const [letter, word] of NOTE_KINDS) {
      const numbers = [];
      for (const text of mine[letter]) {
        const number = known.get(`${letter}\n${text}`);
        if (number === undefined) own.push(word ? `${word}: ${text}` : text);
        else if (!numbers.includes(number)) numbers.push(number);
      }
      if (numbers.length) refs.push(labelRuns(letter, numbers.sort((a, b) => a - b)));
    }
    const notes = [...refs, ...own];
    lines.push(`| ${cell(o.id)} | ${o.requirement ?? '-'} | ${o.required ? 'yes' : 'no'} | ${o.outcome}${o.receipt_outcome && o.receipt_outcome !== o.outcome ? ` (receipt: ${o.receipt_outcome})` : ''} | ${o.applicability}${o.integrity === 'ok' ? '' : `, integrity ${o.integrity}`} | ${o.receipt ?? '-'} | ${cell(notes.join('; ') || '-')} |`);
  }
  lines.push('');
  if (sections.length) {
    lines.push('Notes that rows of one receipt share, each printed once (Q a qualification, N a reason, H earlier receipts of the same check or obligation):');
    for (const s of sections) {
      lines.push('', `Receipt ${s.receipt}:`);
      for (const n of s.items) {
        const word = NOTE_KINDS.find(([letter]) => letter === n.letter)[1];
        lines.push(`- ${n.letter}${n.number}${word ? `, ${word}` : ''} (${n.all ? `all ${n.rows.length} rows of this receipt` : `rows ${n.rows.join(', ')}`}): ${oneLine(n.text)}`);
      }
    }
    lines.push('');
  }
  if (doc.coverage) {
    lines.push(`Requirements with an obligation: ${doc.coverage.covered.join(', ') || 'none'}.`);
    lines.push(doc.coverage.manual.length
      ? `Requirements with no obligation: ${doc.coverage.manual.join(', ')}. Whether they were verified by hand is outside this ${doc.id ? 'assessment' : 'status'}: see the design and the closeout.`
      : 'Requirements with no obligation: none.');
    if (doc.coverage.unknown.length) lines.push(`Requirement ids the design does not have: ${doc.coverage.unknown.join(', ')}.`);
  }
  if (doc.blockers.length) {
    lines.push('');
    lines.push('Why the decision is not ready:');
    for (const b of doc.blockers) lines.push(`- ${b}`);
  }
  for (const [label, list] of [['Incomplete runs', doc.incomplete_runs], ['Observations awaiting a report', doc.pending_observations], ['Receipts that could not be read', doc.invalid_receipts], ['Run folders that name no check', doc.untied_runs]]) {
    if (list.length) lines.push('', `${label}: ${list.join(', ')}.`);
  }
  if (doc.open_items.length) {
    lines.push('', 'Open items:');
    for (const i of doc.open_items) lines.push(`- ${i.id} (${i.owner}; blocks ${i.blocks.join(', ') || 'nothing'}): ${i.question} Resolves by: ${i.resolves_by}`);
  }
  // Where the document is, from the run that wrote it: nobody has to look for the newest file.
  lines.push('', doc.id ? `Assessment saved: .gcg/assessments/${doc.id}.json` : 'Nothing saved: a status writes no assessment.');
  return lines.join('\n');
}

// ---------------------------------------------------------------- the command line

function parseArgs(argv) {
  const opts = { positional: [], env: [], root: '.', json: false };
  const valued = ['root', 'artifact', 'report', 'outcome', 'by', 'source', 'boundary', 'mode'];
  const given = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--json') opts.json = true;
    else if (arg === '--env') {
      if (argv[i + 1] === undefined || argv[i + 1].startsWith('--')) throw new ConfigError('--env needs a value');
      opts.env.push(argv[++i]);
      given.push('env');
    } else if (arg.startsWith('--')) {
      const name = arg.slice(2);
      if (!valued.includes(name)) throw new ConfigError(`unknown option ${arg}`);
      // Another option is not a value: "--source --json" is a --source with nothing after it.
      if (argv[i + 1] === undefined || argv[i + 1].startsWith('--')) throw new ConfigError(`${arg} needs a value`);
      opts[name] = argv[++i];
      given.push(name);
    } else opts.positional.push(arg);
  }
  // An option that belongs to another command is refused: ignoring it would let a command
  // answer a question it was not asked.
  const own = { run: [], record: ['artifact', 'report', 'outcome', 'by', 'source', 'env'], assess: ['boundary', 'mode'], status: [] }[opts.positional[0]];
  for (const name of given) {
    if (name !== 'root' && own && !own.includes(name)) throw new ConfigError(`--${name} is not an option of "${opts.positional[0]}"`);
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
      // What the check printed is shown, as it would be had it been run by hand: a line that
      // qualifies a pass must not end up only in a log nobody opens. The end of it, when long.
      const shown = [];
      for (const log of ['stdout.log', 'stderr.log']) {
        let lines = [];
        try {
          lines = readFileSync(join(root, '.gcg', 'runs', receipt.id, log), 'utf8').replace(/\r?\n$/, '').split(/\r?\n/);
        } catch {
          // an artifact check has no log
        }
        if (lines.length === 1 && lines[0] === '') continue;
        if (lines.length > 200) shown.push(`[${log}: the last 200 of ${lines.length} lines; all of it is in .gcg/runs/${receipt.id}/${log}]`);
        shown.push(...lines.slice(-200));
      }
      const text = `${shown.length ? `${shown.join('\n')}\n` : ''}${receipt.outcome}  ${receipt.check}  ${receipt.reasons.join('; ')}\nreceipt .gcg/runs/${receipt.id}/receipt.json`;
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
      const doc = command === 'assess' ? assess(root) : { schema: 'gcg-status/2', ...evaluate(root) };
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
