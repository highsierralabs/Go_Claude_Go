# The evidence harness

Read this when a build uses the evidence harness (SKILL.md section 3 says when). It is a
pilot, observe mode only. It has been replayed on one finished build and used through three
live ones. The third (a single-file page, 2026-12-10, with runner 0.4.0) ran its gate once
more than it needed to at the release and could not close its release plan before its own
assessment; "Setting up" step 4 and "At the release" below answer both. The second (Synthwave Hologram Viewer, 2026-12-08, with runner 0.3.0) logged
two incidents for it: I-01, a check's rounding tolerance read as a qualification, and
I-03, `assess` run twice for its table and its document; both are answered in "While
building" and "At the release" below. A proposal written after that build was adopted as
runner 0.4.0: an obligation's outcome is its own and not its receipt's, a run that began
and left no receipt counts against the receipt it follows, and `assess` says where it
saved ("The assessment"). The first was Synthwave Postcard 4k (2026-12-08,
with runner 0.2.0; the record is that build's run log). That run showed the receipts, the staleness reasons and a person's
report tied to a file's hash doing what this page says. Its run log also holds three
incidents for this harness: I-03, a scrub fault, fixed in 0.2.1; I-05, a table too
repetitive to read; and I-07, one receipt listed many times and one check made stale by
another check's files. The last two are answered in 0.3.0 and in "When the foundation
task is done" below. Enforcement has not been built or tried. Start with "Using it in a build"; the rest is the reference for
each part.

A build that opts in records which checks ran, on what, and whether that evidence still
applies. The runner writes receipts; an assessment reads them. Neither judges whether a
test is a good test: a receipt supports only its recorded subject and scope.

What it does not do in this version: block anything, authorize anything, record
exceptions, or dispose of policy changes (those arrive with enforcement). An assessment
in observe mode never authorizes a release. Everything else in SKILL.md stands as it is:
the gate, the release checks, your own run of a task's check, the review rounds and the
closeout are not replaced by a receipt.

Contents: [Using it in a build](#using-it-in-a-build) | [Files](#files) |
[Commands](#commands) | [The contract](#the-contract) | [Fingerprints](#fingerprints) |
[Running a check](#running-a-check) | [The receipt](#the-receipt) |
[Human observations](#human-observations) | [Open items](#open-items) |
[The assessment](#the-assessment) | [Limits](#limits)

## Using it in a build

**Setting up** (SKILL.md section 3, with the plan tooling). Each step is small and each
has bitten once already:

1. Copy `scripts/gcg-evidence.mjs` from the skill folder to the build's
   `scripts/gcg-evidence.mjs`, beside `scripts/plans-check.mjs`. It is the foundation
   task's file, committed with the plan tooling.
2. Add `.gcg/runs/` and `.gcg/assessments/` to `.gitignore`. They are generated.
3. Add `.gcg/contract.json` and `.gcg/open-items.json` to RUN's `owns` list in
   `plans/README.md`. Only the orchestrator writes them.
4. Add `docs/verification/**` to RUN's `owns` list too. Without an owner the receipts
   kept at the release fail `plans-check --unowned`, in the gate, at the worst moment.
   They are RUN's and not the release task's because the assessment counts a plan that is
   not `done` as a blocker: a release plan that owned the kept evidence could not be
   `done` until its own assessment had been made, and on the third build it was closed
   with that step handed to the orchestrator. The release plan now finishes first.
5. Copy `assets/open-items-template.json` to `.gcg/open-items.json`. The contract comes
   later (below); until it exists the runner refuses every command, which is right.

**In the design** (SKILL.md sections 4 and 5). The operator approves obligations, not
commands: the checks do not exist yet. In the Verification section of `architecture.md`,
beside each requirement's check, say what kind of evidence it will have (a check that
reports cases, a plain command, a measured file, a person's report), what the evidence
must be about (the source, a development harness, the product file) and in what
environment. Say which requirements will have no receipt and stay with the manual
procedure: partial coverage is expected, and the assessment prints the list. This table
is part of the design that is tagged; `architecture.md` stays the authority, and the
contract may repeat requirement ids but never requirement text.

**When the foundation task is done** (SKILL.md section 6), write `.gcg/contract.json`
from `assets/evidence-contract-template.json`: one check per command the design named, one
obligation per row of the design's table **that will have a receipt**, and under
`boundaries.release.requires` the obligations a release needs, which include the gate and
every release check. A requirement the table leaves to the manual procedure gets no
obligation: that is how the assessment comes to list it as not covered, and an obligation
written for it would list it as covered. Have the foundation task make the checks that
matter write a result file, with a case per thing tested and, where one command tests two
things, each case's `subject`: a plain command's receipt says only that it exited 0. Give
a case a plain id (`menu-open`, not a path). Leave out of every input set the runner, the
run log and `docs/verification/`: none of them changes what a check does, and the last two
change at the release.

Leave the plan files out of every input set too, though `plans-check` is a member of the
gate. A plan's progress note and its status change at every unit boundary and again at
the release; on two builds each closing of a plan made the gate's evidence stale, which
cost gate runs and fixed the order of the release steps, and a third build that left the
plans out had no such trouble. What this leaves unseen is a change to a plan's `owns`
list after the last gate run; the gate runs over the release candidate in any case.

Name under `required_cases` the cases the obligations rest on, the one or two that carry
each commitment, and not every case the check prints. A case the contract does not name
still runs, and still fails the receipt when it fails. A list of every id has to be
rewritten each time a case is added: on one build twice, at 243 and at 253 ids, several
hundred lines each time.

Give a check that runs on its own, outside the gate, an input set of its own: the script,
what it imports (follow the imports; a helper folder usually comes whole), the lockfile,
and the source if the check measures something built from it. The gate keeps the broad
set. On the first live build one set served every check, and an edit to a picture
verifier cost two more runs of the frame-timing check, which never loads that file. A narrower set is for leaving out what a check does not use, never a file it
does use so as to spare a run; if a set turns out to miss a dependency, widen it and run
the check again. The cases, thresholds, environment and file an obligation names stay as
they were: the set decides when evidence is stale, not what counts as passing.

Run `status` once: it validates the contract and should show every
obligation `not_run`. Commit the contract as RUN's. This is a technical step, yours to
take; it is logged, not put to the operator.

**While building.** Run a registered check through the runner wherever this skill already
has you run it: your own run of a task's check before you commit, the gate after a wave,
the release checks. Run each one through the runner on the day it is registered, and
again whenever the code that writes its result file changes. A check that has only ever
been started by hand can pass by its own output and still give an `inconclusive`
receipt: on one build a film check was registered at the foundation and first run
through the runner at the release, where it wrote a true-or-false value into its result
file's `environment`, which takes text, and two requirements were released with no
passing receipt for a check that had passed. The runner prints what the check printed (the last 200 lines of a
long one) and then its own line. Read the check's lines as you would have without the
runner: a line that qualifies a pass (a retry, a fallback, a skipped case) is still yours
to notice and to write down, and a plain command's receipt does not hold it.

A qualification is something that happened in this run and makes this pass weaker than a
plain one: a retry, a fallback, a skipped case, an input that changed. A margin the check
always compares with (a rounding tolerance, a floor, a size it allows) is its method: it
belongs in the case's description and in the design's verification table, and a check
does not report it as a qualification, or every pass is qualified and the word says
nothing. Tell the executor that writes the checks which is which. A check that reports
its method as a qualification gives an `inconclusive` receipt until the policy permits
the text: either change the check so it stops, or permit the text word for word, and
record which in the decision log. On the second live build a case reported a 1e-9
rounding tolerance this way, and the first gate receipt was inconclusive for a gate that
had passed.

Say with a margin what it is for and which observation it is applied to. A margin or a
method that changes is a changed check: with the script in the check's input set, as it
should be, the evidence taken under the old one goes `stale`. A retry, a fallback, a
missing environment or a skipped required case is never method, however regular it has
become: calling it so only makes the qualification disappear. A margin chosen by
judgment is an engineering tolerance; do not call it a calibrated uncertainty unless
something was calibrated. When a detector changes, run it on the product as it is as well
as on the fault it is for: on the second live build the first form of a comparison
allowed a moved picture 2 pixels and failed the working product, whose perspective moves
the near lines further than the drag.

**A check that cannot reach what it needs** (no browser, no device). A `result` check
that knows this reports each required case it could not run as `skip`, says in that
case's qualifications what was missing and where, and exits 0 only when both of these
hold: the runner started it (`GCG_RUN_ID` is in its environment), and it is itself the
check whose report the runner reads, writing its cases to the runner's `GCG_RESULT`.
That exit 0 says only that the report is whole: the receipt is `inconclusive`, never a
pass. In every other place the same check exits nonzero on a skipped required case,
because there an exit 0 reads as green: started by hand, as the gate before a push,
under a `process` check (which reads no report), or as a member that a gate starts. A
gate takes `GCG_RUN_ID` out of its members' environment, so that none of them mistakes
itself for the gate, and passes a member's skipped case on as a skipped case of its own.
A case that ran and failed is a `fail`. A crash is not turned into a report of a
missing prerequisite, and nothing is inferred from the words in a log. A `process` check
has no report: its nonzero exit is a `fail` whose cause, the product or what it ran on,
the receipt cannot give, and its reason says so.

An executor
may run a registered check through the runner too and
give the receipt's id in its report; that receipt does not stand in for your own run. In
small mode (`limits.md`) your own run is the gate, once at each milestone you commit, and
the contract registers the gate, a release-file check only if the build ships a file or
package apart from what the build plan edits, and at most one obligation for each
commitment: you do not repeat every registered check the executor ran. A
check that fails or is inconclusive is recorded as that: do not delete a run folder, do
not run again in the hope of a better receipt without fixing something, and do not edit a
receipt. When the operator tests something by hand, run `record` as you hand the file
over and `record --report` when they answer, with `--source` naming the place in the run
log where their words are.

**When something changes.** A changed check or policy shows as `stale` until the check is
run again. If the change is to a number or a method that is yours to settle (SKILL.md
section 7), record the decision where you record any other and run the check again. If it
is to something under "What is agreed", it is a design change request like any other
(SKILL.md section 8); the contract changes after the operator answers, not before. An
uncertainty that bears on a requirement or the release goes in `.gcg/open-items.json`,
with what would resolve it; a passing debugging hunch does not.

**At the release** (SKILL.md section 10). The order matters more than any step: the
release file is in its place, the release plan is `done` and the product is frozen
before the first of these, so that nothing below makes evidence stale by moving a file.
On the third build the gate ran once more than it needed to at the release, because the
release file, an input of the product obligations, was copied into place after a green
run. Then, inside that section's step 2:

1. With the tree quiet and the release file in place, run `status`. For each obligation
   on a check that is not `current`, or whose row names a later run that left no receipt
   (the outcome reads `inconclusive (receipt: pass)`), run the check. For an observation that is not
   `current` there is nothing to run: hand the file over again and record the new report,
   or leave it and name it under "Not verified, and why".
2. Run `assess --boundary release` once. It prints the table and, as its last line, the
   document it wrote: `Assessment saved: .gcg/assessments/<id>.json`. Read that file,
   not whichever is newest in the folder. Do not run `assess` again to see the same
   result another way (with `--json`, say): every run writes another assessment with
   another id, and the closeout then has two to choose from. `status` is for looking
   and saves nothing. Put the table in the run log's closeout under
   "Verified, and how", together with the notes printed under it: a row that says `Q1`
   means nothing without the line that says what `Q1` is, and a pass copied without its
   qualifications reads as more than it is. Say there that the assessment is observe mode and covers only
   the requirements it lists; write the rest of that section as before. A decision of
   `blocked` does not stop the release in this version, and does not excuse it either:
   each blocker is either fixed or named in "Not verified, and why".
3. Keep the evidence. For each run id the assessment lists under `receipts`, copy
   `.gcg/runs/<run id>/receipt.json` to `docs/verification/<release tag>/<run id>.json`:
   every receipt is called `receipt.json` where it lies, so each copy takes its run's id
   as its name. Copy `.gcg/assessments/<assessment id>.json` beside them under its own
   name. The logs stay behind in the ignored folder.
4. Commit the closeout and the kept evidence, as step 2 of that section says.
5. After the gate and the release checks of that section's step 3, which you run through
   the runner like any other, run `status` once more. It must say what the assessment
   said: the newer receipts are on the same inputs. If something is now `stale`, the
   closeout commit changed an input (the run log or `docs/verification/` is in an input
   set): take it out of the set, and do steps 1 to 4 again before the tag.

**After the release.** Evidence that arrives later (a person's report, a check added
afterwards) is kept as a supplement, and the release record is left as it was. Under
`docs/verification/<release tag>/post-release/<date>/` put the new assessment, the
receipts its claims rest on, each under its run id, and a short note that names the
released file by its hash, the commit the checks were run from and the contract as it
then stood. Keep a person's report that the note cites even when the release does not
require its obligation: the assessment's `receipts` list holds the required ones only.
The release-time assessment is not edited and the tag is not moved: it says what was
known at the release, and the supplement what was learned later about the same bytes. A
file that has changed is another candidate, with a record of its own. Receipts and
digests without the logs show what was recorded, not that someone else could run it
again; the logs stay in the ignored folder, and the `pre-push` scan reads the
supplement like anything else that is published.

**On resuming** (SKILL.md section 11). Once the contract exists, run `status` after
reading the run log and the plans. It rebuilds what is current, stale and unrun from the
disk, not from memory. Before the contract exists `status` only says that there is none.

**For the pilot.** Note in the run log's Incidents table anything the harness cost or got
wrong: a receipt that went stale for no good reason (name the file that changed), a check
run twice only for the runner, a refusal you had to work round, output you had to cut to
read. In the closeout, say how many review rounds ran and what called for each, how the
findings divided between the product and its checks and tools, and any defect that came
to light after the rounds stopped. Take a check's duration from its receipt. Do not add
up agents' durations and call the sum the build's time, and give no token or cost figure
that was not captured. That record is what the pilot is for.

## Files

In a build (paths from the build root):

| Path | What | Owner | Tracked |
|---|---|---|---|
| `scripts/gcg-evidence.mjs` | the runner, beside `scripts/plans-check.mjs`, which it imports | the foundation task | yes |
| `.gcg/contract.json` | checks, obligations, what the release needs | RUN | yes |
| `.gcg/open-items.json` | unresolved questions that affect a decision; optional | RUN | yes |
| `.gcg/runs/<run-id>/` | one folder per run: the receipt and its supporting output | generated | no (ignored) |
| `.gcg/assessments/<id>.json` | one file per assessment | generated | no (ignored) |
| `docs/verification/<release tag>/` | the receipts and the assessment kept at a release | RUN | yes |

Templates, in the skill folder: `assets/evidence-contract-template.json` and
`assets/open-items-template.json`.

Every path written in a contract, an open-items file or a command line is relative to the
build root, with forward slashes, no `..` segment and no backslash. A path that breaks
this is a configuration error; each alternative of a `{a,b}` is held to it. A leading `./`
is allowed and changes nothing, and `./` alone is the whole build. A check's executable is
a bare name found on the system's path (`node`), or a file of the build by such a relative
path, which is taken from the build root whatever the check's `cwd`; never a rooted one.
The runner itself records no absolute path.
`--source` and `--by` are references in words, not paths: free text, scrubbed like any
other.

## Commands

```
node scripts/gcg-evidence.mjs run <check-id>
node scripts/gcg-evidence.mjs record <obligation-id> --artifact <path> [--env key=value]...
node scripts/gcg-evidence.mjs record --report <run-id> --outcome pass|fail|inconclusive --by <who> --source <reference> [--env key=value]...
node scripts/gcg-evidence.mjs assess --boundary release [--mode observe]
node scripts/gcg-evidence.mjs status
```

Every command takes `--root <dir>` (default: the current folder) and `--json`. With
`--json`, standard output is exactly one JSON document: the receipt (`run`, `record
--report`), the handover (`record`), the assessment (`assess`), the status (`status`), or
`{"error": "..."}` on exit 2. Without it the output is a short text; `assess` and `status`
print a Markdown table. An option that belongs to another command, or to the other form
of `record`, is refused (exit 2), not ignored: `status --mode enforce` is an error, not a
status, and an `--outcome` given at a handover is not quietly dropped. An option that
needs a value does not take the next option for one: `--source --json` is a `--source`
with nothing after it. A report names its handover by the exact run id, capitals included.

| Exit | `run` | `record` | `assess`, `status` |
|---|---|---|---|
| 0 | the check's outcome is `pass` | written | assessed (whatever the decision) |
| 1 | the outcome is `fail` or `inconclusive`, a timeout included | | |
| 2 | nothing could be run: a wrong root, a malformed contract, an unknown id, an executable that cannot be started, a runner fault | the same | the same |

Observe mode does not turn a failed check green and does not turn a blocked assessment
into an error: `assess` exits 0 with `decision: "blocked"`. One exit 2 still leaves a
receipt: an executable that cannot be started was an attempt, so its receipt is written
(outcome `inconclusive`) and `--json` prints `{"error": "...", "receipt": {...}}`. `--mode enforce` is not built
in this version and exits 2. A wrong root is a folder with no `.gcg/contract.json`.

## The contract

`.gcg/contract.json`. Unknown keys anywhere are a configuration error, so a misspelt key
cannot silently switch a rule off. Ids match `^[A-Za-z0-9][A-Za-z0-9._-]*$`.

```json
{
  "schema": "gcg-contract/1",
  "requirements": { "source": "architecture.md" },
  "inputs": {
    "code": { "include": ["src/**", "scripts/**", "tests/**", "package-lock.json"], "exclude": ["scripts/README.md"] }
  },
  "checks": {
    "gate": {
      "adapter": "process",
      "run": ["node", "scripts/gate.mjs"],
      "cwd": ".",
      "timeout_s": 900,
      "inputs": ["code"],
      "subject": "artifact",
      "artifact": "dist/app.html",
      "builds_artifact": true,
      "requested": { "renderer": "gpu" },
      "policy": {}
    }
  },
  "obligations": {
    "release-gate": {
      "requirement": "R8",
      "owner": "operator",
      "evidence": "check",
      "check": "gate",
      "subject": "artifact",
      "artifact": "docs/release/app.html",
      "environment": { "renderer_class": "hardware" }
    }
  },
  "boundaries": { "release": { "requires": ["release-gate"] } }
}
```

**`requirements.source`** is optional; the default is `architecture.md`.

**`inputs`** names sets of files. `include` is required and not empty; `exclude` is
optional. See [Fingerprints](#fingerprints).

**A check** has:

| Key | Required | Meaning |
|---|---|---|
| `adapter` | yes | `process`, `result` or `artifact` |
| `run` | `process`, `result` | the executable and its arguments, started without a shell. `node` as the executable means the Node binary the runner itself runs on |
| `cwd` | no | default `.` |
| `timeout_s` | `process`, `result` | a number above 0, at most 2147483 (what a timer can hold) |
| `inputs` | `process`, `result` (not empty); optional for `artifact` | names from `inputs` |
| `subject` | yes | what the check is about: `source` (the tree), `harness` (a development harness) or `artifact` (a product file) |
| `artifact` | when `subject` is `artifact`; allowed for any `result` check | the file. A check that reports cases may name one though it is not about a file as a whole, for the cases that are |
| `builds_artifact` | no | `true` when the check itself writes the artifact |
| `requested` | no | settings asked for, strings under plain names; recorded as requested, never as observed |
| `policy` | no | by adapter, below |

- **`process`**: exit status only. Policy is empty. It supports "this command completed
  successfully" and nothing wider.
- **`result`**: the check also writes a result file (below). Policy:
  `required_cases` (required, not empty) and `permitted_qualifications` (optional list).
- **`artifact`**: no process; the runner measures the file. Policy, both optional:
  `max_bytes`, and `same_as` (another file that must have the same bytes).

**An obligation** maps a requirement, or a release need, to its evidence:

| Key | Required | Meaning |
|---|---|---|
| `requirement` | yes | a requirement id such as `R8`, or `null` |
| `owner` | yes | `operator` or `orchestrator`: whose it is to change. Recorded, not enforced, in this version |
| `evidence` | yes | `check` or `observation` (a person's report) |
| `check` | when `evidence` is `check` | a check id |
| `cases` | no; only for a `result` check | the cases the obligation rests on, each one of the check's `required_cases`. Use it when one command tests more than one thing |
| `subject` | yes | what the evidence must be about: `source`, `harness` or `artifact`. For an observation it is `artifact`: a person is handed a file |
| `artifact` | no; only when `subject` is `artifact` | a file: the evidence must be about a file with exactly this file's current bytes |
| `environment` | no | values that must have been observed, compared as exact strings |

An environment key, wherever one is written (here, under `requested`, in a result file,
after `--env`), is a plain name like an id: letters, digits, `.`, `_`, `-`. A key that is
a path, or that the scrub would replace, is refused: in a contract or on a command line as
a configuration error, in a result file as a malformed shape.

**`boundaries.release.requires`** lists the obligations a release needs. An empty or
missing list can never give an eligible release.

## Fingerprints

An input set's fingerprint is taken from the disk, not from git, so an untracked or
ignored file that matches is included; a required ignored input is covered by naming it.
The files are every file under the root that matches an `include` glob and no `exclude`
glob. Never read, however their names are cased: anything called `.git` at any depth (a
folder, or the one-line file a linked worktree has), a `node_modules/` folder at any
depth, and the build's own `.gcg/runs/` and `.gcg/assessments/` at its root. An include
that names one of them without a wildcard is a configuration error (the lockfile stands
for `node_modules/`). A link is read as what it leads to: a file as that file, a folder
as that folder, so that includes and excludes mean for its contents what they mean
anywhere else. A link back to a folder already on the way is not walked round again. A
link that leads into a never-read folder of the build is skipped, or is a configuration
error if a glob names the linked file itself. A link that cannot be followed is a
configuration error wherever a glob could have wanted what it leads to. A folder is
opened only if the glob, segment by segment, could match something in it. Globs are the plan files' dialect: `**` crosses folders, `*` and `?` do
not, `{a,b}` alternates, `folder/` means `folder/**`, and case is ignored, for a path
with no wildcard too, so the answer does not depend on how the disk treats case. A
matched file or a folder on the way that cannot be read is a configuration error: what
cannot be read cannot be fingerprinted.

Leave the runner itself out of every input set, as the template does: it decides how a
receipt is written, not what a check does, and a receipt names the runner's version. With
it in, replacing the runner makes every receipt stale (seen in the replay on a finished
build).

The manifest is one line per file, `path<TAB>sha256 of its bytes`, sorted by path; the
fingerprint is the sha256 of the manifest, so an added, deleted, renamed or changed file
changes it. A `run` whose input set matches no file is a configuration error (exit 2, no
run folder): it would fingerprint nothing. So no receipt can rest on an empty set. At an
assessment a set that matches no file any more is not an error; evidence taken on it is
`stale`.

## Running a check

`run <check-id>`:

1. Reads and validates the contract.
2. Fingerprints the check's input sets and, for a check that names an `artifact`
   (whatever its subject), hashes the file if it exists. Then makes the run folder and writes `started.json`; the run id is
   `<UTC time>-<check id>-<six hex digits>`, so two runs never share a folder. A
   configuration error therefore leaves no folder behind.
3. Starts the command without a shell, with `GCG_RESULT` in its environment, the absolute
   path of `result.json` in the run folder, and `GCG_RUN_ID`, the run's id. Standard
   output and error go to `stdout.log` and `stderr.log` there.
4. At the timeout, ends the whole process tree the command started, and nothing else.
5. Fingerprints and hashes again.
6. Writes `receipt.json` to a temporary name and renames it into place.

A run folder with `started.json` and no `receipt.json` is an **incomplete run**: listed,
never counted as evidence, and counted against the receipt it follows ("The assessment",
Attempts).

**The result file** (`result` adapter), written by the check to the path in `GCG_RESULT`:

```json
{
  "schema": "gcg-result/1",
  "environment": { "renderer_class": "hardware" },
  "cases": [
    { "id": "view-roof", "outcome": "pass", "qualifications": ["software-fallback"],
      "attempts": [ { "outcome": "fail", "note": "gpu: 1 pixel differs" }, { "outcome": "pass", "note": "software" } ] }
  ]
}
```

A case may say what it was about: `"subject": "source"`, `"harness"` or `"artifact"`. One
that does not is about what its check is about. So a command that drives the product
file in some cases and a development harness in others says which is which, at the place
that knows. A case's id is kept as the check wrote it, because an obligation names cases
by it; an id the scrub would change (one with the form of a path, or holding the
machine's or the account's name) is therefore a malformed case.

`environment` (string values), `subject`, `qualifications` and `attempts` are optional,
which means absent: a `null` in their place is a malformed shape. A case `outcome` is `pass`, `fail`
or `skip`; an attempt's is `pass` or `fail`. Case ids are unique. Every case is read even
after a malformed one, so a failure the check did report is not lost behind it, wherever
in the list it stands and whether or not its case has an id. The file is read once: the digest the receipt keeps is of the
bytes that were judged, so a file rewritten afterwards fails integrity.

**The outcome** of a run, first rule that applies:

| Adapter | Condition | Outcome |
|---|---|---|
| any with a process | the executable could not be started | `inconclusive` (and exit 2) |
| any with a process | the timeout was reached | `inconclusive` |
| any with a process | the runner was interrupted, or the process was ended by a signal | `inconclusive` |
| any with a process | a nonzero exit | `fail` |
| `process` | otherwise | `pass` |
| `result` | no result file, not JSON, another `schema`, or no list of cases: nothing in it is read | `inconclusive` |
| `result` | any reported case is `fail` | `fail` |
| `result` | a malformed case, or a malformed environment | `inconclusive` |
| `result` | a required case is missing or `skip` | `inconclusive` |
| `result` | a reported case carries a qualification that is not permitted | `inconclusive` |
| `result` | otherwise | `pass` |
| `artifact` | the file is missing | `inconclusive` |
| `artifact` | over `max_bytes`, or the `same_as` file exists and has other bytes | `fail` |
| `artifact` | the `same_as` file is missing | `inconclusive` |
| `artifact` | otherwise | `pass` |

A nonzero exit is a `fail` whatever a result file or a report says. A valid result file
is read even then, so that its cases and qualifications reach the receipt, and the reason
names the cases the file reported as failed (`the process exited 1; failed: view-roof`).
That is for a `result` check; a `process` check has no result file to read, and its
reason says that it cannot tell a fault in the product from one in what it ran on. The
reason is copied into an assessment like any other, so an obligation's `reasons` say it
too.

## The receipt

`.gcg/runs/<run-id>/receipt.json`, schema `gcg-receipt/1`. The `runner` key gives the
version that wrote it; a receipt from before 0.2.0 holds no case subjects, so run a mixed
check again under this version before resting an obligation on it:

| Key | Content |
|---|---|
| `schema`, `runner`, `id` | `gcg-receipt/1`, the runner's name and version, the run id |
| `kind` | `check` or `observation` |
| `check`, `adapter` | for a check |
| `definition_digest`, `policy_digest`, `contract_digest` | sha256 of the check without its policy, of its policy, and of the contract file |
| `command`, `cwd` | as the contract gives them |
| `started`, `finished`, `duration_ms` | from the runner's clock, UTC |
| `termination` | `exit`, `signal`, `timed_out`, `spawn_error` |
| `subject`, `artifact` | `artifact` is `{ "path", "before", "after" }`, each of the two `{ "sha256", "bytes" }` or `null` |
| `inputs` | per input set: `{ "before": { "digest", "files" }, "after": { ... } }` |
| `inputs_stable` | `false` when any set's fingerprint differs before and after the run |
| `environment` | `requested` (from the contract), `observed` (from the result file; empty when none), `runner` (`platform`, `arch`, `node`) |
| `git` | `{ "commit", "dirty" }`, or `null` outside a repository. Context only |
| `outcome`, `reasons` | `pass`, `fail` or `inconclusive`, and why |
| `cases` | from a valid result file, as reported, attempts included |
| `qualifications` | strings: every case qualification as `<case id>: <text>`, and the runner's own as `runner: <text>` |
| `measurement` | `artifact` adapter: `bytes`, `sha256`, and `same_as` with its own |
| `output` | per file kept in the run folder (`stdout.log`, `stderr.log`, `result.json`, `inputs.json`): `{ "sha256", "bytes" }` |
| `scrubbed` | how many replacements the scrub made |

`output` is keyed by file name. An `earlier` entry in an assessment is `{ "id", "outcome" }`.

What a check, a person or a command line supplied can hold something private, so it is
scrubbed before it is written: in a receipt the `command`, the `environment`, the
`reasons`, the `cases`, the `qualifications` and the `observation`; in a handover the
reported environment; in an assessment the blockers, each obligation's reasons and
qualifications, the open items, the plans' ids and statuses, and the names of run folders
listed as incomplete, pending, invalid or untied, or named as an attempt. Values only: a key is a
name the schema or a check chose, and rewriting one breaks whatever reads it, which is why
a key that would need scrubbing is refused instead. The build root, the home folder, the
machine's name and the account's name (names of three characters or more) are replaced by
`<root>`, `<home>`, `<host>` and `<user>`, and anything else that has the form of an
absolute path (a drive letter and a slash, a `file:` URL with a slash after its colon, a network share written with
either slash, or a rooted path of two segments or more, in any script) by `<path>`. A web
address is left as it is. The last is by form only, so it
can replace a harmless string. The order is: the two folders, then any other path whole,
then the two names, so a name inside a path goes with the path. Scrubbing a text twice
gives the same text as scrubbing it once, whatever the account is called. Ids, digests, times and the contract's own relative paths are the
runner's and are written as they are: scrubbing an id would cut a receipt loose from its
folder. The log files are not scrubbed and stay in the ignored run folder; the receipt
holds their digests. The scrub is a net, not a proof: free text can still say something
private in other words, and the build's `pre-push` scan stays the last check before
anything is published.

A receipt that lacks what its kind must hold, or holds it in another shape, is listed
under `invalid_receipts` and not counted, and never stops an assessment; a check's run
that left such a receipt is an attempt ("The assessment"). For both kinds:
the contract's digest, lists of strings for reasons and qualifications, digests of 64 hex
digits, and a finishing time in the runner's own form (`2026-12-08T19:14:05.928Z`) that
is a real moment. For a check: its check id, its definition and policy digests, a
fingerprint for each input set and the observed environment. For an observation: its
obligation, the file's hash, who reported and where. Receipts are ordered by their
finishing moment, not by its spelling.

A receipt or a handover is written under a lock file made exclusively, to a temporary
name, then renamed into place: whole or not at all, and never over one that is there.

The runner adds a qualification of its own when the inputs changed during the run; when
the artifact changed, appeared or vanished during a run that does not build it; when a
case passed after one or more failed attempts, whether or not the check declared anything;
and (at assessment) when an earlier run on the same inputs and definition ended
differently.

## Human observations

A person's report is a different kind of evidence, entered in two steps.

1. `record <obligation-id> --artifact <path>` when the artifact is handed over. It hashes
   the file and writes `handover.json` in a new run folder: a **pending observation**
   (`id`, `obligation`, `artifact` with `path`, `sha256` and `bytes`, `environment.reported`,
   `handed_over`).
2. `record --report <run-id> --outcome ... --by <who> --source <reference>` when the report
   comes back. It writes the receipt: `kind: "observation"`, the obligation, the artifact
   as hashed at the handover, `environment.reported` (the `--env` values of both steps),
   and `observation`: `by`, `source`, `handed_over`, `reported`. `--source` points to
   where the person's words are recorded (the run log); the words are not copied.

`--by` and `--source` are each given in words; a blank is refused. The handover is read
back as untrusted as a result file: it must be one the runner wrote for that run id, with
plain environment keys, or the report is refused.

The runner checks the record's shape and what file it is about. It cannot know that the
person did the test.

## Open items

`.gcg/open-items.json`, optional:

```json
{
  "schema": "gcg-open-items/1",
  "items": [
    { "id": "OI-01", "obligation": "phone-heat", "question": "The release file has not run on the phone.",
      "evidence": "Candidate A ran there; the release is candidate B.", "resolves_by": "Run B on the phone.",
      "owner": "operator", "blocks": ["release"], "state": "open" }
  ]
}
```

`obligation` is an obligation id or `null`. `state` is `open`, `resolved` (needs
`resolution`) or `deferred` (needs `destination`). `ref` is optional. All three are text. Only decision-relevant
uncertainty belongs here.

## The assessment

`assess --boundary release` evaluates every obligation, writes
`.gcg/assessments/<id>.json` (schema `gcg-assessment/2`), prints the table and, as its
last line, the path it wrote. `status` evaluates the same and writes nothing (schema
`gcg-status/2`, no `id`), and says so. An assessment written before 0.4.0 is
`gcg-assessment/1`: there `outcome` is always the chosen receipt's, and
`receipt_outcome`, `missing_cases` and `attempt` are absent. It is a record of what was
assessed then and is not to be read as if this version had computed it. A receipt is
`gcg-receipt/1` in every version and is read as it is.

For each obligation, four separate things:

**Outcome.** The obligation's own: `pass`, `fail`, `inconclusive` or `not_run`. It starts
from the newest finished receipt for its check (or, for an observation, for the
obligation), whose own outcome is kept beside it as `receipt_outcome`; without a receipt
the two are `not_run` and `null`. For an obligation that names `cases`:

| The receipt holds | Outcome |
|---|---|
| every case the obligation names | the receipt's, whole: if any case of the check failed, every such obligation on that check shows `fail`. A failed check is not split into green rows |
| none of them | `not_run` |
| some of them, and one of those failed | `fail`: what is missing does not hide a failure that was seen |
| some of them, and none of those failed | `inconclusive` |

The cases the receipt does not hold are listed under `missing_cases`, and the evidence
is `stale`, unless something puts it `out_of_scope` first (below). So an obligation added to the contract after its check last ran reads
`not_run` beside a receipt that still says `pass`: the receipt is not rewritten, and the
row no longer says pass for cases that never ran.

The newest finished receipt is the one assessed, on purpose, also when it is stale and an
older one was taken on the inputs as they now are. Choosing the older one would hide
whatever came between; running the check again is what brings a pass back. Earlier
receipts are listed under `earlier` with their outcomes; none is deleted or replaced.

**Attempts.** A run folder that holds a start record and no receipt that can be read (an
incomplete run, or one whose receipt is damaged) is an attempt at its check. One begun no
earlier than the chosen receipt's run began is the latest attempt, and the receipt is not: it is
named under `attempt` (`id`, `started`, `state`), a `pass` becomes `inconclusive`, and
a `fail` or a `not_run` stays what it is. The moments the runs began are compared, so a
run that finishes late does not hide one begun after it, and a run begun at the very
instant of the receipt's counts, since the records cannot say which was last. Any
finished run of the check begun after the attempt answers it, whichever receipt is the
one assessed; the attempt's folder stays and stays listed, and a receipt is never made
for it. A receipt that holds no usable start time is placed by the start record in its
folder; with neither, any attempt counts, and the reason says the order is not known. An attempt says only that no finished receipt is there: the check may have been
stopped, or may still be running, so assess a quiet tree. An attempt at a check that no
required obligation rests on shows on its row and blocks nothing.

A folder among the runs with no receipt that can be read, no handover file and no start
record the runner wrote for it cannot be tied to a check: the record must name the
folder, and the check and the moment that the folder's own name is made of. A link among
the runs that leads nowhere is such a folder too. It is listed under
`untied_runs` and blocks the release, since it could be the latest attempt at any. Do
not delete it to get `ready`: find out what it was, and if it has to go, move it out of
`.gcg/runs/` and say so in the run log. A person's report is no run of a check: a
handover awaiting its report, or a report that cannot be read, is listed as before and
changes no row.

**Applicability.** `none` without a receipt. Otherwise the first that applies:

- `out_of_scope`: the evidence is about something else. For an obligation that names
  `cases`: one of them is about another subject than the obligation's, or the obligation
  is about a file and the check names none. For one that does not: the check's `subject`
  is not the obligation's, or the check reported cases about something else, so that the
  whole of it is about no one thing. For either: a required
  environment value was not observed, or was observed otherwise (for an observation: not
  reported). A value nobody observed is unknown, and unknown does not match. The required
  value is scrubbed as the receipt's was before the two are compared, so do not require a
  value the scrub replaces.
- `stale`: the check's definition or policy is no longer what the receipt was run under;
  an input set's fingerprint now differs from the receipt's; the inputs changed during the
  run; the artifact changed, appeared or vanished during a run that does not build it; a
  file was measured against another (`same_as`) and the other has changed or gone since
  (one that was missing then and is missing now has not changed); the obligation names an
  artifact whose current bytes are not the ones the receipt is about, or the file is
  missing; the obligation is about a file and the run found none to hash; the receipt
  does not hold a case the obligation names. These are the check's, not a case's: a file
  that changed during a run makes every obligation on that check stale, also one that
  rests only on cases about something else.
- `current`.

A changed policy shows as `stale`, whoever changed it and why: that is a report. Whose
the change was to make, and its acceptance, are not handled in this version.

**Integrity.** `ok`; `output_missing` when a file the receipt lists is no longer in the
run folder (reported; the receipt still counts, since logs are scratch); `failed` when
one is there with another digest, or something that is not a readable file is in its
place, a link that leads nowhere included (the receipt does not count).

`reasons` says why, in words. `qualifications` are the receipt's: all of them, on every
obligation that rests on that receipt, whichever case each came from. One that a case
carried starts with the case's id; one the runner added starts with `runner:`, and the
assessment adds one of those itself when an earlier run on the same inputs ended
differently.

**The table.** The text that `assess` and `status` print gives one row per obligation.
The Outcome column holds the obligation's outcome and, where the receipt's differs, the
receipt's beside it: `not_run (receipt: pass)`. A
note that two or more rows of one receipt carry in exactly the same words is printed once
under the table, beneath that receipt's id, with a short label the rows use instead: `Q`
for a qualification, `N` for a reason, `H` for the earlier receipts. Each says whether it
is on all of the receipt's rows or names the ones it is on. A note only one row carries
stays on that row in words. The same words under two receipts are two notes: they are not
the same evidence. Nothing is left out and nothing is improved: the labels are layout, and
the document (`--json`) holds every note in full on every obligation. The document is
also the exact text: a table cell cannot hold a pipe or a line break, so there a pipe is
printed as `/` and a run of spaces as one, and a note under the table loses only its line
breaks. Below the notes come
the requirements with and without an obligation, then the blockers, the runs that are
incomplete, pending, unreadable or untied, the open items, and last the line that says
where the assessment was saved, or that a status saved nothing.

The document:

| Key | Content |
|---|---|
| `schema`, `id`, `assessed`, `boundary`, `mode`, `enforced` | `mode` is `observe` and `enforced` is `false` in this version |
| `decision`, `eligible` | `ready` and `true`, or `blocked` and `false` |
| `blockers` | every reason the decision is not `ready`, in words |
| `obligations` | each with `id`, `requirement`, `evidence`, `required`, `outcome`, `receipt_outcome`, `missing_cases`, `attempt`, `applicability`, `integrity`, `reasons`, `receipt`, `qualifications`, `earlier` |
| `receipts` | the run ids the required obligations rest on, each once, in the order the obligations first name them (before 0.3.0: once per obligation) |
| `exceptions` | empty in this version |
| `coverage` | `covered`: requirement ids with an obligation; `manual`: ids in the design with none. The assessment knows nothing about these: whether anyone verified them is for the design and the closeout to say; `unknown`: ids in the contract that the design does not have |
| `open_items` | the items whose state is `open` |
| `plans` | each plan's `id` and `status`, or `null` when the build has no plan file |
| `incomplete_runs`, `pending_observations`, `invalid_receipts`, `untied_runs` | run ids, or for the last the folders' names |

The decision is `ready` only when all of these hold: the boundary requires at least one
obligation; every required obligation is `pass`, `current` and not of `failed`
integrity; no run folder is untied; no open item blocks `release`; every plan is `done` or `abandoned` and parses;
the design file exists and `coverage.unknown` is empty. Passing covers only the
obligations registered: `coverage.manual` lists what the receipts say nothing about, and
a requirement listed there is not thereby verified by hand.

A boundary that requires nothing is not a configuration error: the assessment is made,
and is `blocked`.

Requirement ids are read from the design file's tables, strictly, in the common cases of
Markdown; this is not a Markdown parser. An id is the first cell, `R` and digits, of a
data row of a table: `| R1 | ...`. A table is a header row with a delimiter row
(`|---|---|`) of the same number of columns right under it, then data rows until a blank
line, a line with no pipe, a heading or a quotation; the outer pipes may be left off. So
a header row is not an id, a lone row with no table around it is not one, and neither is
a row inside a code fence or an HTML comment. A fence opens on at most three spaces of
indent and closes on a line of the same mark at least as long. Not read as Markdown
would: a table inside a list item or a quotation, an escaped pipe, and a table ended by
a block this list does not name. Write the requirements as a plain table at the left
margin, as the design reference shows, and the ids are read.

## Limits

- The runner, the contract and the receipts are writable by the agent that uses them.
  Digests detect a mismatch with a kept record; they do not prove who wrote it. This
  guards against forgetting, not against rewriting.
- Fingerprints compare the tree before and after a run. A file changed and restored in
  between is not seen. Assess a quiet tree.
- A `process` receipt proves a command ran and how it exited, not what the command covers.
- A hard stop of the runner itself leaves an incomplete run. What happens to the check it
  had started then depends on the platform and is not promised.
- At a timeout the runner ends the check's process tree (Windows) or process group
  (elsewhere). A process the check started detached, in a group of its own, is outside
  that group and survives. Seen from the code, not tried: there is no machine but a
  Windows one here.
- Plans are read by `plans-check.mjs`, with its rules. It accepts a frontmatter list that
  never closes and reads the items it finds; the assessment inherits that.
- An exclude rules out files, not folders. A folder is opened if an include could match
  something in it, even when an exclude would then rule out all of it; one that cannot be
  read stops the fingerprint. A folder reached through a link is checked against the
  never-read rule at the link; what lies beneath a linked folder is read as ordinary
  files, so a link to a parent of a never-read folder can bring its files in. A link
  back to a folder already on the way is found by real path without regard to case, which
  on a disk that tells `src` from `SRC` can skip a folder that is not a loop.
- A report checks that `--by` and `--source` are words, not that they are true or useful:
  a path given for either is scrubbed to `<path>` and the report still counts.
- A writer that is stopped between taking its lock and releasing it leaves the lock file
  beside the receipt it was writing; the next writer is refused and says so. Remove the
  lock by hand.
- A relative executable was resolved from the build root by reading the code, not by a
  test: on Windows a script cannot be started without a shell, so there is nothing here to
  try it with.
- Four faults were left open through 0.3.0, three seen when cases were seeded into a copy
  of the first live build and one after the second. 0.4.0 settles them: an obligation's
  outcome is its own; an unfinished run counts against the receipt it follows; the newest
  finished receipt is the one assessed, on purpose ("The assessment"); a missing
  prerequisite is a skipped required case that the check reports ("While building"). None
  of this is enforcement, which is still a separate decision. What is left of them:
  - A `process` check that exits 0 is a `pass` whatever it wrote, and one that exits
    nonzero is a `fail` whatever stopped it.
  - A person's report whose receipt cannot be read is listed and does not count against
    an older report for the same obligation.
  - A check that is still running reads as an unfinished run.
  - Attempts were tried with start records made by hand: that shows what an assessment
    does with one, not what a stopped runner leaves behind on every platform.
- Four source lines of the runner are marked `// mutation-point:` `freshness`,
  `qualifications`, `missing-cases` and `attempts`. They exist so that a test can switch
  each safeguard off in a copy and show that its fixture then fails. They are constants,
  not settings.
