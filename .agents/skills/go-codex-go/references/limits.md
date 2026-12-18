# Size, budgets and stopping

Read this before the opening questions (SKILL.md section 2), and again whenever a review
comes back, a repair fails or the clock is read. It holds what keeps a run in proportion
to what it builds: the two modes, the review count, what blocks a release, when to stop
patching, the check budget, the ceiling, and the three ways a run ends.

It was written after two runs of one brief for a single-file page: this skill in full,
and a plain session with no skill. A blind review by the same reviewer scored the two
products the same. The skill's run took about fifteen hours of work against one, with
nine plans, thirteen subagents and eight review passes, and most of the difference went
on a tolerance the design had set for itself and on repairs that broke something else.
That is one pair of runs, not a measurement of the skill; it is why the rules below are
numbers and not advice.

## The two modes

Every run is in one mode. The operator chooses it: the brief names it, or the size
question offers it (SKILL.md section 2). Record it in the run log's kickoff with the
reason.

- **Small** is for a deliverable that is local, reversible and of low consequence if it
  is wrong, and that one implementer can build: a tool, a page, a visualizer, a script.
  Nothing anyone depends on is deployed, no data that matters is migrated, and the build
  needs no new access to accounts or systems.
- **Full** is everything else, and SKILL.md as written.

What decides it is what the build can damage and how many hands it needs, not its length.
A short program that handles credentials or deletes things is not small; a large
visualizer nobody depends on may be. One hard part (a numerical kernel, a renderer) can
get deep attention inside a small run without the rest of the run growing to match.

A run does not change mode by itself. A small run that turns out to need more ends as
"How a run ends" says; widening it is the operator's decision, with a new count and a new
ceiling.

## Small mode, section by section

Where this table differs from SKILL.md, the table wins. What does not change: the local
notes' rules on models and on the reviewer, the git baseline, one owner per path, a plan
before code, and reporting only what was run.

| SKILL.md | In small mode |
|---|---|
| 2, questions | One call, and only for what would otherwise stop the build. A brief that states the scope and says it is approved needs no question that repeats it: record its words in the kickoff as that authority. A checkpoint (`release.md`) is offered only where the brief names something only a person can judge; otherwise that is a named gap |
| 4, design | `architecture.md` of about a page (aim for it; no word count is enforced): what the user gets, the commitments, the targets, how each commitment is checked, the non-goals and the gaps, the review count and the ceiling, what is agreed. A section with nothing to say is left out. Prototype only an idea a commitment depends on, inside the ceiling; when a cheap prototype cannot establish a target, choose a simpler design or state the limit |
| 4, plans | Two: `T00-build` and `T01-release` (`plans.md`, "Small builds") |
| 5, approval | One screen and one answer. If the brief approved the scope and the design in advance, commit the design, tag it, record the brief's words as the approval and go on without asking |
| 6, who builds | One implementer for the build plan: you, where the local notes let the session's model build; otherwise one executor on a model they allow. No waves, no planner and no designer subagent. A second agent only for a named uncertainty or for work that is truly separate, and the run log says which |
| 6, checking | No per-task check is built: with one plan the gate is the executor's check, and its brief names the gate. The executor runs it as it works. Your own run is the gate, once at each milestone you commit: do not also repeat each check the executor ran because there are two roles. Look at what was built yourself, each time |
| 6, faults | Three to five planted faults, on the output paths a user would notice first (`briefs.md`, "Breaking it on purpose"); the plan says which paths were left out |
| 6, stranger | At most one stranger's-eyes pass, before the review round's repairs, so one batch of repairs serves both. It is testing, not a round, and its time is inside the ceiling |
| 6, review | One round on the product and one confirmation of its repairs, with one more repair and its confirmation held in reserve for a blocker ("The review count"). Full mode has the same count |
| 6, checks | The check budget's small figures ("The check budget") |
| 6, ceiling | Always set ("The ceiling") |
| 7, new plans | Work that turns out to need splitting becomes a milestone of `T00-build`, not a new plan. A third plan is a change of mode, and that is the operator's |
| 10, closeout | How the run ended, what was delivered, what was checked and how, the limits, what is open and what would settle it, the time and the usage |

With the evidence harness, in small mode: register the gate, a release-file check if
the build ships a file or package apart from what `T00-build` edits, and at most one
obligation for each commitment; write the contract once, when the build plan's checks
exist.

