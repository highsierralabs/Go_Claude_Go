// plans-check 1.1: the plan files of a build are well formed, no path has two owners, and a
// commit holds only the paths of the owner its subject names.
//
// USAGE:  node scripts/plans-check.mjs [--root <dir>] [--unowned] [--owner <path>]
//         node scripts/plans-check.mjs [--root <dir>] --commit <message file>
//           (no flags)       every plans/T##-*.md parses, its dependencies resolve, and
//                            no two owners hold the same path
//           --unowned        also list files nobody owns (tracked, or untracked and not
//                            ignored); needs git
//           --owner <path>   print the owner of one path, and nothing else
//           --commit <file>  for the prepare-commit-msg hook: read the subject from the
//                            message file and fail if a staged path belongs to another
//                            owner than the one the subject names ("T05: ", "T05 M2: " or
//                            "RUN: "). A path nobody owns passes (--unowned reports those),
//                            and so does a plan file under "RUN: " when architecture.md is
//                            staged with it: a change to the design carries its plans.
//                            Needs git. A fault of its own never stops a commit.
//           --root <dir>     the build folder; default is the current folder
// Owners are the plans, plus RUN: the files that belong to the run itself and not to any
// task (the design, the run log, the governance files). RUN's paths are the "owns" list in
// the frontmatter of plans/README.md; with no such list there is no RUN owner.
// OUTPUT: one line per problem, the list of plans with their status, then OK or FAIL.
//         Exit 0 when clean, 1 on a problem, 2 on bad usage.
// Needs only Node. It reads; it never writes. The functions are exported so a build's
// per-task check can import them.

import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const STATUSES = ['draft', 'ready', 'in-progress', 'blocked', 'done', 'abandoned'];
const REQUIRED = ['id', 'title', 'status', 'depends_on', 'owns', 'reads', 'updated'];
const LIST_KEYS = ['depends_on', 'owns', 'reads'];
const PLAN_FILE = /^T\d\d-.+\.md$/;

