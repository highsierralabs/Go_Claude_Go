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
| Main session model | |
| Subagent models | |
| Usage at start | figure and where it was read, or "not readable" |
| Usage ceiling | none, or the figure the operator named |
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

## Design changes

Requests to change something under "What is agreed" in architecture.md. One row each, and
a section below the table for each with: the agreed item it touches, the evidence, the
options with what each costs and which was recommended, what was blocked meanwhile, and the
operator's answer word for word.

| Id | Raised | Agreed item | What | State | Design tag after |
|---|---|---|---|---|---|

None so far.

## Reviews

One row per review round, added when the round comes back. "Model as reported" is read
from the reviewing tool's own output, not from the command that was typed; "When" is the
time the output was written, read from the file. That is the time of the file, not of the
round's start, and copying or rewriting the file changes it: say which event a time
belongs to, prefer the event's own record, and where none is left write "unknown".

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
| Closeout written | YYYY-MM-DD HH:MM, from the clock as this row is written. The release comes after this commit, so no finish time is written here: the tag and the push carry their own, and the closing report gives the finish as read then |
| Release tag | `slug-v1.0.0` |
| Gate | the command and its result over the release commit |
| Release checks | each check the design lists outside the gate, by its command, and its result over the release commit |
| Evidence assessment | with the evidence harness only: the assessment's id and decision. Observe mode: it authorized nothing |
| Usage at finish | |
| Tools installed on the machine | |

**Design drift** (`git diff slug-design-1 -- architecture.md`): the approved changes by
their DC id, and the starting values that moved.

**Verified, and how.**

**Not verified, and why.**

**Unfinished or uncertain.**

**Waiting on the operator.**
