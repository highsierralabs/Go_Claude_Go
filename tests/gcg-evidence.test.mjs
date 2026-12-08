// Tests for the evidence harness runner, harness/gcg-evidence.mjs.   node --test tests/
//
// Written from harness/evidence-harness.md (the authority) and the harness proposal's
// fixture table F01-F22, without reading the runner. F10, F11 and F12 belong to a later
// unit and are not here. Each test assembles a build in a temp folder: the runner and
// plans-check.mjs in scripts/, the helpers in tests/fixtures/gcg-evidence/ as checks/,
// a contract, a design file and a plan, then runs the runner with --root and --json.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { homedir, hostname, tmpdir, userInfo } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..');
const RUNNER = join(repo, 'harness', 'gcg-evidence.mjs');
const PLANS_CHECK = join(repo, '.claude', 'skills', 'go-claude-go', 'scripts', 'plans-check.mjs');
const FIXTURES = join(here, 'fixtures', 'gcg-evidence');
const HEX64 = /^[0-9a-f]{64}$/;
const T = { timeout: 60000 };

// ---------------------------------------------------------------------------- helpers

const sha256 = (data) => createHash('sha256').update(data).digest('hex');
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function plan(id, status) {
  return ['---', `id: ${id}`, 'title: A task', `status: ${status}`, 'depends_on: []', 'owns: []', 'reads: [architecture.md]', 'updated: 2026-12-08', '---', '', `# ${id}`, ''].join('\n');
}

function design(...ids) {
  return ['# Design', '', '| Id | Requirement |', '|---|---|', ...ids.map((id) => `| ${id} | something the build must do |`), ''].join('\n');
}

const DEFAULT_INPUTS = { code: { include: ['src/**', 'checks/**', 'package-lock.json'], exclude: ['src/README.md'] } };

function proc(args, extra = {}) {
  return { adapter: 'process', run: ['node', ...args], timeout_s: 10, inputs: ['code'], subject: 'source', ...extra };
}
const passCheck = (extra = {}) => proc(['checks/exit.mjs', '0'], extra);
function resultCheck(specPath, policy, extra = {}) {
  return { adapter: 'result', run: ['node', 'checks/result.mjs', specPath], timeout_s: 10, inputs: ['code'], subject: 'source', policy, ...extra };
}
function artifactCheck(artifact, policy, extra = {}) {
  return { adapter: 'artifact', subject: 'artifact', artifact, ...(policy ? { policy } : {}), ...extra };
}
function obligation(check, extra = {}) {
  return { requirement: 'R1', owner: 'orchestrator', evidence: 'check', check, subject: 'source', ...extra };
}
function observation(extra = {}) {
  return { requirement: 'R1', owner: 'operator', evidence: 'observation', subject: 'artifact', ...extra };
}

/** A contract. By default each check gets an obligation `<check>-ok`, and the release requires all of them. */
function contract({ checks = { unit: passCheck() }, obligations, requires, inputs = DEFAULT_INPUTS, extra = {} } = {}) {
  obligations ??= Object.fromEntries(Object.entries(checks).map(([id, c]) => [`${id}-ok`, obligation(id, { subject: c.subject })]));
  requires ??= Object.keys(obligations);
  return { schema: 'gcg-contract/1', inputs, checks, obligations, boundaries: { release: { requires } }, ...extra };
}

const RESULT = (cases, extra = {}) => ({ schema: 'gcg-result/1', cases, ...extra });
const spec = (write, extra = {}) => JSON.stringify({ write, ...extra });

const BASE_FILES = {
  'architecture.md': design('R1'),
  'plans/T00-foundation.md': plan('T00-foundation', 'done'),
  'src/a.js': 'export const a = 1;\n',
  'src/b.js': 'export const b = 2;\n',
  'src/README.md': '# notes about src, excluded from the input set\n',
  'docs/notes.md': '# outside every input set\n',
  'docs/RUN_LOG.md': '# run log\n',
  'package-lock.json': '{ "lockfileVersion": 3 }\n',
};

function put(root, rel, data) {
  mkdirSync(dirname(join(root, rel)), { recursive: true });
  writeFileSync(join(root, rel), data);
}

/** A build in a new temp folder. `files` adds to or replaces the base files; null leaves one out. */
function makeBuild({ contract: c = contract(), files = {}, runner } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'gcg-evidence-'));
  try {
    put(root, 'scripts/gcg-evidence.mjs', runner ?? readFileSync(RUNNER));
    put(root, 'scripts/plans-check.mjs', readFileSync(PLANS_CHECK));
    cpSync(FIXTURES, join(root, 'checks'), { recursive: true });
    const all = { ...BASE_FILES, '.gcg/contract.json': c === null ? null : typeof c === 'string' ? c : JSON.stringify(c, null, 2) + '\n', ...files };
    for (const [rel, data] of Object.entries(all)) if (data !== null) put(root, rel, data);
    return root;
  } catch (e) {
    rmSync(root, { recursive: true, force: true });
    throw e;
  }
}

async function withBuild(opts, fn) {
  const root = makeBuild(opts);
  try {
    return await fn(root);
  } finally {
    rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
}

function parsed(code, out, err) {
  let json;
  try {
    json = JSON.parse(out);
  } catch {
    json = undefined;
  }
  return { code, json, out, err, why: `exit ${code}\n--- stdout\n${out}\n--- stderr\n${err}` };
}

/** Starts the runner without waiting. Standard input is closed, so nothing can wait on it. */
function start(root, args, { json = true, script = join(root, 'scripts', 'gcg-evidence.mjs'), cwd = root } = {}) {
  const argv = [script, ...args, '--root', root, ...(json ? ['--json'] : [])];
  const child = spawn(process.execPath, argv, { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  let err = '';
  child.stdout.setEncoding('utf8').on('data', (d) => (out += d));
  child.stderr.setEncoding('utf8').on('data', (d) => (err += d));
  const guard = setTimeout(() => child.kill(), 30000);
  const done = new Promise((resolve) => {
    child.on('error', (e) => {
      clearTimeout(guard);
      resolve(parsed(null, out, String(e)));
    });
    child.on('close', (code) => {
      clearTimeout(guard);
      resolve(parsed(code, out, err));
    });
  });
  return { child, done };
}

const gcg = (root, ...args) => start(root, args).done;
const assess = (root, ...more) => gcg(root, 'assess', '--boundary', 'release', ...more);

async function assessOk(root) {
  const a = await assess(root);
  assert.equal(a.code, 0, a.why);
  assert.equal(a.json?.schema, 'gcg-assessment/1', a.why);
  return a.json;
}

async function runCheck(root, id, code) {
  const r = await gcg(root, 'run', id);
  assert.equal(r.code, code, r.why);
  assert.ok(r.json, r.why);
  return r.json;
}

/** An obligation entry from an assessment, whether `obligations` is a list or keyed by id. */
function ob(doc, id) {
  const list = Array.isArray(doc?.obligations) ? doc.obligations : Object.entries(doc?.obligations ?? {}).map(([k, v]) => ({ id: k, ...v }));
  const found = list.find((o) => o.id === id);
  assert.ok(found, `obligation ${id} in ${JSON.stringify(doc, null, 1)}`);
  return found;
}

function outputEntry(receipt, name) {
  const o = receipt.output;
  if (Array.isArray(o)) return o.find((e) => e.name === name || e.path === name || e.file === name);
  return o?.[name];
}

const runsDir = (root) => join(root, '.gcg', 'runs');
const runIds = (root) => (existsSync(runsDir(root)) ? readdirSync(runsDir(root)) : []);
const receiptOnDisk = (root, id) => JSON.parse(readFileSync(join(runsDir(root), id, 'receipt.json'), 'utf8'));
const assessmentFiles = (root) => (existsSync(join(root, '.gcg', 'assessments')) ? readdirSync(join(root, '.gcg', 'assessments')) : []);

/** The run folder a `record` handover made: the one with handover.json and no receipt. */
function pendingRun(root, before) {
  const ids = runIds(root).filter((id) => !before.includes(id) && existsSync(join(runsDir(root), id, 'handover.json')));
  assert.equal(ids.length, 1, `one new run folder with handover.json, found ${JSON.stringify(ids)}`);
  return ids[0];
}

async function handover(root, obligationId, artifact, env = []) {
  const before = runIds(root);
  const r = await gcg(root, 'record', obligationId, '--artifact', artifact, ...env.flatMap((e) => ['--env', e]));
  assert.equal(r.code, 0, r.why);
  assert.ok(r.json, r.why);
  return pendingRun(root, before);
}

async function report(root, runId, outcome, env = []) {
  const r = await gcg(root, 'record', '--report', runId, '--outcome', outcome, '--by', 'operator', '--source', 'docs/RUN_LOG.md', ...env.flatMap((e) => ['--env', e]));
  assert.equal(r.code, 0, r.why);
  assert.ok(r.json, r.why);
  return r.json;
}

/** Exit 2 with {"error": "..."}, and nothing that reads as a pass or an eligible release. */
function expectError(r, label) {
  assert.equal(r.code, 2, `${label}: ${r.why}`);
  assert.equal(typeof r.json?.error, 'string', `${label}: ${r.why}`);
  assert.doesNotMatch(r.out, /"eligible"\s*:\s*true/, label);
  assert.doesNotMatch(r.out, /"outcome"\s*:\s*"pass"/, label);
}

function alive(pid) {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === 'EPERM';
  }
}

function killQuietly(pid) {
  try {
    if (pid) process.kill(pid);
  } catch {
    // already gone
  }
}

function readPid(root, rel) {
  const file = join(root, rel);
  return existsSync(file) ? Number(readFileSync(file, 'utf8')) : 0;
}

async function waitFor(pred, ms, what) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (pred()) return;
    await delay(25);
  }
  assert.fail(`timed out waiting for: ${what}`);
}

