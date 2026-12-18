# Subagent briefs

Read this before starting the first subagent (SKILL.md section 6). A subagent knows only
what its brief says and what it reads because the brief told it to. It cannot ask the
operator anything, and you see only its report. Most of what goes wrong with delegated
work traces back to something the brief left out.

## Every brief

Whatever the role, the brief says:

- **Where.** The build folder, and that `AGENTS.md` there is the first thing to read, then
  the sections of `architecture.md` and the contracts that matter to the task.
- **What paths are its own.** The exact set it may write, which no other agent holds (the
  plan's `owns` list for an executor; a named output file or folder for anyone else). It
  writes only inside that set. A defect found elsewhere is reported with evidence, not
  fixed.
- **Shared files have one owner.** Manifests, lockfiles, configs and contracts are not
  changed by a parallel agent; a change is requested from the owner. `AGENTS.md`,
  `architecture.md` and the run log are yours: an agent that learned something the next
  one needs writes it under Surprises in its plan and says so in its report.
- **No git command that writes**: no `add`, `commit`, `stash`, `reset`, `restore`,
  `checkout` or `clean`. Reading (`status`, `diff`, `log`) is fine. You commit.
- **What is not its to decide.** If the task turns out to need a change to anything under
  "What is agreed" in `architecture.md`, it records the evidence in its plan, sets the
  plan `blocked`, and says so first thing in its report. It does not pick a way round.
- **Clean up.** Stop any server, watcher or test runner it started, and check for ones
  left behind. Scratch files go in a subfolder named for its task.
- **The operator's machine is not a test fixture.** A browser driven by a check runs with
  a throwaway profile folder in the build's ignored scratch space, never the operator's
  own profile. Nothing is installed machine-wide or changed outside the build folder
  without your say; an agent that needs a tool reports it.
- **Off limits, word for word.** A subagent sees neither the local notes nor the
  operator's instruction files. Copy into the brief what they put off limits that the
  task could reach: other projects' folders, an interpreter or a tool kept for another
  project, the operator's own files and devices, services that are not to be started or
  stopped. On a device or an account that is the operator's, an agent looks only at what
  the task itself put there: one that searched a phone's storage for a stray test file
  listed the operator's own file names into its context. On one build a research agent
  used an interpreter the local notes reserve for another project, because the brief had
  not named it.
- **Scripts are files.** Anything longer than one plain command is written to a file in
  the task's scratch folder with the file tool and then run: no heredoc, no inline
  program on the command line (`-e`, `-c`), no command that reads standard input. A shell
  can change what is pasted through it (backslashes halved, quotes broken, text in
  backticks run as a command), and a command waiting on standard input hangs until
  someone stops it. Say it as a rule and not as a warning: on five builds a warning in
  `AGENTS.md` and in every brief did not stop it. A file that a sibling's check may be
  reading is replaced whole, in one step, not edited in two.
- **Paths are absolute where a tool has a working folder of its own.** A program the
  task starts (a renderer, an emulator, a browser) may resolve a relative output path
  against its own folder or the root of the drive, not the build folder: twice, renders
  landed at the drive's root, where the agent was then refused their removal. Scripts
  take the build folder as an argument and join their output paths to it. A check that
  runs for more than a moment reads a frozen copy of the build's output, not a file
  another agent may be rebuilding.
- **A private string is never written down.** When a task is to check that a name, a path
  or an address is absent (the account name, this machine's name, a home folder), the
  brief describes it in those words and asks for the file and line of a hit, never the
  text. A plan or a report that quotes the string has put it in the tree: on one build
  that refused the release push, and two commits had to be made again.
- **Incidents go in the report.** Anything that went wrong with the run itself (a tool that
  failed for no fault of the work, a process found left running, work lost and redone),
  under its own heading.
- **With the evidence harness** (`evidence-harness.md`). The registered checks the task
  may run through the runner, by id, and the command; that each receipt's id goes in the
  report; that a check which fails or is inconclusive is reported as that, never run
  again for a better receipt without a change; and that it writes nothing under `.gcg/`
  itself. Its receipts are evidence of what it ran, not a substitute for your own run.
- **What to report.** What was done; each check run and its result; what was looked at and
  what was seen; what was **not** verified; surprises; defects found in other tasks' paths;
  incidents. Evidence, not adjectives.

Before the brief, the model: SKILL.md section 6, "Which model does the work", and the
local notes say which models a subagent may run on. Where they say a model orchestrates
only, that model is never handed a task: on such a session set `model` on every Agent
call (a call that names no model inherits the session's), and do not start a fork, which
always runs on the session's model. A model the notes allow only as an advisor may be
asked for advice and is never given work to do.

And the kind of agent. A planner or an executor is started as a type that can write
files (`general-purpose`). A read-only type made for planning or for searching returns
its work as text, and you then write it out yourself: on one build five planners were
started so, and a 400-line plan was written out again by hand. An agent asked only to
find out or to measure returns its findings in its report and is asked for no report
file: the harness may refuse one, and the report is where you read it anyway. Name files
in a brief only for plans and for code.

State the goal and what done looks like, and point at files rather than retyping them.
Give the reasons behind constraints: an agent that knows why a rule exists applies it to
the case the rule did not foresee.

## By role

**Designer** (only when the design is delegated). Gets the brief for the run and every
opening question with its options and the answer, word for word; everything found on the
machine; the build's name, folder and slug; `references/design.md` and
`references/plans.md` from the skill folder; the neighbouring builds worth learning from.
Writes only inside the build folder. Where the answers leave a choice open, it decides and
gives the reason in `architecture.md` instead of stopping.

**Planner.** One plan, or a small group of related ones. Gets the task's row from the task
table, `assets/plan-template.md`, the plan rules in `AGENTS.md`, and the instruction to
list under "Contract change requests" anything the contracts lack. Owns only the plan
files it is writing. Writes no code.

**Executor.** One plan, start to finish. The brief names the plan and says it is the
authority for scope; names the per-task check; and asks for the plan to be kept current
(Progress, Surprises, Decision log) as the work goes, with `status: done` set only when
the acceptance list has passed and the evidence is in the plan. One executor per plan. For
a task that failed or stopped once, say what the first attempt left in the tree. A
brief for repairs says which findings are in the batch and which are written down
unrepaired, asks for each repair's line in the plan to name what else uses what it
changed, and says that a fix which turns out to need a shared path changed is reported,
not made (`limits.md`, "The review count"). The
brief also carries the limits the task works inside: the mode, the time left under the
ceiling and when to stop and report, which numbers are targets it may move and which
statements are commitments it may not, the gaps the design already names, and the rule
on two failed repairs (`limits.md`), with any count already run up on a behaviour. A
brief for work on checks also carries the check budget (`limits.md`): how many cases
each commitment gets, the gate's run time, the faults to plant and the time to stop at.

**Reviewer.** The reviewer the local notes name, on the model they name, for every round
(SKILL.md section 6); with no reviewer named, an agent that wrote none of the code. It
gets the design, the contracts and the range to review (a commit range or a list of
paths), and is asked for defects with evidence: wrong behaviour, a requirement not met, a
contract broken, a check that cannot fail. Not style. It reads and reports; it changes
nothing. Give it the code and the design, not your opinion of them: a reviewer handed a
conclusion tends to return it. Ask for findings as a numbered list, each with the file,
the line and what would show the defect, so each can be confirmed or dismissed. Confirm a
finding yourself before it goes to the owning plan; a reviewer can be wrong. How many
rounds is a number in the agreement, and every request counts, whatever it is called
(`limits.md`, "The review count"). Say in the request which paths are the product and
that a finding there comes first; give it the commitments as the design words them, and
ask it to mark each finding as one that leaves a commitment unmet in ordinary use, with
the steps that show it, or as something less. That marking is its opinion: what blocks
is your call, by the three tests in `limits.md`. The count is a limit and not a target: a
blocker still open when the count is used up ends the review loop and no further round is
sent; the run then does what "How a run ends" allows. Every request gets a row in the
run log's Reviews table, numbered against the count ("2 of 2"), opened when it is sent.
In either mode the count holds a reserve, one more repair and its confirmation, used
without a question and only for a blocker the confirmation leaves open (`limits.md`).

**The reviewer's model, and a reviewer that cannot be had.** The operator chose the named
reviewer because it is a different model with different blind spots, so a review by
another Claude agent does not stand in for it. A request answered by the wrong model is
an incident: its findings are thrown away, and it is sent again once without using up
the count. If the reviewer cannot be had (signed out, its own limit reached, the wrong
model twice), wait and try again while other work continues, inside the ceiling: a
request that came back as an error with no findings ran no review, and goes again under
the same number (`limits.md`, "The review count", has both rules, and nothing else is
repeated for free). If it still cannot be had, record an incident, have a Claude agent
that wrote none of the code review in its place so that the build is not released
unreviewed, and say so in the first lines of the closeout. That substitution is the
standing rule and needs no question, unless the operator put the reviewer by name on the
agreed list, when it is a design change (SKILL.md section 8). The stand-in's round takes
the number the failed request had; it adds none to the count.

There are two kinds of round, and they are given different things. A round that looks
for defects gets the product, its tests, the design and the contracts, as a list of paths
or, better, a copy of only those files; it gets none of your triage, no earlier round's findings and
not the run log's notes on them. A round on fixes gets each finding, what shows it and
the changed paths: it is meant to know the defect, so it checks the fix and is not a
second independent look. Ask it two things and no more: is each finding fixed, and did a
fix break something beside it. It is not asked to search the rest of the build again;
what it reports from outside the changed paths is triaged like any finding, and is
written down as a limit unless it blocks. Keep the requests, the reviewer's output and your triage outside
the build folder, and give the request to the reviewer directly. That keeps them out of
the build's scratch and no more: a reviewer that can read the build folder can read the
run log and the plans, which record triage too. Call a round unprimed only as far as what
it was given supports, and where a round saw earlier findings, by design or by accident,
say so in the run log's Reviews table. When the
reviewer is an outside service, send it the build's own files only, and check them first
for anything that should not leave the machine.

**Stranger's-eyes tester.** Uses the build as a newcomer would, with no knowledge of the
code: a built copy of the production build, served or installed separately from the tree
the executors are editing (a dev server reloads under a tester when someone saves a file).
The copy is in a folder of its own outside the build folder, and the tester works there:
an agent started inside the build folder is handed `AGENTS.md` before it has looked at
anything, and is then no stranger. This brief is the exception to "Where" above: it
points at the copy and at nothing in the build, and carries what `architecture.md`
section 1 promises as text. Asked to try to do what is promised, and to report what
confused, broke, looked wrong or was slow, with the steps to see it again; to say which
state of the product is the weakest, what was hard to read or to find, and what looks
unfinished, for the polish list (`plans.md`, "Polish"); and to say
what it saw of how the product was made (source, the design, notes for agents), if
anything. Enter that in the run log beside its findings. Run it before the first review
round's repairs are made, so that one batch of repairs serves both; in small mode there
is at most one such pass. Ask it to leave its sessions behind as scripts in its own
folder: each one a file that drives the product through the same steps with real events
and prints what it saw. They are run again on the repaired build before the
confirmation goes out (`limits.md`, "The review count"), which is the only time a
repair is tried in use and not only read. Where the reviewer cannot drive the product itself, say so in
the run log: reading a log of someone else's session is not a hands-on test.

## Breaking it on purpose

Two different things are shown by a fault put into a copy of the product, and a build
needs both before its first review round.

- **Each case fails once.** The executor that writes a check breaks, for each case, the
  thing that case is about, and shows the case failing. That shows the case can fail. It
  does not show what the cases together miss. One fault may serve several cases, when
  each is seen to fail on it.
- **Each output path is broken once.** An output path is the chain that carries one
  requirement's result to where the user meets it: what is drawn, sounded, stored or
  sent. Count paths, not files: modules that serve one path share one fault, and two
  requirements that share a renderer (which solid is shown, how it is turned) are two
  paths when a user would notice each failing on its own. Which paths a build has is
  your judgment from the design; nothing computes it. You, or an agent that did not
  write the checks, choose for each path a fault that leaves the program's state looking
  right and the result wrong, and run the whole check on a copy built outside the tree.
  Run it first on the copy unchanged, which must pass. A copy that does not build has
  shown nothing: the check must fail because the result is wrong. A fault that every
  case passes is a gap. Close it with the crudest case that fails on it (`design.md`,
  section 6), or name it in the design's verification table as resting on an inspection;
  do not leave it unsaid. A second fault on one path is for another way of failing that
  would change a decision, never for a count: this is not a mutation campaign. In small
  mode plant three to five faults in all, on the paths a user would notice first, and
  say in the plan which paths were left out; in full mode one a path and twelve at most,
  yours and the executor's together (`limits.md`, "The check budget"). The executor's
  own showing that each case can fail is inside the budget's time, and is bounded by the
  budget's count of cases.

Only copies are broken, never the tree or the release file, and a path that stores or
sends is pointed at a throwaway target first: no real message goes out and no real data
is touched. Put a table in the plan that owns the check, a row per fault: the requirement
and its path, the fault, the case or inspection expected to catch it, what happened, and
what that still leaves unshown. Your own pass over checks that belong to several plans
has its table in the run log, under "Planted faults".

On the second build with a harness every case had been shown to fail, all through faults
in the input and the state, and none through a fault in what draws the hologram; eight
faults there passed the whole gate until two cases read the picture.

## When a report comes back

A report is a claim until you have checked it. Run the task's check yourself. Look at what
was built. Read the plan's Surprises and Decision log: that is where a quiet departure
from the design shows up. Then commit that plan's owned paths, by path. If the report and
the tree disagree, the tree wins. In small mode your own run is the gate, once at each
milestone you commit: run a check again because its evidence changed or cannot be
trusted, not because a second role exists.

Start a fresh agent for a new unit of work. Send a follow-up to an agent that is still
alive only for a fix inside what it just built: a resumed agent pays for its whole history
again on every turn.
