---
id: T00-slug
title: Short title
status: draft        # draft | ready | in-progress | blocked | done | abandoned
depends_on: []
owns: [path/one/**, path/two.ext]
reads: [architecture.md, AGENTS.md]
updated: YYYY-MM-DD
---

# T00: short title

## 1. Purpose

What a user will see or be able to do that they could not before.

## 2. Context and orientation

The paths, terms and assumptions a newcomer needs. Cite `architecture.md` by section.

## 3. Scope

Owned paths. What is read-only. Explicit non-goals.

## 4. Interfaces

What this task consumes and provides, cited by path in the contracts. No copied contract
text.

## 5. Plan of work

**M1. Name.** Goal. The work. Proof: what shows this milestone is done, on its own.

**M2. Name.** ...

The riskiest or least certain part goes first.

## 6. Validation and acceptance

- The per-task check exits 0.
- Commands and what they must print; what must be visible, and where.

Human checks: what only eyes, ears or a real device can judge.

## 7. Idempotence and recovery

What is safe to re-run, and how to get back to a clean state.

## 8. Progress

- [ ] YYYY-MM-DD M1 ...

## 9. Surprises and discoveries

Unexpected behaviour, each with short evidence.

## 10. Decision log

Decision, reason, date.

## 11. Contract change requests

What is needed, why, the exact additive diff, its state.

## 12. Outcomes and retrospective

Result against Purpose, gaps, and what was not verified.