/** Every key and string value in a JSON value. */
function strings(value, out = []) {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) for (const v of value) strings(v, out);
  else if (value && typeof value === 'object')
    for (const [k, v] of Object.entries(value)) {
      out.push(k);
      strings(v, out);
    }
  return out;
}

/** The runner with the line marked `// mutation-point: <name>` switched from true to false. */
function mutated(name) {
  const marker = `// mutation-point: ${name}`;
  const lines = readFileSync(RUNNER, 'utf8').split('\n');
  const hits = lines.flatMap((line, i) => (line.includes(marker) ? [i] : []));
  assert.equal(hits.length, 1, `exactly one line is marked "${marker}"`);
  const line = lines[hits[0]];
  const cut = line.indexOf(marker);
  const code = line.slice(0, cut);
  assert.match(code, /\btrue\b/, `the line marked "${marker}" holds true: ${line}`);
  lines[hits[0]] = code.replace(/\btrue\b/g, 'false') + line.slice(cut);
  return lines.join('\n');
}

// F04's changed-source scenario, shared with its mutation test.
async function changedSourceScenario(root) {
  const r = await gcg(root, 'run', 'unit');
  assert.equal(r.code, 0, r.why);
  put(root, 'src/a.js', 'export const a = 2;\n');
  return { run: r.json, a: await assessOk(root) };
}

// F08's qualification scenario, shared with its mutation test.
const F08_CONTRACT = contract({
  checks: { views: resultCheck('specs/views.json', { required_cases: ['view-roof'], permitted_qualifications: ['software-fallback'] }) },
});
const F08_ATTEMPTS = [
  { outcome: 'fail', note: 'gpu: 1 pixel differs' },
  { outcome: 'pass', note: 'software' },
];
const F08_FILES = {
  'specs/views.json': spec(RESULT([{ id: 'view-roof', outcome: 'pass', qualifications: ['software-fallback'], attempts: F08_ATTEMPTS }])),
};
async function qualificationScenario(root) {
  const r = await gcg(root, 'run', 'views');
  const a = await assess(root);
  return { r, a };
}
/** The F08 expectation: the qualification and the attempts reach the receipt, and the qualification the assessment. */
function f08Holds(receipt, entry) {
  const q = 'view-roof: software-fallback';
  return (
    Array.isArray(receipt?.qualifications) &&
    receipt.qualifications.includes(q) &&
    JSON.stringify(receipt?.cases?.find((c) => c.id === 'view-roof')?.attempts) === JSON.stringify(F08_ATTEMPTS) &&
    Array.isArray(entry?.qualifications) &&
    entry.qualifications.includes(q)
  );
}

// ------------------------------------------------------------------------------ tests

