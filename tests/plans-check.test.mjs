// Tests for the skill's plans-check script.   node --test tests/
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const script = join(here, '..', '.claude', 'skills', 'go-claude-go', 'scripts', 'plans-check.mjs');
const { expandBraces, findPlan, globToRegExp, globsOverlap, ownsMatcher, parseFrontmatter, readPlans, subjectOwner } = await import(
  'file://' + script.replaceAll('\\', '/')
);

function plan(id, fields = {}) {
  const f = { title: 'A task', status: 'ready', depends_on: '[]', owns: '[]', reads: '[architecture.md]', updated: '2026-01-02', ...fields };
  const lines = ['---', `id: ${id}`];
  for (const [k, v] of Object.entries(f)) if (v !== null) lines.push(`${k}: ${v}`);
  lines.push('---', '', `# ${id}`, '');
  return lines.join('\n');
}

function build(files) {
  const root = mkdtempSync(join(tmpdir(), 'plans-check-'));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

function run(root, ...args) {
  const res = spawnSync(process.execPath, [script, '--root', root, ...args], { encoding: 'utf8' });
  return { code: res.status, out: res.stdout + res.stderr };
}

function withBuild(files, fn) {
  const root = build(files);
  try {
    return fn(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test('a clean set passes and lists each plan with its status', () => {
  withBuild(
    {
      'plans/T00-foundation.md': plan('T00-foundation', { owns: '[package.json, src/contracts/**, scripts/**]', status: 'done' }),
      'plans/T01-engine.md': plan('T01-engine', { owns: '[src/engine/**, tests/engine/**]', depends_on: '[T00]' }),
      'plans/T02-ui.md': plan('T02-ui', { owns: '[src/ui/**]', depends_on: '[T00-foundation, T01]' }),
      'plans/README.md': '# Plans\n',
      'plans/RECONCILIATION.md': 'not a plan, no frontmatter\n',
    },
    (root) => {
      const r = run(root);
      assert.equal(r.code, 0, r.out);
      assert.match(r.out, /3 plans/);
      assert.match(r.out, /done\s+T00-foundation/);
      assert.match(r.out, /\nOK\n/);
    },
  );
});

test('two plans owning the same path fail, and the message names both', () => {
  withBuild(
    {
      'plans/T00-foundation.md': plan('T00-foundation', { owns: '[src/**]' }),
      'plans/T01-engine.md': plan('T01-engine', { owns: '[src/engine/**]' }),
    },
    (root) => {
      const r = run(root);
      assert.equal(r.code, 1);
      assert.match(r.out, /overlap: T00-foundation owns "src\/\*\*" and T01-engine owns "src\/engine\/\*\*"/);
      assert.match(r.out, /FAIL: 1 problem/);
    },
  );
});

test('an overlap that sample paths would miss is still found', () => {
  // src/core/x.test.ts matches both, though neither glob is a prefix of the other.
  assert.equal(globsOverlap('src/**/*.test.ts', 'src/core/**'), true);
  assert.equal(globsOverlap('src/*/index.ts', 'src/ui/*.ts'), true);
  assert.equal(globsOverlap('docs/*.md', 'docs/guide/**'), false);
  assert.equal(globsOverlap('src/a/**', 'src/ab/**'), false);
  assert.equal(globsOverlap('README.md', 'readme.md'), true, 'case is ignored');
  assert.equal(globsOverlap('src/?.ts', 'src/ab.ts'), false);
  assert.equal(globsOverlap('src/?.ts', 'src/*.ts'), true);
  assert.equal(globsOverlap('a/*', 'a/b/c'), false, 'a single star stays in one folder');
  assert.equal(globsOverlap('a/**', 'a/b/c'), true);
});

test('braces expand before matching', () => {
  assert.deepEqual(expandBraces('tests/{core,engine}/**'), ['tests/core/**', 'tests/engine/**']);
  withBuild(
    {
      'plans/T00-foundation.md': plan('T00-foundation', { owns: '[tests/unit/{contracts,core}/**]' }),
      'plans/T01-engine.md': plan('T01-engine', { owns: '[tests/unit/core/**]' }),
    },
    (root) => {
      const r = run(root);
      assert.equal(r.code, 1);
      assert.match(r.out, /overlap: .*"tests\/unit\/core\/\*\*".*"tests\/unit\/core\/\*\*"/);
    },
  );
});

test('glob matching: ** crosses folders and **/ may match none', () => {
  assert.equal(globToRegExp('src/**').test('src/a/b/c.ts'), true);
  assert.equal(globToRegExp('src/**').test('src'), false);
  assert.equal(globToRegExp('src/**/x.ts').test('src/x.ts'), true);
  assert.equal(globToRegExp('src/**/x.ts').test('src/a/b/x.ts'), true);
  assert.equal(globToRegExp('src/*.ts').test('src/a/b.ts'), false);
  assert.equal(globToRegExp('vite.config.ts').test('vite.config.ts'), true);
  assert.equal(globToRegExp('vite.config.ts').test('vitexconfig.ts'), false, 'a dot is a dot');
});

test('frontmatter problems are reported one by one', () => {
  withBuild(
    {
      'plans/T00-foundation.md': plan('T00-foundation', { status: 'finished', updated: 'yesterday' }),
      'plans/T01-engine.md': plan('T01-wrong-id', { owns: null }),
      'plans/T02-none.md': '# no frontmatter here\n',
    },
    (root) => {
      const r = run(root);
      assert.equal(r.code, 1);
      assert.match(r.out, /T00-foundation\.md: unknown status "finished"/);
      assert.match(r.out, /T00-foundation\.md: updated "yesterday" is not YYYY-MM-DD/);
      assert.match(r.out, /T01-engine\.md: missing "owns"/);
      assert.match(r.out, /T01-engine\.md: id "T01-wrong-id" does not match the file name/);
      assert.match(r.out, /T02-none\.md: no frontmatter/);
    },
  );
});

test('dependencies must resolve, and a cycle is named', () => {
  withBuild(
    {
      'plans/T00-foundation.md': plan('T00-foundation', { depends_on: '[T02]' }),
      'plans/T01-engine.md': plan('T01-engine', { depends_on: '[T00, T09]' }),
      'plans/T02-ui.md': plan('T02-ui', { depends_on: '[T01]' }),
    },
    (root) => {
      const r = run(root);
      assert.equal(r.code, 1);
      assert.match(r.out, /T01-engine\.md: depends on "T09", which is not a plan/);
      assert.match(r.out, /dependency cycle: T00-foundation -> T02-ui -> T01-engine -> T00-foundation/);
    },
  );
});

test('two plans may not share a number', () => {
  withBuild(
    {
      'plans/T01-engine.md': plan('T01-engine', { owns: '[src/engine/**]' }),
      'plans/T01-ui.md': plan('T01-ui', { owns: '[src/ui/**]' }),
    },
    (root) => {
      const r = run(root);
      assert.equal(r.code, 1);
      assert.match(r.out, /T01-ui\.md: T01 is also the number of plans\/T01-engine\.md/);
    },
  );
});

test('owning a folder by its bare name is caught', () => {
  withBuild(
    {
      'plans/T00-foundation.md': plan('T00-foundation', { owns: '[scripts]' }),
      'scripts/tool.mjs': '// tool\n',
    },
    (root) => {
      const r = run(root);
      assert.equal(r.code, 1);
      assert.match(r.out, /owns "scripts", which is a folder; write "scripts\/\*\*"/);
    },
  );
});

test('a trailing slash means the whole folder, and updated may carry a time', () => {
  withBuild(
    {
      'plans/T00-foundation.md': plan('T00-foundation', { owns: '[scripts/]', updated: '2026-12-02T23:00Z' }),
      'plans/T01-engine.md': plan('T01-engine', { owns: '[scripts/tool.mjs]' }),
      'scripts/tool.mjs': '// tool\n',
    },
    (root) => {
      const r = run(root);
      assert.equal(r.code, 1);
      assert.match(r.out, /overlap: T00-foundation owns "scripts\/\*\*" and T01-engine owns "scripts\/tool\.mjs"/);
      assert.match(r.out, /FAIL: 1 problem/);
      assert.deepEqual(run(root, '--owner', 'scripts/lib/x.mjs'), { code: 0, out: 'T00-foundation\n' });
    },
  );
});

test('lists may be written one item per line, and a status may carry a comment', () => {
  const text = [
    '---',
    'id: T03-sky',
    'title: "Sky: gradient and sun"',
    'status: ready        # draft | ready | in-progress | blocked | done | abandoned',
    'depends_on: [T00, T01]',
    'owns:',
    '  - src/layers/sky/**',
    '  - "tests/unit/sky/**"   # quoted is fine',
    'reads: [architecture.md]',
    'updated: 2026-11-14',
    '---',
  ].join('\n');
  const data = parseFrontmatter(text);
  assert.equal(data.status, 'ready');
  assert.equal(data.title, 'Sky: gradient and sun');
  assert.deepEqual(data.owns, ['src/layers/sky/**', 'tests/unit/sky/**']);
  assert.deepEqual(data.depends_on, ['T00', 'T01']);
});

test('an inline list may wrap over several lines', () => {
  const text = [
    '---',
    'owns: [architecture.md, AGENTS.md, docs/RUN_LOG.md,',
    '       .gitattributes, .gitignore,',
    '       .githooks/**]',
    'title: after the list',
    '---',
  ].join('\n');
  const data = parseFrontmatter(text);
  assert.deepEqual(data.owns, ['architecture.md', 'AGENTS.md', 'docs/RUN_LOG.md', '.gitattributes', '.gitignore', '.githooks/**']);
  assert.equal(data.title, 'after the list');
  // A list that never closes stops at the next key and does not swallow it.
  const open = parseFrontmatter(['---', 'owns: [a.md,', '  b.md', 'title: kept', '---'].join('\n'));
  assert.deepEqual(open.owns, ['a.md', 'b.md']);
  assert.equal(open.title, 'kept');
});

test('--owner names the one plan that owns a path; a plan owns its own file', () => {
  withBuild(
    {
      'plans/T00-foundation.md': plan('T00-foundation', { owns: '[package.json, plans/README.md]' }),
      'plans/T01-engine.md': plan('T01-engine', { owns: '[src/engine/**]' }),
    },
    (root) => {
      assert.deepEqual(run(root, '--owner', 'src/engine/loop.ts'), { code: 0, out: 'T01-engine\n' });
      assert.deepEqual(run(root, '--owner', 'src\\engine\\loop.ts'), { code: 0, out: 'T01-engine\n' });
      assert.deepEqual(run(root, '--owner', 'plans/T01-engine.md'), { code: 0, out: 'T01-engine\n' });
      assert.deepEqual(run(root, '--owner', 'src/ui/app.ts'), { code: 1, out: 'none\n' });
      const plans = readPlans(root);
      assert.equal(findPlan(plans, 'T01').id, 'T01-engine');
      assert.equal(ownsMatcher(findPlan(plans, 'T00'))('package.json'), true);
    },
  );
});

test('--unowned lists files no plan owns and leaves ignored files alone', () => {
  withBuild(
    {
      'plans/T00-foundation.md': plan('T00-foundation', { owns: '[package.json, .gitignore]' }),
      'package.json': '{}\n',
      '.gitignore': 'node_modules/\n',
      'node_modules/x/index.js': '\n',
      'src/stray.ts': '\n',
    },
    (root) => {
      const init = spawnSync('git', ['init', '-q', '-b', 'main', root], { encoding: 'utf8' });
      assert.equal(init.status, 0, init.stderr);
      const r = run(root, '--unowned');
      assert.equal(r.code, 1);
      assert.match(r.out, /unowned: src\/stray\.ts/);
      assert.doesNotMatch(r.out, /node_modules/);
      assert.doesNotMatch(r.out, /unowned: package\.json/);
      assert.doesNotMatch(r.out, /unowned: plans\/T00-foundation\.md/);
      assert.equal(run(root).code, 0, 'without the flag, an unowned file is not a failure');
    },
  );
});

test("the run's own files have an owner, RUN, listed in the plan index", () => {
  const index = ['---', 'owns: [architecture.md, AGENTS.md, CLAUDE.md, docs/RUN_LOG.md, .githooks/**]', '---', '', '# Plans', ''].join('\n');
  withBuild(
    {
      'plans/README.md': index,
      'plans/T00-foundation.md': plan('T00-foundation', { owns: '[package.json]' }),
      'architecture.md': '# design\n',
      'AGENTS.md': '# agents\n',
      'CLAUDE.md': '@AGENTS.md\n',
      'docs/RUN_LOG.md': '# log\n',
      '.githooks/commit-msg': '#!/bin/sh\n',
      'package.json': '{}\n',
    },
    (root) => {
      assert.equal(spawnSync('git', ['init', '-q', '-b', 'main', root]).status, 0);
      const r = run(root, '--unowned');
      assert.equal(r.code, 0, r.out);
      assert.match(r.out, /RUN \(the run's own files, plans\/README\.md\)/);
      assert.match(r.out, /1 plans/, 'RUN is not counted as a plan');
      assert.deepEqual(run(root, '--owner', 'architecture.md'), { code: 0, out: 'RUN\n' });
      assert.deepEqual(run(root, '--owner', 'plans/README.md'), { code: 0, out: 'RUN\n' });
      assert.deepEqual(run(root, '--owner', '.githooks/commit-msg'), { code: 0, out: 'RUN\n' });
    },
  );
});

test('the small-mode layout passes: one build plan, the release plan, and RUN with the kept evidence', () => {
  // references/plans.md, "Small builds": T00 is the whole build and not only the foundation, the
  // release plan owns the README and the release file, and the evidence kept at a release is
  // RUN's, so that the release plan can be done before its own assessment exists.
  const index = [
    '---',
    'owns: [architecture.md, AGENTS.md, CLAUDE.md, docs/GOVERNANCE.md, docs/RUN_LOG.md, .gitattributes, .gitignore,',
    '       .githooks/**, .gcg/contract.json, .gcg/open-items.json, docs/verification/**]',
    '---',
    '',
    '# Plans',
    '',
  ].join('\n');
  withBuild(
    {
      'plans/README.md': index,
      'plans/T00-build.md': plan('T00-build', { owns: '[package.json, package-lock.json, scripts/**, src/**, tests/**]', status: 'done' }),
      'plans/T01-release.md': plan('T01-release', { owns: '[README.md, THIRD_PARTY_NOTICES.md, docs/release/**]', depends_on: '[T00]', status: 'done' }),
      'architecture.md': '# design\n',
      'AGENTS.md': '# agents\n',
      'CLAUDE.md': '@AGENTS.md\n',
      'docs/GOVERNANCE.md': '# profile\n',
      'docs/RUN_LOG.md': '# log\n',
      '.gitattributes': '* text=auto eol=lf\n',
      '.gitignore': 'node_modules/\n.gcg/runs/\n.gcg/assessments/\n',
      '.githooks/commit-msg': '#!/bin/sh\n',
      '.gcg/contract.json': '{}\n',
      '.gcg/open-items.json': '{}\n',
      '.gcg/runs/x/receipt.json': '{}\n',
      'docs/verification/thing-v1.0.0/run.json': '{}\n',
      'docs/verification/thing-v1.0.0/assessment.json': '{}\n',
      'package.json': '{}\n',
      'package-lock.json': '{}\n',
      'scripts/plans-check.mjs': '\n',
      'scripts/build.mjs': '\n',
      'src/main.js': '\n',
      'tests/main.test.mjs': '\n',
      'README.md': '# thing\n',
      'THIRD_PARTY_NOTICES.md': 'none\n',
      'docs/release/thing.html': '<!doctype html>\n',
    },
    (root) => {
      assert.equal(spawnSync('git', ['init', '-q', '-b', 'main', root]).status, 0);
      const r = run(root, '--unowned');
      assert.equal(r.code, 0, r.out);
      assert.match(r.out, /2 plans/);
      assert.deepEqual(run(root, '--owner', 'docs/verification/thing-v1.0.0/run.json'), { code: 0, out: 'RUN\n' });
      assert.deepEqual(run(root, '--owner', 'docs/release/thing.html'), { code: 0, out: 'T01-release\n' });
      assert.deepEqual(run(root, '--owner', 'src/main.js'), { code: 0, out: 'T00-build\n' });
    },
  );
});

test('a plan may not own what the run owns', () => {
  withBuild(
    {
      'plans/README.md': '---\nowns: [AGENTS.md, docs/**]\n---\n# Plans\n',
      'plans/T05-release.md': plan('T05-release', { owns: '[README.md, docs/screenshots/**]' }),
    },
    (root) => {
      const r = run(root);
      assert.equal(r.code, 1);
      assert.match(r.out, /overlap: T05-release owns "docs\/screenshots\/\*\*" and RUN owns "docs\/\*\*"/);
    },
  );
});

test('a plan index with no frontmatter means no RUN owner', () => {
  withBuild(
    {
      'plans/README.md': '# Plans\n',
      'plans/T00-foundation.md': plan('T00-foundation', { owns: '[package.json]' }),
    },
    (root) => {
      const r = run(root);
      assert.equal(r.code, 0, r.out);
      assert.doesNotMatch(r.out, /RUN/);
      assert.deepEqual(run(root, '--owner', 'plans/README.md'), { code: 1, out: 'none\n' });
    },
  );
});

test('no plans at all is a failure, and an unknown flag is bad usage', () => {
  withBuild({ 'README.md': '\n' }, (root) => {
    const r = run(root);
    assert.equal(r.code, 1);
    assert.match(r.out, /no plans found/);
    assert.equal(run(root, '--frobnicate').code, 2);
  });
});

// The commit check. Four builds committed a plan's file under a "RUN: " subject with the run
// log, each found only when the orchestrator read its own history: the rule was in words alone.
const INDEX = ['---', 'owns: [architecture.md, AGENTS.md, docs/RUN_LOG.md, .githooks/**]', '---', '', '# Plans', ''].join('\n');
const OWNED = {
  'plans/README.md': INDEX,
  'plans/T00-foundation.md': plan('T00-foundation', { owns: '[package.json, scripts/**]' }),
  'plans/T07-polish.md': plan('T07-polish', { owns: '[]', depends_on: '[T00]' }),
  'architecture.md': '# design\n',
  'docs/RUN_LOG.md': '# log\n',
  'package.json': '{}\n',
  'notes.txt': 'nobody owns this\n',
};

function git(root, ...args) {
  const res = spawnSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'core.autocrlf=false', ...args], { cwd: root, encoding: 'utf8' });
  return { code: res.status, out: res.stdout + res.stderr };
}

function withRepo(files, fn) {
  withBuild(files, (root) => {
    assert.equal(git(root, 'init', '-q', '-b', 'main').code, 0);
    return fn(root);
  });
}

function commitCheck(root, subject, ...staged) {
  git(root, 'rm', '-r', '-q', '--cached', '--ignore-unmatch', '.'); // each call judges only what it stages
  assert.equal(git(root, 'add', '--', ...staged).code, 0);
  writeFileSync(join(root, 'MSG'), `${subject}\n\n# a comment line git would strip\n`);
  return run(root, '--commit', join(root, 'MSG'));
}

test('subjectOwner reads a plan number or RUN from a subject, and nothing from any other', () => {
  assert.equal(subjectOwner('T05: Add the towers'), 'T05');
  assert.equal(subjectOwner('T05 M2: The second milestone'), 'T05');
  assert.equal(subjectOwner('RUN: Start the run log'), 'RUN');
  assert.equal(subjectOwner('Merge branch main'), null);
  assert.equal(subjectOwner('T5: too short a number'), null);
  assert.equal(subjectOwner('RUN M2: the run has no milestones'), null);
});

test('--commit passes a commit whose paths all belong to the owner its subject names', () => {
  withRepo(OWNED, (root) => {
    assert.deepEqual(commitCheck(root, 'RUN: Log the wave', 'docs/RUN_LOG.md'), { code: 0, out: '' });
    assert.deepEqual(commitCheck(root, 'T07 M1: Polish the first view', 'plans/T07-polish.md'), { code: 0, out: '' });
  });
});

test('--commit refuses a plan file under RUN with the run log, and says how to commit it', () => {
  withRepo(OWNED, (root) => {
    const r = commitCheck(root, 'RUN: Log the polish report', 'docs/RUN_LOG.md', 'plans/T07-polish.md');
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /plans\/T07-polish\.md belongs to T07-polish, and this commit's subject says RUN: commit it under "T07: "/);
    assert.match(r.out, /1 staged path\(s\) with another owner; nothing was committed/);
    assert.doesNotMatch(r.out, /RUN_LOG/);
  });
});

test('--commit lets the plans ride with RUN when architecture.md is staged: the design commit', () => {
  withRepo(OWNED, (root) => {
    const r = commitCheck(root, 'RUN: Add design 1 for approval', 'architecture.md', 'plans/README.md', 'plans/T00-foundation.md', 'plans/T07-polish.md');
    assert.deepEqual(r, { code: 0, out: '' });
    // The exception is for plan files only: a task's own paths still need the task's id.
    const mixed = commitCheck(root, 'RUN: Apply DC-01', 'package.json');
    assert.equal(mixed.code, 1, mixed.out);
    assert.match(mixed.out, /package\.json belongs to T00-foundation, and this commit's subject says RUN: commit each owner's paths under its own id/);
  });
});

test("--commit refuses one task's commit that holds another task's path or the run's", () => {
  withRepo(OWNED, (root) => {
    const r = commitCheck(root, 'T07: Polish', 'plans/T07-polish.md', 'package.json', 'docs/RUN_LOG.md');
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /package\.json belongs to T00-foundation, and this commit's subject says T07/);
    assert.match(r.out, /docs\/RUN_LOG\.md belongs to RUN, and this commit's subject says T07/);
    assert.match(r.out, /2 staged path\(s\)/);
  });
});

test('--commit passes what it cannot judge: no owner, no id in the subject, no plans, no message file', () => {
  withRepo(OWNED, (root) => {
    assert.deepEqual(commitCheck(root, 'T07: A stray file', 'notes.txt'), { code: 0, out: '' }, 'a path nobody owns is for --unowned');
    assert.deepEqual(commitCheck(root, 'Merge branch side', 'package.json'), { code: 0, out: '' }, 'no id: the commit-msg hook judges that');
    const missing = run(root, '--commit', join(root, 'no-such-file'));
    assert.equal(missing.code, 0, 'its own fault never stops a commit');
    assert.match(missing.out, /could not run .* the commit goes on/);
  });
  withRepo({ 'package.json': '{}\n' }, (root) => {
    assert.deepEqual(commitCheck(root, 'T00: Pin the stack and add the plan tooling', 'package.json'), { code: 0, out: '' }, 'before any plan exists');
  });
});

test('--commit finds a plan with a broken id by its file, so the commit that repairs it goes through', () => {
  withRepo({ ...OWNED, 'plans/T05-towers.md': plan('T05-wrong-name', { owns: '[src/towers/**]' }), 'src/towers/a.js': '\n' }, (root) => {
    assert.deepEqual(commitCheck(root, 'T05: Correct the id', 'plans/T05-towers.md', 'src/towers/a.js'), { code: 0, out: '' });
    const r = commitCheck(root, 'RUN: Log it', 'docs/RUN_LOG.md', 'plans/T05-towers.md');
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /commit it under "T05: "/);
  });
});

test('the prepare-commit-msg hook stops such a commit in a real repository and lets a right one through', () => {
  const hook = readFileSync(join(here, '..', '.claude', 'skills', 'go-claude-go', 'assets', 'prepare-commit-msg'), 'utf8');
  withRepo({ ...OWNED, '.githooks/prepare-commit-msg': hook, 'scripts/plans-check.mjs': readFileSync(script, 'utf8') }, (root) => {
    assert.equal(git(root, 'config', 'core.hooksPath', '.githooks').code, 0);
    assert.equal(git(root, 'add', '--', 'docs/RUN_LOG.md', 'plans/T07-polish.md').code, 0);
    const refused = git(root, 'commit', '-q', '-m', 'RUN: Log the polish report');
    assert.notEqual(refused.code, 0, refused.out);
    assert.match(refused.out, /plans\/T07-polish\.md belongs to T07-polish/);
    assert.notEqual(git(root, 'rev-parse', '--verify', '-q', 'HEAD').code, 0, 'nothing was committed');
    assert.equal(git(root, 'reset', '-q', '--', 'plans/T07-polish.md').code, 0);
    const made = git(root, 'commit', '-q', '-m', 'RUN: Log the polish report');
    assert.equal(made.code, 0, made.out);
    assert.equal(git(root, 'add', '--', 'plans/T07-polish.md').code, 0);
    assert.equal(git(root, 'commit', '-q', '-m', 'T07: Record the report').code, 0);
  });
});
