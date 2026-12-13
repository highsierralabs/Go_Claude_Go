# Product name: how it was built and checked

<!-- The form of docs/BUILD.md: the detail the README leaves out. The rules are in the
skill's references/plans.md, "The README and the build page". Replace every line in angle
brackets and delete these comments. Keep the headings "Known limits" and "Build cost" as
they are: the README links to them. -->

The [README](../README.md) shows what it is and how to use it. This page holds the detail
behind it: the stack and the commands, what was checked and what was not, every known
limit, and what the build cost. The design is [architecture.md](../architecture.md); how to
work on the code is [AGENTS.md](../AGENTS.md); the work was split into the plans in
[plans/](../plans/README.md); the record of how the build was run is
[RUN_LOG.md](RUN_LOG.md).

## How it was built

<The stack with its versions, what runs in the product and what is only a development
tool, and the runtime needed.>

```
<the commands, one a line, each with what it does and about how long it takes>
```

<Where the released file or package is, how it gets there, and what a site serves, if
there is one.>

## What was checked, and what was not

**The gate** (`<command>`). <Its members in order, what each showed on the release
candidate, the counts and the time it takes.>

**What the checks read.** <For each kind of check, what it reads (the picture, the page as
presented, a test hook, bytes) and so what a pass does and does not show.>

**Browsers and machine.** <The engines with their versions, which cases run in which, the
hardware, and anything measured by hand and not gated, called that.>

**Deliberate faults.** <How many were planted, where, and whether the case meant to catch
each did. The cases not tried this way, by name.>

**Looked at, not measured.** <What was judged by eye, at which sizes, by whom, against
what; and what was seen and left on purpose.>

**Not verified.**

- **<A real device, a real input, another browser>.** <What stood in for it, and so what
  is unknown.>

**Reviewed, and looked at by others.** <The reviewer: the tool and the model as it reported
itself, the rounds, what it read and ran, the findings by kind and what became of them.
The stranger's pass. Who looked at the pictures.>

## Known limits

- <Every limit known at the release, one a bullet, in a user's words first: what happens,
  when, and what was or was not tried. The README's "Good to know" repeats the few a user
  meets first.>

<!-- Here: any reference a user or the next developer needs that is too long for the
README, each under its own heading. A page address's keys in full; a file format; a list
of settings. Leave it out when there is nothing. -->

## Build cost

<Written by the orchestrator at the closeout. Until then this section holds the one line
"Filled in at the closeout.">

Figures as of <YYYY-MM-DD HH:MM>, when this section was written: <the release steps still
to come then, such as the last gate run, the tag and the push> are not in them.

| | |
|---|---|
| Started | <date and time, from the run log> |
| Elapsed | <h min from the brief to this section> |
| Active time | <minutes, from the run log: the clock less the waits on the operator>, against <the ceiling, or "no ceiling"> |
| The operator's part | <the questions asked and how long each waited; the design approval; anything after it> |
| Models | <each model with its id and what it did: orchestrating, executors, the stranger's pass> |
| API responses | <n> |
| Output tokens | <n> |
| Input tokens | <n> uncached, <n> written to cache, <n> read from cache |
| Metered cost | <$n, and where it was read; or "not metered"> |
| What the meter covers | <the main session only, subagents too, or "not established"> |
| Weekly meter | <% at the start and % at the closeout, or "not readable"> |

**By stage**, from the run log's progress lines, by the clock:

| Stage | Minutes | What it covers |
|---|---:|---|
| Opening set and design | <n> | <to the operator's approval, their waits taken out> |
| Foundation | <n> | |
| The parallel tasks | <n> | |
| Integration and its checks | <n> | <repairs named, with their minutes, where they were a large part> |
| The stranger's pass and its repairs | <n> | |
| Polish | <n> | |
| Review rounds and repairs | <n> | |
| Release and closeout | <n> | |

**By agent**, from Claude Code's own transcripts, each API response counted once:

<the table that the skill's scripts/build-cost.mjs prints, with each subagent named by
what it did>

**How to read these.**

- The dollar figure is what Claude Code metered at API prices. On a subscription it is an
  estimate of the work's size, not a bill.
- <What the meter covers, or that this is not established.>
- The weekly meter is the account's, so a change in it is an upper bound if other sessions
  ran in the same hours.
- Not counted: <the reviewer's own usage (another service), the machine's work (browser
  runs, renders), and whatever else is left out, each named>.
- A subagent's "first to last response" is its span by the clock, tool runs included. The
  spans overlap where agents ran side by side, so they do not add up to the build's time.