describe('gcg-evidence', { concurrency: 4 }, () => {
  test('F01: a required check with no receipt is not_run, and the release is blocked', T, () =>
    withBuild({}, async (root) => {
      const a = await assessOk(root);
      const o = ob(a, 'unit-ok');
      assert.equal(o.outcome, 'not_run');
      assert.equal(o.applicability, 'none');
      assert.equal(o.required, true);
      assert.deepEqual(o.earlier, []);
      assert.equal(a.decision, 'blocked');
      assert.equal(a.eligible, false);
      assert.ok(a.blockers.length > 0, 'the blockers say why');
      assert.deepEqual(a.receipts, []);
    }));

  test('F01: an obligation the release does not require is listed but does not block', T, () =>
    withBuild(
      { contract: contract({ checks: { unit: passCheck(), extra: passCheck() }, requires: ['unit-ok'] }) },
      async (root) => {
        await runCheck(root, 'unit', 0);
        const a = await assessOk(root);
        const extra = ob(a, 'extra-ok');
        assert.equal(extra.required, false);
        assert.equal(extra.outcome, 'not_run');
        assert.equal(a.decision, 'ready', JSON.stringify(a.blockers));
      },
    ));

  test('assess --mode enforce is not built in this version and exits 2', T, () =>
    withBuild({}, async (root) => {
      await runCheck(root, 'unit', 0);
      expectError(await assess(root, '--mode', 'enforce'), 'enforce');
      const observe = await assess(root, '--mode', 'observe');
      assert.equal(observe.code, 0, observe.why);
      assert.equal(observe.json.mode, 'observe');
    }));

  test('F02: a nonzero exit is a fail, whatever the output and the result file say', T, () =>
    withBuild(
      {
        contract: contract({
          checks: {
            claims: resultCheck('specs/claims.json', { required_cases: ['a'] }),
            says: proc(['checks/exit.mjs', '1', 'ALL TESTS PASSED']),
          },
        }),
        files: { 'specs/claims.json': spec(RESULT([{ id: 'a', outcome: 'pass' }]), { exit: 1, stdout: 'ALL TESTS PASSED' }) },
      },
      async (root) => {
        const claims = await runCheck(root, 'claims', 1);
        assert.equal(claims.outcome, 'fail');
        assert.equal(claims.termination.exit, 1);
        assert.ok(claims.reasons.length > 0);
        assert.deepEqual(
          claims.cases.map((c) => [c.id, c.outcome]),
          [['a', 'pass']],
          'a valid result file is still read, so its cases reach the receipt',
        );
        const says = await runCheck(root, 'says', 1);
        assert.equal(says.outcome, 'fail');
        const a = await assessOk(root);
        assert.equal(ob(a, 'claims-ok').outcome, 'fail');
        assert.equal(ob(a, 'says-ok').outcome, 'fail');
        assert.equal(a.decision, 'blocked');
        assert.equal(a.eligible, false);
      },
    ));

  test('F03: exit zero with a missing, malformed or incomplete result file is inconclusive', T, () => {
    const ok = { id: 'a', outcome: 'pass' };
    const cases = {
      'no-file': null,
      'not-json': 'this is not json {',
      'other-schema': { schema: 'gcg-result/2', cases: [ok] },
      'bad-outcome': RESULT([{ id: 'a', outcome: 'ok' }]),
      'cases-not-list': RESULT('a'),
      'duplicate-ids': RESULT([ok, ok]),
      'bad-attempt': RESULT([{ ...ok, attempts: [{ outcome: 'skip' }] }]),
      'env-not-string': RESULT([ok], { environment: { gpu: 1 } }),
      'missing-case': RESULT([{ id: 'b', outcome: 'pass' }]),
      'skipped-case': RESULT([{ id: 'a', outcome: 'skip' }]),
      'unpermitted-qualification': RESULT([{ ...ok, qualifications: ['software-fallback'] }]),
    };
    const checks = {};
    const files = {};
    for (const [name, write] of Object.entries(cases)) {
      checks[name] = resultCheck(`specs/${name}.json`, { required_cases: ['a'] });
      files[`specs/${name}.json`] = spec(write);
    }
    return withBuild({ contract: contract({ checks }), files }, async (root) => {
      for (const name of Object.keys(cases)) {
        const r = await gcg(root, 'run', name);
        assert.equal(r.code, 1, `${name}: ${r.why}`);
        assert.equal(r.json?.outcome, 'inconclusive', `${name}: ${r.why}`);
        assert.ok(r.json.reasons.length > 0, `${name}: reasons`);
      }
      const a = await assessOk(root);
      for (const name of Object.keys(cases)) assert.equal(ob(a, `${name}-ok`).outcome, 'inconclusive', name);
      assert.equal(a.eligible, false);
    });
  });

  test('outcome rules: the artifact adapter measures the file', T, () => {
    const body = '<html>release</html>\n';
    return withBuild(
      {
        contract: contract({
          checks: {
            missing: artifactCheck('dist/none.html'),
            big: artifactCheck('dist/app.html', { max_bytes: 3 }),
            differs: artifactCheck('dist/app.html', { same_as: 'docs/other.html' }),
            'no-twin': artifactCheck('dist/app.html', { same_as: 'docs/absent.html' }),
            good: artifactCheck('dist/app.html', { max_bytes: 10000, same_as: 'docs/release/app.html' }),
          },
        }),
        files: { 'dist/app.html': body, 'docs/release/app.html': body, 'docs/other.html': '<html>other</html>\n' },
      },
      async (root) => {
        assert.equal((await runCheck(root, 'missing', 1)).outcome, 'inconclusive');
        assert.equal((await runCheck(root, 'big', 1)).outcome, 'fail');
        assert.equal((await runCheck(root, 'differs', 1)).outcome, 'fail');
        assert.equal((await runCheck(root, 'no-twin', 1)).outcome, 'inconclusive');
        const good = await runCheck(root, 'good', 0);
        assert.equal(good.outcome, 'pass');
        assert.equal(good.adapter, 'artifact');
        assert.equal(good.measurement.bytes, Buffer.byteLength(body));
        assert.equal(good.measurement.sha256, sha256(body));
        assert.ok(JSON.stringify(good.measurement.same_as).includes(sha256(body)), JSON.stringify(good.measurement));
        assert.equal(good.artifact.path, 'dist/app.html');
        assert.deepEqual(good.artifact.before, { sha256: sha256(body), bytes: Buffer.byteLength(body) });
      },
    );
  });

  describe('F04: a change to what a receipt covers makes it stale, and the receipt stays', { concurrency: 4 }, () => {
    const checks = { unit: passCheck(), cases: resultCheck('specs/ok.json', { required_cases: ['a'] }) };
    const files = { 'specs/ok.json': spec(RESULT([{ id: 'a', outcome: 'pass' }])) };
    const both = ['unit-ok', 'cases-ok'];
    const scenarios = {
      'a changed source file': { change: (root) => put(root, 'src/a.js', 'export const a = 2;\n'), stale: both },
      'an added file': { change: (root) => put(root, 'src/c.js', 'export const c = 3;\n'), stale: both },
      'a deleted file': { change: (root) => unlinkSync(join(root, 'src/b.js')), stale: both },
      'a renamed file': { change: (root) => renameSync(join(root, 'src/b.js'), join(root, 'src/b2.js')), stale: both },
      'a changed lockfile': { change: (root) => put(root, 'package-lock.json', '{ "lockfileVersion": 3, "x": 1 }\n'), stale: both },
      'a changed check script': { change: (root) => put(root, 'checks/exit.mjs', readFileSync(join(root, 'checks/exit.mjs'), 'utf8') + '// edited\n'), stale: both },
      'a changed check definition': {
        change: (root) => put(root, '.gcg/contract.json', JSON.stringify(contract({ checks: { ...checks, unit: passCheck({ timeout_s: 11 }) } }))),
        stale: ['unit-ok'],
      },
      'a changed policy': {
        change: (root) =>
          put(root, '.gcg/contract.json', JSON.stringify(contract({ checks: { ...checks, cases: resultCheck('specs/ok.json', { required_cases: ['a'], permitted_qualifications: ['x'] }) } }))),
        stale: ['cases-ok'],
      },
    };
    for (const [name, { change, stale }] of Object.entries(scenarios)) {
      test(`F04: ${name}`, T, () =>
        withBuild({ contract: contract({ checks }), files }, async (root) => {
          const ids = { 'unit-ok': (await runCheck(root, 'unit', 0)).id, 'cases-ok': (await runCheck(root, 'cases', 0)).id };
          const fresh = await assessOk(root);
          for (const id of both) assert.equal(ob(fresh, id).applicability, 'current', `${id} before the change`);
          change(root);
          const a = await assessOk(root);
          for (const id of both) {
            const o = ob(a, id);
            assert.equal(o.outcome, 'pass', `${id}: the outcome is kept`);
            assert.equal(o.receipt, ids[id], `${id}: the old receipt is the one assessed`);
            assert.ok(existsSync(join(runsDir(root), ids[id], 'receipt.json')), `${id}: the old receipt is still on disk`);
            assert.equal(o.applicability, stale.includes(id) ? 'stale' : 'current', `${id}: ${JSON.stringify(o.reasons)}`);
            if (stale.includes(id)) assert.ok(o.reasons.length > 0, `${id}: reasons say why`);
          }
          assert.equal(a.decision, 'blocked');
          assert.equal(a.eligible, false);
        }));
    }
  });

  test('F05: a change outside every input set, or to an excluded file, leaves the evidence current', T, () =>
    withBuild({}, async (root) => {
      await runCheck(root, 'unit', 0);
      put(root, 'docs/notes.md', '# changed\n');
      put(root, 'docs/new.md', '# added\n');
      put(root, 'src/README.md', '# excluded, changed\n');
      const a = await assessOk(root);
      assert.equal(ob(a, 'unit-ok').applicability, 'current', JSON.stringify(ob(a, 'unit-ok').reasons));
      assert.equal(a.decision, 'ready', JSON.stringify(a.blockers));
      assert.equal(a.eligible, true);
    }));

  test('F06: an artifact that changes after verification no longer satisfies an exact-artifact obligation', T, () => {
    const body = '<html>candidate</html>\n';
    return withBuild(
      {
        contract: contract({
          checks: { file: artifactCheck('dist/app.html', { max_bytes: 10000 }) },
          obligations: {
            exact: obligation('file', { subject: 'artifact', artifact: 'dist/app.html' }),
            copy: obligation('file', { subject: 'artifact', artifact: 'docs/release/app.html' }),
          },
        }),
        files: { 'dist/app.html': body, 'docs/release/app.html': body },
      },
      async (root) => {
        await runCheck(root, 'file', 0);
        let a = await assessOk(root);
        assert.equal(ob(a, 'exact').applicability, 'current');
        assert.equal(ob(a, 'copy').applicability, 'current', 'another file with the same bytes is the same artifact');
        assert.equal(a.decision, 'ready', JSON.stringify(a.blockers));

        put(root, 'docs/release/app.html', '<html>edited release</html>\n');
        a = await assessOk(root);
        assert.equal(ob(a, 'copy').applicability, 'stale');
        assert.equal(ob(a, 'exact').applicability, 'current');
        assert.equal(a.eligible, false);

        put(root, 'dist/app.html', '<html>rebuilt</html>\n');
        a = await assessOk(root);
        assert.equal(ob(a, 'exact').applicability, 'stale');
        assert.equal(ob(a, 'exact').outcome, 'pass', 'the outcome is kept');

        unlinkSync(join(root, 'dist/app.html'));
        a = await assessOk(root);
        assert.equal(ob(a, 'exact').applicability, 'stale', 'a missing artifact');
        assert.equal(a.eligible, false);
      },
    );
  });

  test('F07: inputs that change during the run make the receipt stale and qualified', T, () =>
    withBuild({ contract: contract({ checks: { edits: proc(['checks/touch.mjs', 'src/a.js', '// changed during the run\n']) } }) }, async (root) => {
      const r = await runCheck(root, 'edits', 0);
      assert.equal(r.outcome, 'pass');
      assert.equal(r.inputs_stable, false);
      assert.notEqual(r.inputs.code.before.digest, r.inputs.code.after.digest);
      assert.ok(r.qualifications.some((q) => q.startsWith('runner: ')), JSON.stringify(r.qualifications));
      const a = await assessOk(root);
      const o = ob(a, 'edits-ok');
      assert.equal(o.applicability, 'stale', JSON.stringify(o.reasons));
      assert.ok(o.qualifications.some((q) => q.startsWith('runner: ')));
      assert.equal(a.decision, 'blocked');
    }));

  test('F07: an artifact that changes during a run that does not build it is stale; one that builds it is not', T, () =>
    withBuild(
      {
        contract: contract({
          checks: {
            stray: proc(['checks/touch.mjs', 'dist/app.html', '<!-- touched -->\n'], { subject: 'artifact', artifact: 'dist/app.html' }),
            builder: proc(['checks/touch.mjs', 'dist/built.html', '<!-- built -->\n'], { subject: 'artifact', artifact: 'dist/built.html', builds_artifact: true }),
          },
          obligations: {
            'stray-ok': obligation('stray', { subject: 'artifact', artifact: 'dist/app.html' }),
            'builder-ok': obligation('builder', { subject: 'artifact', artifact: 'dist/built.html' }),
          },
        }),
        files: { 'dist/app.html': '<html>a</html>\n', 'dist/built.html': '<html>b</html>\n' },
      },
      async (root) => {
        const stray = await runCheck(root, 'stray', 0);
        assert.notEqual(stray.artifact.before.sha256, stray.artifact.after.sha256);
        assert.ok(stray.qualifications.some((q) => q.startsWith('runner: ')), JSON.stringify(stray.qualifications));
        const builder = await runCheck(root, 'builder', 0);
        assert.notEqual(builder.artifact.before.sha256, builder.artifact.after.sha256);
        assert.deepEqual(builder.qualifications.filter((q) => q.startsWith('runner: ')), [], 'a check that builds its artifact may change it');
        const a = await assessOk(root);
        assert.equal(ob(a, 'stray-ok').applicability, 'stale', JSON.stringify(ob(a, 'stray-ok').reasons));
        assert.equal(ob(a, 'builder-ok').applicability, 'current', JSON.stringify(ob(a, 'builder-ok').reasons));
      },
    ));

  test('F08: a pass after a failed attempt keeps its attempts and its permitted qualification', T, () =>
    withBuild({ contract: F08_CONTRACT, files: F08_FILES }, async (root) => {
      const { r, a } = await qualificationScenario(root);
      assert.equal(r.code, 0, r.why);
      assert.equal(r.json.outcome, 'pass');
      assert.deepEqual(r.json.cases.find((c) => c.id === 'view-roof').attempts, F08_ATTEMPTS);
      assert.ok(r.json.qualifications.includes('view-roof: software-fallback'), JSON.stringify(r.json.qualifications));
      assert.equal(a.code, 0, a.why);
      const o = ob(a.json, 'views-ok');
      assert.equal(o.outcome, 'pass');
      assert.equal(o.applicability, 'current');
      assert.ok(o.qualifications.includes('view-roof: software-fallback'), JSON.stringify(o.qualifications));
      assert.ok(f08Holds(r.json, o));
      assert.equal(a.json.decision, 'ready', JSON.stringify(a.json.blockers));
    }));

  test('F08: a fail then a pass on the same inputs keeps the fail under earlier, and the runner qualifies the pass', T, () =>
    withBuild({ contract: contract({ checks: { flaky: proc(['checks/flaky.mjs', 'scratch/count.txt']) } }) }, async (root) => {
      const first = await runCheck(root, 'flaky', 1);
      assert.equal(first.outcome, 'fail');
      const second = await runCheck(root, 'flaky', 0);
      assert.equal(second.outcome, 'pass');
      assert.notEqual(first.id, second.id);
      assert.equal(first.inputs.code.after.digest, second.inputs.code.after.digest, 'both runs saw the same inputs');
      const a = await assessOk(root);
      const o = ob(a, 'flaky-ok');
      assert.equal(o.outcome, 'pass');
      assert.equal(o.receipt, second.id);
      assert.equal(o.earlier.length, 1, JSON.stringify(o.earlier));
      assert.ok(JSON.stringify(o.earlier[0]).includes(first.id), JSON.stringify(o.earlier));
      assert.equal(o.earlier[0].outcome, 'fail');
      assert.ok(o.qualifications.some((q) => q.startsWith('runner: ')), JSON.stringify(o.qualifications));
      assert.ok(existsSync(join(runsDir(root), first.id, 'receipt.json')), 'the failed receipt is not deleted');
    }));

  test('F09: evidence about another subject, or without the observed environment, is out of scope', T, () => {
    const hw = { renderer_class: 'hardware' };
    const pass = (env) => spec(RESULT([{ id: 'a', outcome: 'pass' }], { environment: env }));
    return withBuild(
      {
        contract: contract({
          checks: {
            'harness-run': passCheck({ subject: 'harness' }),
            'requested-only': passCheck({ subject: 'artifact', artifact: 'dist/app.html', requested: hw }),
            'observed-soft': resultCheck('specs/soft.json', { required_cases: ['a'] }, { subject: 'artifact', artifact: 'dist/app.html' }),
            'observed-hard': resultCheck('specs/hard.json', { required_cases: ['a'] }, { subject: 'artifact', artifact: 'dist/app.html' }),
          },
          obligations: Object.fromEntries(
            ['harness-run', 'requested-only', 'observed-soft', 'observed-hard'].map((id) => [`${id}-ok`, obligation(id, { subject: 'artifact', environment: hw })]),
          ),
        }),
        files: { 'dist/app.html': '<html></html>\n', 'specs/soft.json': pass({ renderer_class: 'software' }), 'specs/hard.json': pass(hw) },
      },
      async (root) => {
        await runCheck(root, 'harness-run', 0);
        const requested = await runCheck(root, 'requested-only', 0);
        assert.deepEqual(requested.environment.requested, hw);
        assert.equal(requested.environment.observed?.renderer_class, undefined, 'requested is never recorded as observed');
        await runCheck(root, 'observed-soft', 0);
        const hard = await runCheck(root, 'observed-hard', 0);
        assert.deepEqual(hard.environment.observed, hw);
        let a = await assessOk(root);
        assert.equal(ob(a, 'harness-run-ok').applicability, 'out_of_scope', 'subject harness for an artifact obligation');
        assert.equal(ob(a, 'requested-only-ok').applicability, 'out_of_scope', 'requested but not observed');
        assert.equal(ob(a, 'observed-soft-ok').applicability, 'out_of_scope', 'observed otherwise');
        assert.equal(ob(a, 'observed-hard-ok').applicability, 'current', JSON.stringify(ob(a, 'observed-hard-ok').reasons));
        assert.equal(a.eligible, false);

        put(root, 'src/a.js', 'export const a = 9;\n');
        a = await assessOk(root);
        assert.equal(ob(a, 'harness-run-ok').applicability, 'out_of_scope', 'out of scope comes before stale');
        assert.equal(ob(a, 'observed-hard-ok').applicability, 'stale');
      },
    );
  });

  test('F14: a missing output file is reported and still counts; a changed one fails integrity', T, () =>
    withBuild({ contract: contract({ checks: { unit: passCheck(), other: passCheck() } }) }, async (root) => {
      const unit = await runCheck(root, 'unit', 0);
      const other = await runCheck(root, 'other', 0);
      const otherLog = join(runsDir(root), other.id, 'stdout.log');
      const kept = readFileSync(otherLog);
      assert.equal(outputEntry(other, 'stdout.log')?.sha256, sha256(kept), 'the receipt holds the log digest');
      assert.ok(HEX64.test(outputEntry(unit, 'stderr.log')?.sha256 ?? ''), 'stderr.log is listed too');

      unlinkSync(join(runsDir(root), unit.id, 'stdout.log'));
      writeFileSync(otherLog, Buffer.concat([kept, Buffer.from('tampered\n')]));
      let a = await assessOk(root);
      const u = ob(a, 'unit-ok');
      assert.equal(u.integrity, 'output_missing');
      assert.equal(u.outcome, 'pass');
      assert.equal(u.applicability, 'current');
      assert.equal(ob(a, 'other-ok').integrity, 'failed');
      assert.equal(a.decision, 'blocked');
      assert.equal(a.eligible, false);

      writeFileSync(otherLog, kept);
      a = await assessOk(root);
      assert.equal(ob(a, 'other-ok').integrity, 'ok');
      assert.equal(ob(a, 'unit-ok').integrity, 'output_missing');
      assert.equal(a.decision, 'ready', `a missing log alone does not block: ${JSON.stringify(a.blockers)}`);
    }));

  test('F15: a blocked or unparsable plan, or a blocking open item, blocks; assess still exits 0', T, () =>
    withBuild({ files: { 'plans/T01-ui.md': plan('T01-ui', 'blocked') } }, async (root) => {
      await runCheck(root, 'unit', 0);
      let a = await assessOk(root);
      assert.equal(a.decision, 'blocked');
      assert.ok(a.plans.some((p) => p.id === 'T01-ui' && p.status === 'blocked'), JSON.stringify(a.plans));
      assert.ok(a.blockers.length > 0);

      put(root, 'plans/T01-ui.md', plan('T01-ui', 'in-progress'));
      assert.equal((await assessOk(root)).decision, 'blocked', 'in-progress');

      put(root, 'plans/T01-ui.md', plan('T01-ui', 'abandoned'));
      a = await assessOk(root);
      assert.equal(a.decision, 'ready', `abandoned: ${JSON.stringify(a.blockers)}`);

      put(root, 'plans/T02-api.md', '# no frontmatter\n');
      assert.equal((await assessOk(root)).decision, 'blocked', 'a plan that does not parse');
      unlinkSync(join(root, 'plans/T02-api.md'));

      const item = { id: 'OI-01', obligation: 'unit-ok', question: 'Not run on the phone.', evidence: 'Desktop only.', resolves_by: 'Run it on the phone.', owner: 'operator', blocks: ['release'], state: 'open' };
      const items = (...list) => JSON.stringify({ schema: 'gcg-open-items/1', items: list });
      put(root, '.gcg/open-items.json', items(item));
      a = await assessOk(root);
      assert.equal(a.decision, 'blocked');
      assert.deepEqual(a.open_items.map((i) => i.id), ['OI-01']);

      put(root, '.gcg/open-items.json', items({ ...item, blocks: ['wave-2'] }));
      assert.equal((await assessOk(root)).decision, 'ready', 'an open item that blocks something else');

      put(root, '.gcg/open-items.json', items({ ...item, state: 'resolved', resolution: 'Ran on the phone.' }, { ...item, id: 'OI-02', state: 'deferred', destination: 'v2' }));
      a = await assessOk(root);
      assert.deepEqual(a.open_items, []);
      assert.equal(a.decision, 'ready', JSON.stringify(a.blockers));
    }));

  test('F15: a pending observation is listed and its obligation is not yet met', T, () =>
    withBuild(
      { contract: contract({ obligations: { phone: observation({ artifact: 'dist/app.html' }) } }), files: { 'dist/app.html': '<html></html>\n' } },
      async (root) => {
        const id = await handover(root, 'phone', 'dist/app.html');
        const a = await assessOk(root);
        assert.deepEqual(a.pending_observations, [id]);
        assert.equal(ob(a, 'phone').outcome, 'not_run');
        assert.equal(a.decision, 'blocked');
      },
    ));

  test('F15: a build with no plans reports plans as null', T, () =>
    withBuild({ files: { 'plans/T00-foundation.md': null } }, async (root) => {
      await runCheck(root, 'unit', 0);
      const a = await assessOk(root);
      assert.equal(a.plans, null);
      assert.equal(a.decision, 'ready', `no plan is undone: ${JSON.stringify(a.blockers)}`);
    }));

  test('F16: a wrong root is exit 2 for every command, and --root wins over the current folder', T, async () => {
    const empty = mkdtempSync(join(tmpdir(), 'gcg-evidence-empty-'));
    try {
      await withBuild({}, async (root) => {
        const script = join(root, 'scripts', 'gcg-evidence.mjs');
        for (const args of [['run', 'unit'], ['assess', '--boundary', 'release'], ['status'], ['record', 'unit-ok', '--artifact', 'src/a.js']]) {
          expectError(await start(empty, args, { script, cwd: root }).done, `wrong root: ${args[0]}`);
        }
        assert.deepEqual(readdirSync(empty), [], 'nothing is written to a wrong root');
      });
    } finally {
      rmSync(empty, { recursive: true, force: true });
    }
  });

  test('F16: a malformed contract is exit 2 for run and assess, never a pass', T, async () => {
    const base = contract();
    const clone = () => JSON.parse(JSON.stringify(base));
    const variants = {
      'not JSON': '{ "schema": "gcg-contract/1", ',
      'an unknown top-level key': { ...clone(), extra: true },
      'an unknown key in a check': (() => { const c = clone(); c.checks.unit.timout_s = 5; return c; })(),
      'an unknown key in an obligation': (() => { const c = clone(); c.obligations['unit-ok'].evidense = 'check'; return c; })(),
      'an unknown key in an input set': (() => { const c = clone(); c.inputs.code.exclud = []; return c; })(),
      'a .. in an include glob': (() => { const c = clone(); c.inputs.code.include.push('../outside/**'); return c; })(),
      'a .. in a cwd': (() => { const c = clone(); c.checks.unit.cwd = '../elsewhere'; return c; })(),
      'a backslash in an artifact': (() => { const c = clone(); c.checks.unit.subject = 'artifact'; c.checks.unit.artifact = 'dist\\app.html'; return c; })(),
      'a check naming an unknown input set': (() => { const c = clone(); c.checks.unit.inputs = ['nope']; return c; })(),
      'an obligation naming an unknown check': (() => { const c = clone(); c.obligations['unit-ok'].check = 'nope'; return c; })(),
      'an id that breaks the pattern': (() => { const c = clone(); c.checks['bad id'] = passCheck(); return c; })(),
      'a timeout of zero': (() => { const c = clone(); c.checks.unit.timeout_s = 0; return c; })(),
      'an empty include': (() => { const c = clone(); c.inputs.code.include = []; return c; })(),
    };
    await Promise.all(
      Object.entries(variants).map(([name, c]) =>
        withBuild({ contract: c }, async (root) => {
          expectError(await gcg(root, 'run', 'unit'), `${name}: run`);
          assert.deepEqual(runIds(root), [], `${name}: a configuration error leaves no run folder`);
          expectError(await assess(root), `${name}: assess`);
          expectError(await gcg(root, 'status'), `${name}: status`);
        }),
      ),
    );
  });

  test('F16: an unknown id is exit 2', T, () =>
    withBuild({ contract: contract({ checks: { unit: passCheck() }, obligations: { 'unit-ok': obligation('unit'), phone: observation() } }) }, async (root) => {
      expectError(await gcg(root, 'run', 'no-such-check'), 'run');
      expectError(await gcg(root, 'record', 'no-such-obligation', '--artifact', 'src/a.js'), 'record');
      expectError(await gcg(root, 'record', '--report', '20261208T000000Z-unit-abcdef', '--outcome', 'pass', '--by', 'operator', '--source', 'docs/RUN_LOG.md'), 'record --report');
      expectError(await gcg(root, 'record', 'phone', '--artifact', '../outside.html'), 'record with a .. path');
    }));

  test('F16: an executable that cannot be started is exit 2, never a pass', T, () =>
    withBuild({ contract: contract({ checks: { ghost: { ...passCheck(), run: ['gcg-no-such-program-7f3a', '--version'] } } }) }, async (root) => {
      const r = await gcg(root, 'run', 'ghost');
      expectError(r, 'missing executable');
      // It was an attempt, so its receipt is written and printed beside the error.
      assert.equal(r.json.receipt?.outcome, 'inconclusive', r.why);
      assert.ok(r.json.receipt.termination.spawn_error, 'the receipt records the spawn error');
      const ids = runIds(root);
      assert.equal(ids.length, 1, JSON.stringify(ids));
      assert.deepEqual(receiptOnDisk(root, ids[0]), r.json.receipt);
      const a = await assessOk(root);
      assert.notEqual(ob(a, 'ghost-ok').outcome, 'pass');
      assert.equal(a.eligible, false);
    }));

  test('F17: positive control: every required obligation passes and is current, so the decision is ready', T, () =>
    withBuild({ contract: contract({ checks: { unit: passCheck({ requested: { renderer: 'gpu' } }) } }) }, async (root) => {
      const r = await runCheck(root, 'unit', 0);
      assert.equal(r.schema, 'gcg-receipt/1');
      assert.equal(r.kind, 'check');
      assert.equal(r.check, 'unit');
      assert.equal(r.adapter, 'process');
      assert.equal(r.outcome, 'pass');
      assert.match(r.id, /-unit-[0-9a-f]{6}$/);
      assert.deepEqual(runIds(root), [r.id]);
      assert.deepEqual(receiptOnDisk(root, r.id), r, 'standard output is the receipt on disk');
      assert.ok(existsSync(join(runsDir(root), r.id, 'started.json')));
      for (const k of ['definition_digest', 'policy_digest', 'contract_digest']) assert.match(r[k], HEX64, k);
      assert.equal(r.contract_digest, sha256(readFileSync(join(root, '.gcg/contract.json'))));
      assert.deepEqual(r.command, ['node', 'checks/exit.mjs', '0']);
      assert.equal(r.cwd, '.');
      assert.equal(r.termination.exit, 0);
      assert.equal(r.termination.timed_out, false);
      assert.equal(typeof r.duration_ms, 'number');
      assert.ok(Date.parse(r.finished) >= Date.parse(r.started));
      assert.equal(r.inputs.code.before.digest, r.inputs.code.after.digest);
      assert.equal(r.inputs_stable, true);
      assert.deepEqual(r.environment.requested, { renderer: 'gpu' });
      assert.deepEqual(r.environment.observed, {});
      assert.equal(r.environment.runner.platform, process.platform);
      assert.equal(r.environment.runner.arch, process.arch);
      assert.ok(String(r.environment.runner.node).includes(process.version.replace(/^v/, '')), JSON.stringify(r.environment.runner));
      assert.equal(r.git, null, 'the temp build is not a repository');
      assert.equal(outputEntry(r, 'stdout.log').sha256, sha256(readFileSync(join(runsDir(root), r.id, 'stdout.log'))));
      assert.deepEqual(r.qualifications, []);

      const a = await assessOk(root);
      assert.equal(a.decision, 'ready', JSON.stringify(a.blockers));
      assert.equal(a.eligible, true);
      assert.deepEqual(a.blockers, []);
      assert.deepEqual(a.receipts, [r.id]);
      assert.equal(a.boundary, 'release');
      assert.equal(a.mode, 'observe');
      assert.equal(a.enforced, false);
      assert.deepEqual(a.exceptions, []);
      const o = ob(a, 'unit-ok');
      assert.deepEqual([o.outcome, o.applicability, o.integrity, o.receipt, o.required, o.evidence, o.requirement], ['pass', 'current', 'ok', r.id, true, 'check', 'R1']);
      assert.deepEqual(assessmentFiles(root), [`${a.id}.json`]);
      assert.deepEqual(JSON.parse(readFileSync(join(root, '.gcg', 'assessments', `${a.id}.json`), 'utf8')), a);

      const s = await gcg(root, 'status');
      assert.equal(s.code, 0, s.why);
      assert.equal(s.json.schema, 'gcg-status/1');
      assert.equal('id' in s.json, false);
      assert.equal(s.json.decision, 'ready');
      assert.deepEqual(assessmentFiles(root), [`${a.id}.json`], 'status writes nothing');

      const text = await start(root, ['assess', '--boundary', 'release'], { json: false }).done;
      assert.equal(text.code, 0, text.why);
      assert.match(text.out, /^\|.*\|$/m, 'assess prints a Markdown table without --json');
    }));

  test('F17: an empty release boundary is never eligible', T, () =>
    withBuild({ contract: contract({ requires: [] }) }, async (root) => {
      await runCheck(root, 'unit', 0);
      const a = await assess(root);
      assert.ok(!(a.code === 0 && a.json?.eligible === true), a.why);
      if (a.code === 0) assert.equal(a.json.decision, 'blocked');
    }));

  test('F18: a plan marked done without its check run is not evidence', T, () =>
    withBuild(
      {
        contract: contract({ checks: { unit: passCheck(), e2e: passCheck() } }),
        files: {
          'plans/T01-e2e.md': plan('T01-e2e', 'done'),
          '.gcg/runs/20261208T000000Z-e2e-abcdef/started.json': '{}\n',
          '.gcg/runs/20261208T000000Z-e2e-abcdef/receipt.json': '{ "outcome": "pass", "check": "e2e" }\n',
        },
      },
      async (root) => {
        await runCheck(root, 'unit', 0);
        const a = await assessOk(root);
        const o = ob(a, 'e2e-ok');
        assert.equal(o.outcome, 'not_run', 'a hand-written receipt is not counted');
        assert.ok(a.invalid_receipts.includes('20261208T000000Z-e2e-abcdef'), JSON.stringify(a.invalid_receipts));
        assert.equal(a.decision, 'blocked');
        assert.equal(a.eligible, false);
      },
    ));

  test('F21: requirement ids in the contract and not the design, and the reverse, are reported', T, () =>
    withBuild(
      {
        contract: contract({
          checks: { unit: passCheck() },
          obligations: { 'unit-ok': obligation('unit'), ghost: obligation('unit', { requirement: 'R9' }), general: obligation('unit', { requirement: null }) },
        }),
        files: { 'architecture.md': design('R1', 'R2') },
      },
      async (root) => {
        await runCheck(root, 'unit', 0);
        let a = await assessOk(root);
        assert.ok(a.coverage.covered.includes('R1'), JSON.stringify(a.coverage));
        assert.ok(a.coverage.manual.includes('R2'), 'a design requirement with no obligation is manual, not dropped');
        assert.ok(!a.coverage.manual.includes('R1'));
        assert.deepEqual(a.coverage.unknown, ['R9']);
        for (const list of Object.values(a.coverage)) assert.ok(!list.includes(null) && !list.includes('null'), JSON.stringify(a.coverage));
        assert.equal(a.decision, 'blocked', 'an unknown requirement blocks');

        put(root, '.gcg/contract.json', JSON.stringify(contract({ checks: { unit: passCheck() }, obligations: { 'unit-ok': obligation('unit') } })));
        a = await assessOk(root);
        assert.deepEqual(a.coverage.unknown, []);
        assert.ok(a.coverage.manual.includes('R2'));
        assert.equal(a.decision, 'ready', `manual coverage does not block: ${JSON.stringify(a.blockers)}`);

        unlinkSync(join(root, 'architecture.md'));
        a = await assessOk(root);
        assert.equal(a.decision, 'blocked', 'a missing design file blocks');
      },
    ));

  test('F21: requirements.source names the design file', T, () =>
    withBuild(
      {
        contract: contract({ extra: { requirements: { source: 'docs/design.md' } } }),
        files: { 'docs/design.md': design('R1', 'R5'), 'architecture.md': design('R1', 'R7') },
      },
      async (root) => {
        await runCheck(root, 'unit', 0);
        const a = await assessOk(root);
        assert.ok(a.coverage.manual.includes('R5'), JSON.stringify(a.coverage));
        assert.ok(!a.coverage.manual.includes('R7'), 'architecture.md is not read when another source is named');
      },
    ));

  test('F22: an observation of one artifact does not satisfy an obligation on another, and is kept', T, () =>
    withBuild(
      {
        contract: contract({ obligations: { phone: observation({ artifact: 'dist/app.html', environment: { device: 'phone' } }) } }),
        files: { 'dist/app.html': '<html>release B</html>\n', 'dist/candidate-a.html': '<html>candidate A</html>\n' },
      },
      async (root) => {
        const a1 = await handover(root, 'phone', 'dist/candidate-a.html', ['device=phone']);
        const rec = await report(root, a1, 'pass');
        assert.equal(rec.kind, 'observation');
        assert.equal(rec.outcome, 'pass');
        assert.ok(JSON.stringify(rec.artifact).includes('dist/candidate-a.html'), JSON.stringify(rec.artifact));
        assert.ok(JSON.stringify(rec.artifact).includes(sha256('<html>candidate A</html>\n')));
        assert.deepEqual(rec.environment.reported, { device: 'phone' });
        assert.equal(rec.observation.by, 'operator');
        assert.equal(rec.observation.source, 'docs/RUN_LOG.md');
        assert.equal(typeof rec.observation.handed_over, 'string');
        assert.equal(typeof rec.observation.reported, 'string');
        let a = await assessOk(root);
        let o = ob(a, 'phone');
        assert.equal(o.outcome, 'pass');
        assert.equal(o.applicability, 'stale', JSON.stringify(o.reasons));
        assert.equal(o.evidence, 'observation');
        assert.ok(existsSync(join(runsDir(root), a1, 'receipt.json')));
        assert.equal(a.eligible, false);

        // The release file itself, but the device was never reported: out of scope.
        const b1 = await handover(root, 'phone', 'dist/app.html');
        await report(root, b1, 'pass');
        a = await assessOk(root);
        o = ob(a, 'phone');
        assert.equal(o.applicability, 'out_of_scope', JSON.stringify(o.reasons));
        assert.ok(JSON.stringify(o.earlier).includes(a1), 'the first observation is kept under earlier');

        // The release file, the device given at the handover: current.
        const c1 = await handover(root, 'phone', 'dist/app.html', ['device=phone']);
        const c = await report(root, c1, 'pass');
        assert.deepEqual(c.environment.reported, { device: 'phone' }, 'the --env values of the handover reach the receipt');
        a = await assessOk(root);
        o = ob(a, 'phone');
        assert.equal(o.receipt, c1);
        assert.equal(o.applicability, 'current', JSON.stringify(o.reasons));
        assert.equal(a.decision, 'ready', JSON.stringify(a.blockers));
      },
    ));

  test('positive control: process, result, artifact and observation evidence together give ready', T, () => {
    const body = '<html>the release</html>\n';
    return withBuild(
      {
        contract: contract({
          checks: {
            gate: passCheck(),
            suite: resultCheck('specs/suite.json', { required_cases: ['view-roof', 'view-street'], permitted_qualifications: ['software-fallback'] }, { requested: { renderer: 'gpu' } }),
            'release-file': artifactCheck('docs/release/app.html', { max_bytes: 10000, same_as: 'dist/app.html' }),
          },
          obligations: {
            'gate-green': obligation('gate', { requirement: 'R1' }),
            'suite-pass': obligation('suite', { requirement: 'R2' }),
            'release-file-is-the-build': obligation('release-file', { requirement: 'R3', owner: 'operator', subject: 'artifact', artifact: 'docs/release/app.html' }),
            phone: observation({ requirement: 'R4', artifact: 'docs/release/app.html', environment: { device: 'phone' } }),
          },
        }),
        files: {
          'architecture.md': design('R1', 'R2', 'R3', 'R4'),
          'dist/app.html': body,
          'docs/release/app.html': body,
          'specs/suite.json': spec(RESULT([{ id: 'view-roof', outcome: 'pass' }, { id: 'view-street', outcome: 'pass' }], { environment: { renderer_class: 'hardware' } })),
        },
      },
      async (root) => {
        const gate = await runCheck(root, 'gate', 0);
        const suite = await runCheck(root, 'suite', 0);
        assert.deepEqual(suite.environment.observed, { renderer_class: 'hardware' });
        assert.deepEqual(suite.environment.requested, { renderer: 'gpu' });
        assert.equal(outputEntry(suite, 'result.json').sha256, sha256(readFileSync(join(runsDir(root), suite.id, 'result.json'))));
        const file = await runCheck(root, 'release-file', 0);
        const pending = await handover(root, 'phone', 'docs/release/app.html', ['device=phone']);
        const obs = await report(root, pending, 'pass');
        assert.equal(obs.id, pending, 'the observation receipt has the handover run id');
        assert.equal(receiptOnDisk(root, pending).kind, 'observation');
        const a = await assessOk(root);
        assert.equal(a.decision, 'ready', JSON.stringify(a.blockers));
        assert.equal(a.eligible, true);
        for (const id of ['gate-green', 'suite-pass', 'release-file-is-the-build', 'phone']) {
          const o = ob(a, id);
          assert.deepEqual([o.outcome, o.applicability, o.integrity], ['pass', 'current', 'ok'], `${id}: ${JSON.stringify(o.reasons)}`);
        }
        assert.deepEqual([...a.receipts].sort(), [gate.id, suite.id, file.id, pending].sort());
        for (const r of ['R1', 'R2', 'R3', 'R4']) {
          assert.ok(a.coverage.covered.includes(r), r);
          assert.ok(!a.coverage.manual.includes(r), r);
        }
        assert.deepEqual(a.coverage.unknown, []);
        assert.deepEqual(a.incomplete_runs, []);
        assert.deepEqual(a.pending_observations, []);
        assert.deepEqual(a.invalid_receipts, []);
        assert.deepEqual(a.open_items, []);
      },
    );
  });

  test('F19: the receipt names no absolute path, host or account, though the check wrote them', T, () =>
    withBuild({ contract: contract({ checks: { leak: { ...resultCheck('unused', { required_cases: ['leak'] }), run: ['node', 'checks/leak.mjs'] } } }) }, async (root) => {
      const r = await runCheck(root, 'leak', 0);
      assert.equal(r.outcome, 'pass');
      const raw = readFileSync(join(runsDir(root), r.id, 'receipt.json'), 'utf8');
      const win = process.platform === 'win32';
      const norm = (s) => (win ? s.toLowerCase() : s);
      const paths = [root, realpathSync.native(root), homedir()].flatMap((p) => [p, p.replaceAll('\\', '/')]);
      const names = [hostname(), userInfo().username].filter((n) => n.length >= 3);
      const check = (label, doc, needles) => {
        for (const s of strings(doc)) {
          for (const n of needles) assert.ok(!norm(s).includes(norm(n)), `${label} still holds a machine-specific value in: ${s.slice(0, 40)}...`);
          assert.doesNotMatch(s, /\b[A-Za-z]:[\\/]/, `${label} holds a drive-letter path`);
        }
      };
      check('the receipt', JSON.parse(raw), [...paths, ...names]);
      for (const n of [...paths, ...names]) assert.ok(!norm(raw).includes(norm(JSON.stringify(n).slice(1, -1))), 'the receipt file, as text');
      assert.ok(r.scrubbed > 0, 'the scrub counted its replacements');
      assert.equal(r.environment.observed.host, '<host>');
      assert.equal(r.environment.observed.user, '<user>');
      assert.ok(existsSync(join(runsDir(root), r.id, 'stdout.log')), 'the unscrubbed log stays in the run folder');
      for (const name of ['started.json', 'inputs.json']) {
        const f = join(runsDir(root), r.id, name);
        if (existsSync(f)) check(name, JSON.parse(readFileSync(f, 'utf8')), paths);
      }
      const a = await assessOk(root);
      check('the assessment', a, paths);
      check('the assessment file', JSON.parse(readFileSync(join(root, '.gcg', 'assessments', `${a.id}.json`), 'utf8')), paths);
    }));
});