## The review count

The number of review rounds is in the agreement the operator approves (`design.md`, "What
is agreed"): one round on the product and one confirmation, with one more repair and its
confirmation held in reserve, in both modes. A full-mode design may propose a larger
number only for a reason it states (something deployed, data migrated, access to
accounts or systems), and the operator approves that number with the design.

- **Every request counts**, and it is counted when it is sent: a round that looks for
  defects, a round on fixes, and any pass called narrow, follow-up or confirmation. Its
  row in the run log's Reviews table is opened when it goes out and filled in when it
  comes back, so a request that never answered is still on the record. A run cannot
  rename its way to more. The one-word probe of SKILL.md section 1 asks for no findings
  and is not a round.
- **Two things do not use up the count.** A request that came back as an error with no
  findings (the reviewer signed out, its own limit reached) ran no review: the same
  request goes again under the same number, and its row notes each attempt. Waiting
  longer for an answer is not a new request. And a request answered by the wrong model
  is an incident (SKILL.md section 9):
  its findings are thrown away, and it is sent again once without using up
  the count. If the second answer is from the wrong model too, the reviewer cannot be
  had (`briefs.md`, "Reviewer"). Nothing else is sent again for free: a request that
  returned findings is never repeated under its number.
- **The first round** looks for defects, unprimed. Then **one batch of repairs**: triage
  every finding first, then fix together. Do not send fixes round by round.
- **Keep the batch small.** A repair is a product change made late and read once. On the
  nine builds that had a confirmation round, the reviewer judged about a third of the
  repairs incomplete and found three to ten new faults from each batch, and after the
  last round those ship as limits. The runs had repaired two to eight times as many
  findings as blocked. So the batch holds the blockers ("What blocks a release") and, of
  the rest, only a fix that touches nothing shared: a wrong word, a constant, a guard at
  one call site. A lesser finding whose fix would change state, timing or an interface
  that other behaviour passes through is written down as a limit, unrepaired. Each
  repair's line in its plan names what else uses what it changed.
- **A lesser repair that broke something is taken back.** When the confirmation shows
  that the repair of a finding which did not block has broken something beside it, put
  that repair's change back, run the gate, and write the finding down as a limit. The
  product is then, in that place, what the first round read, so no round is needed for
  it; the Reviews table says what was taken back. If it cannot be taken back cleanly,
  because another repair rests on it, leave it and write the breakage down as the limit.
  This is not a new repair, and it is not for a blocker's repair, which goes to the
  reserve.
- **Run the stranger's sessions again after the batch.** The reviewer can seldom run the
  product, so a confirmation is a reading of code. Where the stranger's-eyes tester left
  its sessions as scripts (`briefs.md`), run them on the repaired build before the
  confirmation is sent, and treat what they show as you would a finding. It is testing,
  not a round. On one build a repair passed its test and the gate and failed in use; the
  stranger's sessions, run again, were what showed it.
- **A confirmation** is given the findings that were acted on, what was done for each
  and the changed paths, and is asked two things: is each one fixed, and did a fix break
  something beside it. There is no confirmation only when the product is left exactly as
  the first round saw it: do not spend one to fill the allowance, and do not skip one
  after a change, however small or whoever asked for it (the reviewer, the stranger's
  pass, you).
- **The reserve, in both modes.** The agreement carries one more repair and one more
  confirmation, for one case only: the confirmation leaves a blocker open ("What blocks
  a release"), because a repair was incomplete or broke something beside it. Use it
  without asking the operator, who agreed to it with the design. The repair is confined to
  the blocker and brings a check that fails on the build as it stands and passes after
  it. The second confirmation is given that change alone, is asked the same two things,
  and counts like any request ("3 of 3"). The reserve is not for a finding that does not
  block, and it sets aside neither "Two failed repairs" nor the ceiling: when the repair
  would be a third attempt at one behaviour, or what is left of the ceiling cannot hold
  the repair, its confirmation and the closeout, the run ends as "How a run ends" says. So
  does a run with a blocker still open after the reserve. The reserve was added after the
  first small run, where one repair of the batch broke a commitment and the only way on
  was a question to an operator who had asked for none after the design approval. Full
  mode was given the same count and the same reserve after a full run of that brief with
  three rounds agreed and a fourth asked for: the rounds took six and a half of its
  eleven and a half hours, each round after the first found mostly what the repairs
  before it had broken or left out (ten, nine, then two), and the same blind review
  scored the build 39 of 50 before its first round and 40 after its last.
- **After the last round the product does not change.** What that round found and does
  not block is written down as a limit. A product change after it reopens the candidate:
  it needs its checks and a round, from what is left of the count or from the operator.
  Two things are not such a change, and each is entered in the Reviews table as made
  after the last round and seen by no round: a lesser repair taken back, as above; and,
  where a checkpoint was agreed (`release.md`, "The operator's checkpoint"), a tuning the
  operator asks for there that moves only what a person judges (a level, a colour, a
  timing, a default, a word) and that the gate passes.
- **Count findings once.** In the closeout tell apart defects that were there from the
  start, regressions a repair introduced, repairs that were incomplete, and faults in
  checks. One finding seen in three rounds is one defect and two failed repairs, not
  three defects prevented.

## What blocks a release

A finding blocks when, and only when:

- a commitment is not met in ordinary use, and a reproduction shows it;
- it is a safety problem, or the build does something it was not authorized to do;
- a statement the closeout needs rests on a check that does not show it.

Polish, an edge case nobody asked about, a target missed inside a commitment that still
holds: fix these in the one batch if that is cheap and touches nothing shared ("The
review count"), and otherwise write them down. A faulty check blocks only when
acceptance rests on it, and the remedy may be to narrow the statement instead of
hardening the check.

**A finding the reviewer marked as leaving a commitment unmet, which you judge not to
block, is yours to call and the operator's to see.** It goes by name into the closeout's
row "Marked unmet, released as limits" and into the first lines of the closing report,
with the reviewer's steps in a line and your reason. It is not folded into a list of
known limits. On one build two findings were released so; asked afterwards, the operator
had both repaired.

## Two failed repairs

> When two changes meant to repair the same behaviour a user meets have each failed its
> check or broken something beside it, stop patching and reconsider the approach.

A repair attempt is a changed implementation tried against the case that showed the
defect, not every edit. Renaming the problem, splitting the task, handing it to another
model or resuming after a compaction does not reset the count: keep it in the owning
plan's Progress, where the next agent will find it.

Reconsidering means comparing, in writing: a simpler behaviour, going back to the last
version that passed, a stated limit, and stopping. A limit that weakens a commitment is
the operator's (SKILL.md section 8). Reconsidering grants no extra review round: the more
intricate answer has to justify itself against what is left of the count and the ceiling.

## The check budget

Checks show the commitments. They are not the product, and they cost what the product
costs: on the full run named under "The review count" the browser cases took about five
of eleven and a half hours, the gate grew to 194 browser cases and fourteen minutes a
run, and its three failures were all faults in the checks. So the checks have a budget.
It is set when the design's verification table is written and kept like the count.

| | Small | Full |
|---|---|---|
| Cases for one commitment, counted before engines or devices multiply them | 2 | 3 |
| The gate's run time on the build machine, as the gate prints it | 5 minutes | 10 minutes |
| Planted faults on output paths, the executor's and yours together | 3 to 5 | one a path, 12 at most |
| Time for work whose only output is checks, against the time the product's own work took | a third | a half |

- **Which cases.** The first shows the commitment in ordinary use and reads what the
  user meets (`design.md`, section 6). The others are for a limit or a failure the
  design names. Unit tests of a pure function (a formula, a parser, a codec) are outside
  the count; they stay fast and inside the gate's time.
- **A repair brings one case**, the one that fails before it and passes after, and that
  case may take a commitment past its figure. Nothing else may.
- **A gate over its time is cut back**, not waited for: cases merged or dropped, a
  second engine kept for one smoke case a commitment. Say in the plan what was cut.
- **Give check work a deadline before it starts**, as "The ceiling" says of anything
  long, in full mode too. Read the clock when the product first passes its gate: the
  time for cases, faults and the harness contract together, before and after that
  point, stays inside the figure above. When it is used, stop writing cases.
- **A check that fails on the unchanged product is a fault in the check.** Its owner
  narrows it (a margin in place of equality, a wait in place of a race) or removes it,
  in one change, and narrows the statement that rested on it. It gets no round, no new
  agent and no further cases. Compare pictures and timings within a margin from the
  first version: two renders of one state are not equal byte for byte.
- **What the budget leaves unshown is written down**, not checked anyway: in the
  design's verification table as resting on an inspection, and in the closeout under
  what was not verified. The budget chooses among cases. It is not a reason to leave a
  commitment with no check that can fail.

The figures are a judgment from two runs of one brief (29 cases and a four-minute gate
on the small one, 194 and fourteen on the full one, two points apart in a blind review of
the products), not a measurement. A design may propose another figure for a reason it
states; the operator approves it with the design.

## The ceiling

A small run always has one; a full run has one when the operator named it. It is a figure
of **active time**: the clock from the first reading to now, less the time the whole run
stood idle waiting on the operator, which the run log records with the time asked and the
time answered. A wait during which an agent, a check or a review was still working is
not idle and is not taken out. Planning, review, repair and the closeout are all inside
it. The default figures are in the local notes; with none there and none in the brief,
the size question asks.

- **Read the clock at every unit boundary** (a milestone, a round sent or returned, a
  batch of repairs) and write the reading and the active minutes used in the run log.
  The build's copy of `scripts/run-clock.mjs` does both: it reads the clock itself and
  appends the line, so no time in the Clock section is typed. Seven of the first thirteen
  builds logged a time written from memory or ahead of its event, against a rule their
  own log stated.
- **Give anything long a deadline before it starts.** A boundary is no use if one unit
  can run through the ceiling: before an executor, a review or a long check is started,
  work out what is left after the time the closeout needs, and tell the executor when to
  stop and report, or give the check or the request a timeout. Whatever is still running
  at its deadline is stopped, not waited for. If what is left cannot hold the unit, do
  not start it.
- **A money or usage figure is a ceiling only if the meter can be read and it is known
  what it covers**: the main session alone, or the subagents and the reviewer too.
  Otherwise record each reading with its source as partial. Unknown is not zero.
- **At three quarters**, start nothing the remainder cannot finish, and keep enough back
  to stop properly.
- **At the ceiling, stop safely.** That is not the same as stopping finished. Leave the
  tree as it stands with its state written in the plans, name the last commit that
  passed the gate or say that none has, stop every process the run started, and close
  out as stopped at the ceiling, naming each commitment not yet met. Nothing is released
  or tagged from here: the only way on is the operator's word, with a new figure.
- A full run may have a usage or a money ceiling beside or in place of the time, where
  the meter allows it; each is recorded with its amount, its unit and its meter, and the
  run stops at the first one reached.

This is a policy the run keeps, not a control that holds it: nothing outside the run
enforces the figure or counts the rounds. Say in the closeout how each was kept. The
review folder's request files are a count anyone can check.

## How a run ends

The first line of the closeout says which:

| State | Means |
|---|---|
| **complete** | every commitment met and shown, or named in the approved design as one that cannot be verified here; no blocker open; the review the agreement calls for done |
| **complete with limits the operator approved** | as above, except for limits the operator accepted by a design change |
| **stopped** | blocked or at the ceiling: what was delivered, what is unmet, the last commit that passed the gate, or that none has. No release tag |

Only the first two are released and tagged (SKILL.md section 10, steps 3 and 4).

**At the ceiling** the run stops, as "The ceiling" says. It may then ask the operator,
in one question that says what going on would cost, for a continuation with a new
figure.

**With a blocker still open and the count used up, inside the ceiling,** the run may do
one of three things. The count is used up only when the reserve is.
It may go back to an earlier commit that was gated, was seen by a
round and meets every condition of "complete" by itself, if there is one and the time
left covers its closeout: that commit is then the build, it is released as complete, and
the later work with the blocker is left out of it and described in the closeout. It may
stop. Or it may ask the operator, in one question that says what going on would cost,
for a continuation with a new count.

In neither case may the run call the work that has the open blocker complete, list as
unverifiable a commitment that fails or that the approved design did not already name as
a gap, mark an unfinished plan `done`, or release product changes no round has seen. A
different approach chosen at this point still needs its checks and a round.

**A run its log records as stopped is not picked up by SKILL.md section 11 alone.** It
goes on only with the operator's word and new terms, which the run log records before any
work starts. A run begun before the modes existed is in full mode with no count agreed:
ask the operator for one before another request goes to the reviewer.

A run that stopped cost what it cost. What finishing would have taken is unknown, not
equal to the ceiling.
