---
name: go-codex-go
description: >-
  Start or resume a software build from a brief. Agree on the design, build in
  a new governed repository, verify, review and release. Use only when the
  operator explicitly invokes $go-codex-go.
---

# Go, Codex, go

Use the operator's message with the invocation as the brief. Examples include
`$go-codex-go a printable quilt designer` and `$go-codex-go resume Quilt_Designer`.
Without a brief ask what to build. Resolve bundled paths relative to this file.
Codex home means `$CODEX_HOME` if set, otherwise `~/.codex`. The operator's brief
and answers take precedence over defaults, within the permissions of this session.

Take the brief through opening questions, a new repository, written design and approval,
then build, verify, review and release. Resolve implementation problems yourself. Return
for a change to the agreement or an action needing permission (section 8).

A long run may outlive your context. The state of the run lives on disk: the plans, the run
log (`docs/RUN_LOG.md`) and git. Whenever you are unsure where you are, including after a
compaction, read this file again, then the run log, then `plans/README.md`.

Every run is in one of two modes, chosen by the operator and written in the run log's
kickoff. **Small** is for a local, reversible, low-consequence deliverable that one
implementer can build: two plans and a ceiling on active time. **Full** is this file as
written. Either gets one round of review plus one on its fixes (section 6) and a budget
for its checks. `references/limits.md` holds the modes, what small mode changes below, the
review count, the check budget, the ceiling and how a run ends: read it before the opening
questions. The structure is there to keep a run honest, not to be filled in for its own sake.

## 1. Before the first question

- **Local notes.** If `go-codex-go.local.md` exists in Codex home, read it. It holds what is
  true of this machine and this operator: where new builds go, where the governance kit is,
  which repository to copy the git identity from, which models may do which work, who
  reviews, what is off limits. Where it conflicts with this file it wins; the brief and the
  operator's answers win over both. Then read the lessons file it names, if there is one:
  what earlier runs learned and handed on (`references/release.md`).
- **Resume.** If the brief says `resume`, or names a folder that already holds a
  `docs/RUN_LOG.md`, go to section 11. Resolve a relative build name under the workspace.
  Never initialize a new project for a missing or ambiguous resume target.
- **No brief.** If the brief is empty, ask what to build and wait before any setup or probe. That is not an opening question.
- **Look before you ask.** Read the operator's instruction files (applicable `AGENTS.md` files and
  any workspace guidance) for what is off limits and how they like to work. Find out what
  the machine has, as far as this brief needs it: runtimes and their versions; a GPU and
  whether it is free, if the build will use one; MCP servers that could help. Look at
  neighbouring builds in the workspace that used a similar stack: their `AGENTS.md` files
  hold facts observed on this machine, which beat your memory and the web.
- **Note the start.** The time, read from the clock, and the model you are running on.
  Read the usage figures if the local notes say where. If the sources disagree, or you
  cannot tell which figure is this session's, record what you read and call the figure
  unreadable; do not pick one. If the operator named a usage ceiling and you cannot read
  the meter, tell them before the first question: a ceiling nobody can measure is none.
- **A model with a limit of its own.** If the local notes say the model you are running on
  can run out before the build ends, follow their guidance. With no instruction, say
  so before the first question, since a main session that hits its limit stops the whole
  run until the operator returns.
- **The reviewer.** Default to Claude Opus via the direct Claude Code CLI. Follow
  `references/claude-review.md` for the probe, model pin and data boundaries. If the
  operator or local notes select another reviewer, probe that tool and verify the
  reported model instead. Report failure or mismatch before the first question.

## 2. Opening questions

For every question in this skill, use the available Codex question tool (such as
`request_user_input_async`). If unavailable or delivery fails, ask in chat with the same
options. An asynchronous call returns before the answer. Keep the request pending and
do only independent work until the operator replies. If necessary end the turn with the
question. Neither a suggested option nor silence is approval. Keep questions self-contained.

Use **one batch of up to four questions**, and a second batch of up to
three only if the first answers opened a decision you cannot settle with a sensible
default. Then no more questions until the design approval.
Include planned local commits, tags, delegation and review in the proposed workflow
so the operator can restrict them. Honour any such restrictions throughout the run.

