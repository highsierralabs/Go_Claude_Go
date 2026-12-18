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
  Its gate has the mode a milestone push rests on while modules are still missing
  (`design.md`, section 6), and a line in its acceptance list shows that mode passing
  on the foundation alone and the whole gate failing there.
- **Then the parallel middle**: tasks that share only the frozen contracts. If two tasks
  need each other's output, either the seam belongs in the contracts or they are one task.
- **Then the serial end**: integration (the shipped entry point that wires the parts
  together), the polish task, which owns no paths and works anywhere while nothing else
  is running ("Polish" below), and release. The release task always exists, however
  small: it owns the README, the build page and their pictures ("The README and the build
  page" below), the third-party notices and the release file or package if there is one,
  and is the one plan allowed to be short. It is `done` before the closeout: the evidence
  kept at a release belongs to RUN, not to it.
- **Size.** Apart from release, a task is worth a plan when it is more than an hour of an
  agent's work and has more than one reasonable approach. A small tool may be three or
  four tasks; a large application ten to fifteen. Two tasks that cannot be checked
  separately are one task; a task with eight milestones is two. Do not split finer to
  reach a number.
- **Every path has exactly one owner.** `plans-check` proves no path has two; with
  `--unowned` it also fails on a file with none. A plan always owns its own plan file.
- **The run's own files belong to RUN**, not to a task: `architecture.md`, `AGENTS.md`,
  `CLAUDE.md`, `docs/GOVERNANCE.md`, `docs/RUN_LOG.md`, `docs/DESIGN_SUMMARY.md`,
  `.gitattributes`, `.gitignore`, `.githooks/**` and the plan index. They are listed as
  `owns` in the frontmatter of `plans/README.md`, only the orchestrator edits them, and
  their commits open with `RUN: `. Do not give them to T00: that would make one executor
  the only agent allowed to touch the design.

  ```yaml
  ---
  owns: [architecture.md, AGENTS.md, CLAUDE.md, docs/GOVERNANCE.md, docs/RUN_LOG.md,
         docs/DESIGN_SUMMARY.md, .gitattributes, .gitignore, .githooks/**]
  ---
  ```
- **A commit holds one owner's paths**, and the `prepare-commit-msg` hook refuses one that
  does not (`design.md`, "First commits"). A plan's own file is the plan's: a change you
  make to its status line is committed under that plan's id (`T07: Mark blocked on
  DC-02`), not swept into a `RUN: ` commit with the run log, which four builds did and
  found only by reading their own history. The one case where plan files go under
  `RUN: ` is a change to the design itself, with `architecture.md` in the same commit:
  the design put up for approval, a revision of it, a design change applied.

## The index

`plans/README.md` opens with frontmatter holding RUN's `owns` list (above), then lists
the plans: a table of plan, what it delivers and what it needs, then the order as one
line. Status is not repeated there; it lives only in each plan's
frontmatter. If every plan of one kind shares a working loop (start the dev page, take a
screenshot, run the task check), state it once in the index rather than in each plan.

## Polish

In full mode the serial end has a polish task, and it is a real one. Of four runs of one
brief, the build its operator called the most finished had given this task 67 minutes,
alone, with a list kept since the first module was seen. The build that gave it 20
minutes beside a repair, with numbers only, scored higher with a reviewer and was still
called less finished. A reviewer reads code; this task is about what a person meets.

- **Keep the list from the first picture.** The polish plan is written with the others
  and its list is open from then on. Whatever you see, or an executor reports under
  Surprises, that looks or feels unfinished goes on it with the still or the steps that
  show it: a dark or muddy default, a cramped frame, a control that is hard to read or
  to find, a hitch, a word that misleads. The stranger's pass is asked which state is
  the weakest, what was hard to read or to find, and what looks unfinished
  (`briefs.md`); its answers join the list.
- **When.** After integration and the stranger's pass, before the review round, with
  nothing else running. The round then reads the product as it will ship, and its one
  batch of repairs is the only change after it. Polish after a round is a product change
  and needs a round (`limits.md`, "The review count").
- **What it may change.** It owns no path but its plan. In any module it may change
  numbers, colours, lighting, layout, styles, motion, defaults and wording, and how a
  thing is drawn or laid out where an item needs that. It changes no commitment, no
  contract, no formula's meaning and no check's threshold. An item that needs one of
  those comes to you: the owning plan does it, or it is written down as left.
- **How.** From the production build, as a person meets it: every main state at its
  first view and deep in use, at a desktop size and at a phone size, with stills kept
  before and after. The weakest state first; then what a person meets in the first
  minute (the first view, the controls, the first thing they do); then the rest in the
  order a person would notice. Each change is a line in Progress: what, where and why.
- **How long.** About an hour: a floor of 45 minutes of work by the clock and a deadline
  of ninety, unless the design names other figures. It is not cut to make room for
  checks or repairs, and it is not run beside other work. The brief gives the floor as
  well as the deadline: the executor reads the clock when it starts and before it
  reports, and does not report before the floor while an item that is its to do is
  undone.
- **A report before the floor is a first pass.** A fifth run of that brief gave this task
  an hour and had its report after 22 minutes, with 11 items done and 13 left. Look at
  the stills taken after it, at both sizes, then send the same executor back with: the
  items it left that are polish's to do, to be tried another way; the state you now find
  the weakest; and whatever else those stills show. An item it left because another
  plan's rule is in the way goes to that plan's executor now, while nothing else is
  running, if the change is small and inside the design, and comes back to the list for
  a look. Go on until the floor is reached or you can name nothing more from the stills,
  and write in the run log which it was. The floor is not filled with changes for their
  own sake: each change is still a line that says what, where and why.
- **What "left" means.** An item stays left for one of three reasons, written beside it:
  it would change a commitment, a contract, a formula's meaning or a check's threshold;
  two tries at it failed, where the rule on two failed repairs stops a third; or it is a
  matter of taste for the operator, which the closeout puts to them with the still.
  "Looked at, left" with none of these is an item not yet done.
- **After it.** Run the gate. A case that fails because the look was changed on purpose
  is brought up to date by its owner, inside the check budget. Look at the stills taken
  after it yourself, at both sizes, and say in the closeout which state is still the
  weakest, what was left and why.

Polish does not add what the design left out. A feature the operator might have wanted
belongs in the opening questions, where each option says what it would add.

## The README and the build page

The release task writes two documents, and they are not the same document. The README
shows the product to someone who has never seen it. `docs/BUILD.md` holds how it was
built, what was checked and what was not, every known limit and what the build cost.
Left to itself the release task wrote a README that was an install page and a build log,
and the operator had one rewritten: "The readme reads like a install page and build log
rather than a showcase of the app." What they kept is the form of the two templates in this skill's
folder: `assets/readme-template.md` and `assets/build-doc-template.md`. Copy both, and give
the release task's executor these rules with them. The release plan owns `README.md`,
`docs/BUILD.md` and `docs/screenshots/**`.

- **Who reads the README.** A visitor who gives it ten seconds: what is this, what does it
  look like, how do I open it. Above "Under the hood" it has no stack, no command, no
  plan or task id, no agent and no word of how the build was run.
- **The way in comes first.** A link to the site where the build has one that is live; with
  none, the release file's path and the one action that opens it. Never a link to a site
  that does not exist yet, and no steps for a developer: those are the build page's.
- **Pictures are taken, not described.** From the release file, by the build's own still
  tool, after the last change to the product, and each one is looked at before it goes
  in. A lead still; four to six more that show the range (modes, looks, viewpoints: never
  six of the same); one of the controls. JPEG, in `docs/screenshots/`, with alt text
  that says what is shown. Nothing of the machine is in a picture: no desktop, no browser
  frame, no path. A picture of a state the product cannot reach is a defect.
- **One moving picture**, where a tool already on the machine can make it (the local notes
  say): the product in use with its controls hidden, half a minute at most, 10 MB at
  most. Read back its length, its size and a frame or two. A first take that is too big
  is cut shorter or smaller, not left out; with no tool, leave it out and say so in the
  plan. In small mode it is not asked for, and a lead still and two more are enough.
- **What it does, by what a user gets.** Each bullet opens with a bold phrase. Every
  number is true of the release file. The gestures and keys under "How to use it" are
  read from the product's code at the release, not from the design.
- **What a user would ask before trusting it** gets its own short section: what happens to
  a microphone's sound or a chosen file, what a shared link holds, what is kept on the
  device. Say what leaves the page, or that nothing does, only as far as a check showed.
- **Honesty stays in the README.** "Good to know" names what the product needs, the three
  or four limits a user meets first, and what has not been verified on real hardware,
  then links to "Known limits" in the build page. Moving the detail out does not move
  the limits out of sight.
- **The build page takes the rest**, under the template's headings: the stack and the
  commands; "What was checked, and what was not" (the gate, what the checks read, the
  browsers and the machine, the planted faults, what was looked at and not measured, what
  was not verified, who reviewed it); every known limit; any reference too long for the
  README; the build cost.
- **A licence section only for a licence the operator chose.** With none, one line says
  that none has been chosen.
- **Before the task is done:** every link and picture path in both documents resolves from
  where the file is, every picture was looked at, and no line states what no check or look
  showed.

### The build cost

What the run took, from Codex's own records: a short table in the README and the
whole of it in the build page. The two "Build cost" sections are the one thing in the
release task's paths that you write yourself, at the closeout (SKILL.md section 10, step
2): only you know the session, and the figures are taken as late as they can be. Until
then each holds the line "Filled in at the closeout." Commit them under the release
plan's id.

- **Where the figures come from.** `scripts/build-cost.mjs`, run where it is in this
  skill's folder and not copied into the build:
  `node "<skill folder>/scripts/build-cost.mjs" --current --from <start> --until <cutoff>`.
  Use ISO timestamps with a time zone. The tool locates the current thread by
  `CODEX_THREAD_ID` beneath Codex home's `sessions/`. For a known earlier session replace
  `--current` with its exact rollout JSONL path. Never guess from recency or topic.
  Use disjoint windows for resumptions of the same session. Count each session once.
  It sums distinct recorded responses for the session and its linked threads. Identify
  each worker by role from the run log. Report omissions, including separate reviewer
  sessions unless measured separately. If records are missing, partial or unrecognized,
  state that explicitly. Never substitute zero for missing data.
- For a weekly reading use the Codex account usage tool when available, or this tool's
  latest weekly reading with its time and reset. Account limits cover other activity.
  A reset breaks comparisons. Neither tokens nor the account meter measures dollars.
- **The times are the run log's**, not the tool's: the start, the active time, the waits on
  the operator, and the minutes of each stage from the progress lines. The tool's span
  for a subagent is its first response to its last, and agents that ran side by side
  overlap: never add the spans up and call the sum the build's time.
- **The metered cost is read, never worked out.** Take it from the source the local notes
  name and say what it covers: the main session only, subagents too, or "not
  established". With no source write "not metered". Do not price the tokens yourself.
- **In the README, five rows**: the time from the brief to the release and the active part
  of it; the operator's part (questions answered, the design approved, anything after);
  the agents (the orchestrating model, the number of subagents and their models, the
  reviewer and its rounds); the output tokens and API responses; the metered cost or
  "not metered". Then the link to the build page.
- **In the build page**, as the template has it: the figures and when they were taken,
  with the release steps still to come then; the minutes by stage; the tool's table by
  agent, each subagent named by what it did; and "How to read these", which names
  everything not counted: the reviewer's own usage where it is another service, the
  machine's work, and whatever else is left out.
- **Numbers and times only.** No session id, transcript path, account name or transcript
  text goes into a tracked file.
- A run that stopped still gets its cost, in the run log's closeout and in the build page
  if the release task got that far. What finishing would have taken is not estimated.

## The template

`assets/plan-template.md` in this skill's folder is the skeleton. Copy it for each plan.

## Small builds

**In small mode (`limits.md`) there are two plans**, and "Splitting the work" above does
not apply: nothing is cut along the module map, and `T00` is not only the foundation.

- `T00-build` owns the manifest and lockfile, the tooling, the product and its tests. Its
  milestones are the old tasks in order, two or three of them: setup (the stack pinned,
  the gate command, something to look at), the build, the checks and their planted
  faults. One implementer runs it from start to finish.
- `T01-release` owns the README, `docs/BUILD.md` and `docs/screenshots/**` (the same two
  templates, kept short), the third-party notices, and the release file or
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