// The tests below start processes that outlive a check or end mid-run; they run one at a time.
describe('gcg-evidence: processes', () => {
  test('F13: two runs at once; one runner ends mid-run; the other receipt is whole, the ended one is incomplete', T, () =>
    withBuild(
      { contract: contract({ checks: { slow: proc(['checks/sleep.mjs', '1500', 'scratch/slow.pid']), victim: proc(['checks/sleep.mjs', '8000', 'scratch/victim.pid']) } }) },
      async (root) => {
        const runners = [];
        try {
          const slow = start(root, ['run', 'slow']);
          const victim = start(root, ['run', 'victim']);
          runners.push(slow.child, victim.child);
          const victimEnded = new Promise((resolve) => victim.child.on('exit', resolve));
          await waitFor(() => existsSync(join(root, 'scratch/slow.pid')) && existsSync(join(root, 'scratch/victim.pid')), 15000, 'both checks to start');
          victim.child.kill('SIGKILL');
          await victimEnded;
          const s = await slow.done;
          assert.equal(s.code, 0, s.why);
          assert.equal(s.json.outcome, 'pass');
          assert.match(s.json.id, /-slow-[0-9a-f]{6}$/);
          assert.deepEqual(receiptOnDisk(root, s.json.id), s.json, 'the completed receipt is whole');

          const ids = runIds(root);
          assert.equal(ids.length, 2, JSON.stringify(ids));
          const victimId = ids.find((id) => /-victim-[0-9a-f]{6}$/.test(id));
          assert.ok(victimId, JSON.stringify(ids));
          assert.ok(existsSync(join(runsDir(root), victimId, 'started.json')));
          assert.equal(existsSync(join(runsDir(root), victimId, 'receipt.json')), false);
          killQuietly(readPid(root, 'scratch/victim.pid'));

          const a = await assessOk(root);
          assert.deepEqual(a.incomplete_runs, [victimId]);
          assert.equal(ob(a, 'victim-ok').outcome, 'not_run', 'an incomplete run is not counted');
          assert.equal(ob(a, 'slow-ok').outcome, 'pass');
          assert.ok(!a.receipts.includes(victimId));
          assert.equal(a.decision, 'blocked');
        } finally {
          for (const c of runners) if (c.exitCode === null && c.signalCode === null) c.kill('SIGKILL');
          killQuietly(readPid(root, 'scratch/slow.pid'));
          killQuietly(readPid(root, 'scratch/victim.pid'));
          await delay(200);
        }
      },
    ));

  test('F16: a timeout is inconclusive and exit 1, and the check is ended', T, () =>
    withBuild({ contract: contract({ checks: { hang: proc(['checks/sleep.mjs', '15000', 'scratch/hang.pid'], { timeout_s: 1 }) } }) }, async (root) => {
      try {
        const r = await runCheck(root, 'hang', 1);
        assert.equal(r.outcome, 'inconclusive');
        assert.equal(r.termination.timed_out, true);
        const pid = readPid(root, 'scratch/hang.pid');
        assert.ok(pid, 'the check started');
        await waitFor(() => !alive(pid), 1000, 'the timed-out check to be gone');
        const a = await assessOk(root);
        assert.equal(ob(a, 'hang-ok').outcome, 'inconclusive');
        assert.equal(a.eligible, false);
      } finally {
        killQuietly(readPid(root, 'scratch/hang.pid'));
        await delay(200);
      }
    }));

  test('F20: a timeout ends the whole tree the check started, and nothing else', T, () =>
    withBuild({ contract: contract({ checks: { tree: proc(['checks/tree.mjs', 'check', 'scratch/tree'], { timeout_s: 2 }) } }) }, async (root) => {
      const sibling = spawn(process.execPath, [join(root, 'checks', 'sleep.mjs'), '20000'], { stdio: 'ignore' });
      const roles = ['check', 'child', 'sleeper'];
      const pids = () => Object.fromEntries(roles.map((role) => [role, readPid(root, `scratch/tree-${role}.pid`)]));
      try {
        const r = await runCheck(root, 'tree', 1);
        const p = pids();
        for (const role of roles) assert.ok(p[role], `the ${role} started before the timeout`);
        assert.equal(r.outcome, 'inconclusive');
        assert.equal(r.termination.timed_out, true);
        const end = Date.now() + 1000;
        while (Date.now() < end && roles.some((role) => alive(p[role]))) await delay(25);
        assert.deepEqual(roles.filter((role) => alive(p[role])), [], 'processes of the tree left running');
        assert.ok(alive(sibling.pid), 'a process outside the tree is untouched');
      } finally {
        for (const pid of Object.values(pids())) killQuietly(pid);
        sibling.kill();
        await delay(200);
      }
    }));
});