- Come with proposals, not open questions. Each option says what the operator would get.
  Put the one you recommend first. A figure nothing has measured yet is called a guess.
- Ask what would change the design most and what only the operator knows: how big the
  first release is and what is left out, who uses it and on what (phone, desktop, GPU,
  offline), a stack choice only where the operator would care which way it goes, the look
  or a reference to follow, whether it may use the operator's own files or data.
- Do not ask what the brief already says, or what you can decide and record. A question
  the operator has to think about is a cost; spend the few you have on forks in the road.
- **One question is about delivery**, unless the brief settled it: local commits only, or
  a private GitHub repository that you create and push to at milestones so a copy exists
  off this machine. Choosing the private repository there is the operator's approval for
  creating it and for those pushes. Nothing is made public by this skill, ever: going
  public is a separate decision after the build.
- **One question is about size**, unless the brief settled it: small or full mode, each
  with what it means here (the plans, the review count, the ceiling). Recommend one.
- **One question offers a checkpoint**, where the product has something no check here can
  judge (sound by ear, a real phone, how it feels in the hand): the release waits for the
  operator's own try of a candidate, or the gap is named (`references/release.md`).
- **Name the build in the first question's text** ("I will call it Notelink unless you say
  otherwise"). The name becomes the folder, and its lowercase form with hyphens (the
  *slug*) becomes the tag prefix, so a rename later is a nuisance.
- **What you did not ask gets the cautious default**: no use of the operator's own files
  or data, nothing that costs money, the platforms you can test here. Each such default
  goes into the design as a non-goal or a verification gap, so the operator sees it at the
  approval and can change it there.

## 3. The repository

The build gets its own folder and its own git repository, set up before anything is
written, so that the design is the first thing in its history.

1. **Folder.** Create `<workspace>/<Name>/`, where the workspace is the folder the local
   notes name, or else the folder you were started in. If it already exists and is not
   empty, stop and say so; do not build on top of someone's files.
