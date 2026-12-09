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
  assert.match(skillText, /Keep review files outside the build folder, not in its scratch/, 'section 6: where review files go');
  assert.match(read('references/briefs.md'), /outside\s+the build folder/, 'the reviewer brief says it too');
});

test('after the first live build: a check is fixed for three reasons, and a round says what it was given', () => {
  // The review of the pilot: a check matters when a defect slips past it, when it rejects the
  // product that exists, or when it reports what it did not measure; its fix is shown by a test,
  // not by another round. And moving review files out of the build folder is not a boundary.
  const skillText = read('SKILL.md');
  assert.match(skillText, /a larger one repeats until a round finds\s+nothing that matters in the product/, 'section 6: the larger build keeps its rule');
  assert.match(skillText, /when it\s+rejects the product as it is, or when it reports what it did not measure/, 'section 6: the two other reasons');
  assert.match(skillText, /show the fix\s+as a test that fails once and then passes, not with another round/, 'section 6: how a check fix is verified');
  assert.match(skillText, /Do not spend rounds hardening the checks\./, 'section 6: the rule against hardening stays');
  assert.match(skillText, /The run log and the plans hold triage too/, 'section 6: outside the folder is not blind');
  assert.doesNotMatch(skillText, /is no longer\s+independent/, 'the claim the move could not support is gone');
  const briefs = read('references/briefs.md');
  assert.match(briefs, /There are two kinds of round, and they are given different things/, 'the reviewer brief: two kinds');
  assert.match(briefs, /it gets none of your triage, no earlier round's findings and\s+not the run log's notes on them/, 'the reviewer brief: a round that looks for defects');
  assert.match(briefs, /gets the product, its tests, the design and the contracts/, 'the reviewer brief: the copy holds the contracts');
  assert.match(briefs, /it checks the fix and is not a\s+second independent look/, 'the reviewer brief: a round on fixes');
  assert.match(briefs, /The count\s+of rounds is not a release rule/, 'the reviewer brief: a blocker outlives the count');
  assert.match(briefs, /say so in the run log's Reviews table/, 'the reviewer brief: exposure is recorded');
  const designText = read('references/design.md');
  assert.match(designText, /Choose the least elaborate evidence that can carry each requirement/, 'the design reference: proportion');
  assert.match(designText, /it is not a person's report and has no receipt/, 'the design reference: an inspection is not an observation');
  assert.match(designText, /A small file is not by that alone low stakes/, 'the design reference: size is not stakes');
  const reference = read('references/evidence-harness.md');
  assert.doesNotMatch(reference, /not yet used through a live\s+one/, 'the harness reference no longer says it is untried');
  assert.match(reference, /an input set of its own/, 'the harness reference: a check that runs alone');
  assert.doesNotMatch(reference, /the manual procedure covers them/, 'the harness reference claims nothing for requirements with no receipt');
  assert.match(reference, /a requirement listed there is not thereby verified by hand/, 'the harness reference: no receipt is not a hand check');
  assert.match(reference, /together with the notes printed under it/, 'the harness reference: the closeout takes the notes with the table');
});

test('after the second live build: the picture is checked, each part is broken once, and times come from the clock', () => {
  // The review of the second pilot: the cases about the hologram read the view through a test hook
  // and a renderer that drew none passed the gate; the stranger's-eyes tester was handed the notes
  // for agents; a quoted private name stopped the release push; two times were estimates; a
  // tolerance read as a qualification; and the assessment was written twice.
  const designText = read('references/design.md');
  assert.match(designText, /carries what the state is, not what is drawn or played from it/, 'the design reference: a state check is about the state');
  assert.match(designText, /needs at least one check that reads the picture itself, however\s+crudely/, 'the design reference: one check reads the picture');
  assert.match(designText, /Crude is not a classifier/, 'the design reference: the proportion rule stands');
  assert.match(designText, /Do not build a classifier so\s+that every requirement has an automated check/, 'the design reference: no classifier');
  const briefs = read('references/briefs.md');
  assert.match(briefs, /^## Breaking it on purpose$/m, 'the brief reference: the section');
  assert.match(briefs, /That shows the case can fail\. It\s+does not show what the cases together miss/, 'the brief reference: a fault per case');
  assert.match(briefs, /A fault that every\s+case passes is a gap/, 'the brief reference: a fault per output path');
  assert.match(briefs, /name it in the\s+design's verification table as resting on an inspection/, 'the brief reference: a gap is closed or named');
  assert.match(briefs, /a folder of its own outside the build folder/, 'the brief reference: where the stranger works');
  assert.match(briefs, /to say\s+what it saw of how the product was made/, 'the brief reference: the stranger says what it saw');
  assert.match(briefs, /A private string is never written down/, 'the brief reference: a private string');
  assert.match(briefs, /asks for the file and line of a hit, never the\s+text/, 'the brief reference: a hit is reported by place');
  const skillText = read('SKILL.md');
  assert.match(skillText, /before the first review round break each output path of the product once\s+\(`references\/briefs\.md`\)/, 'section 6 points to it');
  assert.match(skillText, /A check that cannot fail is not evidence/, 'section 6 keeps the older rule');
  const template = read('assets/run-log-template.md');
  assert.match(template, /a time is written after its event/, 'the run log: no time ahead');
  assert.match(template, /^\| Closeout written \|/m, 'the run log: the closeout says when it was written');
  assert.doesNotMatch(template, /^\| Finished \|/m, 'the run log: no finish time before the release');
  assert.match(template, /"When" is the\s+time the output was written, read from the file/, 'the run log: a round is timed by its output');
  const reference = read('references/evidence-harness.md');
  assert.match(reference, /A margin the check\s+always compares with .* is its method/, 'the harness reference: a tolerance is the method');
  assert.match(reference, /either change the check so it stops, or permit the text word for word/, 'the harness reference: what to do when one is reported');
  assert.match(reference, /Run `assess --boundary release` once\./, 'the harness reference: assess once');
  assert.match(reference, /used through two\s+live ones/, 'the harness reference: both pilots are on record');
});

test('after the proposal that followed the second live build: paths not modules, and an outcome of its own', () => {
  // A review of the second pilot from outside, adopted with three amendments: faults go by
  // output path and not by file; the design says what a check reads and which reading of an
  // unclear requirement it tests; and the runner (0.4.0) no longer shows a pass for cases that
  // never ran or beside a newer run that left no receipt. These check that the documents agree
  // with one another and with the runner, not that an agent follows them.
  const briefs = read('references/briefs.md');
  assert.match(briefs, /\*\*Each output path is broken once\.\*\*/, 'the brief reference: by output path');
  assert.match(briefs, /Count paths, not files/, 'the brief reference: not a fault per module');
  assert.doesNotMatch(briefs, /each module of the design's map/, 'the brief reference: the module count is gone');
  assert.match(briefs, /Run it first on the copy unchanged, which must pass/, 'the brief reference: the control');
  assert.match(briefs, /A copy that does not build has\s+shown nothing/, 'the brief reference: a build failure is not a detection');
  assert.match(briefs, /this is not a mutation campaign/, 'the brief reference: no quota');
  assert.match(briefs, /Only copies are broken, never the tree or the release file/, 'the brief reference: where faults go');
  const designText = read('references/design.md');
  assert.match(designText, /Say in each row what the check\s+actually reads/, 'the design reference: the observation is named');
  assert.match(designText, /Evidence from an earlier stage does not carry a\s+later one/, 'the design reference: a buffer is not the page');
  assert.match(designText, /write down the reading the check will test before choosing the check/, 'the design reference: an unclear requirement');
  assert.match(designText, /none read the canvas it is\s+drawn on \(the sunset canvas beneath it was read\)/, 'the design reference: what the second build did and did not read');
  assert.doesNotMatch(designText, /every browser case read the view/, 'the design reference: the claim that was too wide is gone');
  const reference = read('references/evidence-harness.md');
  const runner = read('scripts/gcg-evidence.mjs');
  assert.match(runner, /export const VERSION = 'gcg-evidence 0\.4\.0';/, 'the runner is the version the reference describes');
  assert.match(reference, /adopted as\s+runner 0\.4\.0/, 'the harness reference names it');
  for (const word of ['gcg-assessment/2', 'gcg-status/2', 'receipt_outcome', 'missing_cases', 'untied_runs', 'Assessment saved: .gcg/assessments/']) {
    assert.ok(reference.includes(word), `the harness reference: ${word}`);
    assert.ok(runner.includes(word), `the runner: ${word}`);
  }
  const points = [...runner.matchAll(/\/\/ mutation-point: ([a-z-]+)/g)].map((m) => m[1]);
  assert.deepEqual(points, ['freshness', 'qualifications', 'missing-cases', 'attempts'], 'the runner: its four mutation points');
  for (const p of points) assert.ok(reference.includes(`\`${p}\``), `the harness reference names the mutation point ${p}`);
  assert.match(reference, /The newest finished receipt is the one assessed, on purpose/, 'the harness reference: selection is settled');
  assert.match(reference, /a `pass` becomes `inconclusive`/, 'the harness reference: an attempt');
  assert.match(reference, /exits 0 only when both of these\s+hold: the runner started it \(`GCG_RUN_ID` is in its environment\)/, 'the harness reference: a skip is exit 0 only under the runner');
  assert.match(reference, /gate takes `GCG_RUN_ID` out of its members' environment/, 'the harness reference: a member of a gate is not the gate');
  assert.match(reference, /the same check exits nonzero on a skipped required case/, 'the harness reference: and nonzero as a gate');
  assert.ok(runner.includes('GCG_RUN_ID: id'), 'the runner gives a check its run id');
  assert.match(reference, /Its? prints the table and, as its last line, the\s+document it wrote/, 'the harness reference: where the document is');
  assert.doesNotMatch(reference, /the document is the newest file/, 'the harness reference: no looking for the newest file');
  assert.match(reference, /docs\/verification\/<release tag>\/post-release\/<date>\//, 'the harness reference: later evidence is a supplement');
  assert.match(reference, /The release-time assessment is not edited and the tag is not moved/, 'the harness reference: the release record stands');
  assert.match(reference, /A retry, a fallback, a\s+missing environment or a skipped required case is never method/, 'the harness reference: method is not a way out');
  assert.match(read('assets/run-log-template.md'), /where none is left write "unknown"/, 'the run log: an unknown time is written as unknown');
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
