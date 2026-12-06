# Repository governance

This repository follows the git governance baseline, version 1.1
(https://github.com/highsierralabs/Git_Governance/blob/main/BASELINE.md). Its thirteen
rules and its rules for parallel work apply as written. This page records the settings
it leaves open and anything this repository adds.

| Setting | Value |
|---|---|
| Branch cycle | Direct commits on `main` |
| Who commits, and when | Agents commit on request |
| Commit unit | One finished change to the skill, with its tests |
| Id scheme | None |
| Attribution | Off |
| Tag scheme | `go-claude-go-vX.Y.Z`, annotated |
| Line endings | LF-normalized (`* text=auto eol=lf`) |
| Gate command | `node --test` |
| Who pushes, and when | Only when the owner asks. `origin` is a private GitHub repository, https://github.com/highsierralabs/Go_Claude_Go |
| A push publishes | No: the remote is private. If it is made public, this becomes yes and `publishes=true` goes in `.githooks/governance.conf` |
| Gate-then-amend | Off |
| Parallel work | Shared tree |

## Hooks

The hooks live in `.githooks/` and are switched on once per clone:

    git config core.hooksPath .githooks

They validate only. They never stage, write or commit.

## Additions

- `~/.claude/skills/go-claude-go` on the owner's machine is a link to
  `.claude/skills/go-claude-go` here, so an edit to the skill is live at once. Run
  `node --test` before leaving a change in the tree.
- The skill's files stay generic: nothing that names a machine, a home folder or one
  operator's setup. That belongs in the local notes file the skill reads
  (`README.md`, "Local notes"). `tests/skill.test.mjs` checks the obvious cases.
