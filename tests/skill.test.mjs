// The skill's files hang together: frontmatter, the files it points to, plain ASCII, and
// nothing that names a machine or a home folder.   node --test
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test as register } from 'node:test';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
for (const [root, name] of [['.claude', 'go-claude-go'], ['.agents', 'go-codex-go']]) {
const skill = join(here, '..', root, 'skills', name);
const codex = name === 'go-codex-go';
const test = (title, fn) => register(name + ' / ' + title, fn);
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

if (codex) test('Codex discovery is explicit and the package is self-contained', () => {
  const text = read('SKILL.md');
  assert.match(text, /^---\nname: go-codex-go\ndescription: [\s\S]+?\n---\n/);
  assert.ok(text.split('\n').length < 500);
  const ui = read('agents/openai.yaml');
  assert.match(ui, /^policy:\n  allow_implicit_invocation: false$/m);
  assert.match(ui, /default_prompt: .*\$go-codex-go/);
  for (const file of files) {
    assert.doesNotMatch(read(file), /AskUserQuestion|\$ARGUMENTS|~\/\.claude|go-claude-go|disable-model-invocation|user-invocable/, file);
  }
  for (const file of ['scripts/plans-check.mjs', 'scripts/gcg-evidence.mjs', 'references/limits.md',
    'references/evidence-harness.md', 'assets/plan-template.md', 'assets/evidence-contract-template.json',
    'assets/open-items-template.json']) {
    assert.equal(read(file), readFileSync(join(here, '..', '.claude', 'skills', 'go-claude-go', file), 'utf8'), file);
  }
});
else test('SKILL.md has the frontmatter Claude Code needs, and stays user-invoked', () => {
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
    if (file === 'SKILL.md' || (codex && file === 'agents/openai.yaml')) continue;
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
  assert.match(skillText, /A build gets one round on the\s+product and one on its fixes, with a reserve for a blocker, in either mode/, 'section 6: every build');
  assert.doesNotMatch(skillText, /run a round only when product code has\s+changed since the last one/, 'section 6: the clause that let a run add passes is gone');
  assert.match(skillText, /After the last round the product does not change\./, 'section 6: when the rounds end');
  assert.match(skillText, /fixed when a plausible mistake in the product would slip past\s+it/, 'section 6: a finding in a check');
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
  assert.doesNotMatch(skillText, /repeats until a round finds\s+nothing that matters/, 'section 6: no build has a rule without a number');
  assert.match(skillText, /in either mode; a full\s+design may ask for more/, 'section 6: the larger build has the same number unless its design asks');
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
  assert.doesNotMatch(briefs, /The count\s+of rounds is not a release rule/, 'the reviewer brief: a blocker no longer extends the count');
  assert.match(briefs, /The count is a limit and not a target: a\s+blocker still open when the count is used up ends the review loop and no further round is\s+sent/, 'the reviewer brief: a blocker at the count ends the loop');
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
  assert.match(reference, /used through three\s+live ones/, 'the harness reference: the pilots are on record');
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

test('after the paired runs of one brief: a mode, a counted review, a ceiling and a way to stop', () => {
  // One brief was built twice: by this skill in full (about fifteen hours of work, eight review
  // passes) and by a plain session (about one hour). A blind review scored the products the same.
  // An outside proposal was adopted with amendments: the operator chooses a mode; the review
  // count is a number in the agreement and every pass counts; a target the design set for itself
  // is not a promise; two failed repairs end the patching; a ceiling ends in a safe stop and
  // never in "complete". These check that the files agree, not that an agent follows them.
  const skillText = read('SKILL.md');
  const limits = read('references/limits.md');
  const designText = read('references/design.md');
  const briefs = read('references/briefs.md');
  const plansText = read('references/plans.md');
  const reference = read('references/evidence-harness.md');
  const template = read('assets/run-log-template.md');

  assert.match(skillText, /one of two modes, chosen by the operator/, 'the opening: the operator chooses the mode');
  assert.match(skillText, /\*\*One question is about size\*\*, unless the brief settled it/, 'section 2: the size question');
  assert.match(skillText, /never a number or a method you chose yourself/, 'section 4: the agreed list holds no invented number');
  assert.match(skillText, /two failed repairs to one behaviour\s+mean reconsidering the approach, not a third patch/, 'section 6: the repair rule');
  assert.match(skillText, /At the ceiling stop safely, which is not stopping\s+finished/, 'section 6: a safe stop');
  assert.doesNotMatch(skillText, /stop there with the build in a\s+releasable state/, 'section 6: the promise nobody could keep is gone');
  assert.match(skillText, /A used-up review count or a reached\s+ceiling never makes\s+a build complete/, 'section 10: a limit is not completion');
  assert.match(skillText, /A stopped run skips this step and the next\./, 'section 10: a stopped run is not tagged or pushed');
  assert.match(skillText, /a run recorded as stopped goes on only as\s+`references\/limits\.md` says/, 'section 11: a stopped run is not simply resumed');
  assert.match(skillText, /put in its place before the\s+last gate run/, 'section 10: the release file comes first');
  assert.match(skillText, /resuming resets none of them/, 'section 11: the counts survive a resumption');
  assert.match(skillText, /once the measure has rejected a case built to fool it/, 'section 8: a figure for the operator');

  for (const heading of ['The two modes', 'Small mode, section by section', 'The review count', 'What blocks a release', 'Two failed repairs', 'The ceiling', 'How a run ends']) {
    assert.ok(limits.includes(`\n## ${heading}\n`), `limits.md: ${heading}`);
  }
  assert.match(limits, /The operator chooses it/, 'limits.md: who chooses');
  assert.match(limits, /A run does not change mode by itself/, 'limits.md: no silent promotion');
  assert.match(limits, /\*\*Every request counts\*\*, and it is counted when it is sent/, 'limits.md: a pass by any name, charged at dispatch');
  // The one free repeat is stated the same way in both files that speak of it.
  for (const [name, text] of [['limits.md', limits], ['briefs.md', briefs]]) {
    assert.match(text, /its findings are thrown away, and it is sent again once without using up\s+the count/, `${name}: a wrong-model answer`);
  }
  assert.match(limits, /Nothing else is sent again for free/, 'limits.md: the only exception');
  assert.match(briefs, /nothing else is\s+repeated for free/, 'briefs.md: no other exception');
  for (const [name, text] of [['limits.md', limits], ['briefs.md', briefs]]) {
    assert.match(text, /came back as an error with no\s+findings/, `${name}: a request that ran no review`);
  }
  assert.match(limits, /There is no confirmation only when the product is left exactly as\s+the first round saw it/, 'limits.md: when a confirmation may be skipped');
  assert.match(limits, /\*\*Give anything long a deadline before it starts\.\*\*/, 'limits.md: one unit cannot run through the ceiling');
  assert.match(limits, /A wait during which an agent, a check or a review was still working is\s+not idle/, 'limits.md: work during a wait is active time');
  assert.match(limits, /Nothing is released\s+or tagged from here/, 'limits.md: nothing is released at the ceiling');
  assert.match(limits, /\*\*After the last round the product does not change\.\*\*/, 'limits.md: the loop ends');
  assert.match(limits, /stop patching and reconsider the approach/, 'limits.md: the repair rule');
  assert.match(limits, /does not reset the count/, 'limits.md: renaming resets nothing');
  assert.match(limits, /\*\*At the ceiling, stop safely\.\*\* That is not the same as stopping finished/, 'limits.md: a safe stop');
  assert.match(limits, /less the time the whole run\s+stood idle waiting on the operator/, 'limits.md: the ceiling is on active time');
  assert.match(template, /less the time the whole run stood\s+idle in the waits below/, 'the run log: the same definition of active time');
  assert.match(limits, /Unknown is not zero/, 'limits.md: a partial meter');
  assert.match(limits, /not a control that holds it/, 'limits.md: policy is not called enforcement');
  assert.match(limits, /may the run call the work that has the open blocker complete/, 'limits.md: what a run at its limit may not do');
  assert.match(limits, /Whatever is still running\s+at its deadline is stopped, not waited for/, 'limits.md: a deadline is kept');

  assert.match(designText, /so each is a \*\*commitment\*\*/, 'design.md: a requirement is a commitment');
  assert.match(designText, /\*Targets\* are not requirements/, 'design.md: a target is not');
  assert.match(designText, /a\s+commitment is never relabelled a target to avoid a question/, 'design.md: no relabelling');
  assert.match(designText, /\*\*No row holds a number the operator did not ask for\.\*\*/, 'design.md: the agreed list');
  assert.match(designText, /\*\*Always include the mode, the review count and the ceiling\*\*/, 'design.md: the limits are agreed');
  assert.match(designText, /one built to fool it, which it\s+must reject/, 'design.md: a measure is tried first');
  const first = designText.slice(designText.indexOf('\n## First commits\n'));
  assert.ok(designText.includes('\n## First commits\n'), 'design.md: the list SKILL.md section 3 points to');
  assert.match(first, /RUN: Add \.gitattributes and \.gitignore[\s\S]*RUN: Adopt the git governance baseline[\s\S]*RUN: Start the run log/, 'design.md: all three first commits, in order');
  assert.match(designText, /It\s+becomes a commitment only when the operator chooses it/, 'design.md: only the operator promotes a target');
  assert.doesNotMatch(designText, /only when the operator asks for it, or when you have all four/, 'design.md: evidence alone does not promote one');

  assert.doesNotMatch(briefs, /a second round on changed code has found as much as the first/, 'briefs.md: the invitation to loop is gone');
  assert.match(briefs, /Ask it two things and no more/, 'briefs.md: what a confirmation is asked');
  assert.match(briefs, codex ? /have a fresh, permitted agent\s+that wrote none of the code review in its\s+place/ : /have a Claude agent\s+that wrote none of the code review in its\s+place/, 'briefs.md: the stand-in rule moved here from SKILL.md');
  assert.match(plansText, /two\s+failed repairs to the same behaviour/, 'plans.md: the rule copied into AGENTS.md stops an executor too');
  assert.match(plansText, /no path has two owners/, 'plans.md: a one-file product has one owner');
  assert.match(briefs, /plant three to five faults in all/, 'briefs.md: faults in small mode');

  assert.match(plansText, /`T00-build` owns the manifest and lockfile, the tooling, the product and its tests/, 'plans.md: the build plan');
  assert.match(plansText, /with the evidence harness also `docs\/verification\/\*\*`/, 'plans.md: RUN keeps the evidence');
  assert.match(reference, /Add `docs\/verification\/\*\*` to RUN's `owns` list too/, 'the harness reference: the same owner');
  assert.match(reference, /\| the receipts and the assessment kept at a release \| RUN \|/, 'the harness reference: its table agrees');
  assert.doesNotMatch(reference, /put `docs\/verification\/\*\*` in its `owns`/, 'the harness reference: the release plan no longer owns it');

  for (const row of ['Mode', 'Review count', 'Ceiling', 'Meter', 'How the run ended', 'Active time']) {
    assert.match(template, new RegExp(`^\\| ${row} \\|`, 'm'), `the run log: ${row}`);
  }
  assert.match(template, /^## Clock$/m, 'the run log: the clock readings');
  assert.match(template, /\*\*Waits on the operator\.\*\*/, 'the run log: the waits that come out of active time');
});

test('after the first small run: a blocker left by a repair does not go to the operator', () => {
  // That run's one batch of repairs broke a commitment. The count was used up, so the run
  // asked the operator, who had asked for no question after the design approval and who
  // chose what the run would have chosen: one more repair and one more confirmation.
  const limits = read('references/limits.md');
  const design = read('references/design.md');
  const briefs = read('references/briefs.md');
  assert.match(limits, /\*\*The reserve, in both modes\.\*\* The agreement carries one more repair and one more\s+confirmation, for one case only: the confirmation leaves a blocker open/, 'limits.md: what the reserve is for');
  assert.match(limits, /Use it\s+without asking the operator, who agreed to it with the design/, 'limits.md: no question');
  assert.match(limits, /brings a check that fails on the build as it stands and passes after\s+it/, 'limits.md: the repair is shown both ways');
  assert.match(limits, /counts like any request \("3 of 3"\)/, 'limits.md: the reserve is counted');
  assert.match(limits, /The reserve is not for a finding that does not\s+block, and it sets aside neither "Two failed repairs" nor the ceiling/, 'limits.md: what the reserve does not do');
  assert.match(limits, /Full\s+mode was given the same count and the same reserve/, 'limits.md: full mode has the reserve too');
  assert.match(limits, /one of three things\. The count is used up only when the reserve is\./, 'limits.md: how a run ends reads the count with the reserve');
  assert.match(limits, /with one more repair and its confirmation held in reserve for a blocker \("The review count"\)\. Full mode has the same count \|/, 'limits.md: the small-mode table');
  assert.match(design, /one more repair and confirmation\s+held for a blocker; every pass counted/, 'design.md: the agreed row carries the reserve, so using it changes nothing agreed');
  assert.match(briefs, /In either mode the count holds a reserve, one more repair and its confirmation, used\s+without a question and only for a blocker the confirmation leaves open/, 'briefs.md: the reviewer paragraph');
});

test('after a full run of the same brief: full mode has the small count, and checks have a budget', () => {
  // Three rounds agreed and a fourth asked for took six and a half of eleven and a half hours
  // and moved a blind score by one point; the browser cases took about five hours and the gate
  // fourteen minutes a run. The operator: "Full mode should drop to one review round and one
  // confirmation. The skill should cap check-writing."
  const skillText = read('SKILL.md');
  const limits = read('references/limits.md');
  const design = read('references/design.md');
  const briefs = read('references/briefs.md');
  assert.match(skillText, /Either gets one round of review plus one on its fixes \(section 6\) and a budget\s+for its checks/, 'SKILL.md: both modes, said before section 1');
  assert.match(skillText, /Keep them\s+inside their budget of cases, gate time and work \(the same file, "The check budget"\)/, 'section 6: the budget');
  assert.match(limits, /one round on the product and one confirmation, with one more repair and its\s+confirmation held in reserve, in both modes/, 'limits.md: one count');
  assert.doesNotMatch(limits, /three unless it gives a reason/, 'limits.md: the default of three is gone');
  assert.match(limits, /A full-mode design may propose a larger\s+number only for a reason it states/, 'limits.md: more rounds need a reason the operator approves');
  assert.match(limits, /^## The check budget$/m, 'limits.md: the section');
  assert.match(limits, /^\| Cases for one commitment, counted before engines or devices multiply them \| 2 \| 3 \|$/m, 'limits.md: cases');
  assert.match(limits, /^\| The gate's run time on the build machine, as the gate prints it \| 5 minutes \| 10 minutes \|$/m, 'limits.md: the gate');
  assert.match(limits, /^\| Planted faults on output paths, the executor's and yours together \| 3 to 5 \| one a path, 12 at most \|$/m, 'limits.md: faults');
  assert.match(limits, /^\| Time for work whose only output is checks, against the time the product's own work took \| a third \| a half \|$/m, 'limits.md: time');
  assert.match(limits, /\*\*A repair brings one case\*\*/, 'limits.md: what a repair adds');
  assert.match(limits, /\*\*A gate over its time is cut back\*\*, not waited for/, 'limits.md: the gate is trimmed');
  assert.match(limits, /\*\*A check that fails on the unchanged product is a fault in the check\.\*\*/, 'limits.md: a flaky check');
  assert.match(limits, /It is not a reason to leave a\s+commitment with no check that can fail/, 'limits.md: the budget does not excuse a commitment');
  assert.match(limits, /not a measurement/, 'limits.md: where the figures come from');
  assert.match(limits, /^\| 6, checks \| The check budget's small figures \("The check budget"\) \|$/m, 'limits.md: the small-mode table');
  assert.match(design, /\| A9 \| Full mode\. Review: one round and one confirmation, and one more repair and confirmation held for a blocker; every pass counted\. Ceiling: none named \| answers \|/, 'design.md: the agreed row in full mode');
  assert.match(design, /The table is written inside the check budget/, 'design.md: the verification table');
  assert.match(briefs, /A\s+brief for work on checks also carries the check budget/, 'briefs.md: the executor');
  assert.match(briefs, /in full mode one a path and twelve at most/, 'briefs.md: planted faults');
});

test('after four runs of one brief: full mode has a polish task with a list, a time and a place', () => {
  // The operator, comparing the four products: the one whose polish task had 67 minutes alone
  // "looks and feels more like a finished product"; the one that gave it 20 minutes beside a
  // repair scored highest with the reviewer. "Let's add the polish step to the full mode."
  const skillText = read('SKILL.md');
  const plans = read('references/plans.md');
  const design = read('references/design.md');
  const briefs = read('references/briefs.md');
  assert.match(skillText, /\*\*Polish, in full mode, before the review round\.\*\* One task, alone, after the stranger's\s+pass, from a list kept since the first picture \(\x60references\/plans\.md\x60, "Polish"\)/, 'section 6: the step and where it is described');
  assert.match(plans, /^## Polish$/m, 'plans.md: the section');
  assert.match(plans, /\*\*Keep the list from the first picture\.\*\*/, 'plans.md: the list is kept all along');
  assert.match(plans, /After integration and the stranger's pass, before the review round, with\s+nothing else running/, 'plans.md: when');
  assert.match(plans, /It changes no commitment, no\s+contract, no formula's meaning and no check's threshold/, 'plans.md: what it may not change');
  assert.match(plans, /at a desktop size and at a phone size, with stills kept\s+before and after/, 'plans.md: it works from pictures of the production build');
  assert.match(plans, /About an hour: a floor of 45 minutes of work by the clock and a deadline\s+of ninety, unless the design names other figures/, 'plans.md: the time');
  assert.match(plans, /It is not cut to make room for\s+checks or repairs, and it is not run beside other work/, 'plans.md: it is not squeezed');
  assert.match(plans, /Polish does not add what the design left out\./, 'plans.md: a missing feature is a design matter');
  assert.match(design, /the polish task, which owns no paths\s+\(\x60plans\.md\x60, "Polish"\)/, 'design.md: the task table');
  assert.match(briefs, /which\s+state of the product is the weakest, what was hard to read or to find, and what looks\s+unfinished/, 'briefs.md: the stranger feeds the list');
});

test('after a fifth run of one brief: the polish task has a floor, and "left" needs a reason', () => {
  // The fifth run gave polish an hour and took its report after 22 minutes, with 11 items done
  // and 13 left. The operator: "Add a floor to the polish."
  const plans = read('references/plans.md');
  assert.match(plans, /a floor of 45 minutes of work by the clock/, 'plans.md: the floor, as a figure');
  assert.match(plans, /The brief gives the floor as\s+well as the deadline/, 'plans.md: the executor is told the floor');
  assert.match(plans, /does not report before the floor while an item that is its to do is\s+undone/, 'plans.md: no early report with work left');
  assert.match(plans, /\*\*A report before the floor is a first pass\.\*\*/, 'plans.md: what you do with an early report');
  assert.match(plans, /send the same executor back with: the\s+items it left that are polish's to do, to be tried another way; the state you now find\s+the weakest/, 'plans.md: what goes back');
  assert.match(plans, /Go on until the floor is reached or you can name nothing more from the stills/, 'plans.md: when it ends');
  assert.match(plans, /The floor is not filled with changes for their\s+own sake/, 'plans.md: the floor is not padding');
  assert.match(plans, /\*\*What "left" means\.\*\* An item stays left for one of three reasons, written beside it/, 'plans.md: left needs a reason');
  assert.match(plans, /"Looked at, left" with none of these is an item not yet done\./, 'plans.md: a look is not a reason');
});

test('the README shows the product, the build page holds the record, and both carry the build cost', () => {
  // The operator had a released build's README rewritten ("The readme reads like a install
  // page and build log rather than a showcase of the app") and asked that its form be the
  // template for later builds, with a brief build cost in the README and the breakdown in
  // the supporting documents, as the End of week challenge builds have.
  const skillText = read('SKILL.md');
  const plans = read('references/plans.md');
  const readme = read('assets/readme-template.md');
  const page = read('assets/build-doc-template.md');
  const runLog = read('assets/run-log-template.md');
  assert.ok(files.includes('scripts/build-cost.mjs'), 'the cost tool is where plans.md says to run it');

  assert.match(skillText, /the \*\*README\*\*, a showcase of the product from \x60assets\/readme-template\.md\x60, and \*\*\x60docs\/BUILD\.md\x60\*\*/, 'section 10: the two documents');
  assert.match(skillText, /"What was checked, and what was not", the known limits \(\x60references\/plans\.md\x60, "The README and the build page"\)/, 'section 10: where the rules are');
  assert.match(skillText, /write the build cost into the README and \x60docs\/BUILD\.md\x60 \(\x60references\/plans\.md\x60,\s+"The build cost"\)/, 'section 10, step 2: the orchestrator writes the cost');
  assert.match(skillText, /the build cost's headline figures with what they cover/, 'section 10: the closing report gives them');

  assert.match(plans, /^## The README and the build page$/m, 'plans.md: the section');
  assert.match(plans, /^### The build cost$/m, 'plans.md: the cost');
  assert.match(plans, /The release plan owns \x60README\.md\x60,\s+\x60docs\/BUILD\.md\x60 and \x60docs\/screenshots\/\*\*\x60/, 'plans.md: who owns them');
  assert.match(plans, /Above "Under the hood" it has no stack, no command, no\s+plan or task id, no agent and no word of how the build was run/, 'plans.md: the README is not the record');
  assert.match(plans, /Never a link to a site\s+that does not exist yet/, 'plans.md: no dead way in');
  assert.match(plans, /\*\*Pictures are taken, not described\.\*\* From the release file, by the build's own still\s+tool, after the last change to the product/, 'plans.md: where pictures come from');
  assert.match(plans, /Nothing of the machine is in a picture: no desktop, no browser\s+frame, no path/, 'plans.md: a picture gives nothing away');
  assert.match(plans, /\*\*Honesty stays in the README\.\*\*/, 'plans.md: the limits are not moved out of sight');
  assert.match(plans, /what has not been verified on real hardware,\s+then links to "Known limits" in the build page/, 'plans.md: what stays');
  assert.match(plans, /\*\*A licence section only for a licence the operator chose\.\*\*/, 'plans.md: no licence is invented');
  assert.match(plans, /no line states what no check or look\s+showed/, 'plans.md: nothing unverified is claimed');
  assert.match(plans, /The two "Build cost" sections are the one thing in the\s+release task's paths that you write yourself, at the closeout/, 'plans.md: who writes the cost, and when');
  assert.match(plans, /run where it is in this\s+skill's folder and not copied into the build/, 'plans.md: the tool stays in the skill');
  assert.match(plans, /never add the spans up and call the sum the build's time/, 'plans.md: spans are not the build time');
  assert.match(plans, /\*\*The metered cost is read, never worked out\.\*\*/, 'plans.md: no pricing by hand');
  assert.match(plans, /With no source write "not metered"\. Do not price the tokens yourself\./, 'plans.md: what to write with no meter');
  assert.match(plans, /No session id, transcript path, account name or transcript\s+text goes into a tracked file/, 'plans.md: numbers and times only');

  // The README template: a showcase in this order, with the cost short and the record elsewhere.
  const heads = [...readme.matchAll(/^## (.+)$/gm)].map((m) => m[1]);
  assert.deepEqual(heads, ['What it does', 'How to use it', 'Good to know', 'Under the hood', 'Build cost', 'License'], 'readme template: the sections, in order');
  assert.doesNotMatch(readme, /npm |node /, 'readme template: no commands');
  assert.match(readme, /\(docs\/BUILD\.md#known-limits\)/, 'readme template: links to the limits');
  assert.match(readme, /\(docs\/BUILD\.md#build-cost\)/, 'readme template: links to the cost in full');
  assert.match(readme, codex ? /"not metered" unless a run-specific money meter exists/ : /an estimate on a subscription, not a bill; or "not metered"/, 'readme template: what the dollar figure is');
  assert.equal((/## Build cost\n([\s\S]*?)\n## /.exec(readme)[1].match(/^\| (?!\||-)/gm) ?? []).length, 5, 'readme template: the cost is five rows');

  const pageHeads = [...page.matchAll(/^## (.+)$/gm)].map((m) => m[1]);
  assert.deepEqual(pageHeads, ['How it was built', 'What was checked, and what was not', 'Known limits', 'Build cost'], 'build page template: the sections the README links to');
  for (const part of ['**By stage**', '**By agent**', '**How to read these.**', '**Not verified.**', '**Deliberate faults.**']) assert.ok(page.includes(part), `build page template: ${part}`);
  assert.match(page, /do not add up to the build's time/, 'build page template: spans overlap');
  assert.match(page, codex ? /what a separate money meter covers/ : /an\s+estimate of the work's size, not a bill/, 'build page template: what the dollar figure is');

  assert.match(runLog, /^\| Build cost \| the headline figures/m, 'the run log: the closeout has the row');
});

test('after a review of sixteen run logs: rules that words did not hold are held by tools, and the release has a form', () => {
  // The operator had the incidents, reviews, decisions and closeouts of the first sixteen builds
  // read through (2026-12-18) and ratified every change proposed from them. Three faults kept
  // coming back under rules the skill already stated (a time written ahead of the clock, a plan
  // file committed under RUN, a push on a red gate); a batch of repairs came back from its
  // confirmation about a third incomplete on nine builds of nine; and ten builds of thirteen
  // were changed at the operator's word within two days of their tag, each in a form of its own.
  const skillText = read('SKILL.md');
  const limits = read('references/limits.md');
  const designText = read('references/design.md');
  const briefs = read('references/briefs.md');
  const plansText = read('references/plans.md');
  const release = read('references/release.md');
  const reference = read('references/evidence-harness.md');
  const template = read('assets/run-log-template.md');

  // The tools, and the places that send a run to them.
  for (const file of ['scripts/run-clock.mjs', 'assets/prepare-commit-msg', 'references/release.md']) assert.ok(files.includes(file), `${file} is bundled`);
  assert.match(read('scripts/plans-check.mjs'), /^\/\/ plans-check 1\.1: /, 'plans-check carries the commit check');
  assert.match(read('assets/prepare-commit-msg'), /^node scripts\/plans-check\.mjs --commit "\$1" >&2$/m, 'the hook calls it');
  assert.match(read('assets/prepare-commit-msg'), /Validates only; never stages or writes/, 'the hook only validates');
  assert.match(skillText, /Copy `scripts\/plans-check\.mjs` and\s+`scripts\/run-clock\.mjs` from this skill's folder to the build's `scripts\/`, and\s+`assets\/prepare-commit-msg` to `\.githooks\/`/, 'section 3: the three files are copied');
  assert.match(designText, /copy\s+`assets\/prepare-commit-msg` from this skill's folder to\s+`\.githooks\/prepare-commit-msg`/, 'design.md: where the hook goes');
  assert.match(designText, /chmod=\+x \.githooks\/commit-msg \.githooks\/prepare-commit-msg /, 'design.md: it goes in with the baseline commit, executable');
  assert.doesNotMatch(designText, /RUN: Add the ownership hook/, 'design.md: the first commits are still three');
  assert.match(designText, /A refusal is not an incident: give each\s+owner's paths a commit of their own/, 'design.md: what to do when it refuses');
  assert.match(designText, /It is not part of\s+the governance kit and changes none of the kit's files/, 'design.md: the kit is left alone');
  assert.match(designText, /`prepare-commit-msg` refuses one that holds another's/, 'design.md: the profile says what enforces it');
  assert.match(plansText, /\*\*A commit holds one owner's paths\*\*/, 'plans.md: the rule');
  assert.match(plansText, /with `architecture\.md` in the same commit/, 'plans.md: the one case where plans go under RUN');
  assert.match(template, /The Clock lines are written by `node scripts\/run-clock\.mjs`, which reads the clock\s+itself/, 'the run log: who writes the Clock lines');
  assert.match(template, /never typed from\s+memory/, 'the run log: no time from memory');
  assert.match(template, /^- HH:MM, /m, "the run log: the example line the script replaces is still there");
  assert.match(limits, /it reads the clock itself and\s+appends the line, so no time in the Clock section is typed/, 'limits.md: the clock is read by the script');

  // A push rests on a gate that can pass at that stage, and is a command of its own.
  assert.match(designText, /a named mode that leaves out the\s+members whose module is not built yet and prints each one it left out/, 'design.md: the gate before every module exists');
  assert.match(designText, /from then until every module exists, the gate in its mode that leaves out what is not built yet; from integration on, the whole gate/, 'design.md: the profile row by stage');
  assert.match(designText, /it is never chained to a commit/, 'design.md: who pushes');
  assert.match(skillText, /push is a command of its own, after the gate the profile names for that stage has\s+passed/, 'section 6: the push');
  assert.match(plansText, /Its gate has the mode a milestone push rests on while modules are still missing/, 'plans.md: the foundation builds it');

  // Every brief carries what a subagent cannot see for itself.
  assert.match(briefs, /\*\*Off limits, word for word\.\*\* A subagent sees neither the local notes nor the\s+operator's instruction files/, 'briefs.md: off limits');
  assert.match(briefs, /\*\*Scripts are files\.\*\*/, 'briefs.md: no pasted programs');
  assert.match(briefs, /no heredoc, no inline\s+program on the command line \(`-e`, `-c`\), no command that reads standard input/, 'briefs.md: the three forms');
  assert.match(briefs, /Say it as a rule and not as a warning/, 'briefs.md: a warning did not hold');
  assert.match(briefs, /\*\*Paths are absolute where a tool has a working folder of its own\.\*\*/, 'briefs.md: absolute paths');
  assert.match(briefs, codex ? /is started as a worker that can write\s+files/ : /is started as a type that can write\s+files \(`general-purpose`\)/, 'briefs.md: the kind of agent');
  assert.match(briefs, /is asked for no report\s+file/, 'briefs.md: findings come back in the report');
  if (!codex) assert.match(briefs, /set `model` on every Agent\s+call/, 'briefs.md: the model rules moved here from SKILL.md');

  // The batch of repairs, and what happens after it.
  assert.match(limits, /\*\*Keep the batch small\.\*\* A repair is a product change made late and read once/, 'limits.md: the batch');
  assert.match(limits, /only a fix that touches nothing shared/, 'limits.md: what joins the blockers');
  assert.match(limits, /\*\*A lesser repair that broke something is taken back\.\*\*/, 'limits.md: taken back');
  assert.match(limits, /it is not for a blocker's repair, which goes to the\s+reserve/, 'limits.md: taking back is not the reserve');
  assert.match(limits, /\*\*Run the stranger's sessions again after the batch\.\*\*/, 'limits.md: the sessions are run again');
  assert.match(limits, /Two things are not such a change/, 'limits.md: the two exceptions to the frozen product are named');
  assert.match(limits, /\*\*A finding the reviewer marked as leaving a commitment unmet, which you judge not to\s+block, is yours to call and the operator's to see\.\*\*/, 'limits.md: a downgraded finding is shown');
  assert.match(briefs, /Ask it to leave its sessions behind as scripts in its own\s+folder/, 'briefs.md: the tester keeps its sessions');
  assert.match(skillText, /keep the\s+batch of repairs to the blockers and to fixes that touch nothing shared, take back a\s+lesser repair that broke something, and run the stranger's saved sessions again before\s+the confirmation/, 'section 6: the three rules in one line');
  assert.match(skillText, /does not change\. \(That file\s+names two exceptions\.\)/, 'section 6: the frozen product has its two named exceptions');
  assert.match(skillText, /except as\s+section 8 says and at a checkpoint the operator chose/, 'section 5: the checkpoint is a check-in');
  assert.match(skillText, /once the operator's try of the candidate is in where a\s+checkpoint was agreed/, 'section 10: the try comes before the closeout');
  assert.match(skillText, /Commit them, each owner's files under its id/, 'section 10: the closeout is committed by owner');
  assert.match(skillText, /with the\s+two scripts of section 3, as `T00: Pin the stack and add the plan tooling`/, 'section 4: both copied scripts are committed');
  assert.match(skillText, /into `AGENTS\.md` under `RUN: `/, 'section 6: what was learned is the run\'s commit');
  assert.match(release, /and before the closeout is written/, 'release.md: when the try happens');
  assert.match(release, /The\s+reserve is not for this/, 'release.md: the reserve keeps its one use');
  assert.match(template, /^\| Marked unmet, released as limits \|/m, 'the run log: the closeout row');
  assert.match(skillText, /by name, each finding the reviewer marked unmet that ships as a limit/, 'section 10: the closing report leads with them');

  // The design: wording, figures, and a summary that exists before it is pointed at.
  assert.match(designText, /Read each requirement against the rest of the design before the approval/, 'design.md: wording is read against the design');
  assert.match(designText, /is written again for this one, not copied/, 'design.md: no requirement is carried over');
  assert.match(skillText, /A figure nothing has measured yet is called a guess/, 'section 2: a figure in a question');
  assert.match(skillText, /Write the \*\*one-screen summary\*\* to `docs\/DESIGN_SUMMARY\.md`/, 'section 5: the summary is a file');
  assert.match(skillText, /the question must not point at a message that was never sent/, 'section 5: the summary is sent before the question');
  assert.match(plansText, /`docs\/RUN_LOG\.md`, `docs\/DESIGN_SUMMARY\.md`/, "plans.md: the summary is the run's file");

  // Around the release.
  for (const heading of ["The operator's checkpoint", 'Lessons for the next run', 'After the release', 'Going public']) {
    assert.ok(release.includes(`\n## ${heading}\n`), `release.md: ${heading}`);
  }
  assert.match(skillText, /\*\*One question offers a checkpoint\*\*/, 'section 2: the checkpoint is offered');
  assert.match(release, /\*\*Offer it, do not assume it\.\*\*/, 'release.md: the operator chooses');
  assert.match(release, /It is a queue, not a second rule book/, 'release.md: the lessons file is cleared by the operator');
  assert.match(release, /it is appended to and never\s+rewritten, only by the orchestrator, and it holds nothing private/, 'release.md: what a run may do to the lessons file');
  assert.match(release, /An entry is one run's report and\s+not a rule/, 'release.md: a lesson is not a rule');
  assert.match(release, /\*\*A round, or not\.\*\* No count is agreed any more, so it is said each time/, 'release.md: a later change says whether it is reviewed');
  assert.match(release, /"reviewed by"\s+with the model as it reported itself, or "seen by no round"/, 'release.md: the record says which');
  assert.match(release, /\*\*The gate, always\.\*\*/, 'release.md: the gate runs over every tag');
  assert.match(release, /Nothing is made public by a run\./, 'release.md: going public is asked for');
  assert.match(release, /text and binary files alike/, 'release.md: the scan reads binaries');
  assert.match(release, /Pushed history is not rewritten\./, 'release.md: history stays');
  assert.match(release, /never something to work round/, 'release.md: a refused site goes to the operator');
  assert.match(skillText, /Then read the lessons file it names, if there is one/, 'section 1: the lessons are read');
  assert.match(skillText, /its message carrying their results and the time read then/, 'section 10: the tag carries the last gate result');
  assert.match(skillText, /is done and recorded as `references\/release\.md` says/, 'section 10: after the tag');
  for (const heading of ['Planted faults', 'Operator checks', 'Reconsidered', 'After the release']) {
    assert.match(template, new RegExp(`^## ${heading}$`, 'm'), `the run log: ${heading}`);
  }
  assert.match(template, /^\*\*For the next run\.\*\*/m, 'the run log: the lessons');

  // The evidence harness: three things its pilots cost.
  assert.match(reference, /Leave the plan files out of every input set too, though `plans-check` is a member of the\s+gate/, 'the harness reference: plans are not an input');
  assert.match(reference, /Name under `required_cases` the cases the obligations rest on/, 'the harness reference: not every case is required');
  assert.match(reference, /Run each one through the runner on the day it is registered/, 'the harness reference: a check is tried under the runner at once');

  // What was moved out of SKILL.md to make room is where SKILL.md says it is.
  assert.match(skillText, /`references\/design\.md`, "Adopting the baseline"/, 'section 3 points to the flags');
  assert.ok(designText.includes('\n## Adopting the baseline\n'), 'design.md: the section');
  assert.match(designText, /`--publishes` is passed for every build, private or local/, 'design.md: the flags are explained there');
  assert.match(designText, /\*\*Attribution follows the profile, which says off\.\*\*/, 'design.md: attribution');
  assert.match(plansText, /owns: \[architecture\.md, AGENTS\.md, CLAUDE\.md, docs\/GOVERNANCE\.md, docs\/RUN_LOG\.md,\n\s+docs\/DESIGN_SUMMARY\.md, \.gitattributes, \.gitignore, \.githooks\/\*\*\]/, "plans.md: RUN's list, as it is written in the index");
  for (const file of ['scripts/run-clock.mjs', 'assets/prepare-commit-msg', 'references/release.md']) {
    if (codex) assert.equal(read(file), readFileSync(join(here, '..', '.claude', 'skills', 'go-claude-go', file), 'utf8'), `${file} is the same in both skills`);
  }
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
}