2. **Adopt the baseline.** The git governance baseline
   (https://github.com/highsierralabs/Git_Governance) is the rule set, and its `adopt.sh`
   does the setup: `git init` on `main`, a repo-local identity, `.gitattributes`, the hook
   kit in `.githooks/`, and `docs/GOVERNANCE.md` from the template. Use the copy the local
   notes point to; with none, clone the repository into your scratch folder and run it
   from there. Read its `BASELINE.md` once per run: the thirteen rules and the rules for
   parallel work bind everything below.

   ```
   sh <Git_Governance>/tools/adopt.sh <build folder> --publishes \
      --identity-from <a repository whose identity is the operator's> \
      --id-regex '^(T[0-9]{2}( M[0-9]+)?|RUN): '
   ```

   What each flag is for, what to do when no repository has an identity to copy, and why
   no attribution trailer is added: `references/design.md`, "Adopting the baseline".
3. **Fill in the profile** (`docs/GOVERNANCE.md`): section "Profile rows" of
   `references/design.md` gives the values, including the ones that replace what
   `adopt.sh` filled in. Running this skill is the operator's standing request that you
   commit at every finished unit in this repository until the build is released; the
   profile records that, and that it ends there.
4. **Run log.** Copy `assets/run-log-template.md` to `docs/RUN_LOG.md` and fill in the
   kickoff: the brief word for word, each question with the options offered and the answer
   given, the mode and why, the start time and the models. Only the orchestrator writes it.
5. **Plan tooling and the run's own files.** Copy `scripts/plans-check.mjs` and
   `scripts/run-clock.mjs` from this skill's folder to the build's `scripts/`, and
   `assets/prepare-commit-msg` to `.githooks/`. They need only Node. The first checks
   that every plan parses, that dependencies resolve and that no path has two owners, and
   through the hook refuses a commit that holds another owner's paths; the second writes
   the run log's Clock lines from the clock, so that no time there is typed. Owners are
   the plans, plus **RUN**: the files that belong to the run and to no task, listed as
   `owns` in the frontmatter of `plans/README.md` (`references/plans.md` has the list).
   Only the orchestrator edits RUN's files and commits them, with `RUN: ` subjects. With
   that list in place `node scripts/plans-check.mjs --unowned` passes only when every
   file has exactly one owner, and it belongs in the gate.

   **The evidence harness, only when asked for.** If the brief or the local notes ask for
   it, read `references/evidence-harness.md` and do its "Setting up" steps here. It is a
   pilot that records which checks ran and on what: observe mode, it blocks nothing and
   replaces none of the checks, reviews or reports below. Without that request, pass over
   every mention of it in this file.
6. **First commits**, by path, never `git add -A`, `git add .` or `git commit -a`: the
   three listed under "First commits" in `references/design.md`. Where `adopt.sh`'s
   printed next steps differ from that list, the list wins.

## 4. The design

Three things are written before any code, in this order. Read `references/design.md`
before writing the first two and `references/plans.md` before the third; they hold the
section lists, the plan format and the reasons.

- **`architecture.md`**: what is being built and how it is put together, the language and
  the stack with the reason for each choice, the system design, how it will be verified,
  the split into tasks, a decision log and the open risks.
  Its section **"What is agreed"** lists the parts of the design that change only with the
  operator's approval. That list is what section 8 of this file is measured against, so
  write it with care: it holds what the user is promised, the review count and the
  ceiling, and never a number or a method you chose yourself to get there.
- **`AGENTS.md`** tells Codex how to work on this build. Keep the one-line
  `CLAUDE.md` containing `@AGENTS.md` for compatibility with the original workflow.
  Include commands, observed versions and behaviour, plan rules, the definition of done,
  git rules and run governance in `AGENTS.md`. Every implementation brief names it.
- **`plans/`**: the work split into largely independent tasks, one plan per task, written
  before that task's first line of code. Each plan names the paths it owns; no path has two
  owners. Shared types, interfaces and tooling belong to a foundation task, `T00`, that
  finishes before the tasks that depend on it start.

How to do it well:

- **Find out before you decide.** Install the stack in the new folder and read what was
  actually installed; it is often not the version you remember. For anything newer than
  your training or central to the design, read its documentation or its source. Mark
  claims in both files as observed, from a source, inferred or from memory. The manifest
  and lockfile this produces are `T00`'s files: commit them in the design phase, with the
  two scripts of section 3, as `T00: Pin the stack and add the plan tooling`. They are
  the record of the versions the design was written against. No application code yet.
- **Prototype the riskiest idea first**, in an ignored scratch folder, before the design
  depends on it. A design that is approved and then turns out not to work is the main
  thing that sends you back to the operator; an hour of proof before the approval is cheap
  against that. A scratch folder is not evidence once it is gone: put the commands you ran
  and what they printed into `architecture.md`, beside the decision they support.
- **Write requirements you can check.** Each has an id and a way to verify it. Say plainly
  what cannot be verified on this machine (a real phone, another browser, a person's ear)
  so that it is a known gap at approval, not a surprise at the end.
- **Who writes it.** You do: the design is the orchestrator's own work. The local notes
  or the brief may instead give it to a designer subagent on a named model, which writes
  only inside the build folder, runs no git command that writes, and gets the brief, the
  questions and answers word for word and everything you found in section 1.

## 5. Design approval

No application code is written before the operator approves the design. This is the one
planned check-in after the opening questions, and it is what makes the rest of the run
theirs to ignore.

1. **Have the whole split on disk.** Every plan exists with at least its frontmatter and
   its Purpose, so that `node scripts/plans-check.mjs --unowned` can prove the split the
   operator is about to approve: every path owned once. Run it. The bodies of the plans
   may still be in progress. On large splits, delegate the remaining planning where
   permitted. Commit a consistent snapshot before agents continue writing.
2. Write the **one-screen summary** to `docs/DESIGN_SUMMARY.md`: what they will get, the
   requirements, what is left out, the stack in one line per choice, the tasks and their
   order, what will be verified and what cannot be on this machine, the delivery they chose,
   and the "What is agreed" list word for word, introduced as "I will come back to you only
   if one of these has to change." Its figures are measured ones, or are called guesses.
3. **Commit the design**: it, `architecture.md`, `AGENTS.md`, `CLAUDE.md`, `plans/README.md`
   and the plans as they stand, as `RUN: Add design 1 for approval`. Then send the summary
   as your message: the question must not point at a message that was never sent.
4. Ask for a choice of approve and build, change something, or stop here. The
   operator may see only the question on a phone, so the question itself names the build,
   says where the design files are, and says what approving starts.
5. **If they change something**, revise the design, commit, and ask again. They may also
   move items in or out of the agreed list: it is their list.
6. **On approval**, record it in the run log with the time and their words. The explicit
   small-mode preapproval in `references/limits.md` also qualifies. In
   `architecture.md`, set the status line at the top and the opening paragraph of "What is
   agreed" to approved, with the date and the tag. Commit as `RUN: Record the approval of
   design 1`, and put an annotated tag `<slug>-design-1` on that commit. From this tag on,
   `git diff <slug>-design-1 -- architecture.md` shows every change to the design, and the
   closeout reports it.

After the approval you work without check-ins until the build is finished, except as
section 8 says and at a checkpoint the operator chose.

## 6. Building

You are the orchestrator: you hold the design, hand out the work, check what comes back,
commit it, and decide what happens next. `references/briefs.md` has what each kind of
subagent brief must carry. In small mode one implementer builds the one build plan, and
several of the bullets below change: `references/limits.md` has the table.

- **Which model does the work.** Use the session model and effort by default. Respect
  local restrictions and only pass overrides supported and authorized here. Record
  what actually ran, or "unknown" if the runtime does not report it.
- **Delegation.** This workflow calls for parallel executors in full mode and independent
  review and testing in both modes. Use Codex subagents where authorized and available.
  Read `references/briefs.md` before the first delegation, including during design.
  Bound waves by available slots. Pass absolute paths because agents may start in the
  workspace root. Give independent reviewers and testers fresh context
  (`fork_turns="none"` where supported). A context fork would expose earlier findings.
  When workers are unavailable, execute plans serially where the agreement permits.
  Disclose limitations before approval. Never count your own work as independent review.
  If an agreed review cannot be provided, follow the reviewer fallback or section 8.
- **Reconcile the plans first.** Read every plan against `architecture.md` and against its
  neighbours. Settle each seam (two plans that assume different things about a shared
  interface) in the contracts, not in a plan. Mark a plan `ready` only when an agent could
  do it from the plan, `AGENTS.md`, `architecture.md` and the contracts alone.
- **Foundation alone.** `T00` builds the tooling, the contracts, the gate command, the
  per-task check and whatever lets a task be seen on its own (a dev harness, a fixture, a
  CLI). Contracts freeze when it finishes. Nothing runs in parallel with it. When it is
  done, run every command `AGENTS.md` lists and correct the file from what you saw.
- **Then waves.** Tasks whose dependencies are done run in parallel, one executor per plan,
  each writing only the paths its plan owns. Run `plans-check` before each wave. Manifests,
  lockfiles, configs and contracts have one owner; a change to them is requested from that
  owner, never made in parallel. Only you run git commands that write (`add`, `commit`,
  `stash`, `reset`, `restore`, `checkout`, `clean`); an executor that touches the index
  can sweep a sibling's half-finished work into a commit.
- **Check before you commit.** A report is a claim. Run the task's check yourself, look at
  what was built the way a user would meet it, then commit that plan's owned paths with a
  subject that opens with its id. Run the whole gate over the tree after each wave. A
  push is a command of its own, after the gate the profile names for that stage has
  passed (`references/design.md`, "First commits"): never chained to a commit.
- **With the evidence harness:** write its contract when the foundation task is done, and
  from then on run each registered check through the runner wherever this section has
  you run one (`references/evidence-harness.md`). A receipt records what ran and on what.
  It does not stand in for looking, and an executor's does not stand in for yours.
- **Carry what was learned into `AGENTS.md`.** Executors do not edit it (it is RUN's, and
  several of them would collide). They write what they found under Surprises in their
  plan; when a task is committed, carry what the next one needs into `AGENTS.md` under `RUN: `.
- **Integration, then independent eyes.** When the parts are together: a code review by an
  agent that wrote none of the code, and a pass by an agent that uses the build as a
  stranger would, on the production build. On past builds each of these found real defects
  the authors' own checks had missed. Send findings to the plan that owns the code.
- **Polish, in full mode, before the review round.** One task, alone, after the stranger's
  pass, from a list kept since the first picture (`references/plans.md`, "Polish").
- **How many rounds.** The number is in the agreement, and every pass counts, whatever it
  is called (`references/limits.md`, "The review count"). A build gets one round on the
  product and one on its fixes, with a reserve for a blocker, in either mode; a full
  design may ask for more. After the last round the product does not change. (That file
  names two exceptions.) Only a finding that blocks the release has to be fixed: keep the
  batch of repairs to the blockers and to fixes that touch nothing shared, take back a
  lesser repair that broke something, and run the stranger's saved sessions again before
  the confirmation; two failed repairs to one behaviour
  mean reconsidering the approach, not a third patch (the same file). A finding in a
  check, a test or a tool is fixed when a plausible mistake in the product would slip past
  it, when it rejects the product as it is, or when it reports what it did not measure;
  show the fix as a test that fails once and then passes, not with another round.
  Otherwise write it down as a limit. Do not spend rounds hardening the checks. Keep them
  inside their budget of cases, gate time and work (the same file, "The check budget").
- **Keep review files outside the build folder, not in its scratch:** the requests, the
  reviewer's output, your triage. The run log and the plans hold triage too, so see
  `references/briefs.md` for what each kind of round is given and what to call it.
- **Use the agreed reviewer for every round**, including confirmations and the reserve.
  For Claude Code, use `scripts/claude-review.mjs` as in `references/claude-review.md`.
  A self-review cannot stand in for it. For each
  round, read which model actually ran from the tool's own output, not from what you
  asked for, and enter the round in the run log's "Reviews" table. A round on the wrong
  model, or a reviewer that cannot be had: `references/briefs.md`, "Reviewer".
- **Verify like a user.** The production build, not the dev server; a real browser, device
  or shell, not a mock. A check that cannot fail is not evidence: show a new test failing
  once, and before the first review round break each output path of the product once
  (`references/briefs.md`). Report only what you ran; write down what you could not verify.
- **Keep the record current.** Plans carry their own progress, surprises and decisions,
  written when they happen. A fresh agent must be able to pick up any plan from the plan.
- **Leave the machine as you found it.** Stop the servers, watchers and test runners your
  agents start, and check for ones left behind. A browser driven by a check gets a
  throwaway profile folder inside the build's ignored scratch space, never the operator's
  own profile. Installing what the build or its checks need (a runtime, a test browser, a
  package) is yours to do; list it in the closeout. Anything that changes how the machine
  behaves for the operator (settings, services, `PATH`, another project's files) is not.
- **Ceilings.** A small run always has one, on active time; a full run has one if the
  operator named it. Read the clock, and the meter if it can be read, at each unit
  boundary and write it in the run log. At the ceiling stop safely, which is not stopping
  finished: `references/limits.md`, "The ceiling". With none, the run ends as section 10 says.
- **A subagent's model runs out.** That is an incident (section 9), not a reason to stop:
  reconcile the work left in the tree and retry within the remaining budget
  on a permitted model. If none is available, apply the delegation fallback above.

## 7. What is yours to settle

Most of what comes up is yours. Decide it, write the decision and the reason where it
belongs (the plan's decision log, or `architecture.md`'s for anything wider than one
task), and carry on:

- how something is implemented inside a plan, and which of several reasonable approaches;
- a bug, a failing test, a flaky check, a tool that will not install, an environment
  problem: diagnose it and work through it;
- a library that is not on the agreed list: swap it, pin it, or write the piece yourself;
- an additive change to a contract, a new plan, a task split, merged or reordered;
- numbers: budgets, sizes, thresholds and tunings the design gives as starting values;
- a review finding, however large the fix, while the fix stays inside the design;
- how much polish is enough, and when a round of review has stopped finding things;
- something the design left open. The design cannot foresee everything; filling a gap
  in the spirit of what was approved is your job.

Two cases that look harder than they are:

- **A requirement binds by what the operator meant, not by its letter.** A case the
  wording did not foresee (two notes whose names collide, an input nobody listed) is a gap
  to fill. A case where the user loses something the requirement promised is a weakening,
  and that is section 8.
- **An idea the design did not ask for is not yours to add.** Growing the build is also
  changing what was agreed. Small things any user would expect of what was asked for (a
  help text, an error message that says what to do) are implementation. A new feature goes
  in the closeout under what you would do next.

Calls of this kind that a reasonable operator might still have wanted a say in go in the
run log's "Decisions made for the operator" list, one line each, so the closeout can put
them in front of the operator without their having to dig.

## 8. What is the operator's, and how to come back

**Come back when one of the items under "What is agreed" in `architecture.md` would have
to change.** Typically that means:

- a requirement cannot be met as written, or has to be weakened or dropped;
- something the summary promised the user would see or do has to be cut or replaced;
- a non-goal has to become a goal for the build to make sense;
- a stack choice on the agreed list has to be replaced (the language, the runtime or
  platform, the main framework or engine, the datastore, a hosted service);
- the system design changes shape rather than detail: a different module map, data model
  or central idea, or a breaking change to a frozen contract that rewrites two plans.

**And for these, whatever the design says,** because they reach outside the build:

- spending money, creating accounts, or anything needing a credential you were not given;
- a remote, a push or a publication beyond what the delivery answer allowed, and
  anything public;
- using the operator's own files or data from another project, beyond what they offered;
- a licence for the build, or a dependency whose licence would bind it;
- changing anything outside the build folder, beyond the installs section 6 allows;
- anything their instruction files mark as off limits, or that a safety guardrail stopped.

When you cannot tell which side of the line something is on, ask yourself whether the
operator, reading the closeout, would say "you changed what I agreed to" or "that is how
you built it". The first is theirs. An honest doubt is worth one question; a string of
them means the agreed list was written too loosely, which is worth saying.

**Exhaust the design before you leave it.** A requirement that fails its first measurement
is a problem to work on, not yet a design change. Come back when you have evidence that it
cannot be met inside the design: what you tried, what you measured.

**How to come back.** The operator is not watching, and may take hours to answer.

1. Write a design change request in the run log, `DC-nn`: which agreed item it touches,
   the evidence, at least two ways forward with what each costs and which you recommend,
   what is blocked meanwhile and what is not. A figure from a measure written for the
   occasion is evidence only once the measure has rejected a case built to fool it.
2. Set the affected plans to `blocked`. **Keep everything else moving**: continue work
   that does not depend on the answer while the request is pending.
3. Ask as in section 2, recommended option first. Write the question to stand alone:
   the build's name, what was agreed, what was found, what each option means. If two
   requests are open, ask them in one call.
4. Record the answer word for word. Amend `architecture.md` (the design, its decision log
   and the agreed list if it changed), update the plans, commit as
   `RUN: Apply DC-nn ...`, and tag the new design `<slug>-design-<n+1>`. Then carry on.

A subagent never decides one of these. It records what it found in its plan, sets
`blocked`, and reports to you; every brief says so.

## 9. When something goes wrong with the run

Something that goes wrong with the run itself rather than with the build (a hook that
misfired, a model limit, work lost or redone, a process left running, a gate member that
failed through no fault of the change) is an incident. Add a row to the run log's
"Incidents" table **when it happens**: what, when, what it cost, how it stands. A note in a
scratch folder or an intention to mention it later does not count: the run is long, your
context will be compacted, and the closeout is written from what is on disk. A subagent
puts incidents in its report and you add the row. A defect in the build is not an
incident; it goes to the plan that owns the code. What a later run should learn from one
is handed on at the closeout (`references/release.md`, "Lessons for the next run").

## 10. Finished, release and closeout

The build is complete when every requirement in `architecture.md` is met and verified or
is one the approved design names as unverifiable here, every plan is `done` or `abandoned` with
its outcome written, the gate (with `plans-check --unowned`) and every release check the
design lists outside it are green over the committed tree, and the review the agreement
calls for has run with no finding that blocks the release left open. "It runs" is not
complete, and neither is "the first version works". A run can also end complete with
limits the operator approved, or stopped (blocked, or at its ceiling); a stopped run is
closed out and committed and gets no release tag. A used-up review count or a reached
ceiling never makes a build complete: `references/limits.md`, "How a run ends".

The last plan is the release task. It owns and writes:

- the **release file or package**, where the build ships one that is not itself a file
  the build's plans edit, put in its place before the last gate run, so nothing goes stale;
- the **README**, a showcase of the product from `assets/readme-template.md`, and **`docs/BUILD.md`**: how it was built,
  "What was checked, and what was not", the known limits (`references/plans.md`, "The README and the build page");
- **third-party notices** for anything shipped that is not yours. **No licence file**
  unless the operator chose one: that decision is theirs.

Then you, as orchestrator, once the operator's try of the candidate is in where a
checkpoint was agreed (`references/release.md`):

1. **Design drift.** Run `git diff <slug>-design-1 -- architecture.md` and summarise it in
   the run log: approved changes by their `DC` id, and the starting values that moved.
2. Fill in the run log's closeout, write the build cost into the README and `docs/BUILD.md` (`references/plans.md`,
   "The build cost"), and set "Who commits" in the profile to commits on request from here on: the standing
   request ends with the release. Commit them, each owner's files under its id. With the evidence harness, first do the steps its reference
   lists under "At the release"; its table adds to the closeout and replaces none of it. The closeout
   names each finding the reviewer marked unmet that ships as a limit, and its lessons for the next
   run go to the lessons file (`references/release.md`).
3. Run the gate and the release checks over the committed tree, and tag that commit
   `<slug>-v1.0.0`, annotated, its message carrying their results and the time read then.
   A stopped run skips this step and the next.
4. **Delivery.** With a private remote: `git push --follow-tags`. With local only: no
   remote and no push; say that no copy exists off the machine.

End with a report to the operator, short enough to read on a phone:

- how the run ended: complete, complete with approved limits, or stopped and why; and
  right after it, by name, each finding the reviewer marked unmet that ships as a limit;
- what was built, where it is, and how to run it;
- what was verified and how, and what was not;
- who reviewed it: the tool, the model as it reported itself, the number of rounds and
  of confirmed findings, and any round that was not by the named reviewer;
- every design change (`DC` ids) and how it was decided, or "none";
- the decisions made for the operator (section 7's list);
- every incident of the run and how it stands;
- what is unfinished or uncertain, and what you would do next;
- start and finish times, the active time against the ceiling, the rounds used of the
  count, the build cost's headline figures with what they cover, what was installed;
- anything waiting on them: a push, a licence, going public, a line for their workspace
  notes. Propose those; do not do them. What they ask for after the tag (a change, another
  version, going public) is done and recorded as `references/release.md` says.

## 11. Resuming a run

A run can stop: a model limit, a closed session, a reboot. To pick one up, read this file,
then in the build folder `docs/RUN_LOG.md`, `AGENTS.md`, `architecture.md`,
`plans/README.md` and the frontmatter and Progress of each plan, then `git status` and
`git log` (and, once an evidence contract exists, `node scripts/gcg-evidence.mjs status`).
If files are missing, recover the last documented step from history. Classify uncommitted
work before starting (baseline rule 13). Check that no other session
is still working in the tree before starting anything. Recheck local notes and reviewer
availability before the next review. Leave a released build alone unless the operator
requests new work. A run interrupted in flight can continue, but a run recorded as stopped goes on only as
`references/limits.md` says. Obtain the new terms before writing a resumption entry.
When authorized, log the time under "Resumptions" and continue from the first unfinished
step. Carry over mode, rounds used, failed repairs and active time. In particular,
resuming resets none of them. If approval is missing, finish the design and follow section 5.
