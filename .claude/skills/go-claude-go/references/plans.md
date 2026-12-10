# Plan files

Read this before splitting the work and writing `plans/` (SKILL.md section 4). The second
half, from "Rules to put in AGENTS.md", is written to be adapted into the build's
`AGENTS.md` under a "Plan files" heading: change the names and commands to the build's
own, and cut what does not apply.

The format follows OpenAI's ExecPlans
(https://developers.openai.com/cookbook/articles/codex_exec_plans), with ownership fields
added so that tasks can run in parallel without colliding, as GitHub's spec-kit does
(https://github.com/github/spec-kit/blob/main/spec-driven.md). It is practitioner
guidance that has worked on this operator's builds, not a measured result.

## Splitting the work

A good split lets each task be built, checked and looked at without reading any other
task's code. Aim for that, and the rest follows.

- **Cut along the module map**, not along layers of effort. One task per module or
  feature that has a folder of its own. "Write all the tests" or "do the styling" is not a
  task: it has no paths of its own and touches everyone's.
- **T00 is the foundation**: the manifest and lockfile, configs, the contracts, shared
  core code, the gate and per-task check, the plan tooling, and whatever lets a task be
  seen alone (a dev page that loads one module, a fixture, a command). It owns every file
  that more than one task would otherwise want to edit. It runs alone and finishes first.
- **Then the parallel middle**: tasks that share only the frozen contracts. If two tasks
  need each other's output, either the seam belongs in the contracts or they are one task.
- **Then the serial end**: integration (the shipped entry point that wires the parts
  together), a balance or polish pass that owns no paths and may retune numbers anywhere
  while nothing else is running, and release. The release task always exists, however
  small: it owns the README, the third-party notices and the release file or package if
  there is one, and is the one plan allowed to be short. It is `done` before the
  closeout: the evidence kept at a release belongs to RUN, not to it.
- **Size.** Apart from release, a task is worth a plan when it is more than an hour of an
  agent's work and has more than one reasonable approach. A small tool may be three or
  four tasks; a large application ten to fifteen. Two tasks that cannot be checked
  separately are one task; a task with eight milestones is two. Do not split finer to
  reach a number.
- **Every path has exactly one owner.** `plans-check` proves no path has two; with
  `--unowned` it also fails on a file with none. A plan always owns its own plan file.
- **The run's own files belong to RUN**, not to a task: `architecture.md`, `AGENTS.md`,
  `CLAUDE.md`, `docs/GOVERNANCE.md`, `docs/RUN_LOG.md`, `.gitattributes`, `.gitignore`,
  `.githooks/**` and the plan index. They are listed as `owns` in the frontmatter of
  `plans/README.md`, only the orchestrator edits them, and their commits open with
  `RUN: `. Do not give them to T00: that would make one executor the only agent allowed
  to touch the design.

## The index

`plans/README.md` opens with frontmatter holding RUN's `owns` list (above), then lists
the plans: a table of plan, what it delivers and what it needs, then the order as one
line. Status is not repeated there; it lives only in each plan's
frontmatter. If every plan of one kind shares a working loop (start the dev page, take a
screenshot, run the task check), state it once in the index rather than in each plan.

## The template

`assets/plan-template.md` in this skill's folder is the skeleton. Copy it for each plan.

## Small builds

**In small mode (`limits.md`) there are two plans**, and "Splitting the work" above does
not apply: nothing is cut along the module map, and `T00` is not only the foundation.

- `T00-build` owns the manifest and lockfile, the tooling, the product and its tests. Its
  milestones are the old tasks in order, two or three of them: setup (the stack pinned,
  the gate command, something to look at), the build, the checks and their planted
  faults. One implementer runs it from start to finish.
- `T01-release` owns the README, the third-party notices, and the release file or
  package where that is a copy or a package apart from what `T00-build` edits (a built
  file copied to `docs/release/`, an archive). A product that ships as the very file the
  implementer edits stays `T00-build`'s: no path has two owners. The plan is short, and
  it is `done` when its files are in place and the gate has passed with them there:
  before the closeout, not after it.
- RUN owns what it always owns, and with the evidence harness also `docs/verification/**`
  (`evidence-harness.md`): the evidence kept at a release is the run's record, so no plan
  has to wait on its own assessment to be `done`.

Run `node scripts/plans-check.mjs --unowned` on that layout before the design is
committed, as for any split.

The twelve headings exist so that a large task can be picked up cold by an agent that has
never seen it. A small task does not need all of them filled.

- A plan for a task of under about an hour keeps the frontmatter and Purpose, Scope, Plan
  of work, Validation and acceptance, Progress, Decision log and Outcomes. It leaves out
  the headings it has nothing to say under; it does not pad them.
- A build of three or four tasks puts the short form of the rules in its `AGENTS.md`:
  where plans live and what the frontmatter means, the status table, "Deviations", and
  "On completion". Add "Parallel tasks" only if tasks will run in parallel.
- What does not shrink: every task has a plan before its code, every path has one owner,
  and Progress and the Decision log are kept as the work goes. Progress also carries the
  count of failed repairs to each behaviour (`limits.md`, "Two failed repairs"), so that
  a fresh agent or a resumed run does not start the count again.

---

## Rules to put in AGENTS.md

### When a plan is required

- Every task in the task table of `architecture.md` has a plan, written before that
  task's first line of code.
- After that: any change that spans several files, has more than one reasonable approach,
  or touches a contract, ownership or a gate gets a plan (a new one, or a revision of the
  owning one).
- Skip it only for a small fix inside one module you own that an existing check proves.
  Note the fix under Progress in that module's plan.

### Where plans live

- `plans/T##-slug.md`, with the ids from the task table. `plans/README.md` is the index.
- In the repository, not in a tool's private store: other agents and later sessions must
  be able to read them.
- Plans are never moved, renamed or deleted. A finished plan stays as the record.

### What a plan contains

A plan must be **self-contained**: an agent with only the plan, `AGENTS.md`,
`architecture.md` and the contracts can do the task without asking anyone. It is also a
**living document**, kept current as work proceeds. Frontmatter carries ownership; prose
carries reasoning; checkboxes appear only in Progress.

```yaml
---
id: T05-buildings
title: Neon towers
status: ready        # draft | ready | in-progress | blocked | done | abandoned
depends_on: [T00, T01, T02]
owns: [src/layers/buildings/**, tests/unit/buildings/**]
reads: [architecture.md, AGENTS.md, src/contracts/**, src/core/**]
updated: 2026-11-14
---
```

`owns` and `reads` may also be written as an indented list, one `- path` per line.
Then these headings, in this order:

1. **Purpose.** What a user will see or be able to do that they could not before.
2. **Context and orientation.** The paths, terms and assumptions a newcomer needs.
3. **Scope.** Owned paths, what is read-only, and explicit non-goals.
4. **Interfaces.** What the task consumes and provides, cited by path in the contracts. Do
   not copy contract text into a plan; copies drift.
5. **Plan of work.** Milestones (`M1`, `M2`, ...). Each has a goal, the work, and a proof,
   and each is verifiable on its own. Put the riskiest or most uncertain part first, as a
   prototype if need be.
6. **Validation and acceptance.** Commands and what they must print, and what must be
   visible where. Behaviour a person can check, not internal attributes. End with any
   **human checks**: things only eyes, ears or a real device can judge.
7. **Idempotence and recovery.** What is safe to re-run, and how to get back to a clean
   state.
8. **Progress.** Dated checkboxes. Every stopping point is recorded: what is done, what is
   left.
9. **Surprises and discoveries.** Unexpected behaviour, each with short evidence.
10. **Decision log.** Decision, reason, date.
11. **Contract change requests.** What is needed, why, the exact additive diff, and its
    state.
12. **Outcomes and retrospective.** Result against Purpose, gaps, and what was not
    verified.

### Status

| Status | Meaning |
|---|---|
| `draft` | Being written. No code yet. |
| `ready` | Checked against `architecture.md` and the contracts by the orchestrator. May be executed. The operator may veto or amend any plan at any time. |
| `in-progress` | Being executed. A `done` plan returns here if a defect is found in its paths. |
| `blocked` | Waiting on a contract change, a dependency, or a decision that is the operator's. The reason is in Progress. |
| `done` | Acceptance has run, evidence is in the plan, Outcomes is written. |
| `abandoned` | Stopped on purpose, with the reason in Outcomes. |

Status lives only in the plan's frontmatter. Bump `updated` with every change.

### Keeping a plan alive

- Update Progress at every stop, so a fresh agent can resume from the plan alone.
- Log surprises and decisions when they happen, not at the end.
- If the plan and the disk disagree about what exists, the disk wins and the plan is
  corrected.
- Once a plan is `ready`, run it through without waiting for approval of each step. Stop
  and report to the orchestrator, with the state written in Progress, for one of four
  things only: a contract change you cannot work without; a change to what is agreed; two
  failed repairs to the same behaviour, each of which failed its check or broke something
  beside it (do not try a third of the same kind); or the time the brief gave you
  running out.

### Deviations

- **Small course change:** amend the plan and add a Decision log entry.
- **Contract change needed:** do not widen a type locally or route round it with a cast.
  File the request under "Contract change requests" in your plan (a short plan adds the
  heading), set `blocked` if you cannot continue without it, and tell the orchestrator,
  who decides it; the plan that owns the contract file makes the edit. Additive changes
  are normally granted at once. A breaking change that rewrites other plans is a design matter (next item).
- **A change to what is agreed** (`architecture.md`, "What is agreed"): do not decide it.
  Record what you found and the evidence in your plan, set `blocked`, and report to the
  orchestrator, who takes it to the operator.
- **Defect in another task's paths:** do not edit it. Record it in your plan with evidence
  and report it; the owner reopens their plan.
- **Acceptance:** never loosen a threshold to get a pass without a Decision log entry
  saying why. A check is never relaxed to make a gate pass.

### Parallel tasks

1. **Disjoint `owns` lists.** `node scripts/plans-check.mjs` fails if two plans own the
   same path. The orchestrator runs it before starting executors.
2. **Shared files have one owner.** T00 owns the manifest, the lockfile, configs,
   contracts and scripts. The orchestrator owns the design files, `AGENTS.md` and the run
   log (RUN). Everyone else asks.
3. **Contracts freeze before parallel work starts.**
4. **One executor per plan,** and only the executor writes to that plan.
5. **Shared resources are the orchestrator's.** One dev server, started by the
   orchestrator; each task loads only its own part of it, so a sibling's half-written file
   cannot break your page. Scratch files go in a subfolder named for your task.
6. **Use the per-task check while siblings are running.** The whole-tree gate is for the
   orchestrator once the wave has landed.
7. **Parallel executors run no git command that writes** (`add`, `commit`, `stash`,
   `reset`, `restore`, `checkout`, `clean`). The orchestrator commits each task's owned
   paths when the task reports done, so the index is never contended.

### On completion

1. Run the acceptance list and paste the short evidence into the plan.
2. Write Outcomes, including what was not verified.
3. Set `status: done` and bump `updated`.
4. Do not extend scope quietly. Follow-ups go in a new plan or a change request; in
   small mode, in a new milestone of the build plan or in the closeout, never a third
   plan.

---

## The per-task check

When tasks run in parallel, a whole-tree check fails on a sibling's half-written file.
The foundation task therefore builds a per-task check: the same gates (types, lint,
tests), with only the failures inside one plan's owned paths counted. How it is done
depends on the stack: filter compiler diagnostics by path, lint and test only the owned
folders. `scripts/plans-check.mjs` exports `readPlans`, `findPlan` and `ownsMatcher` for
it to import. A build with two or three serial tasks does not need one.
