// The skill's files hang together: frontmatter, the files it points to, plain ASCII, and
// nothing that names a machine or a home folder.   node --test
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const skill = join(here, '..', '.claude', 'skills', 'go-claude-go');
const read = (p) => readFileSync(join(skill, p), 'utf8');

function walk(dir, base = '') {
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const rel = base ? `${base}/${name}` : name;
    if (statSync(full).isDirectory()) out.push(...walk(full, rel));
    else out.push(rel);
  }
  return out;
}

const files = walk(skill);

test('SKILL.md has the frontmatter Claude Code needs, and stays user-invoked', () => {
  const text = read('SKILL.md');
  const m = /^---\n([\s\S]*?)\n---\n/.exec(text);
  assert.ok(m, 'frontmatter block');
  assert.match(m[1], /^name: go-claude-go$/m);
  assert.match(m[1], /^description: /m);
  assert.match(m[1], /^user-invocable: true$/m);
  assert.match(m[1], /^disable-model-invocation: true$/m);
  assert.match(text, /\$ARGUMENTS/, 'the brief is passed in');
  assert.ok(text.split('\n').length < 500, 'SKILL.md stays under 500 lines');
});

test('every bundled file SKILL.md and the references point to exists', () => {
  const pointers = new Set();
  for (const file of files.filter((f) => f.endsWith('.md'))) {
    for (const m of read(file).matchAll(/`((?:references|assets|scripts)\/[A-Za-z0-9._-]+)`/g)) pointers.add(m[1]);
  }
  assert.ok(pointers.size >= 5, `found ${pointers.size} pointers`);
  for (const p of pointers) assert.ok(existsSync(join(skill, p)), `${p} is referenced but missing`);
});

test('every bundled file is pointed to from somewhere', () => {
  const all = files.filter((f) => f.endsWith('.md')).map(read).join('\n');
  for (const file of files) {
    if (file === 'SKILL.md') continue;
    assert.ok(all.includes(file), `${file} is bundled but nothing mentions it`);
  }
});

test('SKILL.md section references resolve', () => {
  const text = read('SKILL.md');
  const have = new Set([...text.matchAll(/^## (\d+)\. /gm)].map((m) => m[1]));
  for (const m of text.matchAll(/\bsection (\d+)\b/g)) assert.ok(have.has(m[1]), `"section ${m[1]}" has no heading`);
  for (const file of files.filter((f) => f.startsWith('references/'))) {
    for (const m of read(file).matchAll(/SKILL\.md section (\d+)/g)) assert.ok(have.has(m[1]), `${file}: SKILL.md section ${m[1]}`);
  }
});

test('release checks outside the gate are named in the design, section 10 and the closeout', () => {
  // Three places must agree, or a build can call itself finished on the gate alone.
  const design = read('references/design.md');
  assert.match(design, /\*\*release\s+checks\*\*: every check a release depends on that is not in the gate/, 'design.md lists them');
  assert.match(design, /keeps every line that\s+qualifies a pass/, 'design.md: a gate keeps what qualifies a pass');
  const skillText = read('SKILL.md');
  assert.match(skillText, /every release check the\s+design lists outside it/, 'section 10: finished');
  assert.match(skillText, /Run the gate and the release checks over the committed tree/, 'section 10: the tag');
  assert.match(read('assets/run-log-template.md'), /^\| Release checks \|/m, 'the closeout table has the row');
});

test('the evidence harness is asked for, not assumed, and says it blocks nothing', () => {
  // The harness is a pilot. A run that was not asked to use it must be able to pass it over, and
  // one that was must not take a receipt for more than it is.
  const skillText = read('SKILL.md');
  assert.match(skillText, /\*\*The evidence harness, only when asked for\.\*\* If the brief or the local notes ask for\s+it/, 'section 3: opt-in');
  assert.match(skillText, /observe mode, it blocks nothing and\s+replaces none of the checks, reviews or reports below/, 'section 3: what it is not');
  assert.match(skillText, /an executor's does not stand in for yours/, 'section 6: a receipt is not your own run');
  const reference = read('references/evidence-harness.md');
  assert.match(reference, /^## Using it in a build$/m, 'the reference says how to use it');
  assert.match(reference, /An assessment\s+in observe mode never authorizes a release/, 'the reference: observe mode');
  assert.ok(files.includes('scripts/gcg-evidence.mjs'), 'the runner is where the reference says to copy it from');
});

test('review rounds are counted from the product, and review files stay outside the build', () => {
  // The first live build ran six rounds on a 3 kB file; four of them hardened the checks, and
  // two read the orchestrator's triage of the round before from the build's scratch folder.
  const skillText = read('SKILL.md');
  assert.match(skillText, /A small build gets\s+one round on the product and one on its fixes/, 'section 6: a small build');
  assert.match(skillText, /run a round only when product code has\s+changed since the last one/, 'section 6: when another round is due');
  assert.match(skillText, /fixed when a plausible mistake in the product would slip past it/, 'section 6: a finding in a check');
  assert.doesNotMatch(skillText, /Repeat until a round finds nothing that matters\./, 'the rule with no ceiling is gone');
  assert.match(skillText, /one round of review plus one on its fixes \(section 6\)/, 'section 1 agrees with section 6');
  assert.match(skillText, /go outside the\s+build folder, not in its scratch/, 'section 6: where review files go');
  assert.match(read('references/briefs.md'), /outside the build folder/, 'the reviewer brief says it too');
});

test('plain ASCII plus the section sign, LF line endings', () => {
  // The section sign is how the builds cite architecture.md, so the references use it.
  for (const file of files) {
    const text = read(file);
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
    const text = read(file);
    for (const re of patterns) assert.doesNotMatch(text, re, `${file} matches ${re}`);
  }
});
