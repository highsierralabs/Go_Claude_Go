# The evidence harness

Status: Unit 1 of the harness proposal (version 0.2). Observe mode only. Staged in
`harness/`, outside the skill folder, so the installed skill does not change until the
harness is adopted; the files move into the skill folder then, unchanged. Not yet used in
any build.

A build that opts in records which checks ran, on what, and whether that evidence still
applies. The runner writes receipts; an assessment reads them. Neither judges whether a
test is a good test: a receipt supports only its recorded subject and scope.

What it does not do in this version: block anything, authorize anything, record
exceptions, or dispose of policy changes (those arrive with enforcement). An assessment
in observe mode never authorizes a release.

Contents: [Files](#files) | [Commands](#commands) | [The contract](#the-contract) |
[Fingerprints](#fingerprints) | [Running a check](#running-a-check) |
[The receipt](#the-receipt) | [Human observations](#human-observations) |
[Open items](#open-items) | [The assessment](#the-assessment) | [Limits](#limits)

## Files

In a build (paths from the build root):

| Path | What | Owner | Tracked |
|---|---|---|---|
| `scripts/gcg-evidence.mjs` | the runner, beside `scripts/plans-check.mjs`, which it imports | the foundation task | yes |
| `.gcg/contract.json` | checks, obligations, what the release needs | RUN | yes |
| `.gcg/open-items.json` | unresolved questions that affect a decision; optional | RUN | yes |
| `.gcg/runs/<run-id>/` | one folder per run: the receipt and its supporting output | generated | no (ignored) |
| `.gcg/assessments/<id>.json` | one file per assessment | generated | no (ignored) |

Templates: `evidence-contract-template.json`, `open-items-template.json`.

Every path written in a contract, an open-items file or a command line is relative to the
build root, with forward slashes, no `..` segment and no backslash. A path that breaks
this is a configuration error. Nothing the runner writes contains an absolute path.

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
print a Markdown table.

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
| `timeout_s` | `process`, `result` | a number above 0 |
| `inputs` | `process`, `result` (not empty); optional for `artifact` | names from `inputs` |
| `subject` | yes | what the check is about: `source` (the tree), `harness` (a development harness) or `artifact` (a product file) |
| `artifact` | when `subject` is `artifact` | the file |
| `builds_artifact` | no | `true` when the check itself writes the artifact |
| `requested` | no | settings asked for, strings; recorded as requested, never as observed |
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
| `subject` | yes | what the evidence must be about: `source`, `harness` or `artifact` |
| `artifact` | no | a file: the evidence must be about a file with exactly this file's current bytes |
| `environment` | no | values that must have been observed, compared as exact strings |

**`boundaries.release.requires`** lists the obligations a release needs. An empty or
missing list can never give an eligible release.

## Fingerprints

An input set's fingerprint is taken from the disk, not from git, so an untracked or
ignored file that matches is included; a required ignored input is covered by naming it.
The files are every file under the root that matches an `include` glob and no `exclude`
glob. `.git/`, `node_modules/`, `.gcg/runs/` and `.gcg/assessments/` are never read.
Globs are the plan files' dialect: `**` crosses folders, `*` and `?` do not, `{a,b}`
alternates, `folder/` means `folder/**`, and case is ignored.

The manifest is one line per file, `path<TAB>sha256 of its bytes`, sorted by path; the
fingerprint is the sha256 of the manifest, so an added, deleted, renamed or changed file
changes it. A `run` whose input set matches no file is a configuration error (exit 2, no
run folder): it would fingerprint nothing. So no receipt can rest on an empty set. At an
assessment a set that matches no file any more is not an error; evidence taken on it is
`stale`.

## Running a check

`run <check-id>`:

1. Reads and validates the contract.
2. Fingerprints the check's input sets and, for an `artifact` subject, hashes the file if
   it exists. Then makes the run folder and writes `started.json`; the run id is
   `<UTC time>-<check id>-<six hex digits>`, so two runs never share a folder. A
   configuration error therefore leaves no folder behind.
3. Starts the command without a shell, with `GCG_RESULT` in its environment: the absolute
   path of `result.json` in the run folder. Standard output and error go to `stdout.log`
   and `stderr.log` there.
4. At the timeout, ends the whole process tree the command started, and nothing else.
5. Fingerprints and hashes again.
6. Writes `receipt.json` to a temporary name and renames it into place.

A run folder with `started.json` and no `receipt.json` is an **incomplete run**: listed,
never counted as evidence.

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

`environment` (string values), `qualifications` and `attempts` are optional. A case
`outcome` is `pass`, `fail` or `skip`; an attempt's is `pass` or `fail`. Case ids are
unique.

**The outcome** of a run, first rule that applies:

| Adapter | Condition | Outcome |
|---|---|---|
| any with a process | the executable could not be started | `inconclusive` (and exit 2) |
| any with a process | the timeout was reached | `inconclusive` |
| any with a process | the runner was interrupted, or the process was ended by a signal | `inconclusive` |
| any with a process | a nonzero exit | `fail` |
| `process` | otherwise | `pass` |
| `result` | any reported case is `fail` | `fail` |
| `result` | no result file, not JSON, another `schema`, or a malformed shape | `inconclusive` |
| `result` | a required case is missing or `skip` | `inconclusive` |
| `result` | a reported case carries a qualification that is not permitted | `inconclusive` |
| `result` | otherwise | `pass` |
| `artifact` | the file is missing | `inconclusive` |
| `artifact` | over `max_bytes`, or the `same_as` file exists and has other bytes | `fail` |
| `artifact` | the `same_as` file is missing | `inconclusive` |
| `artifact` | otherwise | `pass` |

A nonzero exit is a `fail` whatever a result file or a report says. A valid result file
is read even then, so that its cases and qualifications reach the receipt.

## The receipt

`.gcg/runs/<run-id>/receipt.json`, schema `gcg-receipt/1`:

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

The runner itself records no absolute path. What a check reports can hold one, so before
a receipt is written every string in it is scrubbed: the build root, the home folder, the
machine's name and the account's name (names of three characters or more) are replaced by
`<root>`, `<home>`, `<host>` and `<user>`, and anything else that has the form of an
absolute path (a drive letter and a slash, or a rooted path of two segments or more) by
`<path>`. The last is by form only, so it can replace a harmless string. The log files are
not scrubbed and stay in the ignored run folder; the receipt holds their digests. The
scrub is a net, not a proof: a check's free text can still say something private in other
words, and the build's `pre-push` scan stays the last check before anything is published.

The runner adds a qualification of its own when the inputs changed during the run, when
the artifact changed during a run that does not build it, and (at assessment) when an
earlier run on the same inputs and definition ended differently.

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
`resolution`) or `deferred` (needs `destination`). `ref` is optional. Only decision-relevant
uncertainty belongs here.

## The assessment

`assess --boundary release` evaluates every obligation, writes
`.gcg/assessments/<id>.json` (schema `gcg-assessment/1`) and prints the table. `status`
evaluates the same and writes nothing (schema `gcg-status/1`, no `id`).

For each obligation, three separate things:

**Outcome.** From the newest finished receipt for its check (or, for an observation, for
the obligation): `pass`, `fail`, `inconclusive`; `not_run` when there is none. Earlier
receipts are listed under `earlier` with their outcomes; none is deleted or replaced.

**Applicability.** `none` without a receipt. Otherwise the first that applies:

- `out_of_scope`: the check's `subject` is not the obligation's; or a required
  environment value was not observed, or was observed otherwise (for an observation: not
  reported). A value nobody observed is unknown, and unknown does not match.
- `stale`: the check's definition or policy is no longer what the receipt was run under;
  an input set's fingerprint now differs from the receipt's; the inputs changed during the
  run; the artifact changed during a run that does not build it; the obligation names an
  artifact whose current bytes are not the ones the receipt is about, or the file is
  missing.
- `current`.

A changed policy shows as `stale`, whoever changed it and why: that is a report. Whose
the change was to make, and its acceptance, are not handled in this version.

**Integrity.** `ok`; `output_missing` when a file the receipt lists is no longer in the
run folder (reported; the receipt still counts, since logs are scratch); `failed` when
one is there with another digest (the receipt does not count).

`reasons` says why, in words. `qualifications` are the receipt's.

The document:

| Key | Content |
|---|---|
| `schema`, `id`, `assessed`, `boundary`, `mode`, `enforced` | `mode` is `observe` and `enforced` is `false` in this version |
| `decision`, `eligible` | `ready` and `true`, or `blocked` and `false` |
| `blockers` | every reason the decision is not `ready`, in words |
| `obligations` | each with `id`, `requirement`, `evidence`, `required`, `outcome`, `applicability`, `integrity`, `reasons`, `receipt`, `qualifications`, `earlier` |
| `receipts` | the run ids the decision relies on |
| `exceptions` | empty in this version |
| `coverage` | `covered`: requirement ids with an obligation; `manual`: ids in the design with none, left to the existing manual procedure; `unknown`: ids in the contract that the design does not have |
| `open_items` | the items whose state is `open` |
| `plans` | each plan's `id` and `status`, or `null` when the build has no plans |
| `incomplete_runs`, `pending_observations`, `invalid_receipts` | run ids |

The decision is `ready` only when all of these hold: the boundary requires at least one
obligation; every required obligation is `pass`, `current` and not of `failed`
integrity; no open item blocks `release`; every plan is `done` or `abandoned` and parses;
the design file exists and `coverage.unknown` is empty. Passing covers only the
obligations registered: `coverage.manual` lists what the receipts say nothing about.

A boundary that requires nothing is not a configuration error: the assessment is made,
and is `blocked`.

Requirement ids are read from the design file as the first cell of a table row whose
content is `R` and digits: `| R1 | ...`. Header and separator rows are not ids.

## Limits

- The runner, the contract and the receipts are writable by the agent that uses them.
  Digests detect a mismatch with a kept record; they do not prove who wrote it. This
  guards against forgetting, not against rewriting.
- Fingerprints compare the tree before and after a run. A file changed and restored in
  between is not seen. Assess a quiet tree.
- A `process` receipt proves a command ran and how it exited, not what the command covers.
- A hard stop of the runner itself leaves an incomplete run. What happens to the check it
  had started then depends on the platform and is not promised.
- Two source lines of the runner are marked `// mutation-point: freshness` and
  `// mutation-point: qualifications`. They exist so that a test can switch each safeguard
  off in a copy and show that its fixture then fails. They are constants, not settings.
