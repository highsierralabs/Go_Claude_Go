# Writing the design

Read this before writing `architecture.md` and `AGENTS.md` (SKILL.md section 4). The plan
format is in `plans.md`.

Contents: [architecture.md](#architecturemd) | [What is agreed](#what-is-agreed) |
[AGENTS.md](#agentsmd) | [Evidence tags](#evidence-tags) | [Profile rows](#profile-rows) |
[First commits](#first-commits) | [Adopting the baseline](#adopting-the-baseline)

The two files answer different questions and neither repeats the other. `architecture.md`
is what is being built and why it is shaped that way. `AGENTS.md` is how to work on it.
A reader who wants to change the design opens the first; an agent about to write code
opens the second.

## architecture.md

Keep it in proportion: about a page in small mode (`limits.md` says what that page
holds), a few pages for a small tool in full mode, more for a build with many modules.
Sections are numbered so that plans and briefs can cite them as `§n`. Leave a section
out only when the build has nothing to say under it.

Top of file, before section 1: one paragraph saying what the thing is, a **status line**
(`Status: design 1, put to the operator for approval, not yet approved` until the
approval, then `Status: approved by the operator, <date>, tag <slug>-design-1`), and the
evidence tags in use.

1. **Overview.**
   - *What the user gets*: a list a non-programmer could read. This is the promise.
   - *Requirements*: a table of `R1`, `R2`, ... Each is checkable: say how it will be
     verified in section "Verification". A requirement nobody can test is a wish; either
     make it testable or move it to the overview as intent. Every requirement is agreed
     (see below), so each is a **commitment**: something the brief or the operator's
     answers asked for, or that a user of the finished thing would plainly miss, written
     in the user's terms. Keep them to what the operator would care about, usually five
     to ten.
   - *Targets* are not requirements. A number or a method you chose yourself to reach a
     commitment (a tolerance, a frame time, a size, an algorithm, how precisely something
     is held) goes under "Quality and budgets" as a starting value, and no
     requirement quotes it. You may move a target, inside the behaviour that was approved,
     with a decision-log entry. A target you invented must not turn into a promise that
     sends the run back to the operator merely because it was written in the design. It
     becomes a commitment only when the operator chooses it. You may propose one for
     that, in the opening questions or at the approval, once you have all four of: what
     the user gains by it, how it is measured, in what environment, and a case the
     measure rejects, tried and not argued. The other direction is closed too: a
     commitment is never relabelled a target to avoid a question. If the user would lose
     something that was promised, it is a design change, whatever it is called.
   - A commitment about use needs more than a word. "Usable" is not something a check can
     decide: give with it the ordinary things a user does and one or two examples of what
     would be unacceptable (a view that jumps, a control that stops answering, a blank
     screen that does not come back).
   - Read each requirement against the rest of the design before the approval. Does the
     stack (section 2) or the verification (section 6) need anything its wording rules
     out, such as "with X and Y alone" beside a third tool that the scripts run on? Does
     the system design make it true as worded? A requirement carried over from another
     build's design is written again for this one, not copied. On two builds running, the
     one design change the build itself raised came from a requirement's wording and was
     found by the first review round: one the design's own stack section contradicted,
     and one copied from the build before, where it had been true.
   - *Non-goals and gaps*: what was considered and left out, and what is already known to
     be limited or unverifiable here (no real phone, finite precision, an estimate that is
     rough near a boundary). This protects the build from growing and tells the operator
     what they are not getting. A gap found later that undermines a commitment goes back
     to the operator (SKILL.md section 8); any other is disclosed in the closeout.
2. **Tech stack.** The language, then a table: piece, choice, version, why. Pin exact
   versions, taken from what was installed, not from memory. Name the alternatives you
   rejected for the big choices in the decision log.
   Where a choice rests on something you tried, give the command and what it printed.
3. **System design.** The modules and what each is responsible for, the dependency rules
   between them (which may import which), the flow of data or control through one cycle
   of the thing, and the one or two ideas the whole build hangs on (a data model, a world
   model, a protocol). If a lint rule or a test will enforce a rule, say which.
4. **Contracts.** The shared types, interfaces, file formats and constants that tasks
   build against. Name the files; describe their shape. They are frozen once the
   foundation task is done, and from then on change only by a contract change request
   (`plans.md`). Do not paste contract source into prose where it will drift.
5. **Quality and budgets.** Performance, size, accessibility, robustness: the numbers,
   marked as starting values unless the operator fixed them. These are the targets: yours
   to move, each move with a decision-log entry.
6. **Verification.** For each requirement, the check that proves it: a command, a test, a
   screenshot looked at, a measurement. Then **what cannot be verified here** and why. Then
   the gate: the one command that says the committed tree is good. Then the **release
   checks**: every check a release depends on that is not in the gate (too slow for every
   push, another browser, a device), each by its command. The gate's name does not say
   what it covers: a release needs the gate and each of these, and the closeout reports
   each by name. A gate that shortens the output of its members keeps every line that
   qualifies a pass (a retry, a fallback, a skipped case): a pass that hides how it passed
   reads as more than it is.

   While modules are still missing the whole gate cannot pass, and a push still wants a
   green gate (baseline rule 11). So the gate has a named mode that leaves out the
   members whose module is not built yet and prints each one it left out, and the profile
   says which mode a push rests on at which stage ("Profile rows"). The foundation task
   builds both. On three builds running, a milestone push went out on a red or a
   qualified gate because the profile named only the strict one.

   Choose the least elaborate evidence that can carry each requirement, and choose it
   here, where the operator approves it. Automate what is cheap and repeats: a size, a
   fact about the file, errors, requests, whether a control does what it says. For what a
   person judges by looking (a composition, whether a scene looks right), a recorded
   inspection is usually sounder than a detector written for the purpose. Say who looks
   (you, or the operator), at what, at which sizes and in which browsers, and what would
   count as wrong. An inspection of yours goes in the closeout with the screenshots it
   used; it is not a person's report and has no receipt. Do not build a classifier so
   that every requirement has an automated check. When a check grows more intricate than
   the behaviour it checks, change its method before extending it again, and record the
   limit. The table is written inside the check budget (`limits.md`, "The check budget"):
   a set number of cases for each commitment and a gate that runs in a set time; what
   that leaves unshown rests on an inspection, named in its row. A small file is not by that alone low stakes: what a requirement protects
   decides how strong its evidence must be. On the first build with a harness, 207 lines
   of product came with about 7,000 lines of checks, and five of six review rounds found
   nothing in the product.

   The least elaborate evidence still has to be about the thing the requirement names. A
   check that reads the program's state (a value through a test hook, a field of a store)
   carries what the state is, not what is drawn or played from it. A requirement about
   what the user sees needs at least one check that reads the picture itself, however
   crudely: that something is drawn, and that it differs when the selection, the time or
   the view changes. Crude is not a classifier: it counts and compares, and judges nothing
   about the look, which stays with the inspection. Say in each row what the check
   actually reads (the program's state, the bytes of a file, a drawing buffer, the page
   as presented, a stored value read back, a person's report), in what environment, and
   the main thing it leaves unshown. Evidence from an earlier stage does not carry a
   later one: a buffer read back says what was drawn into it, not that the browser showed
   it so after styling and compositing, and not that it looks right; that last step stays
   a bounded look at the real page. On the second build with a harness the cases about
   the hologram read the view through the test hook, and none read the canvas it is
   drawn on (the sunset canvas beneath it was read): a renderer that drew no hologram
   passed all 28 browser cases, and that picture rested on one look at stills at the
   release.

   Where a requirement can plausibly be read two ways that accept different behaviour,
   write down the reading the check will test before choosing the check: a passing test
   does not settle which reading was meant. A reading inside the approved design is a
   decision-log entry; one that changes "What is agreed" is a design change request
   (SKILL.md section 8). This is for a difference the operator would care about, not for
   every detail. On the second build "limits that keep it on the screen" was built as
   the solid's centre staying in the window, and a reviewer read it as the whole solid.

   A measure earns trust the way a check does. Before a requirement's pass, or anything
   said to the operator, rests on a measure that was written for the purpose, try it on
   a case that is acceptable, which it must accept, and on one built to fool it, which it
   must reject. What the measure reads bounds what it shows: a figure taken from a model
   of the product (the same rule in another language, at another precision, off the
   screen) is about the model, and says so wherever it is quoted. A second run of the
   same measure is not a check of the measure.

   For anything a hand or a pointer drives, the first cases are the ones a user makes:
   a short gesture, a slow one, a reversal, a start from an edge or from empty space, a
   gesture cut off and taken up again, a limit reached and left. Random sweeps come after
   those and not in place of them: large random moves pass where a slow hand fails.

   When the build uses the evidence harness, each requirement's
   row also says what kind of evidence it will have, what the evidence must be about and
   in what environment, and which requirements will have no receipt
   (`evidence-harness.md`, "In the design"). The operator approves that table with the
   rest; the commands are bound to it when the foundation task has built them.
7. **What is agreed.** See below.
8. **Task decomposition.** A table: task id, plan, owned paths, needs. Then the order,
   as a line such as `T00 -> T01, T02 -> T03 .. T07 (in parallel) -> T08 -> T09`. Say which
   tasks can run at the same time and why that is safe (disjoint folders, frozen
   contracts). The last tasks are integration, the polish task, which owns no paths
   (`plans.md`, "Polish"), and release. In small mode the table has two
   rows, the build plan and the release plan (`plans.md`, "Small builds").
9. **Decision log.** A table: id (`D-01`), decision, why. Include the alternatives that
   lost. Later entries are dated.
10. **Open risks.** A table: risk, mitigation. The riskiest item here should already have
    a prototype behind it, or be the first milestone of the plan that carries it.

## What is agreed

This section is the contract with the operator. It lists the parts of the design that
change only with their approval; everything else in the file is a starting value that the
build may change with a decision-log entry. The operator approves this list explicitly,
and may add to it or take from it.

Write it as a table, each row citing the section it fixes. Until the approval its opening
paragraph reads "Proposed to the operator; not yet approved." in place of the first
sentence below.

```markdown
## 7. What is agreed

Approved by the operator on <date> (tag `<slug>-design-1`). The rows below change only
with the operator's approval. Everything else in this file is a starting value: the build
may change it and records why in the decision log (§9).

| Id | Agreed | Where |
|---|---|---|
| A1 | The user gets what the headings of §1 "What the user gets" name; the detail under each is a starting value | §1 |
| A2 | Requirements R1 to R7 as worded in §1. The numbers and methods in §5 and §6 are targets, not part of this row | §1 |
| A3 | The non-goals stay non-goals: no multiplayer, no accounts, no server | §1 |
| A4 | TypeScript, in the browser, as a static site with no server | §2 |
| A5 | three.js on WebGL2 as the renderer | §2 |
| A6 | The module map and its dependency rules | §3 |
| A7 | One wrapped world tile; nothing streams | §3 |
| A8 | Delivery: local commits only, nothing pushed | answers |
| A9 | Full mode. Review: one round and one confirmation, and one more repair and confirmation held for a blocker; every pass counted. Ceiling: none named | answers |
```

In small mode the last row reads, with the figure the local notes or the operator gave:
"Small mode. Review: one round and one confirmation, and one more repair and confirmation
held for a blocker; every pass counted. Ceiling: <figure> of active time". A full-mode
design that proposes more rounds, or other figures for the check budget, says so in this
row with its reason (`limits.md`, "The review count" and "The check budget"). The
rows on the module map and the system design usually go: with one build plan there is
little structure for the operator to fix.

Guidance for choosing the rows:

- **Always include the mode, the review count and the ceiling** (`limits.md`). They are
  how much of the operator's time and money the run may spend, so they are theirs to set
  and theirs to raise.
- For direct Claude Code reviews, add a row naming Anthropic, the exact Opus model
  verified at kickoff, and the selected project material in the review packets.
  This applies in both modes. A switch of reviewer needs operator approval.
- **No row holds a number the operator did not ask for.** A requirement is on the list
  by its wording in §1; the tolerance, the budget and the method that serve it are
  targets (section 1 above) and stay off it. A row that quotes one turns a tuning into a
  question for the operator, and a missed tuning into a blocked release.
- **Include** what the operator asked for or chose in their answers, what a user of the
  finished thing would notice, and the few structural choices everything else rests on.
  A checkpoint they chose is a row ("A checkpoint before the release: the operator tries
  the candidate on their phone"), and section 6 has its row too: what they are asked to
  try, on what, and what would count as wrong (`release.md`, "The operator's
  checkpoint"). With none chosen, what only a person can judge is a gap in section 1.
- **Leave out** what only a builder would notice: minor libraries, internal file layout,
  algorithms inside a module, numbers, the task split. Listing these turns every routine
  course change into a question, which is the opposite of what the operator wants.
- Be specific. "The architecture" as a row is useless: nobody can tell whether a given
  change touches it. "State lives in one store that only reducers write" can be checked.
- Watch the width of each row. A row that fixes a whole section fixes every sentence in
  it, and the operator may approve from a phone without opening the file. Fix the promise
  (the headline of what the user gets, each requirement) and leave the description of it
  free to move.
- Name the non-goals in the row. They are what stops the build growing.
- Six to ten rows is typical. Fewer than four usually means the list is too vague;
  more than a dozen usually means it is fixing detail.

## AGENTS.md

Codex reads `AGENTS.md` directly. Have agents started outside the build read it explicitly.
Keep the companion `CLAUDE.md` as a one-line pointer for compatibility. Include only
guidance an agent needs for this project.

1. **Opening.** One paragraph on what the build is, a pointer to `architecture.md` ("design
   lives there and is not repeated here"), which sections of it to read before a first
   change, and the evidence tags.
2. **Start here.**
   - *Commands*: install, run, build, each check, the gate, the per-task check, one example
     of running a single test. **Run each one before writing it down.** In the design
     phase most of them do not exist yet: list those separately as "T00 creates these",
     tagged `[I]`. When T00 is done the orchestrator runs each and corrects the list.
   - *Who edits this file*: the orchestrator. An agent that learns something the next
     agent needs writes it under Surprises in its plan; the orchestrator carries it here.
   - *Source of truth, highest first*: the operator's instruction in the session;
     `architecture.md` for design and the contract files for interfaces (if the two
     disagree, stop and report it); installed source for what a library really does; this
     file; the plan.
   - *Never*: the short list of things that break the build's rules, such as editing a
     path your task does not own, writing code for a task with no plan, changing
     dependencies outside the foundation task, pushing, or rewriting history.
   - *This machine*: shell quirks, path quirks, anything observed that bites.
3. **How this run is governed.** A short section that survives after the skill's own text
   has left the context: this build is run autonomously by an orchestrator; the rows under
   "What is agreed" in `architecture.md` change only with the operator's approval; an agent
   that finds one of them has to change records the evidence in its plan, sets the plan
   `blocked` and reports to the orchestrator, and does not decide it; everything else is
   decided and logged. The run's record is `docs/RUN_LOG.md`, written only by the
   orchestrator.
4. **One section per piece of the stack**: the facts that matter at the pinned versions,
   each tagged. Favour what was observed here over what is generally said. A **"Stale
   advice"** table (advice, reality at the pinned versions) is worth having for anything
   whose API changed recently, because old snippets are what a model reaches for first.
5. **Plan files.** Adapted from `plans.md`.
6. **Definition of done.** What must be true before a task is reported done, each item
   from a run the agent made itself: the plan's acceptance list passes with the evidence in
   the plan; the per-task check exits 0; for anything a person sees or hears, the agent
   looked or listened and wrote down what it found; the report lists what ran, the result,
   and what was not verified. Close with: never claim a check you did not run, and a check
   proves only what it tested.
7. **Git.** The branch, the commit subject form, who commits, that nothing is pushed unless
   the delivery answer allows it, that there is no AI attribution, the hooks and how to
   switch them on in a fresh clone, what is not tracked. Point to `docs/GOVERNANCE.md` for
   the rest.
8. **Sources.** Links, with the date each was read. Say which were read for this build and
   which are carried over.

The orchestrator adds to the stack sections as the build learns things. A gotcha found in
one task and written here saves the next task from finding it again; that is most of this
file's value by the end of a build.

For a small build (three or four tasks, one piece of stack) this file is a page or two:
keep sections 2, 3, 6 and 7, fold the stack notes into one section, and use the short form
of the plan rules (`plans.md`, "Small builds"). In small mode there is no per-task check:
wherever this list says one (the commands, the definition of done), write the gate.

## Evidence tags

Both files mark claims by how they are known, so a reader can tell a measurement from a
belief:

| Tag | Meaning |
|---|---|
| `[O]` | Observed in this build, on this machine. Add the task where it helps: `[O: T04]` |
| `[N]` | Observed in a neighbouring build on this machine at the same versions; carried over and not yet re-run here. Name the build once at the top |
| `[W]` | From a web source listed under Sources |
| `[I]` | Inferred, not tested |
| `[M]` | From memory |

When a carried-over or inferred item is confirmed, change its tag to `[O]`. When one turns
out wrong, fix the line; do not leave the wrong claim with a correction beside it.

## Profile rows

The values for `docs/GOVERNANCE.md` after `adopt.sh` has written it. Fill in the build's
own names. `adopt.sh` fills in three rows itself; the "A push publishes" row below replaces
the plain "Yes" it writes.

| Setting | Value |
|---|---|
| Branch cycle | Direct commits on `main` |
| Who commits, and when | During the first build, up to tag `<slug>-v1.0.0`: the orchestrating agent commits each finished unit on its own, at the operator's standing request (the go-codex-go run). During a parallel wave only the orchestrator commits. After the release: only when the operator asks |
| Commit unit | One finished plan milestone or task |
| Id scheme | The subject opens with what the commit belongs to: `T05: ` or `T05 M2: ` for a plan's work, `RUN: ` for the run's own files (the design, the run log, the governance files; listed in `plans/README.md`). Enforced by `commit-msg`. A commit holds only its owner's paths: `prepare-commit-msg` refuses one that holds another's. A plan's own file goes under the plan's id, or with `architecture.md` under `RUN: ` when the design itself changes (the design commit, a design change applied) |
| Attribution | Off |
| Tag scheme | `<slug>-design-<n>` for the approved design and each approved revision of it; `<slug>-vX.Y.Z` for releases. Annotated, never moved |
| Line endings | LF-normalized (`* text=auto eol=lf`) |
| Gate command | The build's gate, for example `npm run check`, with `node scripts/plans-check.mjs --unowned`. By stage, each named with its command: before the foundation task has built the gate, `node scripts/plans-check.mjs --unowned` alone; from then until every module exists, the gate in its mode that leaves out what is not built yet; from integration on, the whole gate |
| Who pushes, and when | Local only: nobody, until the operator asks. Private remote: the orchestrator, at milestones and at the release, as the operator approved in the opening answers. A push is a command of its own, made after the gate for that stage has passed over the committed tree and its result has been read; it is never chained to a commit |
| A push publishes | Treated as yes, so the tree stays fit to publish. Nothing is public |
| Gate-then-amend | Off |
| Parallel work | Shared tree. Each plan's `owns` list is its set of paths; the orchestrator holds RUN's |

Under "Additions" in the profile: every change goes through the plan that owns its path;
the design in `architecture.md` changes only as its "What is agreed" section says.

## First commits

By path, never `git add -A`, `git add .` or `git commit -a` (SKILL.md section 3). Where
`adopt.sh`'s printed next steps differ from this list, this list wins.

- `.gitignore` and `.gitattributes` together, as a commit of their own (baseline
  rule 10): `RUN: Add .gitattributes and .gitignore`.
- `.githooks/` and `docs/GOVERNANCE.md`, after
  `git update-index --chmod=+x .githooks/commit-msg .githooks/prepare-commit-msg .githooks/pre-push .githooks/check-commit-msg.sh .githooks/public-safety.sh`:
  `RUN: Adopt the git governance baseline`.
- `docs/RUN_LOG.md`: `RUN: Start the run log`.

The ownership hook is already in `.githooks/` when the second of these is made (SKILL.md
section 3, step 5: copy `assets/prepare-commit-msg` from this skill's folder to
`.githooks/prepare-commit-msg`), so it goes in with the kit's hooks. It is not part of
the governance kit and changes none of the kit's files. From then on a commit made with
its message on the command line (`-m`, as every commit of a run is) that holds another
owner's paths is refused, with a line that says under which id each path goes. It passes
what it cannot judge (a path nobody owns, a subject with no id, a message still to be
written in an editor, a tree with no plans yet), so `plans-check --unowned` in the gate
is still what finds a file with no owner. A refusal is not an incident: give each
owner's paths a commit of their own. That holds at the closeout too, where the run log
and the profile are RUN's and the README and the build page are the release plan's.

If the build has a private remote, GitHub creates it empty and private
(`gh repo create <owner>/<Name> --private --source . --remote origin`), and the first push
is the design commit, after the operator has approved the design. Before each push, run
the gate for the stage ("Profile rows") over the committed tree and read its result;
then push, in a command of its own (baseline rule 11). A push chained to a commit goes
out whatever the gate said, and one that seems to hang may only be slow: the `pre-push`
scan reads every tracked file, and a repository with large binaries takes minutes.

## Adopting the baseline

What SKILL.md section 3, step 2, leaves to this page.

- `--publishes` is passed for every build, private or local: the `pre-push` hook then
  scans what is pushed for user-home paths, machine names and credentials, so going
  public later is a decision, not a cleanup.
- `--id-regex` makes every commit subject say what it belongs to: `T05: ` or `T05 M2: `
  for a plan's work, `RUN: ` for the run's own files. The hook is on from the first
  commit.
- If no repository on the machine has an identity to copy, stop and ask for the name and
  noreply address; do not commit under a machine default.
- **Attribution follows the profile, which says off.** If the harness reminds you to add
  `Co-Authored-By` or session trailers, the operator's rule and the profile win, and the
  hook refuses them anyway.