describe('gcg-evidence: mutation tests', () => {
  test('mutation: with freshness switched off, the F04 changed-source scenario is no longer stale', T, () =>
    withBuild({ runner: mutated('freshness') }, async (root) => {
      const { a } = await changedSourceScenario(root);
      assert.notEqual(ob(a, 'unit-ok').applicability, 'stale', 'the fixture fails when the safeguard is off');
    }));

  test('mutation: the same scenario with the real runner is stale (the control)', T, () =>
    withBuild({}, async (root) => {
      const { a } = await changedSourceScenario(root);
      assert.equal(ob(a, 'unit-ok').applicability, 'stale');
    }));

  test('mutation: with qualifications switched off, the F08 qualification scenario fails', T, () =>
    withBuild({ contract: F08_CONTRACT, files: F08_FILES, runner: mutated('qualifications') }, async (root) => {
      const { r, a } = await qualificationScenario(root);
      assert.notEqual(r.code, 2, `the mutated runner still runs: ${r.why}`);
      assert.equal(a.code, 0, a.why);
      assert.equal(f08Holds(r.json, ob(a.json, 'views-ok')), false, 'the fixture fails when the safeguard is off');
    }));
});

// Added when the first suite was reconciled with the runner: the one case where the specification
// was unclear and has since been made explicit, and three parts the first suite left uncovered.
describe('gcg-evidence: reconciliation', () => {
  test('F16: an input set that matches no file stops a run, and at an assessment is never eligible', T, () => {
    const c = contract();
    c.inputs.code.include = ['nothing-here/**'];
    return withBuild({ contract: c }, async (root) => {
      expectError(await gcg(root, 'run', 'unit'), 'run');
      assert.deepEqual(runIds(root), [], 'a configuration error leaves no run folder');
      const a = await assessOk(root);
      assert.equal(ob(a, 'unit-ok').outcome, 'not_run');
      assert.equal(a.eligible, false);
    });
  });

  test('F04: evidence taken on an input set that later matches no file is stale, not an error', T, () => {
    const c = contract();
    c.inputs.code.include = ['lib/**'];
    return withBuild({ contract: c, files: { 'lib/x.js': 'export const x = 1;\n' } }, async (root) => {
      await runCheck(root, 'unit', 0);
      rmSync(join(root, 'lib'), { recursive: true, force: true });
      const a = await assessOk(root);
      assert.equal(ob(a, 'unit-ok').applicability, 'stale');
      assert.equal(a.eligible, false);
    });
  });

  test('fingerprints: the glob dialect, and the folders that are never read', T, () => {
    const c = contract();
    c.inputs.code = { include: ['**/*.js', 'lib/', 'conf/{a,b}.json', 'checks/**'], exclude: ['**/skip.js'] };
    const files = {
      'lib/deep/data.txt': 'one\n',
      'conf/a.json': '{}\n',
      'conf/c.json': '{}\n',
      'src/skip.js': '// excluded\n',
      'node_modules/dep/index.js': '// a dependency: the lockfile stands for it\n',
      '.git/hooks/sample.js': '// git internals\n',
    };
    return withBuild({ contract: c, files }, async (root) => {
      await runCheck(root, 'unit', 0);
      const applies = async () => ob(await assessOk(root), 'unit-ok').applicability;
      assert.equal(await applies(), 'current');

      // Matched by a "**" glob, yet never read; and files no glob names.
      put(root, 'node_modules/dep/index.js', '// changed\n');
      put(root, '.git/hooks/sample.js', '// changed\n');
      put(root, 'src/skip.js', '// changed\n');
      put(root, 'conf/c.json', '{ "c": 1 }\n');
      put(root, 'docs/notes.md', '# changed\n');
      assert.equal(await applies(), 'current', 'never-read folders, an excluded file and unnamed files change nothing');

      const cases = { 'lib/deep/data.txt': 'two\n', 'conf/a.json': '{ "a": 1 }\n', 'SRC/A.js': null };
      for (const [path, text] of Object.entries(cases)) {
        const original = path === 'SRC/A.js' ? readFileSync(join(root, 'src/a.js')) : readFileSync(join(root, path));
        const target = path === 'SRC/A.js' ? 'src/a.js' : path;
        put(root, target, text ?? 'export const a = 3;\n');
        assert.equal(await applies(), 'stale', `${path}: a "folder/" glob, a brace glob and a "**" glob each see their file change`);
        put(root, target, original);
        assert.equal(await applies(), 'current', `${path}: restored bytes give the same fingerprint`);
      }
    });
  });

  test('F19: a path outside the root and the home folder is replaced by its form', T, () => {
    // Built from parts, so this file holds no path of its own.
    const drive = ['Q', ':', '\\', 'cache', '\\', 'browsers', '\\', 'chromium-1248'].join('');
    const rooted = ['', 'opt', 'tools', 'bin', 'thing'].join('/');
    const result = RESULT([{ id: 'only', outcome: 'pass', attempts: [{ outcome: 'pass', note: `cache at ${drive}, tool at ${rooted}, served at /dev/?view=high, ratio 3/4` }] }], {
      environment: { cache: drive, tool: rooted },
    });
    return withBuild({ contract: contract({ checks: { paths: resultCheck('specs/paths.json', { required_cases: ['only'] }) } }), files: { 'specs/paths.json': spec(result) } }, async (root) => {
      const r = await runCheck(root, 'paths', 0);
      assert.equal(r.environment.observed.cache, '<path>');
      assert.equal(r.environment.observed.tool, '<path>');
      const note = r.cases[0].attempts[0].note;
      assert.equal(note, 'cache at <path>, tool at <path>, served at /dev/?view=high, ratio 3/4', 'paths go; a one-segment URL path and a fraction stay');
      assert.ok(r.scrubbed >= 4, `the scrub counted its replacements: ${r.scrubbed}`);
      assert.deepEqual(r.command, ['node', 'checks/result.mjs', 'specs/paths.json'], 'a relative path in the command is left as written');
    });
  });

  test('F14: a result file changed after the run fails integrity', T, () =>
    withBuild({ contract: contract({ checks: { views: resultCheck('specs/v.json', { required_cases: ['v'] }) } }), files: { 'specs/v.json': spec(RESULT([{ id: 'v', outcome: 'pass' }])) } }, async (root) => {
      const r = await runCheck(root, 'views', 0);
      const file = join(runsDir(root), r.id, 'result.json');
      assert.equal(outputEntry(r, 'result.json')?.sha256, sha256(readFileSync(file)), 'the receipt holds the result file digest');
      writeFileSync(file, JSON.stringify(RESULT([{ id: 'v', outcome: 'pass' }, { id: 'extra', outcome: 'pass' }])));
      const a = await assessOk(root);
      assert.equal(ob(a, 'views-ok').integrity, 'failed');
      assert.equal(a.eligible, false);
    }));
});

