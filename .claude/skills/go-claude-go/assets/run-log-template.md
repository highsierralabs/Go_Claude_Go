# Run log: BUILD NAME

The record of how this build was run: what was asked for, what was agreed, what changed,
and what went wrong along the way. Written only by the orchestrating agent, at the time
each thing happens. Times are read from the clock when the thing happens, never
estimated ahead: a time is written after its event, from the clock or from the event's own
record (a file's time, a commit's), and a row for something still to come stays empty.
The design is in [architecture.md](../architecture.md); the work is in
[plans/](../plans/README.md).

This build was started with the `go-claude-go` skill. An agent picking the run up reads
that skill first, then this file.

## Kickoff

| | |
|---|---|
| Started | YYYY-MM-DD HH:MM (time zone) |
| Mode | small or full, who chose it (the brief, or the answer to the size question) and why it fits |
| Main session model | |
| Subagent models | |
| Review count | the number agreed, and the reviewer |
| Ceiling | each one agreed, with its amount, its unit and its meter: minutes of active time and the three-quarter mark; a usage or money figure only where the meter can be read. Or "none named" (full mode only) |
| Usage at start | figure and where it was read, or "not readable" |
| Meter | what the usage figure covers: the main session only, subagents too, the reviewer too, or "not known" |
| Delivery | local only, or private remote at URL |

**The brief, word for word:**

> ...

**Opening questions.** Each question, the options offered, and the answer given, word for
word.

1. ...

## Design approval

| Design | Tag | Approved | The operator's words |
|---|---|---|---|
| 1 | `slug-design-1` | YYYY-MM-DD HH:MM | "..." |

Changes the operator asked for before approving, if any.

## Clock

One line at each unit boundary (a milestone, a round sent or returned, a batch of
repairs), from the clock: the time, the active minutes used so far, the usage figure if
readable. Active time is the clock since the start less the time the whole run stood
idle in the waits below.

- HH:MM, what was reached, NN active minutes, usage

**Waits on the operator.** One line each: asked at, answered at, what was asked, and
from when to when nothing of the run was working. Only that idle part comes out.

## Design changes

Requests to change something under "What is agreed" in architecture.md. One row each, and
a section below the table for each with: the agreed item it touches, the evidence, the
options with what each costs and which was recommended, what was blocked meanwhile, and the
operator's answer word for word.

| Id | Raised | Agreed item | What | State | Design tag after |
|---|---|---|---|---|---|

None so far.

## Reviews

One row per request to the reviewer, opened when the request is sent and filled in when
it comes back, so that one which never answered is still here. "Model as reported" is read
from the reviewing tool's own output, not from the command that was typed; "When" is the
time the output was written, read from the file. That is the time of the file, not of the
round's start, and copying or rewriting the file changes it: say which event a time
belongs to, prefer the event's own record, and where none is left write "unknown".
"Round" is numbered against the agreed count ("1 of 2"); every request has a row,
whatever it was called, and so does a stranger's-eyes pass, marked as testing.

| Round | When | What was reviewed | Reviewer | Model as reported | Findings | Confirmed | Fixed in |
|---|---|---|---|---|---|---|---|

## Decisions made for the operator

Calls that did not touch what was agreed but that the operator might still have wanted a
say in. One line each, with where the reasoning is.

| Date | Decision | Where it is recorded |
|---|---|---|

## Incidents

Things that went wrong with the run itself, not with the build: a model limit, a hook that
misfired, work lost or redone, a process left running, a check that failed through no
fault of the change. Added when they happen.

| Id | When | What happened | What it cost | How it stands |
|---|---|---|---|---|

None so far.

## Resumptions

| When | By | From what state |
|---|---|---|

## Closeout

| | |
|---|---|
| How the run ended | complete; complete with limits the operator approved (their DC ids); or stopped (blocked, or at the ceiling), with each commitment not met and the last commit that passed the gate, or "no commit has passed the gate" |
| Closeout written | YYYY-MM-DD HH:MM, from the clock as this row is written. The release comes after this commit, so no finish time is written here: the tag and the push carry their own, and the closing report gives the finish as read then |
| Active time | minutes used against the ceiling, and the idle waits on the operator taken out |
| Review | rounds used of the count; findings counted once: there from the start, regressions of a repair, repairs that were incomplete, faults in checks |
| Release tag | `slug-v1.0.0`, or none for a run that stopped |
| Gate | the command and its result over the release candidate: the commit this closeout follows, with the product and the release file in place. It runs again over the closeout commit before the tag, and the closing report gives that result. For a run that stopped: the last gate result and its commit, or "no gate has passed"; there is no candidate, no further run and no tag |
| Release checks | each check the design lists outside the gate, by its command, and its result over the release candidate; run again before the tag like the gate |
| Evidence assessment | with the evidence harness only: the assessment's id and decision. Observe mode: it authorized nothing |
| Usage at finish | the figure, where it was read and what it covers; a partial figure is called partial |
| Build cost | the headline figures (elapsed and active time, API responses, output tokens, the metered cost or "not metered") and when they were taken; the tables are in `docs/BUILD.md`, "Build cost". A run that stopped before the release task gives the whole of it here |
| Tools installed on the machine | |

**Design drift** (`git diff slug-design-1 -- architecture.md`): the approved changes by
their DC id, and the starting values that moved.

**Verified, and how.**

**Not verified, and why.**

**Unfinished or uncertain.** Each with what would settle it.

**Waiting on the operator.**
