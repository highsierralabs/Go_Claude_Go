# Go, Claude, go and Go, Codex, go

Two versions of a design-first software build skill. Start with a short brief, approve
the design, then let the agent build, check and review the result.

In Codex, invoke the skill explicitly or resume a build by folder name.

    $go-codex-go a quilt pattern designer that runs in the browser, with a printable cutting list
    $go-codex-go resume Quilt_Designer

In Claude Code, use the original slash command.

    /go-claude-go a quilt pattern designer that runs in the browser, with a printable cutting list

What happens next:

1. **A few opening questions**, asked once, each with proposals: the forks that would
   change the design, whether the build stays local or gets a private GitHub
   repository as an off-machine copy, and how big a run you want. **Small mode** is for a
   local, low-consequence deliverable: one implementer, two plans and a ceiling on active
   time. **Full mode** is the run described below. Either gets one review round and one
   confirmation (one more repair and confirmation held back for a blocker) and a budget
   for its checks: a set number of cases for each commitment and a gate that runs in a
   set time.
2. **A new repository** under the [git governance baseline](https://github.com/highsierralabs/Git_Governance):
   repo-local identity, validating hooks, a profile, and commit subjects that say what
   they belong to (`T05: ` for a plan's work, `RUN: ` for the design and the run's record).
3. **A written design**: `architecture.md` (what is built and why), `AGENTS.md` (how to
   work on it) and `plans/` (the work split into largely independent tasks, each owning its
   own paths).
4. **Your approval of that design.** One screen to read, one answer. The design names the
   parts that are agreed: the short list of things that will not change without you. That
   list holds what you are promised, the number of review rounds and the ceiling; a number
   the design chose for itself is a target the build may move, not a promise.
5. **The build**, run by an orchestrating agent: in full mode with subagents working in
   parallel on separate plans, in small mode with one implementer. Independent review, a
   counted number of rounds, stranger's-eyes testing, in full mode a polish task before
   the review, and a commit for every finished
   unit.
6. **A closeout report**: how the run ended (complete, complete with limits you approved,
   or stopped at a blocker or at its ceiling), what was built, what was verified and what
   was not, every decision made on your behalf, and anything waiting on you.

After the approval it comes back for one reason: something on the agreed list would have
to change. A failing test, a library that misbehaves or a choice between two reasonable
approaches is its to settle and record. A dropped requirement, a different framework or a
reshaped system design is yours.

## Built with it

Two of the builds `/go-claude-go` has run in Claude Code, one in each mode:

| [Polyhedra Viewer](https://github.com/highsierralabs/Polyhedra_viewer) | [Cyberpunk Market](https://github.com/highsierralabs/Cyberpunk_market) |
|---|---|
| [![The great stellated dodecahedron as an infinity-mirror LED lamp in the dark studio](docs/examples/polyhedra-viewer.jpg)](https://highsierralabs.github.io/Polyhedra_viewer/) | [![A rainy cyberpunk night market in an alley, lit by neon signs](docs/examples/cyberpunk-market.jpg)](https://github.com/highsierralabs/Cyberpunk_market) |
| Thirteen polyhedra as infinity-mirror LED lamps in one HTML file, every reflection traced per pixel in WebGL2. Small mode: one implementer, 74 minutes of active time. **[Try it in your browser](https://highsierralabs.github.io/Polyhedra_viewer/)** | A rainy night food market in an alley, generated in Blender 5.2 by Python: 135 people, neon, holograms, fog and rain, ten 4K stills and an 81-second film. Full mode: 21 subagents, 16 h 49 min of active time, 8 h 7 min of it rendering the film |

Each repository's README shows the product, and its `docs/RUN_LOG.md` is the record of the
run: the brief, the questions and answers, the approvals, and every decision and limit.

## What is here

The [Codex skill](.agents/skills/go-codex-go/SKILL.md) is self-contained under
`.agents/skills/go-codex-go/`. It has the same layout as the Claude Code version below,
plus `agents/openai.yaml` for explicit invocation. The plan checker, optional evidence
runner, evidence templates and run limits are identical. Tests check both versions.
The Codex cost tool reads recorded responses from the current session and linked
threads. Separate CLI reviews have their own sessions. Report omissions and use
"not metered" when no dollar meter exists.

| Path | What it is |
|---|---|
| `.claude/skills/go-claude-go/SKILL.md` | The skill: the run, step by step, and where the line sits between its decisions and yours |
| `.claude/skills/go-claude-go/references/design.md` | How to write `architecture.md`, its "What is agreed" section and `AGENTS.md`; the governance profile values |
| `.claude/skills/go-claude-go/references/plans.md` | How to split the work, and the plan-file rules that go into each build's `AGENTS.md` |
| `.claude/skills/go-claude-go/references/briefs.md` | What every subagent brief must carry |
| `.claude/skills/go-claude-go/references/limits.md` | What keeps a run in proportion: the two modes, the review count, what blocks a release, when to stop patching, the check budget, the ceiling, and the three ways a run ends |
| `.claude/skills/go-claude-go/assets/` | The plan skeleton and the run-log skeleton copied into each build; the forms of a build's README (a showcase of the product) and of its `docs/BUILD.md` (how it was built and checked, the known limits, the build cost); the evidence harness's two templates |
| `.claude/skills/go-claude-go/references/release.md` | Around the release: a checkpoint where the operator tries a candidate, the lessons a run hands to the next one, the form of work asked for after the tag, and the steps of going public |
| `.claude/skills/go-claude-go/scripts/build-cost.mjs` | Run where it is at a build's closeout, not copied: API responses and tokens for each agent and model from the session's transcripts, and the metered cost from a usage log |
| `.claude/skills/go-claude-go/scripts/plans-check.mjs` | Copied into each build: plans parse, dependencies resolve, and every path has exactly one owner (a plan, or RUN for the run's own files). With `assets/prepare-commit-msg`, copied to the build's hooks, it also refuses a commit that holds another owner's paths |
| `.claude/skills/go-claude-go/scripts/run-clock.mjs` | Copied into each build: writes the run log's Clock lines with the time it reads itself, so that none is typed |
| `.claude/skills/go-claude-go/references/evidence-harness.md` | The evidence harness, a pilot a build uses only when its brief asks: how to set it up and use it, and the reference for its runner |
| `.claude/skills/go-claude-go/scripts/gcg-evidence.mjs` | The harness's runner, copied into a build that uses it: a receipt for each registered check that ran, and an assessment of whether that evidence still applies. Observe mode only: it blocks nothing |
| `tests/` | Tests for the script and for the skill's own consistency |
| `docs/GOVERNANCE.md` | This repository's git governance profile |
| `docs/examples/` | The two pictures under "Built with it" |

## Installing it

### Codex

From this repository in PowerShell, link the package into Codex home.

    $base = if ($env:CODEX_HOME) { $env:CODEX_HOME } else { Join-Path $HOME '.codex' }
    New-Item -ItemType Directory -Force -Path (Join-Path $base 'skills') | Out-Null
    New-Item -ItemType Junction -Path (Join-Path $base 'skills/go-codex-go') -Target (Resolve-Path '.agents/skills/go-codex-go').Path

On macOS or Linux, from the repository root, use a symbolic link.

    mkdir -p "${CODEX_HOME:-$HOME/.codex}/skills"
    ln -s "$PWD/.agents/skills/go-codex-go" "${CODEX_HOME:-$HOME/.codex}/skills/go-codex-go"

Put machine-specific settings in `go-codex-go.local.md` under Codex home. Start in
your workspace and type `$go-codex-go` with your brief. Opening questions and approval
use Codex's question tool or chat. The skill reads `AGENTS.md` directly and leaves the
one-line compatibility file in new builds.

### Claude reviews for Codex builds

Codex runs the [direct reviewer](.agents/skills/go-codex-go/references/claude-review.md)
through a signed-in Claude Code CLI. No plugin is needed. The probe resolves Opus
before design approval. To check it yourself, run the command below from this repository.

    node .agents/skills/go-codex-go/scripts/claude-review.mjs probe

Each review uses a fresh Claude process with read tools in a separate directory.
The review request and selected code go to Anthropic. Claude usage is separate from
Codex usage. Keep review files outside the build and specify any model pin or data
restrictions in the Codex local notes. The automated tests use simulated CLI responses.

### Claude Code

Claude Code finds a skill in `~/.claude/skills/<name>/`. Link this repository's copy there
so that the installed skill and the versioned one are the same files:

    # Windows (a directory junction; no administrator rights needed)
    cmd /c mklink /J "%USERPROFILE%\.claude\skills\go-claude-go" "<this repo>\.claude\skills\go-claude-go"

    # macOS, Linux
    ln -s "<this repo>/.claude/skills/go-claude-go" ~/.claude/skills/go-claude-go

Both versions need Node.js (tested on Node 24), Git, sh and the governance kit, a local clone of
https://github.com/highsierralabs/Git_Governance, or network access to clone one.

### Local notes

Use `~/.claude/go-claude-go.local.md` for Claude Code and the separate file above
for Codex. Each version reads its own local defaults before asking questions.

- where new builds go (the workspace folder);
- where the governance kit is, and which repository to copy the git identity from;
- which models may do which work (for example a model that orchestrates but is never
  given a subagent's task), and any model with a limit of its own;
- who does independent review, on which model, and the exact command;
- where usage figures can be read, and any standing usage ceiling;
- what the machine has (GPU, MCP servers) and what is off limits;
- how the operator is told that a question is waiting.

## What a build looks like afterwards

    <Name>/
      architecture.md        the design, with "What is agreed"
      AGENTS.md  CLAUDE.md   how to work on it; CLAUDE.md is one line, @AGENTS.md
      plans/                 README.md (the index, and the list of the run's own files)
                             and one T##-slug.md per task
      docs/GOVERNANCE.md     the git profile
      docs/RUN_LOG.md        brief, questions and answers, approvals, design changes,
                             decisions made for you, incidents, closeout, and what
                             was asked for after the release
      docs/DESIGN_SUMMARY.md the one screen put to you with the design
      README.md              the product shown to a visitor, with a short build cost
      docs/BUILD.md          how it was built, what was checked and what was not,
                             every known limit, the build cost in full
      docs/screenshots/      the README's pictures
      scripts/plans-check.mjs  scripts/run-clock.mjs
      .githooks/             commit-msg, prepare-commit-msg and pre-push,
                             validating only
      ...                    the build itself

Tags: `<slug>-design-1` on the approved design (and `-design-2`, ... on each approved
change to it), `<slug>-v1.0.0` on the release. `git diff <slug>-design-1 -- architecture.md`
shows everything about the design that moved.

## Checks

    node --test                  # the script's behaviour and the skill's consistency

The tests exercise both usage readers, plan ownership, the evidence harness and
consistency across the two packages. Judge build quality by running a build.

## Where it comes from

The design-first practice (an architecture file, an agents file with a section on plan
files, the work split into largely independent tasks with a plan each) is the operator's
own, used to start Midnight Vector, Synthwave City and the End of week challenge builds.
The plan format follows OpenAI's
[ExecPlans](https://developers.openai.com/cookbook/articles/codex_exec_plans) with
ownership fields in the manner of GitHub's
[spec-kit](https://github.com/github/spec-kit/blob/main/spec-driven.md). The git rules are
the [git governance baseline](https://github.com/highsierralabs/Git_Governance).

## Licence

[MIT](LICENSE).