describe("gcg-evidence: the staged files meet the skill's bundled-file rules", () => {
  const harness = join(repo, 'harness');
  const walk = (dir, base = '') =>
    readdirSync(dir).flatMap((name) => {
      const full = join(dir, name);
      const rel = base ? `${base}/${name}` : name;
      return statSync(full).isDirectory() ? walk(full, rel) : [rel];
    });
  const files = walk(harness);

  test('plain ASCII plus the section sign, LF line endings', () => {
    assert.ok(files.includes('gcg-evidence.mjs'), 'the runner is staged');
    for (const file of files) {
      const text = readFileSync(join(harness, file), 'utf8');
      for (let i = 0; i < text.length; i++) {
        const c = text.charCodeAt(i);
        const ok = c === 10 || (c >= 32 && c < 127) || c === 0xa7;
        assert.ok(ok, `${file}: character U+${c.toString(16).padStart(4, '0')} at offset ${i}`);
      }
    }
  });

  test('nothing names a home folder, a drive or a private address', () => {
    const patterns = [/[A-Za-z]:\\/, /\/Users\/[A-Za-z]/, /\/home\/[a-z]/, /\b100\.\d+\.\d+\.\d+\b/, /\.ts\.net\b/];
    for (const file of files) {
      const text = readFileSync(join(harness, file), 'utf8');
      for (const re of patterns) assert.doesNotMatch(text, re, `${file} matches ${re}`);
    }
  });
});