const unquote = (s) => s.trim().replace(/^(['"])(.*)\1$/, '$2');

/** Split "[a, b{c,d}, e]" on the commas that are not inside braces. */
function parseInlineList(value) {
  const close = value.lastIndexOf(']');
  const inner = value.slice(1, close === -1 ? undefined : close);
  const out = [];
  let depth = 0;
  let current = '';
  for (const ch of inner) {
    if (ch === '{') depth++;
    if (ch === '}') depth--;
    if (ch === ',' && depth === 0) {
      out.push(current);
      current = '';
    } else current += ch;
  }
  out.push(current);
  return out.map(unquote).filter((s) => s !== '');
}

/** Frontmatter as an object. Lists may be inline ([a, b]) or one "- item" per line. */
export function parseFrontmatter(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (!m) return null;
  const data = {};
  const lines = m[1].split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const kv = /^([a-z_]+):\s*(.*?)\s*$/.exec(lines[i]);
    if (!kv) continue;
    const key = kv[1];
    let value = kv[2];
    if (value.startsWith('[')) {
      // A long list may wrap: keep reading until the closing bracket.
      while (!value.includes(']') && i + 1 < lines.length && !/^[a-z_]+:/.test(lines[i + 1])) {
        i++;
        value += ' ' + lines[i].trim();
      }
      data[key] = parseInlineList(value);
    } else if (value === '' || value.startsWith('#')) {
      const items = [];
      while (i + 1 < lines.length && /^\s+-\s+/.test(lines[i + 1])) {
        i++;
        items.push(unquote(lines[i].replace(/^\s+-\s+/, '').replace(/\s+#.*$/, '')));
      }
      data[key] = LIST_KEYS.includes(key) ? items : items.length > 0 ? items : '';
    } else {
      // A trailing "# comment" is allowed on a scalar line.
      data[key] = unquote(value.replace(/\s+#.*$/, ''));
    }
  }
  return data;
}

/** Every plans/T##-*.md under root, each with the problems found in its own frontmatter. */
export function readPlans(root = '.', dir = 'plans') {
  const plans = [];
  const folder = join(root, dir);
  if (!existsSync(folder)) return plans;
  for (const name of readdirSync(folder).sort()) {
    if (!PLAN_FILE.test(name)) continue;
    const file = `${dir}/${name}`;
    const plan = { file, problems: [] };
    const data = parseFrontmatter(readFileSync(join(folder, name), 'utf8'));
    if (!data) {
      plan.problems.push('no frontmatter');
      plans.push(plan);
      continue;
    }
    Object.assign(plan, data);
    for (const key of REQUIRED) {
      if (plan[key] === undefined || plan[key] === '') plan.problems.push(`missing "${key}"`);
    }
    for (const key of LIST_KEYS) {
      if (plan[key] !== undefined && !Array.isArray(plan[key])) {
        plan.problems.push(`"${key}" must be a list`);
        plan[key] = [];
      }
    }
    if (plan.status && !STATUSES.includes(plan.status)) plan.problems.push(`unknown status "${plan.status}"`);
    if (plan.id && `${plan.id}.md` !== name) plan.problems.push(`id "${plan.id}" does not match the file name`);
    if (plan.updated && !/^\d{4}-\d{2}-\d{2}([T ]\S+)?$/.test(plan.updated)) plan.problems.push(`updated "${plan.updated}" is not YYYY-MM-DD`);
    plans.push(plan);
  }
  return plans;
}

/** The run's own paths, from the frontmatter of the plan index. Null when it lists none. */
export function readRun(root = '.', dir = 'plans') {
  const index = join(root, dir, 'README.md');
  if (!existsSync(index)) return null;
  const data = parseFrontmatter(readFileSync(index, 'utf8'));
  if (!data || data.owns === undefined) return null;
  const run = { id: 'RUN', file: `${dir}/README.md`, owns: data.owns, problems: [] };
  if (!Array.isArray(run.owns)) {
    run.problems.push('"owns" must be a list');
    run.owns = [];
  }
  return run;
}

/** Expand {a,b} alternatives. */
export function expandBraces(pattern) {
  const m = /\{([^{}]*)\}/.exec(pattern);
  if (!m) return [pattern];
  return m[1]
    .split(',')
    .flatMap((alt) => expandBraces(pattern.slice(0, m.index) + alt.trim() + pattern.slice(m.index + m[0].length)));
}

const normal = (p) => p.replaceAll('\\', '/').replace(/^\.\//, '');

/** "**" crosses folders, "*" and "?" do not. Case is ignored, as it is on this kind of disk. */
export function globToRegExp(glob) {
  const g = normal(glob);
  let re = '';
  for (let i = 0; i < g.length; i++) {
    const c = g[i];
    if (c === '*' && g[i + 1] === '*') {
      if (g[i + 2] === '/') {
        re += '(?:.*/)?';
        i += 2;
      } else {
        re += '.*';
        i += 1;
      }
    } else if (c === '*') re += '[^/]*';
    else if (c === '?') re += '[^/]';
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp('^' + re + '$', 'i');
}

/** The globs a plan wrote under "owns", braces expanded. "folder/" means "folder/**". */
function writtenGlobs(plan) {
  return (plan.owns ?? [])
    .flatMap(expandBraces)
    .map(normal)
    .map((g) => (g.endsWith('/') ? g + '**' : g));
}

/** A plan's owned globs. A plan always owns its own file. */
export function ownedGlobs(plan) {
  const globs = writtenGlobs(plan);
  if (plan.file && !globs.includes(plan.file)) globs.push(plan.file);
  return globs;
}

export function ownsMatcher(plan) {
  const regexes = ownedGlobs(plan).map(globToRegExp);
  return (path) => regexes.some((r) => r.test(normal(path)));
}

/** Find a plan by its full id ("T05-buildings") or its number ("T05"). */
export function findPlan(plans, task) {
  return plans.find((p) => p.id === task || (p.id ?? '').startsWith(task + '-'));
}

function tokens(glob) {
  const g = normal(glob);
  const out = [];
  for (let i = 0; i < g.length; i++) {
    const c = g[i];
    if (c === '*' && g[i + 1] === '*') {
      // "**/" is treated as "**" here: a little too wide, which errs towards reporting.
      out.push({ any: true, slash: true });
      i += g[i + 2] === '/' ? 2 : 1;
    } else if (c === '*') out.push({ any: true, slash: false });
    else if (c === '?') out.push({ one: true });
    else out.push({ c: c.toLowerCase() });
  }
  return out;
}

/** True when some path matches both globs. Exact for literals, "?", "*" and "**". */
export function globsOverlap(globA, globB) {
  const a = tokens(globA);
  const b = tokens(globB);
  const memo = new Map();
  const takes = (wild, tok) => tok.one || wild.slash || tok.c !== '/';
  const go = (i, j) => {
    if (i === a.length && j === b.length) return true;
    const key = i * (b.length + 1) + j;
    if (memo.has(key)) return memo.get(key);
    memo.set(key, false);
    const x = a[i];
    const y = b[j];
    let result = false;
    if (x && x.any) {
      // x matches nothing, or x swallows the next thing y would produce.
      result = go(i + 1, j) || (y !== undefined && (y.any ? go(i, j + 1) : takes(x, y) && go(i, j + 1)));
    } else if (y && y.any) {
      result = go(i, j + 1) || (x !== undefined && takes(y, x) && go(i + 1, j));
    } else if (x && y) {
      const same = x.one ? y.one || y.c !== '/' : y.one ? x.c !== '/' : x.c === y.c;
      result = same && go(i + 1, j + 1);
    }
    memo.set(key, result);
    return result;
  };
  return go(0, 0);
}

/** Problems across the whole set: duplicate numbers, dependencies, cycles, overlap. */
export function checkPlans(plans, root = '.', run = null) {
  const problems = [];
  const everyone = run ? [...plans, run] : plans;
  for (const owner of everyone) for (const p of owner.problems) problems.push(`${owner.file}: ${p}`);

  const byNumber = new Map();
  for (const plan of plans) {
    const number = plan.file.slice(plan.file.lastIndexOf('/') + 1, plan.file.lastIndexOf('/') + 4);
    if (byNumber.has(number)) problems.push(`${plan.file}: ${number} is also the number of ${byNumber.get(number)}`);
    else byNumber.set(number, plan.file);
  }

  const edges = new Map();
  for (const plan of plans) {
    const deps = [];
    for (const dep of plan.depends_on ?? []) {
      const target = findPlan(plans, dep);
      if (!target) problems.push(`${plan.file}: depends on "${dep}", which is not a plan`);
      else if (target === plan) problems.push(`${plan.file}: depends on itself`);
      else deps.push(target);
    }
    edges.set(plan, deps);
  }
  const state = new Map();
  const visit = (plan, trail) => {
    if (state.get(plan) === 'done') return;
    if (state.get(plan) === 'open') {
      const loop = trail.slice(trail.indexOf(plan)).concat(plan);
      problems.push(`dependency cycle: ${loop.map((p) => p.id ?? p.file).join(' -> ')}`);
      return;
    }
    state.set(plan, 'open');
    for (const dep of edges.get(plan) ?? []) visit(dep, trail.concat(plan));
    state.set(plan, 'done');
  };
  for (const plan of plans) visit(plan, []);

  for (const plan of everyone) {
    for (const glob of writtenGlobs(plan)) {
      if (/[*?]/.test(glob)) continue;
      const full = join(root, glob);
      if (existsSync(full) && statSync(full).isDirectory()) {
        problems.push(`${plan.file}: owns "${glob}", which is a folder; write "${glob}/**"`);
      }
    }
  }

  for (let i = 0; i < everyone.length; i++) {
    for (let j = i + 1; j < everyone.length; j++) {
      for (const ga of ownedGlobs(everyone[i])) {
        for (const gb of ownedGlobs(everyone[j])) {
          if (globsOverlap(ga, gb)) {
            problems.push(`overlap: ${everyone[i].id ?? everyone[i].file} owns "${ga}" and ${everyone[j].id ?? everyone[j].file} owns "${gb}"`);
          }
        }
      }
    }
  }
  return problems;
}

/** Files git knows about or would add, relative to root. Null when git cannot say. */
export function listFiles(root = '.') {
  const res = spawnSync('git', ['-c', 'core.quotepath=off', 'ls-files', '--cached', '--others', '--exclude-standard'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
  });
  if (res.status !== 0) return null;
  return res.stdout.split(/\r?\n/).filter((l) => l !== '');
}

export function owners(plans, path) {
  return plans.filter((plan) => ownsMatcher(plan)(path));
}

/** The owner a commit subject names: a plan's number ("T05") or "RUN". Null when it names none. */
export function subjectOwner(subject) {
  const m = /^(?:(T\d\d)(?: M\d+)?|(RUN)): /.exec(subject);
  return m ? (m[1] ?? m[2]) : null;
}

/** Paths staged for the next commit, relative to root. Null when git cannot say. */
export function stagedFiles(root = '.') {
  const res = spawnSync('git', ['-c', 'core.quotepath=off', 'diff', '--cached', '--name-only', '--no-renames'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
  });
  if (res.status !== 0) return null;
  return res.stdout.split(/\r?\n/).filter((l) => l !== '');
}

/** Staged paths that belong to another owner than the one the subject names. */
export function commitProblems(plans, run, subject, files) {
  const named = subjectOwner(subject);
  if (named === null) return [];
  // A plan whose id is missing or wrong is still found by its file's number, so that the
  // commit which repairs it is not refused.
  const mine = named === 'RUN' ? run : (findPlan(plans, named) ?? plans.find((p) => p.file.slice(p.file.lastIndexOf('/') + 1).startsWith(named + '-')));
  const everyone = run ? [...plans, run] : plans;
  const designChange = files.some((f) => normal(f) === 'architecture.md');
  const problems = [];
  for (const file of files) {
    const held = owners(everyone, file);
    if (held.length === 0 || (mine && held.includes(mine))) continue;
    const ownPlanFile = held.some((p) => p !== run && p.file === normal(file));
    if (named === 'RUN' && designChange && ownPlanFile) continue;
    const owner = held.map((p) => p.id ?? p.file).join(', ');
    const number = /(?:^|\/)(T\d\d)-/.exec(owner)?.[1] ?? /^T\d\d/.exec(owner)?.[0];
    const how = ownPlanFile && named === 'RUN'
      ? `commit it under "${number ?? owner}: ", or with architecture.md when the design itself changes`
      : `commit each owner's paths under its own id`;
    problems.push(`${normal(file)} belongs to ${owner}, and this commit's subject says ${named}: ${how}`);
  }
  return problems;
}

/** The --commit mode. Fails only on a path that has another owner; its own faults pass. */
function checkCommit(root, messageFile) {
  try {
    const text = readFileSync(messageFile, 'utf8');
    const subject = text.split(/\r?\n/).find((l) => l.trim() !== '' && !l.startsWith('#')) ?? '';
    const files = stagedFiles(root);
    if (files === null) return 0;
    const problems = commitProblems(readPlans(root), readRun(root), subject, files);
    for (const problem of problems) console.log(problem);
    if (problems.length > 0) {
      console.log(`plans-check: ${problems.length} staged path(s) with another owner; nothing was committed`);
      return 1;
    }
    return 0;
  } catch (error) {
    console.log(`plans-check --commit could not run (${error.message}); the commit goes on`);
    return 0;
  }
}

function main(argv) {
  let root = '.';
  let unowned = false;
  let ownerOf = null;
  let commitFile = null;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--unowned') unowned = true;
    else if (arg === '--root' && argv[i + 1]) root = argv[++i];
    else if (arg === '--owner' && argv[i + 1]) ownerOf = argv[++i];
    else if (arg === '--commit' && argv[i + 1]) commitFile = argv[++i];
    else {
      console.error('usage: node scripts/plans-check.mjs [--root <dir>] [--unowned] [--owner <path>] | --commit <message file>');
      return 2;
    }
  }
  if (commitFile !== null) return checkCommit(root, commitFile);

  const plans = readPlans(root);
  const run = readRun(root);
  const everyone = run ? [...plans, run] : plans;

  if (ownerOf !== null) {
    const found = owners(everyone, ownerOf);
    console.log(found.length === 0 ? 'none' : found.map((p) => p.id ?? p.file).join(', '));
    return found.length === 1 ? 0 : 1;
  }

  const problems = checkPlans(plans, root, run);
  if (plans.length === 0) problems.push(`no plans found in ${normal(join(root, 'plans'))}`);

  if (unowned) {
    const files = listFiles(root);
    if (files === null) {
      console.error('--unowned needs git, and a repository at the root');
      return 2;
    }
    const matchers = everyone.map(ownsMatcher);
    for (const file of files) {
      if (!matchers.some((owned) => owned(file))) problems.push(`unowned: ${file}`);
    }
  }

  for (const problem of problems) console.log(problem);
  console.log(`${plans.length} plans`);
  for (const plan of plans) console.log(`  ${String(plan.status ?? '?').padEnd(12)} ${plan.id ?? plan.file}`);
  if (run) console.log(`  ${'-'.padEnd(12)} RUN (the run's own files, ${run.file})`);
  if (problems.length > 0) {
    console.log(`FAIL: ${problems.length} problem(s)`);
    return 1;
  }
  console.log('OK');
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
