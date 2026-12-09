// Tests for the evidence harness runner, the skill's scripts/gcg-evidence.mjs.   node --test tests/
//
// The first 45 were written from the skill's references/evidence-harness.md (the authority) and
// the harness proposal's fixture table F01-F22, without reading the runner. F10, F11 and F12 belong
// to a later unit and are not here. The bundled-file rules for the runner, the reference and the
// templates are in skill.test.mjs. Each test assembles a build in a temp folder: the runner and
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
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { homedir, hostname, tmpdir, userInfo } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..');
const SKILL = join(repo, '.claude', 'skills', 'go-claude-go');
const RUNNER = join(SKILL, 'scripts', 'gcg-evidence.mjs');
const PLANS_CHECK = join(SKILL, 'scripts', 'plans-check.mjs');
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
  // A copy, so that a test which edits its contract's inputs cannot change another test's.
  return { schema: 'gcg-contract/1', inputs: structuredClone(inputs), checks, obligations, boundaries: { release: { requires } }, ...extra };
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
  assert.equal(a.json?.schema, 'gcg-assessment/2', a.why);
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
      // Review 1.19: the attempt is not lost. Its receipt is the one assessed.
      assert.equal(ob(a, 'ghost-ok').outcome, 'inconclusive');
      assert.equal(ob(a, 'ghost-ok').receipt, ids[0]);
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
      assert.equal(s.json.schema, 'gcg-status/2');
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
      // Review 1.17: not a configuration error. The assessment is made, and is blocked.
      const a = await assessOk(root);
      assert.equal(a.decision, 'blocked');
      assert.equal(a.eligible, false);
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
      // Review 1.23: a name shorter than three characters is left alone, by the specification.
      if (hostname().length >= 3) assert.equal(r.environment.observed.host, '<host>');
      if (userInfo().username.length >= 3) assert.equal(r.environment.observed.user, '<user>');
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

  test('the templates are a valid contract and a valid open-items file, and the runner is not among the inputs', T, () => {
    const template = JSON.parse(readFileSync(join(SKILL, 'assets', 'evidence-contract-template.json'), 'utf8'));
    const items = readFileSync(join(SKILL, 'assets', 'open-items-template.json'), 'utf8');
    const files = { '.gcg/open-items.json': items, 'src/main.js': '// the product\n', 'tests/a.test.js': '// a test\n', 'package.json': '{}\n' };
    return withBuild({ contract: template, files }, async (root) => {
      const s = await gcg(root, 'status');
      assert.equal(s.code, 0, s.why);
      assert.equal(s.json.eligible, false, 'nothing has run');
      put(root, 'scripts/gate.mjs', 'console.log("gate");\n');
      await runCheck(root, 'gate', 0);
      put(root, 'scripts/gcg-evidence.mjs', readFileSync(join(root, 'scripts', 'gcg-evidence.mjs'), 'utf8') + '\n// a later version of the runner\n');
      assert.equal(ob((await gcg(root, 'status')).json, 'gate-green').applicability, 'current', 'replacing the runner does not make a receipt stale');
      put(root, 'scripts/gate.mjs', 'console.log("another gate");\n');
      assert.equal(ob((await gcg(root, 'status')).json, 'gate-green').applicability, 'stale', 'the control: the gate script is an input');
    });
  });

  test('a build set up as the reference says keeps every file owned, the receipts kept at a release included', T, async () => {
    // The reference's "Setting up" steps 2 to 4: the generated folders ignored, the two records
    // RUN's, docs/verification/** the release task's. Checked by the build's own plans-check.
    const planOwning = (id, owns) => ['---', `id: ${id}`, 'title: A task', 'status: done', 'depends_on: []', `owns: ${owns}`, 'reads: [architecture.md]', 'updated: 2026-12-08', '---', '', `# ${id}`, ''].join('\n');
    const setUp = (releaseOwns) => ({
      '.gitignore': '.gcg/runs/\n.gcg/assessments/\n',
      'plans/README.md': '---\nowns: [architecture.md, docs/RUN_LOG.md, docs/notes.md, .gitignore, plans/README.md, .gcg/contract.json, .gcg/open-items.json]\n---\n\n# Plans\n',
      'plans/T00-foundation.md': planOwning('T00-foundation', '[scripts/**, src/**, checks/**, package-lock.json]'),
      'plans/T01-release.md': planOwning('T01-release', releaseOwns),
      '.gcg/open-items.json': readFileSync(join(SKILL, 'assets', 'open-items-template.json'), 'utf8'),
    });
    const unowned = (root) => start(root, ['--unowned'], { script: join(root, 'scripts', 'plans-check.mjs'), json: false }).done;
    // The reference's "At the release", steps 2 to 5, with two required checks (review 6.4, 6.5):
    // each receipt kept under its run's id, the closeout written, and the status still the same.
    const two = () => contract({ checks: { unit: passCheck(), gate: passCheck() } });
    const releaseOnce = async (root) => {
      await new Promise((resolve) => spawn('git', ['init', '-q'], { cwd: root, stdio: 'ignore' }).on('close', resolve));
      const ran = [await runCheck(root, 'unit', 0), await runCheck(root, 'gate', 0)];
      const a = await assessOk(root);
      assert.deepEqual([...a.receipts].sort(), ran.map((r) => r.id).sort());
      for (const id of a.receipts) put(root, `docs/verification/v1.0.0/${id}.json`, readFileSync(join(runsDir(root), id, 'receipt.json')));
      put(root, `docs/verification/v1.0.0/${a.id}.json`, readFileSync(join(root, '.gcg', 'assessments', `${a.id}.json`)));
      assert.equal(readdirSync(join(root, 'docs', 'verification', 'v1.0.0')).length, 3, 'two receipts and the assessment, none over another');
      put(root, 'docs/RUN_LOG.md', '# run log\n\n## Closeout\n\nThe assessment table goes here.\n');
      const after = await gcg(root, 'status');
      assert.equal(after.json.decision, 'ready', `the closeout and the kept evidence are not inputs: ${JSON.stringify(after.json.blockers)}`);
      return unowned(root);
    };
    await withBuild({ contract: two(), files: setUp('[docs/verification/**]') }, async (root) => {
      const check = await releaseOnce(root);
      assert.equal(check.code, 0, check.why);
    });
    await withBuild({ contract: two(), files: setUp('[]') }, async (root) => {
      const check = await releaseOnce(root);
      assert.equal(check.code, 1, 'the control: without an owner the kept receipts are reported');
      assert.match(check.out, /docs\/verification\/v1\.0\.0\//);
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

// Review round 1 (Codex, gpt-6.2-astra, on commit 342c736). One test per accepted finding that
// can be shown on this machine; the number is the finding's. Each was run against the reviewed
// runner first: the ones that name a runner defect failed there.
describe('gcg-evidence: review round 1', { concurrency: 4 }, () => {
  const HOST = hostname();
  const hostUsable = HOST.length >= 3 && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(HOST);
  const rooted = (...segs) => ['', ...segs].join('/');
  const applies = async (root, id) => ob(await assessOk(root), id).applicability;

  test('1.1: a file measured against another is stale once the other changes or goes', T, () =>
    withBuild(
      {
        contract: contract({
          checks: { file: artifactCheck('docs/release/app.html', { same_as: 'dist/app.html' }) },
          obligations: { 'file-ok': obligation('file', { subject: 'artifact', artifact: 'docs/release/app.html' }) },
        }),
        files: { 'docs/release/app.html': '<html>one</html>\n', 'dist/app.html': '<html>one</html>\n' },
      },
      async (root) => {
        await runCheck(root, 'file', 0);
        assert.equal((await assessOk(root)).decision, 'ready');
        put(root, 'dist/app.html', '<html>two</html>\n');
        const a = await assessOk(root);
        assert.equal(ob(a, 'file-ok').applicability, 'stale', JSON.stringify(ob(a, 'file-ok').reasons));
        assert.equal(a.eligible, false);
        rmSync(join(root, 'dist', 'app.html'));
        assert.equal(await applies(root, 'file-ok'), 'stale');
      },
    ));

  test('1.2: a check that creates the artifact it is about, without saying it builds it, is qualified and stale', T, () =>
    withBuild(
      {
        contract: contract({
          checks: { maker: proc(['checks/touch.mjs', 'dist/new.html', '<html>new</html>\n'], { subject: 'artifact', artifact: 'dist/new.html' }) },
          obligations: { 'maker-ok': obligation('maker', { subject: 'artifact', artifact: 'dist/new.html' }) },
        }),
      },
      async (root) => {
        const r = await runCheck(root, 'maker', 0);
        assert.equal(r.artifact.before, null);
        assert.ok(r.qualifications.some((q) => q.startsWith('runner: ')), JSON.stringify(r.qualifications));
        assert.equal(await applies(root, 'maker-ok'), 'stale');
      },
    ));

  test('1.3: an observation is about a file, so an obligation on the source cannot take one', T, () =>
    withBuild({ contract: contract({ obligations: { phone: observation({ subject: 'source' }) } }) }, async (root) => {
      expectError(await gcg(root, 'status'), 'status');
    }));

  test('1.4: a receipt that lacks what its kind must hold is invalid and does not count', T, () =>
    withBuild({ contract: contract({ obligations: { item: observation() } }) }, async (root) => {
      put(root, '.gcg/runs/sample/receipt.json', JSON.stringify({ schema: 'gcg-receipt/1', id: 'sample', kind: 'observation', obligation: 'item', outcome: 'pass', finished: 'bad' }));
      const a = await assessOk(root);
      assert.equal(ob(a, 'item').outcome, 'not_run');
      assert.deepEqual(a.invalid_receipts, ['sample']);
      assert.equal(a.eligible, false);
    }));

  test('1.5: a required environment value is compared as the receipt holds it, scrubbed alike', { ...T, skip: !hostUsable }, () =>
    withBuild(
      {
        contract: contract({
          checks: { where: resultCheck('specs/where.json', { required_cases: ['a'] }) },
          obligations: { 'where-ok': obligation('where', { environment: { machine: HOST } }) },
        }),
        files: { 'specs/where.json': spec(RESULT([{ id: 'a', outcome: 'pass' }], { environment: { machine: HOST } })) },
      },
      async (root) => {
        const r = await runCheck(root, 'where', 0);
        assert.equal(r.environment.observed.machine, '<host>');
        const a = await assessOk(root);
        assert.equal(ob(a, 'where-ok').applicability, 'current', JSON.stringify(ob(a, 'where-ok').reasons));
      },
    ));

  test('1.6: a null where a list or an object belongs is a malformed result, not an omitted field', T, () => {
    const variants = {
      attempts: RESULT([{ id: 'x', outcome: 'pass', attempts: null }]),
      qualifications: RESULT([{ id: 'x', outcome: 'pass', qualifications: null }]),
      environment: RESULT([{ id: 'x', outcome: 'pass' }], { environment: null }),
    };
    const checks = Object.fromEntries(Object.keys(variants).map((k) => [k, resultCheck(`specs/${k}.json`, { required_cases: ['x'] })]));
    const files = Object.fromEntries(Object.entries(variants).map(([k, v]) => [`specs/${k}.json`, spec(v)]));
    return withBuild({ contract: contract({ checks }), files }, async (root) => {
      for (const k of Object.keys(variants)) assert.equal((await runCheck(root, k, 1)).outcome, 'inconclusive', k);
    });
  });

  test('1.7, 1.28: "./" before a glob changes nothing, in an include or against an exclude', T, async () => {
    const seen = contract();
    seen.inputs.code = { include: ['package-lock.json', './src/*.js', 'checks/**'] };
    await withBuild({ contract: seen }, async (root) => {
      await runCheck(root, 'unit', 0);
      put(root, 'src/a.js', 'export const a = 5;\n');
      assert.equal(await applies(root, 'unit-ok'), 'stale');
    });
    const excluded = contract();
    excluded.inputs.code = { include: ['package-lock.json', './src/a.js', 'checks/**'], exclude: ['src/a.js'] };
    await withBuild({ contract: excluded }, async (root) => {
      await runCheck(root, 'unit', 0);
      put(root, 'src/a.js', 'export const a = 5;\n');
      assert.equal(await applies(root, 'unit-ok'), 'current', 'the exclude wins whatever the spelling');
    });
  });

  test('1.10: a requirement id is one row of a table, not three lines that happen to follow', T, () =>
    withBuild({ files: { 'architecture.md': '# Design\n\n|\nR1\n| stray text\n' } }, async (root) => {
      await runCheck(root, 'unit', 0);
      const a = await assessOk(root);
      assert.deepEqual(a.coverage.unknown, ['R1']);
      assert.equal(a.eligible, false);
    }));

  test('1.12: an assessment is scrubbed too, in its file and in both printed forms', T, () => {
    const path = rooted('private', 'mount', 'log');
    const items = { schema: 'gcg-open-items/1', items: [{ id: 'OI-1', obligation: null, question: `See ${path}`, evidence: 'e', resolves_by: 'r', owner: 'operator', blocks: ['release'], state: 'open' }] };
    return withBuild({ files: { '.gcg/open-items.json': JSON.stringify(items) } }, async (root) => {
      const a = await assessOk(root);
      assert.ok(!JSON.stringify(a).includes(path), 'the JSON output');
      assert.ok(!readFileSync(join(root, '.gcg', 'assessments', `${a.id}.json`), 'utf8').includes(path), 'the file');
      const text = await start(root, ['assess', '--boundary', 'release'], { json: false }).done;
      assert.equal(text.code, 0, text.why);
      assert.ok(!text.out.includes(path), 'the table');
      assert.ok(text.out.includes('OI-1'), 'the item itself is still listed');
    });
  });

  // A path as an environment key was scrubbed after round 1. Round 2 showed that rewriting keys
  // breaks more than it protects, so such a key is now refused: see test 2.3.
  test('1.13: the scrub reaches paths in other scripts and file URLs', T, () => {
    const other = rooted('数据', 'cache');
    const url = `file://${rooted('opt', 'device', 'log')}`;
    const result = RESULT([{ id: 'only', outcome: 'pass', attempts: [{ outcome: 'pass', note: `at ${other} and ${url}` }] }]);
    return withBuild({ contract: contract({ checks: { paths: resultCheck('specs/p.json', { required_cases: ['only'] }) } }), files: { 'specs/p.json': spec(result) } }, async (root) => {
      const r = await runCheck(root, 'paths', 0);
      const raw = JSON.stringify(r);
      for (const [what, needle] of [['a path in another script', other], ['a file URL', rooted('opt', 'device')]]) assert.ok(!raw.includes(needle), `${what} survived: ${needle}`);
    });
  });

  test('1.14, 1.25: a handover is scrubbed, and a malformed one leaves no folder', T, () =>
    withBuild({ contract: contract({ obligations: { phone: observation() } }), files: { 'dist/app.html': '<html>a</html>\n' } }, async (root) => {
      const bad = await gcg(root, 'record', 'phone', '--artifact', 'dist/app.html', '--env', 'broken');
      expectError(bad, 'a malformed --env');
      assert.deepEqual(runIds(root), [], 'no run folder is left');
      const path = rooted('private', 'device', 'cache');
      const id = await handover(root, 'phone', 'dist/app.html', [`cache=${path}`]);
      assert.ok(!readFileSync(join(runsDir(root), id, 'handover.json'), 'utf8').includes(path));
    }));

  test('1.15: a pass after a failed attempt reaches the assessment even when the check declared nothing', T, () =>
    withBuild(
      {
        contract: contract({ checks: { retry: resultCheck('specs/r.json', { required_cases: ['a'] }) } }),
        files: { 'specs/r.json': spec(RESULT([{ id: 'a', outcome: 'pass', attempts: [{ outcome: 'fail' }, { outcome: 'pass' }] }])) },
      },
      async (root) => {
        const r = await runCheck(root, 'retry', 0);
        assert.ok(r.qualifications.some((q) => /^runner: a: .*failed attempt/.test(q)), JSON.stringify(r.qualifications));
        const o = ob(await assessOk(root), 'retry-ok');
        assert.ok(o.qualifications.some((q) => /failed attempt/.test(q)), JSON.stringify(o.qualifications));
      },
    ));

  test('1.16: something that is not a file where an output was recorded fails integrity', T, () =>
    withBuild({}, async (root) => {
      const r = await runCheck(root, 'unit', 0);
      const log = join(runsDir(root), r.id, 'stdout.log');
      unlinkSync(log);
      mkdirSync(log);
      const a = await assessOk(root);
      assert.equal(ob(a, 'unit-ok').integrity, 'failed');
      assert.equal(a.eligible, false);
    }));

  test('1.18: the subject alone puts evidence out of scope', T, () =>
    withBuild(
      {
        contract: contract({
          checks: { h: passCheck({ subject: 'harness' }) },
          obligations: { 'as-source': obligation('h', { subject: 'source' }), 'as-harness': obligation('h', { subject: 'harness' }) },
        }),
      },
      async (root) => {
        await runCheck(root, 'h', 0);
        const a = await assessOk(root);
        assert.equal(ob(a, 'as-source').applicability, 'out_of_scope');
        assert.equal(ob(a, 'as-harness').applicability, 'current');
      },
    ));

  test('1.20: a glob written in another case still names the file', T, () => {
    const c = contract();
    c.inputs.code = { include: ['SRC/*.JS', 'checks/**', 'package-lock.json'] };
    return withBuild({ contract: c }, async (root) => {
      await runCheck(root, 'unit', 0);
      put(root, 'src/a.js', 'export const a = 5;\n');
      assert.equal(await applies(root, 'unit-ok'), 'stale');
    });
  });

  test('1.21: an observation is about the bytes handed over, and keeps what the report adds', T, () =>
    withBuild(
      {
        contract: contract({ obligations: { phone: observation({ artifact: 'dist/app.html', environment: { device: 'phone' } }) } }),
        files: { 'dist/app.html': '<html>A</html>\n' },
      },
      async (root) => {
        const id = await handover(root, 'phone', 'dist/app.html');
        put(root, 'dist/app.html', '<html>B</html>\n');
        const rec = await report(root, id, 'pass', ['device=phone']);
        assert.equal(rec.artifact.after.sha256, sha256('<html>A</html>\n'), 'the hash is the handover\'s, not the report\'s');
        assert.deepEqual(rec.environment.reported, { device: 'phone' }, 'a value given with the report is kept');
        assert.equal(await applies(root, 'phone'), 'stale', 'the file is B now');
        put(root, 'dist/app.html', '<html>A</html>\n');
        assert.equal(await applies(root, 'phone'), 'current');
      },
    ));

  test('1.22, 1.27: a reported failure is a fail at exit zero, required or not, and beside a malformed case', T, () =>
    withBuild(
      {
        contract: contract({ checks: { extra: resultCheck('specs/extra.json', { required_cases: ['a'] }), mixed: resultCheck('specs/mixed.json', { required_cases: ['x'] }) } }),
        files: {
          'specs/extra.json': spec(RESULT([{ id: 'a', outcome: 'pass' }, { id: 'b', outcome: 'fail' }])),
          'specs/mixed.json': spec(RESULT([{ id: 'x', outcome: 'fail' }, { id: 'y', outcome: 'typo' }])),
        },
      },
      async (root) => {
        assert.equal((await runCheck(root, 'extra', 1)).outcome, 'fail');
        assert.equal((await runCheck(root, 'mixed', 1)).outcome, 'fail');
      },
    ));

  test('1.24: an id that holds the machine\'s name is not scrubbed out of its own receipt', { ...T, skip: !hostUsable }, () => {
    const id = `on-${HOST}`;
    return withBuild({ contract: contract({ checks: { [id]: passCheck() } }) }, async (root) => {
      await runCheck(root, id, 0);
      const a = await assessOk(root);
      assert.equal(ob(a, `${id}-ok`).outcome, 'pass');
      assert.equal(ob(a, `${id}-ok`).applicability, 'current');
      assert.deepEqual(a.invalid_receipts, []);
    });
  });

  test('1.28, 1.30, 1.32: a glob into a never-read folder, a rooted executable and an overlong timeout are refused', T, async () => {
    const variants = {
      'an include inside .git': (c) => c.inputs.code.include.push('.git/HEAD'),
      'an include inside node_modules': (c) => c.inputs.code.include.push('node_modules/dep/**'),
      'an executable given by a rooted path': (c) => (c.checks.unit.run = [rooted('bin', 'true')]),
      'a timeout too long for a timer': (c) => (c.checks.unit.timeout_s = 2147484),
    };
    for (const [name, change] of Object.entries(variants)) {
      const c = contract();
      change(c);
      await withBuild({ contract: c }, async (root) => expectError(await gcg(root, 'status'), name));
    }
  });

  test('1.31: a plans folder with no plan in it is a build with no plans', T, () =>
    withBuild({ files: { 'plans/T00-foundation.md': null, 'plans/README.md': '# Plans\n' } }, async (root) => {
      assert.equal((await assessOk(root)).plans, null);
    }));

  test('1.34: an option that belongs to another command is refused, not ignored', T, () =>
    withBuild({}, async (root) => {
      await runCheck(root, 'unit', 0);
      expectError(await gcg(root, 'status', '--mode', 'enforce'), 'status --mode enforce');
      expectError(await gcg(root, 'run', 'unit', '--boundary', 'release'), 'run --boundary');
      expectError(await gcg(root, 'status', '--artifact', 'dist/app.html'), 'status --artifact');
    }));
});

// Review round 2 (Codex, gpt-6.2-astra, on round 1's fixes). The number is the finding's.
describe('gcg-evidence: review round 2', { concurrency: 4 }, () => {
  const rooted = (...segs) => ['', ...segs].join('/');
  const applies = async (root, id) => ob(await assessOk(root), id).applicability;
  const loadRunner = (root) => import(pathToFileURL(join(root, 'scripts', 'gcg-evidence.mjs')).href);
  const editReceipt = (root, id, change) => {
    const file = join(runsDir(root), id, 'receipt.json');
    const r = JSON.parse(readFileSync(file, 'utf8'));
    change(r);
    writeFileSync(file, JSON.stringify(r, null, 2));
  };

  test('2.1, 2.16: a receipt missing a digest, or with a field of the wrong shape, is invalid and never crashes an assessment', T, () =>
    withBuild(
      { contract: contract({ checks: { a: passCheck(), b: passCheck(), c: passCheck() }, obligations: { 'a-ok': obligation('a'), 'b-ok': obligation('b'), 'c-ok': obligation('c'), phone: observation() } }), files: { 'dist/app.html': '<html>a</html>\n' } },
      async (root) => {
        const a = await runCheck(root, 'a', 0);
        const b = await runCheck(root, 'b', 0);
        const c = await runCheck(root, 'c', 0);
        const p = await handover(root, 'phone', 'dist/app.html');
        await report(root, p, 'pass');
        assert.equal((await assessOk(root)).decision, 'ready', 'the control: all four count before they are damaged');
        editReceipt(root, a.id, (r) => delete r.contract_digest);
        editReceipt(root, b.id, (r) => (r.qualifications = {}));
        editReceipt(root, c.id, (r) => (r.reasons = 'because'));
        editReceipt(root, p, (r) => (r.artifact.after.sha256 = 'x'));
        const doc = await assessOk(root);
        assert.deepEqual([...doc.invalid_receipts].sort(), [a.id, b.id, c.id, p].sort());
        for (const id of ['a-ok', 'b-ok', 'c-ok', 'phone']) assert.equal(ob(doc, id).outcome, 'not_run', id);
        assert.equal(doc.eligible, false);
      },
    ));

  test('2.2: a finishing time is the runner\'s own form of a real moment, so order cannot be bent by its spelling', T, () =>
    withBuild({ contract: contract({ checks: { flaky: proc(['checks/flaky.mjs', 'state/flaky.count']) } }) }, async (root) => {
      const first = await runCheck(root, 'flaky', 1);
      const second = await runCheck(root, 'flaky', 0);
      assert.equal(ob(await assessOk(root), 'flaky-ok').receipt, second.id, 'the control: the newer pass is the one assessed');
      // The same instant written without its milliseconds sorts after a later one, as text.
      editReceipt(root, first.id, (r) => (r.finished = '2026-09-01T00:00:00.500Z'));
      editReceipt(root, second.id, (r) => (r.finished = '2026-09-01T00:00:00Z'));
      let doc = await assessOk(root);
      assert.deepEqual(doc.invalid_receipts, [second.id], 'a time that is not in the runner\'s form is not a receipt\'s');
      assert.equal(ob(doc, 'flaky-ok').outcome, 'fail');
      editReceipt(root, first.id, (r) => (r.finished = '2026-02-30T00:00:00.000Z'));
      doc = await assessOk(root);
      assert.equal(doc.invalid_receipts.length, 2, 'the thirtieth of February is no moment');
      assert.equal(doc.eligible, false);
    }));

  test('2.3, 2.14: an environment key is a plain name: one that is a path, or that the scrub would change, is refused', T, () => {
    const key = rooted('lab', 'gpu');
    const names = { path: key, host: hostname().length >= 3 ? hostname() : rooted('lab', 'x') };
    const checks = Object.fromEntries(Object.keys(names).map((k) => [k, resultCheck(`specs/${k}.json`, { required_cases: ['a'] })]));
    const files = Object.fromEntries(Object.entries(names).map(([k, name]) => [`specs/${k}.json`, spec(RESULT([{ id: 'a', outcome: 'pass' }], { environment: { [name]: 'yes' } }))]));
    return withBuild({ contract: contract({ checks, obligations: { phone: observation() } }), files: { ...files, 'dist/app.html': '<html>a</html>\n' } }, async (root) => {
      for (const k of Object.keys(names)) assert.equal((await runCheck(root, k, 1)).outcome, 'inconclusive', `a result whose environment key is ${k === 'path' ? 'a path' : 'the machine\'s name'}`);
      expectError(await gcg(root, 'record', 'phone', '--artifact', 'dist/app.html', '--env', `${key}=yes`), 'a path as an --env key');
      const c = contract({ obligations: { 'unit-ok': obligation('unit', { environment: { [key]: 'yes' } }) } });
      await withBuild({ contract: c }, async (other) => expectError(await gcg(other, 'status'), 'a path as a required environment key'));
    });
  });

  test('2.4, 2.7: a link to a file is read as the file; a link that leads nowhere is not a missing log', T, async (t) => {
    const c = contract();
    c.inputs.code = { include: ['package-lock.json', 'src/current.js', 'checks/**'] };
    await withBuild({ contract: c, files: { 'linked/target.js': 'export const t = 1;\n' } }, async (root) => {
      try {
        symlinkSync(join(root, 'linked', 'target.js'), join(root, 'src', 'current.js'), 'file');
      } catch (e) {
        t.skip(`this account cannot make links here (${e.code})`);
        return;
      }
      const r = await runCheck(root, 'unit', 0);
      put(root, 'linked/target.js', 'export const t = 2;\n');
      assert.equal(await applies(root, 'unit-ok'), 'stale', 'the linked file changed');
      put(root, 'linked/target.js', 'export const t = 1;\n');
      assert.equal(await applies(root, 'unit-ok'), 'current');
      const log = join(runsDir(root), r.id, 'stdout.log');
      unlinkSync(log);
      symlinkSync(join(root, 'no-such-file'), log, 'file');
      assert.equal(ob(await assessOk(root), 'unit-ok').integrity, 'failed');
    });
  });

  test('2.8: a row shown as an example inside a code fence is not a requirement', T, () =>
    withBuild({ files: { 'architecture.md': '# Design\n\nWrite rows like this:\n\n```\n| R1 | example only |\n```\n' } }, async (root) => {
      await runCheck(root, 'unit', 0);
      const a = await assessOk(root);
      assert.deepEqual(a.coverage.unknown, ['R1']);
      assert.equal(a.eligible, false);
    }));

  test('2.9, 2.10: more forms of a path are scrubbed, and a plan\'s text is scrubbed in an assessment', T, () => {
    const secret = rooted('opt', 'private', 'device');
    const share = ['', '', 'fileserver', 'project', 'staff'].join('\\');
    const note = [`file:${secret}`, `path:${secret}`, share, rooted('opt', 'Café', 'private')].join(' and ');
    const files = {
      'specs/p.json': spec(RESULT([{ id: 'only', outcome: 'pass', attempts: [{ outcome: 'pass', note }] }])),
      'plans/T01-odd.md': plan('T01-odd', rooted('private', 'device', 'log')),
    };
    return withBuild({ contract: contract({ checks: { paths: resultCheck('specs/p.json', { required_cases: ['only'] }) } }), files }, async (root) => {
      const raw = JSON.stringify(await runCheck(root, 'paths', 0));
      for (const needle of ['private', 'fileserver']) assert.ok(!raw.includes(needle), `"${needle}" survived in the receipt: ${raw.match(/"note":"[^"]*"/)?.[0]}`);
      const a = await assessOk(root);
      assert.ok(!JSON.stringify(a).includes(rooted('private', 'device')), 'the plan\'s status reached the assessment unscrubbed');
      assert.equal(a.eligible, false, 'a plan with an unknown status blocks');
    });
  });

  test('2.12, 2.13, 2.18: a failure after a malformed case; a literal include on its own; "./" as the whole tree', T, async () => {
    await withBuild(
      { contract: contract({ checks: { mixed: resultCheck('specs/m.json', { required_cases: ['x'] }) } }), files: { 'specs/m.json': spec(RESULT([{ id: 'y', outcome: 'typo' }, { id: 'x', outcome: 'fail' }])) } },
      async (root) => assert.equal((await runCheck(root, 'mixed', 1)).outcome, 'fail'),
    );
    const literal = contract();
    literal.inputs.code = { include: ['package-lock.json', './src/a.js', 'checks/**'] };
    await withBuild({ contract: literal }, async (root) => {
      await runCheck(root, 'unit', 0);
      put(root, 'src/b.js', 'export const b = 5;\n');
      assert.equal(await applies(root, 'unit-ok'), 'current', 'a file the literal does not name');
      put(root, 'src/a.js', 'export const a = 5;\n');
      assert.equal(await applies(root, 'unit-ok'), 'stale', 'the file the literal names');
    });
    const whole = contract();
    whole.inputs.code = { include: ['./'] };
    await withBuild({ contract: whole }, async (root) => {
      await runCheck(root, 'unit', 0);
      put(root, 'docs/notes.md', '# changed\n');
      assert.equal(await applies(root, 'unit-ok'), 'stale', '"./" names every file of the build');
    });
  });

  test('2.14, 2.15: the scrub leaves keys alone and gives the same text when applied twice', T, () =>
    withBuild({}, async (root) => {
      const { makeScrubber } = await loadRunner(root);
      assert.equal(typeof makeScrubber, 'function', 'the runner exports its scrubber for this test');
      const home = rooted('people', 'someone');
      for (const user of ['obs', 'blocks', 'user', 'path']) {
        const scrub = makeScrubber(root, { home, host: 'examplehost', user });
        const doc = { observed: { device: `the ${user} phone on examplehost` }, blocks: ['release'], note: `${home}/notes and <${user}>` };
        const once = scrub.deep(doc);
        assert.deepEqual(Object.keys(once), Object.keys(doc), `account "${user}": keys are not rewritten`);
        assert.deepEqual(Object.keys(once.observed), ['device']);
        assert.equal(once.observed.device, 'the <user> phone on <host>');
        assert.deepEqual(scrub.deep(once), once, `account "${user}": a second scrub changes nothing`);
      }
    }));

  test('2.19, 2.20, 2.21: folders are pruned by the rule that matches files, whatever their case or script', T, () => {
    const c = contract();
    c.inputs.code = { include: ['Σ/a.js', '**/*.txt', 'package-lock.json', 'checks/**'] };
    return withBuild({ contract: c, files: { 'ς/a.js': 'export const s = 1;\n', '.GCG/RUNS/kept.txt': 'not an input\n' } }, async (root) => {
      const { mayHold } = await loadRunner(root);
      assert.equal(mayHold('modules/*/src/*.js', ['modules', 'pkg', 'docs']), false, 'a folder whose name the glob rules out is not opened');
      assert.equal(mayHold('modules/*/src/*.js', ['modules', 'pkg', 'src']), true);
      assert.equal(mayHold('modules/*/src/*.js', ['modules', 'pkg', 'src', 'deep']), false);
      assert.equal(mayHold('a/**/x.js', ['a', 'b', 'c', 'd']), true);
      assert.equal(mayHold('package-lock.json', ['src']), false);
      await runCheck(root, 'unit', 0);
      put(root, '.GCG/RUNS/kept.txt', 'changed\n');
      assert.equal(await applies(root, 'unit-ok'), 'current', 'the run folder is never read, however its name is cased');
      put(root, 'ς/a.js', 'export const s = 2;\n');
      assert.equal(await applies(root, 'unit-ok'), 'stale', 'a folder that matches only when case is ignored the way the file rule ignores it');
    });
  });

  test('2.22, 2.24: more globs that cannot be meant, and record options that belong to its other form, are refused', T, async () => {
    const variants = {
      'node_modules after a wildcard': (c) => c.inputs.code.include.push('**/node_modules/file'),
      'a ".." hidden in braces': (c) => c.inputs.code.include.push('{..,src}/x'),
    };
    for (const [name, change] of Object.entries(variants)) {
      const c = contract();
      change(c);
      await withBuild({ contract: c }, async (root) => expectError(await gcg(root, 'status'), name));
    }
    await withBuild({ contract: contract({ obligations: { phone: observation() } }), files: { 'dist/app.html': '<html>a</html>\n' } }, async (root) => {
      expectError(await gcg(root, 'record', 'phone', '--artifact', 'dist/app.html', '--outcome', 'fail'), 'an outcome given at the handover');
      assert.deepEqual(runIds(root), []);
      const id = await handover(root, 'phone', 'dist/app.html');
      expectError(await gcg(root, 'record', '--report', id, '--outcome', 'pass', '--by', 'operator', '--source', 'the log', '--artifact', 'dist/app.html'), 'an artifact given with the report');
      expectError(await gcg(root, 'record', 'phone', '--report', id, '--outcome', 'pass', '--by', 'operator', '--source', 'the log'), 'an obligation given with the report');
      assert.ok(!existsSync(join(runsDir(root), id, 'receipt.json')), 'none of the refused reports wrote a receipt');
    });
  });

  test('2.23: a comparison file that was missing at the run and is missing now has not changed', T, () =>
    withBuild(
      {
        contract: contract({ checks: { file: artifactCheck('docs/release/app.html', { same_as: 'dist/app.html' }) }, obligations: { 'file-ok': obligation('file', { subject: 'artifact', artifact: 'docs/release/app.html' }) } }),
        files: { 'docs/release/app.html': '<html>one</html>\n' },
      },
      async (root) => {
        assert.equal((await runCheck(root, 'file', 1)).outcome, 'inconclusive');
        const o = ob(await assessOk(root), 'file-ok');
        assert.equal(o.applicability, 'current', JSON.stringify(o.reasons));
        assert.equal(o.outcome, 'inconclusive');
      },
    ));

  test('2.25: two reports for one handover at once: one is written, the other refused', T, () =>
    withBuild({ contract: contract({ obligations: { phone: observation() } }), files: { 'dist/app.html': '<html>a</html>\n' } }, async (root) => {
      const id = await handover(root, 'phone', 'dist/app.html');
      const args = (outcome) => ['record', '--report', id, '--outcome', outcome, '--by', 'operator', '--source', 'the log'];
      const [x, y] = await Promise.all([gcg(root, ...args('pass')), gcg(root, ...args('fail'))]);
      assert.deepEqual([x.code, y.code].sort(), [0, 2], `${x.why}\n${y.why}`);
      const written = receiptOnDisk(root, id);
      assert.equal(written.outcome, x.code === 0 ? 'pass' : 'fail', 'the receipt on disk is the one that was accepted');
      assert.deepEqual(readdirSync(join(runsDir(root), id)).filter((n) => n.endsWith('.tmp') || n.endsWith('.lock')), [], 'nothing half-written is left');
    }));
});

// Review round 3 (Codex, gpt-6.2-astra, on round 2's fixes). The number is the finding's.
describe('gcg-evidence: review round 3', { concurrency: 4 }, () => {
  const HOST = hostname();
  const hostUsable = HOST.length >= 3 && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(HOST);
  const rooted = (...segs) => ['', ...segs].join('/');
  const loadRunner = (root) => import(pathToFileURL(join(root, 'scripts', 'gcg-evidence.mjs')).href);
  const editReceipt = (root, id, change) => {
    const file = join(runsDir(root), id, 'receipt.json');
    const r = JSON.parse(readFileSync(file, 'utf8'));
    change(r);
    writeFileSync(file, JSON.stringify(r, null, 2));
  };
  const link = (t, target, path, type) => {
    try {
      symlinkSync(target, path, type);
      return true;
    } catch (e) {
      t.skip(`this account cannot make links here (${e.code})`);
      return false;
    }
  };

  test('3.1: a requested or required environment key that names the machine is refused', { ...T, skip: !hostUsable }, async () => {
    const asked = contract();
    asked.checks.unit.requested = { [HOST]: 'x' };
    await withBuild({ contract: asked }, async (root) => expectError(await gcg(root, 'status'), 'under requested'));
    const required = contract({ obligations: { 'unit-ok': obligation('unit', { environment: { [HOST]: 'x' } }) } });
    await withBuild({ contract: required }, async (root) => expectError(await gcg(root, 'status'), 'under an obligation\'s environment'));
  });

  test('3.2, 3.6: a requirement row is a data row outside every fence, whatever the fence\'s length', T, async () => {
    const fenced = '# Design\n\n~~~\nan example\n~~~~\n\n~~~\n| R1 | example only |\n~~~\n';
    await withBuild({ files: { 'architecture.md': fenced } }, async (root) => {
      await runCheck(root, 'unit', 0);
      const a = await assessOk(root);
      assert.deepEqual(a.coverage.unknown, ['R1'], 'a row inside the second fence');
      assert.equal(a.eligible, false);
    });
    const header = '# Design\n\n| R1 | Description |\n|---|---|\n| R2 | a real requirement |\n\n````\n| R9 | in a long fence |\n````\n\n| Id | Text |\n|---|---|\n| R3 | after a fence |\n';
    await withBuild({ files: { 'architecture.md': header } }, async (root) => {
      const a = await assessOk(root);
      assert.deepEqual(a.coverage.unknown, ['R1'], 'a header row is not an id');
      assert.deepEqual(a.coverage.manual, ['R2', 'R3'], 'rows before and after a fence are read');
    });
  });

  test('3.3: an option with no value does not take the next option for one', T, () =>
    withBuild({ contract: contract({ obligations: { phone: observation() } }), files: { 'dist/app.html': '<html>a</html>\n' } }, async (root) => {
      const id = await handover(root, 'phone', 'dist/app.html');
      // --source is followed by another option, not by its value.
      expectError(await gcg(root, 'record', '--report', id, '--outcome', 'pass', '--by', 'Ada', '--source', '--json'), 'a report with --source and no value');
      assert.ok(!existsSync(join(runsDir(root), id, 'receipt.json')), 'nothing was written');
    }));

  test('3.5, 3.8, 3.15: each thing a receipt of its kind must hold is checked on its own', T, () =>
    withBuild(
      {
        contract: contract({
          checks: { a: passCheck(), b: passCheck(), c: passCheck({ subject: 'artifact', artifact: 'dist/app.html' }) },
          obligations: { 'a-ok': obligation('a'), 'b-ok': obligation('b'), 'c-ok': obligation('c', { subject: 'artifact', artifact: 'dist/app.html' }), phone: observation() },
        }),
        files: { 'dist/app.html': '<html>a</html>\n' },
      },
      async (root) => {
        const a = await runCheck(root, 'a', 0);
        const b = await runCheck(root, 'b', 0);
        const c = await runCheck(root, 'c', 0);
        const p = await handover(root, 'phone', 'dist/app.html');
        await report(root, p, 'pass');
        assert.equal((await assessOk(root)).decision, 'ready', 'the control');
        editReceipt(root, a.id, (r) => delete r.definition_digest);
        editReceipt(root, b.id, (r) => delete r.inputs.code.before);
        editReceipt(root, c.id, (r) => (r.artifact.path = { toString: 'app' }));
        editReceipt(root, p, (r) => delete r.observation.by);
        put(root, 'dist/app.html', '<html>b</html>\n');
        const doc = await assessOk(root);
        assert.deepEqual([...doc.invalid_receipts].sort(), [a.id, b.id, c.id, p].sort());
        assert.equal(doc.eligible, false);
      },
    ));

  test('3.7: an open item\'s optional fields are text', T, () => {
    const items = { schema: 'gcg-open-items/1', items: [{ id: 'OI-1', obligation: null, question: 'q', evidence: 'e', resolves_by: 'r', owner: 'operator', blocks: [], state: 'open', ref: { [rooted('private', 'lab', 'report')]: 'notes' } }] };
    return withBuild({ files: { '.gcg/open-items.json': JSON.stringify(items) } }, async (root) => expectError(await gcg(root, 'status'), 'ref as an object'));
  });

  test('3.9: a lock left beside a receipt refuses the next writer, and says why', T, () =>
    withBuild({ contract: contract({ obligations: { phone: observation() } }), files: { 'dist/app.html': '<html>a</html>\n' } }, async (root) => {
      const id = await handover(root, 'phone', 'dist/app.html');
      const lock = join(runsDir(root), id, 'receipt.json.lock');
      writeFileSync(lock, '');
      const args = ['record', '--report', id, '--outcome', 'pass', '--by', 'operator', '--source', 'the log'];
      const refused = await gcg(root, ...args);
      expectError(refused, 'a report while the lock is held');
      assert.match(refused.json.error, /lock/);
      assert.ok(!existsSync(join(runsDir(root), id, 'receipt.json')));
      unlinkSync(lock);
      assert.equal((await gcg(root, ...args)).code, 0, 'with the lock gone the report is written');
    }));

  test('3.10, 3.12, 3.16: links: a file link into a never-read folder is refused; an excluded folder link and a dead link among the runs stop nothing', T, async (t) => {
    const into = contract();
    into.inputs.code = { include: ['alias.js', 'package-lock.json', 'checks/**'] };
    await withBuild({ contract: into, files: { 'node_modules/vendor/tool.js': '// vendored\n' } }, async (root) => {
      if (!link(t, join(root, 'node_modules', 'vendor', 'tool.js'), join(root, 'alias.js'), 'file')) return;
      expectError(await gcg(root, 'run', 'unit'), 'a link into node_modules');
    });
    const excluded = contract();
    excluded.inputs.code = { include: ['**'], exclude: ['vendor/**', '.gcg/**'] };
    await withBuild({ contract: excluded, files: { 'elsewhere/lib.js': '// a library\n' } }, async (root) => {
      if (!link(t, join(root, 'elsewhere'), join(root, 'vendor'), 'junction')) return;
      await runCheck(root, 'unit', 0);
      if (!link(t, join(root, 'no-such-folder'), join(runsDir(root), 'archive'), 'junction')) return;
      const a = await assessOk(root);
      assert.equal(ob(a, 'unit-ok').outcome, 'pass', 'the receipt beside the dead link still counts');
      assert.ok(a.invalid_receipts.includes('archive'));
    });
  });

  test('3.13, 3.19, 3.20: pruning with "**" inside a name; the scrub\'s own tokens; a name inside a path', T, () =>
    withBuild({}, async (root) => {
      const { mayHold, makeScrubber } = await loadRunner(root);
      assert.equal(mayHold('source**/*.js', ['vendor']), false);
      assert.equal(mayHold('source**/*.js', ['source']), true);
      assert.equal(mayHold('source**/*.js', ['sourcey', 'deep']), true);
      assert.equal(mayHold('a**b/*.js', ['a', 'x']), true, 'the "**" may still cross into deeper folders');
      const home = rooted('people', 'someone');
      const asRoot = makeScrubber(root, { home, host: 'examplehost', user: 'root' });
      assert.equal(asRoot.text(root), '<root>', 'an account named like a token does not rewrite the token just written');
      assert.equal(asRoot.text(`${home} and root`), '<home> and <user>');
      const asBob = makeScrubber(root, { home, host: 'examplehost', user: 'bob' });
      assert.equal(asBob.text(`see ${rooted('var', 'bob', 'private', 'file')} for bob`), 'see <path> for <user>', 'a name inside a path goes with the path');
    }));

  test('3.14: a report names its handover by its exact id', T, () =>
    withBuild({ contract: contract({ obligations: { phone: observation() } }), files: { 'dist/app.html': '<html>a</html>\n' } }, async (root) => {
      const id = await handover(root, 'phone', 'dist/app.html');
      const lower = id.toLowerCase();
      assert.notEqual(lower, id, 'a run id has capitals in its time');
      expectError(await gcg(root, 'record', '--report', lower, '--outcome', 'pass', '--by', 'operator', '--source', 'the log'), 'the id in another case');
      assert.ok(!existsSync(join(runsDir(root), id, 'receipt.json')), 'the handover is not used up');
      const rec = await report(root, id, 'pass');
      assert.equal(rec.id, id);
      assert.deepEqual((await assessOk(root)).invalid_receipts, []);
    }));

  test('3.17: a failure reported without a case id is still a failure', T, () =>
    withBuild(
      { contract: contract({ checks: { anon: resultCheck('specs/anon.json', { required_cases: ['x'] }) } }), files: { 'specs/anon.json': spec(RESULT([{ outcome: 'fail' }])) } },
      async (root) => assert.equal((await runCheck(root, 'anon', 1)).outcome, 'fail'),
    ));
});

// Review round 4 (Codex, gpt-6.2-astra, on round 3's fixes). The number is the finding's.
describe('gcg-evidence: review round 4', { concurrency: 4 }, () => {
  const HOST = hostname();
  const hostUsable = HOST.length >= 3 && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(HOST);
  const rooted = (...segs) => ['', ...segs].join('/');
  const applies = async (root, id) => ob(await assessOk(root), id).applicability;
  const loadRunner = (root) => import(pathToFileURL(join(root, 'scripts', 'gcg-evidence.mjs')).href);
  const link = (t, target, path, type) => {
    try {
      symlinkSync(target, path, type);
      return true;
    } catch (e) {
      t.skip(`this account cannot make links here (${e.code})`);
      return false;
    }
  };

  test('4.1: a folder reached through a link is read like any other, so includes and excludes mean what they say', T, async (t) => {
    const c = contract();
    c.inputs.code = { include: ['package-lock.json', 'vendor/**/*.js', 'checks/**'], exclude: ['vendor/*'] };
    await withBuild({ contract: c, files: { 'elsewhere/deep/a.js': '// one\n', 'elsewhere/top.js': '// excluded by vendor/*\n' } }, async (root) => {
      if (!link(t, join(root, 'elsewhere'), join(root, 'vendor'), 'junction')) return;
      if (!link(t, join(root, 'elsewhere'), join(root, 'elsewhere', 'deep', 'loop'), 'junction')) return;
      await runCheck(root, 'unit', 0);
      put(root, 'elsewhere/top.js', '// changed\n');
      assert.equal(await applies(root, 'unit-ok'), 'current', 'a file the exclude rules out');
      put(root, 'elsewhere/deep/a.js', '// two\n');
      assert.equal(await applies(root, 'unit-ok'), 'stale', 'a file two folders below the link');
    });
  });

  test('4.2, 4.4, 4.10: a requirement id is a data row of a real table: header, delimiter, rows', T, async () => {
    const cases = {
      'a lone row with no table around it': ['| R1 | removed requirement |\n', ['R1'], []],
      // Review 5.12: a whole table inside the fence, so that only the fence keeps it from counting.
      'a table inside a fence that follows an indented code line': ['    ~~~\n\n~~~\n| Id | Text |\n|---|---|\n| R1 | example |\n~~~\n', ['R1'], []],
      'a header above a short delimiter, and a data row followed by a row that starts with dashes': ['| R1 | Description |\n|-|-|\n| R2 | real |\n| --- retired | note |\n', ['R1'], ['R2']],
      'a table with an indented, aligned delimiter': ['Text.\n\n | Id | What |\n | :--- | ---: |\n | R1 | real |\n | R3 | real |\n', [], ['R3']],
    };
    for (const [name, [text, unknown, manual]] of Object.entries(cases)) {
      await withBuild({ files: { 'architecture.md': `# Design\n\n${text}` } }, async (root) => {
        const a = await assessOk(root);
        assert.deepEqual(a.coverage.unknown, unknown, `${name}: unknown`);
        assert.deepEqual(a.coverage.manual, manual, `${name}: manual`);
      });
    }
  });

  test('4.3, 4.5, 4.6: a report needs words for who and where, its handover\'s own id, and a handover with plain keys', T, async () => {
    const build = { contract: contract({ obligations: { phone: observation() } }), files: { 'dist/app.html': '<html>a</html>\n' } };
    const reportArgs = (id, source = 'the log') => ['record', '--report', id, '--outcome', 'pass', '--by', 'operator', '--source', source];
    await withBuild(build, async (root) => {
      const id = await handover(root, 'phone', 'dist/app.html');
      expectError(await gcg(root, ...reportArgs(id, ' ')), 'a source that is only a space');
      renameSync(join(runsDir(root), id), join(runsDir(root), 'archive'));
      expectError(await gcg(root, ...reportArgs('archive')), 'a handover found under another folder name');
      assert.ok(!existsSync(join(runsDir(root), 'archive', 'receipt.json')));
    });
    if (!hostUsable) return;
    await withBuild(build, async (root) => {
      const id = await handover(root, 'phone', 'dist/app.html');
      const file = join(runsDir(root), id, 'handover.json');
      const h = JSON.parse(readFileSync(file, 'utf8'));
      h.environment.reported[HOST] = 'yes';
      writeFileSync(file, JSON.stringify(h));
      expectError(await gcg(root, ...reportArgs(id)), 'a handover whose environment key names the machine');
    });
  });

  test('4.7, 4.8: a name from the run folder is scrubbed in an assessment; a fingerprint without its file count is not one', T, async (t) => {
    await withBuild({}, async (root) => {
      const r = await runCheck(root, 'unit', 0);
      const file = join(runsDir(root), r.id, 'receipt.json');
      const doc = JSON.parse(readFileSync(file, 'utf8'));
      delete doc.inputs.code.before.files;
      writeFileSync(file, JSON.stringify(doc));
      assert.deepEqual((await assessOk(root)).invalid_receipts, [r.id]);
      if (!hostUsable) return;
      if (!link(t, join(root, 'no-such-folder'), join(runsDir(root), HOST), 'junction')) return;
      const a = await assessOk(root);
      // Review 5.13: compared entry by entry, so that a machine called "host" does not find its
      // name inside the token that replaced it.
      assert.ok(a.invalid_receipts.includes('<host>'), JSON.stringify(a.invalid_receipts));
      assert.ok(!a.invalid_receipts.some((n) => n.toLowerCase() === HOST.toLowerCase()), 'the machine\'s name, taken from a folder name, reached the assessment');
      assert.equal(a.invalid_receipts.length, 2);
    });
  });

  test('4.9, 4.13, 4.18: the scrub is the same the second time, survives letters that match only when case is ignored, and takes a share written with slashes', T, () =>
    withBuild({}, async (root) => {
      const { makeScrubber } = await loadRunner(root);
      const home = rooted('people', 'someone');
      const bob = makeScrubber(root, { home, host: 'examplehost', user: 'bob' });
      const glued = ['bob', 'Q', ':', '\\', 'private', '\\', 'file'].join('');
      const once = bob.text(glued);
      assert.ok(!once.includes('private'), `a path glued to a name: ${once}`);
      assert.equal(bob.text(once), once, 'the second scrub changes nothing');
      const sigma = makeScrubber(root, { home, host: 'examplehost', user: 'abσ' });
      assert.equal(sigma.text('the account abς ran it'), 'the account <user> ran it');
      const share = ['', '', 'server', 'share', 'file'].join('/');
      assert.equal(bob.text(`copied from ${share} and https://example.org/a/b`), 'copied from <path> and https://example.org/a/b', 'a share goes; a web address stays');
    }));

  test('4.11: a file called .git is git\'s own and never read; a file called node_modules is just a file', T, () => {
    const c = contract();
    c.inputs.code = { include: ['*', 'checks/**'] };
    return withBuild({ contract: c, files: { '.git': 'gitdir: elsewhere\n', node_modules: 'an odd file name\n' } }, async (root) => {
      await runCheck(root, 'unit', 0);
      put(root, '.git', 'gitdir: moved\n');
      assert.equal(await applies(root, 'unit-ok'), 'current');
      put(root, 'node_modules', 'changed\n');
      assert.equal(await applies(root, 'unit-ok'), 'stale');
    });
  });
});

// Review round 5 (Codex, gpt-6.2-astra, on commit 5ab44e6). The number is the finding's. Only
// the findings in the requirement-id reader and one slip in the walk were answered; the rest are
// listed, not fixed.
describe('gcg-evidence: review round 5', { concurrency: 4 }, () => {
  test('5.1 to 5.4: a table in a comment, with unequal columns, or past a heading is not read; one without outer pipes is', T, async () => {
    const cases = {
      'a table inside an HTML comment': ['<!--\n| Id | Text |\n|---|---|\n| R1 | retired |\n-->\n', ['R1'], []],
      'a delimiter with fewer columns than its header': ['| ID | Description |\n| --- |\n| R1 | retired |\n', ['R1'], []],
      'a heading with a pipe in it, right after a table': ['| Id | Text |\n|---|---|\n| R2 | real |\n# Change | log\n| R1 | retired |\n', ['R1'], ['R2']],
      'a table written without outer pipes': ['ID | Description\n--- | ---\nR1 | shipping\nR4 | more\n', [], ['R4']],
    };
    for (const [name, [text, unknown, manual]] of Object.entries(cases)) {
      await withBuild({ files: { 'architecture.md': `# Design\n\n${text}` } }, async (root) => {
        const a = await assessOk(root);
        assert.deepEqual(a.coverage.unknown, unknown, `${name}: unknown`);
        assert.deepEqual(a.coverage.manual, manual, `${name}: manual`);
      });
    }
  });

  test('5.7: a link to a node_modules folder is as unread as the folder', T, async (t) => {
    const c = contract();
    c.inputs.code = { include: ['vendor/**', 'package-lock.json', 'checks/**'] };
    await withBuild({ contract: c, files: { 'node_modules/dep.js': '// a dependency\n' } }, async (root) => {
      try {
        symlinkSync(join(root, 'node_modules'), join(root, 'vendor'), 'junction');
      } catch (e) {
        t.skip(`this account cannot make links here (${e.code})`);
        return;
      }
      await runCheck(root, 'unit', 0);
      put(root, 'node_modules/dep.js', '// changed\n');
      assert.equal(ob(await assessOk(root), 'unit-ok').applicability, 'current');
    });
  });
});

// One command can test two things (the replay's input scenarios drove the packed file and a
// development harness). A case may say what it was about; an obligation names the cases it
// rests on, and each must be about what the obligation is about.
describe('gcg-evidence: cases that carry their own subject', { concurrency: 4 }, () => {
  const applies = async (root, id) => ob(await assessOk(root), id).applicability;
  const MIXED = RESULT([
    { id: 'page-menu', outcome: 'pass', subject: 'artifact' },
    { id: 'page-new', outcome: 'pass', subject: 'artifact' },
    { id: 'camera-orbit', outcome: 'pass', subject: 'harness' },
    { id: 'lint', outcome: 'pass' },
  ]);
  const ALL = ['page-menu', 'page-new', 'camera-orbit', 'lint'];
  const inputCheck = (extra = {}) => resultCheck('specs/input.json', { required_cases: ALL }, { subject: 'harness', artifact: 'dist/app.html', ...extra });
  const files = { 'dist/app.html': '<html>a</html>\n', 'specs/input.json': spec(MIXED) };

  test('an obligation rests on the cases it names, each about what the obligation is about', T, () =>
    withBuild(
      {
        contract: contract({
          checks: { input: inputCheck() },
          obligations: {
            page: obligation('input', { subject: 'artifact', artifact: 'dist/app.html', cases: ['page-menu', 'page-new'] }),
            camera: obligation('input', { subject: 'harness', cases: ['camera-orbit', 'lint'] }),
            'camera-as-product': obligation('input', { subject: 'artifact', cases: ['camera-orbit'] }),
            whole: obligation('input', { subject: 'harness' }),
          },
          requires: ['page', 'camera'],
        }),
        files,
      },
      async (root) => {
        const r = await runCheck(root, 'input', 0);
        assert.equal(r.cases.find((c) => c.id === 'page-menu').subject, 'artifact', 'the receipt keeps what each case said it was about');
        assert.equal(r.cases.find((c) => c.id === 'lint').subject, undefined, 'a case that says nothing is about what the check is about');
        // Review 6.14: the hashes themselves, before and after, not only the path.
        assert.equal(r.artifact.path, 'dist/app.html');
        assert.equal(r.artifact.before.sha256, sha256('<html>a</html>\n'), 'the file is hashed before the run though the check as a whole is about a harness');
        assert.equal(r.artifact.after.sha256, sha256('<html>a</html>\n'), 'and after it');
        let a = await assessOk(root);
        assert.equal(ob(a, 'page').applicability, 'current', JSON.stringify(ob(a, 'page').reasons));
        assert.equal(ob(a, 'camera').applicability, 'current', JSON.stringify(ob(a, 'camera').reasons));
        assert.equal(ob(a, 'camera-as-product').applicability, 'out_of_scope', 'a harness case offered for the product');
        assert.equal(ob(a, 'whole').applicability, 'out_of_scope', 'the whole of a mixed check is about no one thing');
        assert.equal(a.decision, 'ready', JSON.stringify(a.blockers));
        put(root, 'dist/app.html', '<html>b</html>\n');
        a = await assessOk(root);
        assert.equal(ob(a, 'page').applicability, 'stale', 'the page cases were about the other bytes');
        assert.equal(ob(a, 'camera').applicability, 'current', 'the camera cases were never about the file');
      },
    ));

  // Review round 6 (Codex, gpt-6.2-astra, on this block's code and the skill's new text).
  test('6.1: a case about a file that was never there to hash is not current evidence about it', T, () =>
    withBuild(
      {
        contract: contract({ checks: { input: inputCheck({ artifact: 'dist/missing.html' }) }, obligations: { page: obligation('input', { subject: 'artifact', cases: ['page-menu'] }) } }),
        files: { 'specs/input.json': spec(MIXED) },
      },
      async (root) => {
        const r = await runCheck(root, 'input', 0);
        assert.equal(r.artifact.after, null);
        assert.equal(await applies(root, 'page'), 'stale');
      },
    ));

  test('6.2: a case id is kept as the check wrote it, so one the scrub would change is a malformed result', T, () => {
    const id = ['', 'menu', 'open'].join('/');
    return withBuild(
      { contract: contract({ checks: { routes: resultCheck('specs/routes.json', { required_cases: [id] }, { subject: 'source' }) } }), files: { 'specs/routes.json': spec(RESULT([{ id, outcome: 'pass', subject: 'harness' }])) } },
      async (root) => {
        const r = await runCheck(root, 'routes', 1);
        assert.equal(r.outcome, 'inconclusive');
        assert.equal(await applies(root, 'routes-ok'), 'current', 'nothing is out of date; the outcome is what blocks');
        assert.equal((await assessOk(root)).eligible, false);
      },
    );
  });

  test('6.3: only an obligation about a file may name one', T, () =>
    withBuild({ contract: contract({ checks: { input: inputCheck() }, obligations: { camera: obligation('input', { subject: 'harness', cases: ['camera-orbit'], artifact: 'dist/app.html' }) } }), files }, async (root) => {
      expectError(await gcg(root, 'status'), 'an artifact on an obligation about a harness');
    }));

  test('6.7: what a check printed is shown when it is run, not only kept in a log', T, () =>
    withBuild({ contract: contract({ checks: { gate: proc(['checks/exit.mjs', '0', 'GPU skipped: the software rasteriser was used']) } }) }, async (root) => {
      const r = await start(root, ['run', 'gate'], { json: false }).done;
      assert.equal(r.code, 0, r.why);
      assert.match(r.out, /GPU skipped: the software rasteriser was used/, 'the line that qualifies the pass reaches the terminal');
      assert.match(r.out, /^pass {2}gate/m, 'and the runner\'s own line is still there');
    }));

  test('6.12: a receipt whose cases repeat an id or hold a malformed attempt is invalid', T, () =>
    withBuild({ contract: contract({ checks: { a: inputCheck(), b: inputCheck() }, obligations: { 'a-ok': obligation('a', { subject: 'harness', cases: ['lint'] }), 'b-ok': obligation('b', { subject: 'harness', cases: ['lint'] }) } }), files }, async (root) => {
      const a = await runCheck(root, 'a', 0);
      const b = await runCheck(root, 'b', 0);
      const edit = (id, change) => {
        const file = join(runsDir(root), id, 'receipt.json');
        const doc = JSON.parse(readFileSync(file, 'utf8'));
        change(doc);
        writeFileSync(file, JSON.stringify(doc));
      };
      edit(a.id, (doc) => doc.cases.push({ ...doc.cases[0] }));
      edit(b.id, (doc) => (doc.cases[0].attempts = 'bad'));
      assert.deepEqual([...(await assessOk(root)).invalid_receipts].sort(), [a.id, b.id].sort());
    }));

  test('a case about a file needs the check to name the file', T, () =>
    withBuild(
      {
        contract: contract({ checks: { input: resultCheck('specs/input.json', { required_cases: ALL }, { subject: 'harness' }) }, obligations: { page: obligation('input', { subject: 'artifact', cases: ['page-menu'] }) } }),
        files,
      },
      async (root) => {
        await runCheck(root, 'input', 0);
        assert.equal(await applies(root, 'page'), 'out_of_scope');
      },
    ));

  test('a case with a subject that is not one is a malformed result', T, () =>
    withBuild(
      { contract: contract({ checks: { input: resultCheck('specs/odd.json', { required_cases: ['a'] }) } }), files: { 'specs/odd.json': spec(RESULT([{ id: 'a', outcome: 'pass', subject: 'phone' }])) } },
      async (root) => assert.equal((await runCheck(root, 'input', 1)).outcome, 'inconclusive'),
    ));

  test('an obligation can name only cases its check requires, and only for a check that reports cases', T, async () => {
    const variants = {
      'a case the policy does not require': contract({ checks: { input: inputCheck() }, obligations: { page: obligation('input', { subject: 'artifact', cases: ['page-other'] }) } }),
      'no case at all': contract({ checks: { input: inputCheck() }, obligations: { page: obligation('input', { subject: 'artifact', cases: [] }) } }),
      'cases on a check that reports none': contract({ obligations: { 'unit-ok': obligation('unit', { cases: ['a'] }) } }),
      'cases on an observation': contract({ obligations: { phone: observation({ cases: ['a'] }) } }),
      'an artifact named by a process check about the source': contract({ checks: { unit: passCheck({ artifact: 'dist/app.html' }) } }),
    };
    for (const [name, c] of Object.entries(variants)) await withBuild({ contract: c, files }, async (root) => expectError(await gcg(root, 'status'), name));
  });

  test('a receipt whose cases are not cases is invalid', T, () =>
    withBuild({ contract: contract({ checks: { input: inputCheck() }, obligations: { page: obligation('input', { subject: 'artifact', cases: ['page-menu'] }) } }), files }, async (root) => {
      const r = await runCheck(root, 'input', 0);
      const file = join(runsDir(root), r.id, 'receipt.json');
      const doc = JSON.parse(readFileSync(file, 'utf8'));
      doc.cases = { 'page-menu': 'pass' };
      writeFileSync(file, JSON.stringify(doc));
      assert.deepEqual((await assessOk(root)).invalid_receipts, [r.id]);
    }));
});

// The first live build (Synthwave Postcard 4k, 2026-12-08). Its run log's incident I-03: the
// status printed the obligation r1-release-file as "r1-release-<path>", because the scrub took
// "file:" for the start of a file URL wherever the letters stood.
describe('gcg-evidence: the first live build', { concurrency: 4 }, () => {
  const loadRunner = (root) => import(pathToFileURL(join(root, 'scripts', 'gcg-evidence.mjs')).href);
  const rooted = (...segs) => ['', ...segs].join('/');

  test('a word that ends in "file" before a colon is not a file URL, and a file URL still goes', T, () =>
    withBuild({}, async (root) => {
      const { makeScrubber } = await loadRunner(root);
      const scrub = makeScrubber(root, { home: rooted('people', 'someone'), host: 'examplehost', user: 'bob' });
      for (const plain of [
        'r1-release-file: outcome pass, evidence stale',
        'release-file: 3017 bytes, measured',
        'profile: outcome pass',
        'a note that says file: nothing follows',
        'no request for a local file:',
      ]) assert.equal(scrub.text(plain), plain);
      const urls = {
        'three slashes': `file://${rooted('opt', 'device', 'log')}`,
        'one slash': `file:${rooted('opt', 'device', 'log')}`,
        'a drive': ['file:', '', '', 'Q:', 'private', 'log'].join('/'),
        'a host': ['file:', '', 'server', 'share', 'log'].join('/'),
        'capitals': `FILE://${rooted('opt', 'device', 'log')}`,
      };
      for (const [what, url] of Object.entries(urls)) {
        const once = scrub.text(`opened ${url}, then closed`);
        for (const part of ['device', 'private', 'share']) assert.ok(!once.includes(part), `${what}: ${once}`);
        assert.ok(once.startsWith('opened ') && once.endsWith(', then closed'), `${what}: ${once}`);
        assert.equal(scrub.text(once), once, `${what}: the second scrub changes nothing`);
      }
    }));

  test('an obligation whose id ends in "file" is named whole among the blockers', T, () =>
    withBuild({ contract: contract({ obligations: { 'r1-release-file': obligation('unit') } }) }, async (root) => {
      const a = await assessOk(root);
      assert.deepEqual(a.blockers, ['r1-release-file: outcome not_run, evidence none']);
      const text = await start(root, ['status'], { json: false }).done;
      assert.ok(text.out.includes('- r1-release-file: outcome not_run'), text.why);
    }));
});

// What the first live build asked of the runner (its run log's incidents I-05 and I-07, and the
// review of the pilot): a table a person can read without cutting it, a receipt list with no
// repeats, a failed check that names its cases, coverage wording that claims nothing, and evidence
// that goes stale only when its own inputs change. The layout tests read the text output; the
// document behind it must still hold every note on every obligation.
describe('gcg-evidence: after the first live build', { concurrency: 4 }, () => {
  const QUAL = 'no live resize: each size was checked on a fresh page';
  const SPEC = spec(RESULT([{ id: 'a', outcome: 'pass', qualifications: [QUAL] }, { id: 'b', outcome: 'pass' }]));
  const qualified = (path) => resultCheck(path, { required_cases: ['a', 'b'], permitted_qualifications: [QUAL] });
  const twoOn = (check) => ({ [`${check}-a`]: obligation(check, { cases: ['a'] }), [`${check}-b`]: obligation(check, { requirement: null, cases: ['b'] }) });
  const count = (text, part) => text.split(part).length - 1;
  const row = (text, id) => text.split(/\r?\n/).find((line) => line.startsWith(`| ${id} |`)) ?? '';
  async function textOf(root, ...args) {
    const t = await start(root, args, { json: false }).done;
    assert.equal(t.code, 0, t.why);
    return t.out;
  }

  test('a note that rows of one receipt share is printed once, and each row names it', T, () =>
    withBuild(
      {
        contract: contract({
          checks: { gate: qualified('specs/gate.json'), solo: qualified('specs/solo.json') },
          obligations: { ...twoOn('gate'), 'solo-ok': obligation('solo') },
        }),
        files: { 'specs/gate.json': SPEC, 'specs/solo.json': SPEC },
      },
      async (root) => {
        const gate = await runCheck(root, 'gate', 0);
        await runCheck(root, 'solo', 0);
        const doc = (await gcg(root, 'status')).json;
        for (const id of ['gate-a', 'gate-b']) {
          assert.deepEqual(ob(doc, id).qualifications, [`a: ${QUAL}`], 'the document keeps the qualification on every obligation');
          assert.deepEqual(ob(doc, id).reasons, ['all 2 required cases passed']);
        }
        for (const text of [await textOf(root, 'status'), await textOf(root, 'assess', '--boundary', 'release')]) {
          assert.equal(count(text, QUAL), 2, `once under the gate's receipt and once on the row that stands alone:\n${text}`);
          assert.ok(text.includes(`Receipt ${gate.id}:`), text);
          assert.ok(text.includes(`- Q1, qualified (all 2 rows of this receipt): a: ${QUAL}`), text);
          assert.ok(text.includes('- N1 (all 2 rows of this receipt): all 2 required cases passed'), text);
          for (const id of ['gate-a', 'gate-b']) assert.ok(row(text, id).endsWith('| Q1; N1 |'), row(text, id));
          assert.ok(row(text, 'solo-ok').endsWith(`| qualified: a: ${QUAL}; all 2 required cases passed |`), row(text, 'solo-ok'));
          assert.ok(text.includes('Decision: ready (eligible: true)'), text);
        }
      },
    ));

  test('the same words under two receipts stay two notes, each under its own receipt', T, () =>
    withBuild(
      {
        contract: contract({ checks: { one: qualified('specs/one.json'), two: qualified('specs/two.json') }, obligations: { ...twoOn('one'), ...twoOn('two') } }),
        files: { 'specs/one.json': SPEC, 'specs/two.json': SPEC },
      },
      async (root) => {
        const one = await runCheck(root, 'one', 0);
        const two = await runCheck(root, 'two', 0);
        const text = await textOf(root, 'status');
        assert.equal(count(text, QUAL), 2, text);
        const under = (id) => text.slice(text.indexOf(`Receipt ${id}:`)).split(/\r?\n\r?\n/)[0];
        assert.ok(under(one.id).includes(`- Q1, qualified (all 2 rows of this receipt): a: ${QUAL}`), text);
        assert.ok(under(two.id).includes(`- Q2, qualified (all 2 rows of this receipt): a: ${QUAL}`), text);
        assert.ok(row(text, 'one-a').endsWith('| Q1; N1 |'), row(text, 'one-a'));
        assert.ok(row(text, 'two-b').endsWith('| Q2; N2 |'), row(text, 'two-b'));
      },
    ));

  test('a failure that rows share is not folded away, and what one row alone carries stays on it', T, () =>
    withBuild(
      {
        contract: contract({
          checks: { gate: qualified('specs/gate.json') },
          obligations: {
            'gate-a': obligation('gate', { cases: ['a'], environment: { renderer: 'hardware' } }),
            'gate-b': obligation('gate', { requirement: null, cases: ['b'], environment: { renderer: 'hardware' } }),
            'gate-file': obligation('gate', { requirement: null, subject: 'artifact', cases: ['a'] }),
          },
        }),
        files: { 'specs/gate.json': spec(RESULT([{ id: 'a', outcome: 'pass' }, { id: 'b', outcome: 'fail' }]), { exit: 1 }) },
      },
      async (root) => {
        await runCheck(root, 'gate', 1);
        const doc = (await gcg(root, 'status')).json;
        const text = await textOf(root, 'status');
        assert.equal(doc.decision, 'blocked');
        assert.ok(text.includes('Decision: blocked (eligible: false)'), text);
        assert.ok(text.includes('- N1 (all 3 rows of this receipt): the process exited 1; failed: b'), text);
        for (const id of ['gate-a', 'gate-b', 'gate-file']) {
          assert.ok(row(text, id).includes('| fail |'), row(text, id));
          assert.ok(text.includes(`- ${id}: outcome fail`), `every blocker is still listed:\n${text}`);
        }
        // What two of the three rows carry is labelled and names the two.
        assert.ok(text.includes('- N2 (rows gate-a, gate-b): environment renderer: "hardware" is required and nothing was observed (unknown does not match)'), text);
        for (const id of ['gate-a', 'gate-b']) assert.ok(row(text, id).endsWith('| N1-N2 |'), row(text, id));
        assert.ok(row(text, 'gate-file').includes('| N1; '), row(text, 'gate-file'));
        assert.ok(!row(text, 'gate-file').includes('N2'), row(text, 'gate-file'));
        // What only one row carries stays on that row, in words.
        assert.ok(row(text, 'gate-file').includes('evidence does not transfer'), row(text, 'gate-file'));
        assert.ok(!row(text, 'gate-a').includes('evidence does not transfer'), row(text, 'gate-a'));
      },
    ));

  test('what one row says twice it still says twice, and a note under the table keeps its spacing', T, () => {
    const WIDE = 'two  spaces | and a pipe';
    return withBuild(
      {
        contract: contract({
          checks: {
            twice: resultCheck('specs/twice.json', { required_cases: ['a'], permitted_qualifications: [QUAL] }),
            wide: resultCheck('specs/wide.json', { required_cases: ['a', 'b'], permitted_qualifications: [WIDE] }),
          },
          obligations: { 'twice-ok': obligation('twice'), ...twoOn('wide') },
        }),
        files: {
          'specs/twice.json': spec(RESULT([{ id: 'a', outcome: 'pass', qualifications: [QUAL, QUAL] }])),
          'specs/wide.json': spec(RESULT([{ id: 'a', outcome: 'pass', qualifications: [WIDE, WIDE] }, { id: 'b', outcome: 'pass' }])),
        },
      },
      async (root) => {
        await runCheck(root, 'twice', 0);
        await runCheck(root, 'wide', 0);
        const doc = (await gcg(root, 'status')).json;
        assert.deepEqual(ob(doc, 'twice-ok').qualifications, [`a: ${QUAL}`, `a: ${QUAL}`]);
        const text = await textOf(root, 'status');
        assert.equal(count(row(text, 'twice-ok'), `qualified: a: ${QUAL}`), 2, row(text, 'twice-ok'));
        // Twice on each of two rows is still one shared note, with one label on each row.
        assert.equal(count(text, WIDE), 1, text);
        assert.ok(text.includes(`- Q1, qualified (all 2 rows of this receipt): a: ${WIDE}`), text);
        for (const id of ['wide-a', 'wide-b']) assert.ok(row(text, id).endsWith('| Q1; N1 |'), row(text, id));
      },
    );
  });

  test('the assessment lists a receipt once, however many obligations rest on it', T, () =>
    withBuild(
      {
        contract: contract({
          checks: { gate: qualified('specs/gate.json'), unit: passCheck() },
          // The gate's two obligations stand apart, and the check between them ran first.
          obligations: { 'gate-a': obligation('gate', { cases: ['a'] }), 'unit-ok': obligation('unit'), 'gate-b': obligation('gate', { requirement: null, cases: ['b'] }) },
        }),
        files: { 'specs/gate.json': SPEC },
      },
      async (root) => {
        const unit = await runCheck(root, 'unit', 0);
        const first = await runCheck(root, 'gate', 0);
        const second = await runCheck(root, 'gate', 0);
        const a = await assessOk(root);
        assert.deepEqual(a.obligations.filter((o) => o.required).map((o) => o.receipt), [second.id, unit.id, second.id], 'the fixture: one receipt, named twice, not side by side');
        const text = await textOf(root, 'status');
        assert.ok(text.includes(`- H1, earlier (all 2 rows of this receipt): pass (${first.id})`), text);
        for (const id of ['gate-a', 'gate-b']) assert.ok(row(text, id).endsWith('| Q1; N1; H1 |'), row(text, id));
        assert.deepEqual(a.receipts, [second.id, unit.id]);
        for (const id of ['gate-a', 'gate-b']) {
          assert.equal(ob(a, id).receipt, second.id, 'each obligation still names its receipt');
          assert.deepEqual(ob(a, id).earlier, [{ id: first.id, outcome: 'pass' }]);
        }
        assert.equal(receiptOnDisk(root, first.id).id, first.id, 'the earlier receipt is kept and still reads');
        assert.equal(a.decision, 'ready', JSON.stringify(a.blockers));
      },
    ));

  test('a failed check names the cases that failed beside its exit status', T, () =>
    withBuild(
      {
        contract: contract({ checks: { gate: qualified('specs/gate.json'), bare: qualified('specs/bare.json') } }),
        files: {
          'specs/gate.json': spec(RESULT([{ id: 'a', outcome: 'pass' }, { id: 'b', outcome: 'fail' }, { id: 'c', outcome: 'fail' }]), { exit: 1 }),
          'specs/bare.json': spec(null, { exit: 1 }),
        },
      },
      async (root) => {
        const r = await runCheck(root, 'gate', 1);
        assert.equal(r.outcome, 'fail');
        assert.deepEqual(r.reasons, ['the process exited 1; failed: b, c']);
        const bare = await runCheck(root, 'bare', 1);
        assert.equal(bare.outcome, 'fail');
        assert.deepEqual(bare.reasons, ['the process exited 1']);
      },
    ));

  test('requirements with no obligation are listed with no claim that anyone verified them', T, () =>
    withBuild({ files: { 'architecture.md': design('R1', 'R2', 'R3') } }, async (root) => {
      assert.deepEqual((await gcg(root, 'status')).json.coverage, { covered: ['R1'], manual: ['R2', 'R3'], unknown: [] });
      const status = await textOf(root, 'status');
      assert.ok(status.includes('Requirements with no obligation: R2, R3. Whether they were verified by hand is outside this status: see the design and the closeout.'), status);
      const assessed = await textOf(root, 'assess', '--boundary', 'release');
      assert.ok(assessed.includes('Requirements with no obligation: R2, R3. Whether they were verified by hand is outside this assessment: see the design and the closeout.'), assessed);
      for (const text of [status, assessed]) assert.ok(!/manual procedure|covers them/.test(text), text);
    }));

  test('with every requirement under an obligation, none is listed as left over', T, () =>
    withBuild({}, async (root) => {
      const text = await textOf(root, 'status');
      assert.ok(text.includes('Requirements with no obligation: none.'), text);
      assert.ok(!text.includes('Notes that rows of one receipt share'), 'nothing is shared, so there is no section for it');
    }));

  test('a check with an input set of its own goes stale only when that set changes', T, () =>
    withBuild(
      {
        contract: contract({
          inputs: {
            code: { include: ['src/**', 'verify/**', 'pace/**', 'checks/**', 'package-lock.json'] },
            pace: { include: ['src/**', 'pace/**', 'checks/**', 'package-lock.json'] },
          },
          checks: { gate: passCheck(), pace: passCheck({ inputs: ['pace'] }) },
        }),
        files: { 'verify/picture.mjs': 'export const tolerance = 1;\n', 'pace/pace.mjs': 'export const frames = 240;\n' },
      },
      async (root) => {
        const state = async () => {
          const doc = (await gcg(root, 'status')).json;
          return { gate: ob(doc, 'gate-ok').applicability, pace: ob(doc, 'pace-ok').applicability, reasons: ob(doc, 'gate-ok').reasons.concat(ob(doc, 'pace-ok').reasons) };
        };
        await runCheck(root, 'gate', 0);
        await runCheck(root, 'pace', 0);
        assert.deepEqual({ ...(await state()), reasons: null }, { gate: 'current', pace: 'current', reasons: null });

        put(root, 'docs/RUN_LOG.md', '# run log\n\nThe closeout, written after the checks.\n');
        assert.deepEqual({ ...(await state()), reasons: null }, { gate: 'current', pace: 'current', reasons: null }, 'a file in no input set');

        put(root, 'verify/picture.mjs', 'export const tolerance = 2;\n');
        let s = await state();
        assert.equal(s.gate, 'stale', 'the picture verifier is the gate\'s input');
        assert.equal(s.pace, 'current', 'and not the timing check\'s');
        assert.ok(s.reasons.some((r) => r.includes('the input set "code" has changed')), JSON.stringify(s.reasons));
        await runCheck(root, 'gate', 0);

        put(root, 'pace/pace.mjs', 'export const frames = 480;\n');
        s = await state();
        assert.equal(s.pace, 'stale', 'the timing script is the timing check\'s input');
        assert.ok(s.reasons.some((r) => r.includes('the input set "pace" has changed')), JSON.stringify(s.reasons));
        assert.equal(s.gate, 'stale', 'and the gate\'s, whose set is the broad one');
        await runCheck(root, 'gate', 0);
        await runCheck(root, 'pace', 0);

        put(root, 'src/a.js', 'export const a = 3;\n');
        s = await state();
        assert.deepEqual({ gate: s.gate, pace: s.pace }, { gate: 'stale', pace: 'stale' }, 'the source is in both sets');
      },
    ));
});

// Runner 0.4.0, from the proposal written after the second live build (its targeted cases V02 to
// V07 and V10). An obligation's outcome is its own, not the chosen receipt's, when the receipt
// does not hold its cases; a run that began and left no receipt to read counts against the
// receipt it follows; `assess` says where it saved. A start record made by hand tests what an
// assessment does with one, not what an operating system leaves behind when a runner is stopped.
describe('gcg-evidence: after the second live build', { concurrency: 4 }, () => {
  const text = (root, ...args) => start(root, args, { json: false }).done;
  const later = (time, ms) => new Date(Date.parse(time) + ms).toISOString();
  /** A run folder as a run leaves it when it began and wrote nothing more. */
  function begun(root, check, time, startedJson) {
    const id = `${time.replace(/[-:.]/g, '')}-${check}-abc123`;
    put(root, `.gcg/runs/${id}/started.json`, startedJson ?? JSON.stringify({ schema: 'gcg-started/1', id, kind: 'check', check, started: time }, null, 2) + '\n');
    return id;
  }

  // V02 and V03: a contract that grows after its check last ran.
  const GATE_FILES = { 'specs/gate.json': spec(RESULT([{ id: 'state', outcome: 'pass' }, { id: 'other', outcome: 'pass' }])) };
  const gateContract = (required, obligations) =>
    contract({ checks: { gate: resultCheck('specs/gate.json', { required_cases: required }) }, obligations, requires: Object.keys(obligations) });
  const BEFORE = gateContract(['state', 'other'], { state: obligation('gate', { cases: ['state'] }) });
  const AFTER = gateContract(['state', 'other', 'picture', 'picture-follows'], {
    state: obligation('gate', { cases: ['state'] }),
    picture: obligation('gate', { cases: ['picture', 'picture-follows'] }),
    both: obligation('gate', { cases: ['state', 'picture'] }),
  });
  async function grownContractScenario(root) {
    const run = await runCheck(root, 'gate', 0);
    const kept = readFileSync(join(runsDir(root), run.id, 'receipt.json'));
    put(root, '.gcg/contract.json', JSON.stringify(AFTER, null, 2) + '\n');
    return { run, kept, a: await assessOk(root) };
  }

  test('V02: an obligation added after the check last ran is not_run, and the old receipt still says pass', T, () =>
    withBuild({ contract: BEFORE, files: GATE_FILES }, async (root) => {
      const { run, kept, a } = await grownContractScenario(root);
      const o = ob(a, 'picture');
      assert.equal(o.outcome, 'not_run', 'none of its cases has ever run');
      assert.equal(o.receipt_outcome, 'pass', 'the receipt is shown for what it was');
      assert.deepEqual(o.missing_cases, ['picture', 'picture-follows']);
      assert.equal(o.receipt, run.id);
      assert.equal(o.applicability, 'stale');
      assert.ok(o.reasons.some((r) => r.includes('does not hold the cases picture, picture-follows')), JSON.stringify(o.reasons));
      const old = ob(a, 'state');
      assert.equal(old.outcome, 'pass', 'its case did run and pass');
      assert.deepEqual(old.missing_cases, []);
      assert.equal(old.applicability, 'stale', 'the policy has changed since');
      assert.equal(a.decision, 'blocked');
      assert.ok(a.blockers.some((b) => b.startsWith('picture: outcome not_run') && b.includes('2 of its cases not in the receipt')), JSON.stringify(a.blockers));
      assert.deepEqual(readFileSync(join(runsDir(root), run.id, 'receipt.json')), kept, 'the receipt is not rewritten');
      const shown = await text(root, 'status');
      assert.match(shown.out, /\| picture \| R1 \| yes \| not_run \(receipt: pass\) \| stale \|/, shown.why);
      assert.match(shown.out, /\| state \| R1 \| yes \| pass \| stale \|/, shown.why);
    }));

  test('V03: some cases missing is inconclusive; a failure seen in one that is there stays a failure', T, () =>
    withBuild({ contract: BEFORE, files: GATE_FILES }, async (root) => {
      const { a } = await grownContractScenario(root);
      const o = ob(a, 'both');
      assert.equal(o.outcome, 'inconclusive', 'one of its two cases ran');
      assert.deepEqual(o.missing_cases, ['picture']);
      assert.equal(o.receipt_outcome, 'pass');

      // The case that is there failed: missing evidence does not hide it.
      put(root, '.gcg/contract.json', JSON.stringify(BEFORE, null, 2) + '\n');
      put(root, 'specs/gate.json', spec(RESULT([{ id: 'state', outcome: 'fail' }, { id: 'other', outcome: 'pass' }])));
      await runCheck(root, 'gate', 1);
      put(root, '.gcg/contract.json', JSON.stringify(AFTER, null, 2) + '\n');
      let b = await assessOk(root);
      assert.equal(ob(b, 'both').outcome, 'fail');
      assert.deepEqual(ob(b, 'both').missing_cases, ['picture']);
      assert.equal(ob(b, 'picture').outcome, 'not_run', 'a failure elsewhere in the check is not a failure of cases that never ran');
      assert.equal(ob(b, 'picture').receipt_outcome, 'fail', 'and the receipt says what it was');

      // The check failed in a case that is not this obligation's: its own case passed, one is missing.
      put(root, '.gcg/contract.json', JSON.stringify(BEFORE, null, 2) + '\n');
      put(root, 'specs/gate.json', spec(RESULT([{ id: 'state', outcome: 'pass' }, { id: 'other', outcome: 'fail' }])));
      await runCheck(root, 'gate', 1);
      put(root, '.gcg/contract.json', JSON.stringify(AFTER, null, 2) + '\n');
      b = await assessOk(root);
      assert.equal(ob(b, 'both').outcome, 'inconclusive');
      assert.equal(ob(b, 'both').receipt_outcome, 'fail');
      assert.equal(ob(b, 'state').outcome, 'fail', 'with every case held, the check\'s outcome stands: a failed gate is not split into green rows');
      assert.equal(b.decision, 'blocked');
    }));

  // V04 and V05: a run that began and left no receipt to read.
  async function unfinishedRunScenario(root) {
    const run = await runCheck(root, 'unit', 0);
    // Begun after the receipt's run began and before it finished: by its finishing time alone
    // the receipt would look the newer of the two.
    const id = begun(root, 'unit', later(run.started, 1));
    return { run, id, a: await assessOk(root) };
  }

  test('V04: a run begun after the last receipt and not finished makes a pass inconclusive, and blocks', T, () =>
    withBuild({}, async (root) => {
      const { run, id, a } = await unfinishedRunScenario(root);
      assert.ok(Date.parse(later(run.started, 1)) < Date.parse(run.finished), 'the attempt began before the receipt was finished');
      const o = ob(a, 'unit-ok');
      assert.equal(o.outcome, 'inconclusive');
      assert.equal(o.receipt_outcome, 'pass', 'the earlier result stays visible');
      assert.equal(o.receipt, run.id);
      assert.deepEqual(o.attempt, { id, started: later(run.started, 1), state: 'it has no receipt' });
      assert.ok(o.reasons.some((r) => r.includes(id) && r.includes('this receipt is not the latest attempt')), JSON.stringify(o.reasons));
      assert.equal(a.decision, 'blocked');
      assert.ok(a.blockers.some((b) => b.includes(`a later run (${id}): it has no receipt`)), JSON.stringify(a.blockers));
      assert.deepEqual(a.incomplete_runs, [id]);
      assert.ok(existsSync(join(runsDir(root), id, 'started.json')), 'nothing is written into the unfinished run');
      assert.equal(existsSync(join(runsDir(root), id, 'receipt.json')), false, 'and no receipt is made for it');
      const shown = await text(root, 'status');
      assert.match(shown.out, /\| unit-ok \| R1 \| yes \| inconclusive \(receipt: pass\) \| current \|/, shown.why);
    }));

  test('V04: a failure is not softened by an unfinished run, and a check never run names its attempt', T, () =>
    withBuild({ contract: contract({ checks: { unit: proc(['checks/exit.mjs', '1']), never: passCheck() } }) }, async (root) => {
      const run = await runCheck(root, 'unit', 1);
      const id = begun(root, 'unit', later(run.finished, 1000));
      const lone = begun(root, 'never', later(run.finished, 2000));
      const a = await assessOk(root);
      assert.equal(ob(a, 'unit-ok').outcome, 'fail');
      assert.equal(ob(a, 'unit-ok').attempt.id, id);
      assert.equal(ob(a, 'never-ok').outcome, 'not_run');
      assert.equal(ob(a, 'never-ok').attempt.id, lone);
      assert.equal(ob(a, 'never-ok').receipt_outcome, null);
    }));

  test('V05: an unfinished run of a check the release does not need blocks nothing; a later finished run supersedes one', T, () =>
    withBuild({ contract: contract({ checks: { unit: passCheck(), extra: passCheck() }, requires: ['unit-ok'] }) }, async (root) => {
      const unit = await runCheck(root, 'unit', 0);
      const extra = await runCheck(root, 'extra', 0);
      const optional = begun(root, 'extra', later(extra.finished, 1000));
      let a = await assessOk(root);
      assert.equal(ob(a, 'extra-ok').outcome, 'inconclusive', 'the row says so');
      assert.equal(ob(a, 'unit-ok').outcome, 'pass');
      assert.equal(a.decision, 'ready', JSON.stringify(a.blockers));

      // Begun before the receipt's run: the finished run came after it and stands.
      const older = begun(root, 'unit', later(unit.started, -1000));
      a = await assessOk(root);
      assert.equal(ob(a, 'unit-ok').outcome, 'pass');
      assert.equal(ob(a, 'unit-ok').attempt, null);
      assert.equal(a.decision, 'ready', JSON.stringify(a.blockers));

      // Begun after it: blocked, until the check is run again and finishes.
      const newer = begun(root, 'unit', later(unit.finished, 10));
      a = await assessOk(root);
      assert.equal(a.decision, 'blocked');
      await delay(30);
      const again = await runCheck(root, 'unit', 0);
      a = await assessOk(root);
      assert.equal(ob(a, 'unit-ok').outcome, 'pass');
      assert.equal(ob(a, 'unit-ok').receipt, again.id);
      assert.equal(ob(a, 'unit-ok').attempt, null);
      assert.equal(a.decision, 'ready', JSON.stringify(a.blockers));
      assert.deepEqual([...a.incomplete_runs].sort(), [optional, older, newer].sort(), 'the unfinished runs are still there, and still listed');
    }));

  test('V05: a newest run whose receipt cannot be read does not leave the older pass standing', T, () =>
    withBuild({}, async (root) => {
      const first = await runCheck(root, 'unit', 0);
      await delay(5);
      const second = await runCheck(root, 'unit', 0);
      put(root, `.gcg/runs/${second.id}/receipt.json`, '{}\n');
      const a = await assessOk(root);
      const o = ob(a, 'unit-ok');
      assert.equal(o.receipt, first.id);
      assert.equal(o.outcome, 'inconclusive');
      assert.equal(o.receipt_outcome, 'pass');
      assert.deepEqual(o.attempt, { id: second.id, started: second.started, state: 'its receipt cannot be read' });
      assert.deepEqual(a.invalid_receipts, [second.id]);
      assert.equal(a.decision, 'blocked');
    }));

  test('V05: a run folder that cannot be tied to a check is named, and blocks', T, () =>
    withBuild({}, async (root) => {
      const run = await runCheck(root, 'unit', 0);
      assert.equal((await assessOk(root)).decision, 'ready');
      const unreadable = begun(root, 'unit', later(run.finished, 1000), 'not json\n');
      let a = await assessOk(root);
      assert.deepEqual(a.untied_runs, [unreadable]);
      assert.equal(ob(a, 'unit-ok').outcome, 'pass', 'no row can be said to be the one it follows');
      assert.equal(a.decision, 'blocked');
      assert.ok(a.blockers.some((b) => b.includes(unreadable) && b.includes('no record of which check it was')), JSON.stringify(a.blockers));
      const shown = await text(root, 'status');
      assert.ok(shown.out.includes(`Run folders that name no check: ${unreadable}.`), shown.why);

      // A start record for another folder, or with a time that is not one, ties nothing either.
      rmSync(join(runsDir(root), unreadable), { recursive: true });
      const other = begun(root, 'unit', later(run.finished, 2000), JSON.stringify({ schema: 'gcg-started/1', id: 'another', kind: 'check', check: 'unit', started: later(run.finished, 2000) }));
      const noTime = begun(root, 'unit', later(run.finished, 3000), JSON.stringify({ schema: 'gcg-started/1', id: `${later(run.finished, 3000).replace(/[-:.]/g, '')}-unit-abc123`, kind: 'check', check: 'unit', started: 'yesterday' }));
      mkdirSync(join(runsDir(root), 'empty'));
      a = await assessOk(root);
      assert.deepEqual([...a.untied_runs].sort(), [other, noTime, 'empty'].sort());
      assert.equal(a.decision, 'blocked');
    }));

  test('V05: a person\'s report awaiting an answer, or unreadable, is no run of a check', T, () =>
    withBuild(
      {
        contract: contract({ checks: { unit: passCheck() }, obligations: { 'unit-ok': obligation('unit'), phone: observation({ artifact: 'dist/app.html' }) }, requires: ['unit-ok'] }),
        files: { 'dist/app.html': '<html>a</html>\n' },
      },
      async (root) => {
        await runCheck(root, 'unit', 0);
        const pending = await handover(root, 'phone', 'dist/app.html');
        const answered = await handover(root, 'phone', 'dist/app.html');
        await report(root, answered, 'pass');
        put(root, `.gcg/runs/${answered}/receipt.json`, '{}\n');
        const a = await assessOk(root);
        assert.deepEqual(a.untied_runs, []);
        assert.deepEqual(a.pending_observations, [pending]);
        assert.deepEqual(a.invalid_receipts, [answered]);
        assert.equal(a.decision, 'ready', JSON.stringify(a.blockers));
      },
    ));

  test('V06: a prerequisite reported as a skipped required case is inconclusive; a failure stays a failure', T, () =>
    withBuild(
      {
        contract: contract({
          checks: {
            browsers: resultCheck('specs/browsers.json', { required_cases: ['chromium.open', 'webkit.open'] }),
            opaque: proc(['checks/exit.mjs', '1']),
          },
        }),
        files: { 'specs/browsers.json': spec(RESULT([{ id: 'chromium.open', outcome: 'pass' }, { id: 'webkit.open', outcome: 'skip', qualifications: ['webkit is not installed on this machine'] }])) },
      },
      async (root) => {
        const skipped = await runCheck(root, 'browsers', 1);
        assert.equal(skipped.outcome, 'inconclusive', 'a missing browser is not a pass, and not a product failure');
        assert.ok(skipped.reasons.some((r) => r.includes('required and skipped: webkit.open')), JSON.stringify(skipped.reasons));
        assert.ok(skipped.qualifications.includes('webkit.open: webkit is not installed on this machine'), 'what was missing is on the receipt');

        // The same report with a nonzero exit is a failure: the exit status decides.
        put(root, 'specs/browsers.json', spec(RESULT([{ id: 'chromium.open', outcome: 'pass' }, { id: 'webkit.open', outcome: 'skip' }]), { exit: 1 }));
        assert.equal((await runCheck(root, 'browsers', 1)).outcome, 'fail');
        // A case that failed is a failure at exit zero, beside a skipped one.
        put(root, 'specs/browsers.json', spec(RESULT([{ id: 'chromium.open', outcome: 'fail' }, { id: 'webkit.open', outcome: 'skip' }])));
        assert.equal((await runCheck(root, 'browsers', 1)).outcome, 'fail');
        // A report that cannot be read is not guessed into anything better.
        put(root, 'specs/browsers.json', spec('not json'));
        assert.equal((await runCheck(root, 'browsers', 1)).outcome, 'inconclusive');

        const opaque = await runCheck(root, 'opaque', 1);
        assert.equal(opaque.outcome, 'fail', 'a plain command that exits nonzero is a failure');
        assert.ok(opaque.reasons.some((r) => r.includes('the process exited 1') && r.includes('cannot say whether the product or what it ran on was the cause')), JSON.stringify(opaque.reasons));
        const a = await assessOk(root);
        assert.equal(a.decision, 'blocked');
      },
    ));

  test('V07: a pass, a failure on changed inputs, the inputs put back: the old pass is not brought back', T, () =>
    withBuild(
      {
        contract: contract({ inputs: { code: { include: ['src/**', 'checks/**'] } }, checks: { unit: resultCheck('src/unit.json', { required_cases: ['adds'] }) } }),
        files: { 'src/unit.json': spec(RESULT([{ id: 'adds', outcome: 'pass' }])) },
      },
      async (root) => {
        const stateA = readFileSync(join(root, 'src/unit.json'));
        const passed = await runCheck(root, 'unit', 0);
        put(root, 'src/unit.json', spec(RESULT([{ id: 'adds', outcome: 'fail' }])));
        await delay(5);
        const failed = await runCheck(root, 'unit', 1);
        put(root, 'src/unit.json', stateA);
        const a = await assessOk(root);
        const o = ob(a, 'unit-ok');
        assert.equal(o.receipt, failed.id, 'the newest finished receipt is the one assessed');
        assert.equal(o.outcome, 'fail');
        assert.equal(o.applicability, 'stale');
        assert.ok(o.reasons.some((r) => r.includes('the input set "code" has changed since the receipt')), JSON.stringify(o.reasons));
        assert.deepEqual(o.earlier, [{ id: passed.id, outcome: 'pass' }], 'the pass is history, on the inputs as they are again');
        assert.equal(a.decision, 'blocked');
        const shown = await text(root, 'status');
        assert.match(shown.out, /\| unit-ok \| R1 \| yes \| fail \| stale \|/, shown.why);
        assert.ok(shown.out.includes(`pass (${passed.id})`), 'the text names the earlier pass too');
        // Run again on the inputs as they are: that is what brings a pass back.
        await delay(5);
        const again = await runCheck(root, 'unit', 0);
        const b = await assessOk(root);
        assert.equal(ob(b, 'unit-ok').receipt, again.id);
        assert.equal(ob(b, 'unit-ok').applicability, 'current');
        assert.ok(ob(b, 'unit-ok').qualifications.some((q) => q.includes(`ended fail (${failed.id})`)) === false, 'the failure was on other inputs, so it is history and not a qualification');
        assert.deepEqual(ob(b, 'unit-ok').earlier.map((e) => e.outcome), ['pass', 'fail']);
      },
    ));

  test('V08: a failure before a pass on the same inputs is in the text as it is in the document', T, () =>
    withBuild({ contract: contract({ checks: { flaky: proc(['checks/flaky.mjs', 'scratch/count.txt']) } }) }, async (root) => {
      const first = await runCheck(root, 'flaky', 1);
      const second = await runCheck(root, 'flaky', 0);
      const shown = await text(root, 'status');
      assert.ok(shown.out.includes(`fail (${first.id})`), shown.why);
      assert.ok(shown.out.includes(`an earlier run on the same inputs ended fail (${first.id})`), shown.why);
      assert.ok(shown.out.includes(`| ${second.id} |`), shown.why);
    }));

  test('V10: assess says where it saved, once; --json is one document; status saves nothing', T, () =>
    withBuild({}, async (root) => {
      await runCheck(root, 'unit', 0);
      const status = await text(root, 'status');
      assert.equal(status.code, 0, status.why);
      assert.match(status.out, /^Nothing saved: a status writes no assessment\.$/m);
      assert.doesNotMatch(status.out, /Assessment saved/);
      assert.deepEqual(assessmentFiles(root), [], 'a status writes none');

      const shown = await text(root, 'assess', '--boundary', 'release');
      assert.equal(shown.code, 0, shown.why);
      const files = assessmentFiles(root);
      assert.equal(files.length, 1, 'one invocation, one document');
      const said = /^Assessment saved: (\.gcg\/assessments\/([^\s/]+)\.json)$/m.exec(shown.out);
      assert.ok(said, shown.why);
      assert.equal(`${said[2]}.json`, files[0], 'the path printed is the file written');
      const doc = JSON.parse(readFileSync(join(root, said[1]), 'utf8'));
      assert.equal(doc.id, said[2]);
      assert.equal(doc.schema, 'gcg-assessment/2');
      assert.equal(doc.decision, 'ready');
      assert.match(shown.out, /^Decision: ready \(eligible: true\)$/m);

      const asJson = await assess(root);
      assert.equal(asJson.code, 0, asJson.why);
      assert.ok(asJson.json, 'standard output is one JSON document and nothing else');
      assert.doesNotMatch(asJson.out, /Assessment saved/);
      assert.ok(assessmentFiles(root).includes(`${asJson.json.id}.json`), 'its id names the file it wrote');
      assert.equal(assessmentFiles(root).length, 2, 'a second invocation is a second assessment');
    }));

  test('mutation: with the missing-case rule switched off, V02\'s new obligation reads pass', T, () =>
    withBuild({ contract: BEFORE, files: GATE_FILES, runner: mutated('missing-cases') }, async (root) => {
      const { a } = await grownContractScenario(root);
      assert.equal(ob(a, 'picture').outcome, 'pass', 'the fixture fails when the safeguard is off');
    }));

  test('mutation: with attempts switched off, V04\'s unfinished run changes nothing', T, () =>
    withBuild({ runner: mutated('attempts') }, async (root) => {
      const { a } = await unfinishedRunScenario(root);
      assert.equal(ob(a, 'unit-ok').outcome, 'pass', 'the fixture fails when the safeguard is off');
      assert.equal(a.decision, 'ready');
    }));
});

// The review of 0.4.0 (Codex, gpt-6.2-astra, one round on the change, 15 findings, all taken).
// Tests 1, 2, "3, 8", 4, 6, 7 and 12 were run on the runner as it was reviewed and failed there;
// they pass on the one that answers them. Test 9's fix was made while the review ran, so it was
// not seen to fail. Tests 13, 14 and 15 tighten tests the review found too loose: the runner
// already did what they ask. Findings 5, 10 and 11 were in the reference alone.
describe('gcg-evidence: review of 0.4.0', { concurrency: 4 }, () => {
  const link = (t, target, path, type) => {
    try {
      symlinkSync(target, path, type);
      return true;
    } catch (e) {
      t.skip(`this account cannot make links here (${e.code})`);
      return false;
    }
  };
  const later = (time, ms) => new Date(Date.parse(time) + ms).toISOString();
  const stamp = (time) => time.replace(/[-:.]/g, '');
  const startRecord = (id, check, time) => JSON.stringify({ schema: 'gcg-started/1', id, kind: 'check', check, started: time }, null, 2) + '\n';
  function begun(root, check, time, record) {
    const id = `${stamp(time)}-${check}-abc123`;
    put(root, `.gcg/runs/${id}/started.json`, record ?? startRecord(id, check, time));
    return id;
  }
  const rewriteReceipt = (root, id, change) => {
    const file = join(runsDir(root), id, 'receipt.json');
    const r = JSON.parse(readFileSync(file, 'utf8'));
    change(r);
    writeFileSync(file, JSON.stringify(r, null, 2) + '\n');
  };

  test('1: a link among the runs that leads nowhere could be any run, and blocks', T, (t) =>
    withBuild({}, async (root) => {
      await runCheck(root, 'unit', 0);
      if (!link(t, join(root, 'no-such-folder'), join(runsDir(root), 'archive'), 'junction')) return;
      const a = await assessOk(root);
      assert.ok(a.invalid_receipts.includes('archive'));
      assert.deepEqual(a.untied_runs, ['archive']);
      assert.equal(a.decision, 'blocked');
    }));

  test('2: a start record that names another check than its folder does ties the run to neither', T, () =>
    withBuild({ contract: contract({ checks: { unit: passCheck(), extra: passCheck() }, requires: ['unit-ok'] }) }, async (root) => {
      const run = await runCheck(root, 'unit', 0);
      const time = later(run.finished, 1000);
      const id = `${stamp(time)}-unit-abc123`;
      put(root, `.gcg/runs/${id}/started.json`, startRecord(id, 'extra', time));
      let a = await assessOk(root);
      assert.deepEqual(a.untied_runs, [id], 'the folder says unit, the record says extra');
      assert.equal(ob(a, 'extra-ok').attempt, null);
      assert.equal(a.decision, 'blocked');
      // The same for a record whose time is not the folder's.
      put(root, `.gcg/runs/${id}/started.json`, startRecord(id, 'unit', later(time, -86400000)));
      a = await assessOk(root);
      assert.deepEqual(a.untied_runs, [id]);
      assert.equal(a.decision, 'blocked');
    }));

  test('3, 8: a receipt whose own start time is not one is ordered by its start record, and never stops an assessment', T, () =>
    withBuild({}, async (root) => {
      const run = await runCheck(root, 'unit', 0);
      const older = begun(root, 'unit', later(run.started, -60000));
      // A time far ahead, in a shape that is not a time: it must not push the receipt past a run begun after it.
      rewriteReceipt(root, run.id, (r) => { r.started = ['2099-01-01T00:00:00.000Z']; });
      let a = await assessOk(root);
      assert.equal(ob(a, 'unit-ok').attempt, null, 'the start record still says when the run began: the older attempt is older');
      assert.equal(a.decision, 'ready', JSON.stringify(a.blockers));
      const newer = begun(root, 'unit', later(run.finished, 1000));
      a = await assessOk(root);
      assert.equal(ob(a, 'unit-ok').attempt?.id, newer);
      assert.equal(ob(a, 'unit-ok').outcome, 'inconclusive');
      rmSync(join(runsDir(root), newer), { recursive: true });

      // Something that cannot be turned into text at all.
      rewriteReceipt(root, run.id, (r) => { r.started = { toString: null }; });
      a = await assessOk(root);
      assert.equal(a.decision, 'ready', JSON.stringify(a.blockers));

      // With no start record either, nothing says which began first: the attempt counts, and the reason says why.
      rmSync(join(runsDir(root), run.id, 'started.json'));
      a = await assessOk(root);
      const o = ob(a, 'unit-ok');
      assert.equal(o.attempt?.id, older);
      assert.equal(o.outcome, 'inconclusive');
      assert.ok(o.reasons.some((r) => r.includes('no record of when its own run began')), JSON.stringify(o.reasons));
      assert.equal(a.decision, 'blocked');
    }));

  test('4: a case id from the contract is scrubbed where the assessment lists it as missing', T, () =>
    withBuild(
      { contract: contract({ checks: { gate: resultCheck('specs/gate.json', { required_cases: ['state'] }) }, obligations: { state: obligation('gate', { cases: ['state'] }) } }), files: { 'specs/gate.json': spec(RESULT([{ id: 'state', outcome: 'pass' }])) } },
      async (root) => {
        await runCheck(root, 'gate', 0);
        const secret = '/private/customer/project';
        const grown = contract({
          checks: { gate: resultCheck('specs/gate.json', { required_cases: ['state', secret] }) },
          obligations: { state: obligation('gate', { cases: ['state'] }), other: obligation('gate', { cases: [secret] }) },
        });
        put(root, '.gcg/contract.json', JSON.stringify(grown, null, 2) + '\n');
        const a = await assess(root);
        assert.equal(a.code, 0, a.why);
        assert.equal(ob(a.json, 'other').outcome, 'not_run');
        assert.deepEqual(ob(a.json, 'other').missing_cases, ['<path>']);
        assert.ok(!a.out.includes(secret), 'the path is nowhere in the document');
        const file = readFileSync(join(root, '.gcg', 'assessments', `${a.json.id}.json`), 'utf8');
        assert.ok(!file.includes(secret), 'nor in the file');
      },
    ));

  test('6: a folder called handover.json does not make a run of a check into a person\'s report', T, () =>
    withBuild({}, async (root) => {
      const run = await runCheck(root, 'unit', 0);
      const id = begun(root, 'unit', later(run.finished, 1000));
      mkdirSync(join(runsDir(root), id, 'handover.json'));
      const a = await assessOk(root);
      assert.deepEqual(a.pending_observations, []);
      assert.equal(ob(a, 'unit-ok').attempt?.id, id);
      assert.equal(ob(a, 'unit-ok').outcome, 'inconclusive');
      assert.equal(a.decision, 'blocked');
    }));

  test('7: a finished run begun after an attempt supersedes it, also when an older run finishes last', T, () =>
    withBuild({}, async (root) => {
      const a1 = await runCheck(root, 'unit', 0);
      await delay(20);
      const c = await runCheck(root, 'unit', 0);
      assert.ok(Date.parse(c.started) > Date.parse(a1.started) + 1);
      // The older run is made the one that finished last, as a slow run would have been.
      rewriteReceipt(root, a1.id, (r) => { r.finished = later(c.finished, 1000); });
      const b = begun(root, 'unit', later(a1.started, 1));
      const a = await assessOk(root);
      const o = ob(a, 'unit-ok');
      assert.equal(o.receipt, a1.id, 'the newest finished receipt is still the one assessed');
      assert.equal(o.attempt, null, 'the run begun after the attempt finished: the attempt is answered');
      assert.equal(o.outcome, 'pass');
      assert.deepEqual(a.incomplete_runs, [b]);
      assert.equal(a.decision, 'ready', JSON.stringify(a.blockers));
    }));

  test('9: an attempt begun at the same instant as the receipt\'s run counts: the records cannot say which was last', T, () =>
    withBuild({}, async (root) => {
      const run = await runCheck(root, 'unit', 0);
      const id = begun(root, 'unit', run.started);
      const a = await assessOk(root);
      assert.equal(ob(a, 'unit-ok').attempt?.id, id);
      assert.equal(a.decision, 'blocked');
    }));

  test('12: the blocker says what is wrong with the later run, not that it is unfinished', T, () =>
    withBuild({}, async (root) => {
      await runCheck(root, 'unit', 0);
      await delay(5);
      const second = await runCheck(root, 'unit', 0);
      put(root, `.gcg/runs/${second.id}/receipt.json`, '{}\n');
      const a = await assessOk(root);
      assert.ok(a.blockers.some((b) => b.includes(`a later run (${second.id}): its receipt cannot be read`)), JSON.stringify(a.blockers));
      assert.ok(!a.blockers.some((b) => b.includes('unfinished')), JSON.stringify(a.blockers));
    }));

  test('13: the earlier failure is in the document\'s history and in the text\'s, each on its own', T, () =>
    withBuild({ contract: contract({ checks: { flaky: proc(['checks/flaky.mjs', 'scratch/count.txt']) } }) }, async (root) => {
      const first = await runCheck(root, 'flaky', 1);
      await runCheck(root, 'flaky', 0);
      const doc = (await gcg(root, 'status')).json;
      assert.deepEqual(ob(doc, 'flaky-ok').earlier, [{ id: first.id, outcome: 'fail' }]);
      assert.ok(ob(doc, 'flaky-ok').qualifications.some((q) => q === `runner: an earlier run on the same inputs ended fail (${first.id})`));
      const shown = await start(root, ['status'], { json: false }).done;
      assert.ok(shown.out.includes(`earlier: fail (${first.id})`), shown.why);
      assert.ok(shown.out.includes(`qualified: runner: an earlier run on the same inputs ended fail (${first.id})`), shown.why);
    }));

  test('14: the line that says where the assessment was saved is printed once, and last', T, () =>
    withBuild({}, async (root) => {
      await runCheck(root, 'unit', 0);
      const shown = await start(root, ['assess', '--boundary', 'release'], { json: false }).done;
      const lines = shown.out.replace(/\r?\n$/, '').split(/\r?\n/);
      assert.match(lines[lines.length - 1], /^Assessment saved: \.gcg\/assessments\/[^\s/]+\.json$/, shown.why);
      assert.equal(lines.filter((l) => l.includes('Assessment saved')).length, 1);
      const status = await start(root, ['status'], { json: false }).done;
      const last = status.out.replace(/\r?\n$/, '').split(/\r?\n/).pop();
      assert.equal(last, 'Nothing saved: a status writes no assessment.');
    }));

  test('15: a report that cannot be read leaves the older report\'s row as it was', T, () =>
    withBuild(
      {
        contract: contract({ checks: { unit: passCheck() }, obligations: { 'unit-ok': obligation('unit'), phone: observation({ artifact: 'dist/app.html' }) }, requires: ['unit-ok', 'phone'] }),
        files: { 'dist/app.html': '<html>a</html>\n' },
      },
      async (root) => {
        await runCheck(root, 'unit', 0);
        const first = await handover(root, 'phone', 'dist/app.html');
        await report(root, first, 'pass');
        const second = await handover(root, 'phone', 'dist/app.html');
        await report(root, second, 'pass');
        put(root, `.gcg/runs/${second}/receipt.json`, '{}\n');
        const a = await assessOk(root);
        const o = ob(a, 'phone');
        assert.equal(o.receipt, first);
        assert.equal(o.outcome, 'pass');
        assert.equal(o.attempt, null, 'a report is no run of a check');
        assert.deepEqual(a.untied_runs, []);
        assert.equal(a.decision, 'ready', JSON.stringify(a.blockers));
      },
    ));
});
