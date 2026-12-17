# Direct Claude Code review

Use the bundled `scripts/claude-review.mjs` from the skill folder. Codex orchestrates,
verifies findings and changes the product. Claude Opus reads a separate packet through
the authenticated Claude Code CLI. No plugin or MCP server is required. A review sends
the request and material read by Claude to Anthropic and uses the operator's Claude
allowance. Respect the operator's data, provider and spending restrictions. If external
review is excluded, skip the probe and resolve the review plan before approval.

## Before opening questions

Run the probe in the skill folder, with the exact Opus id from local notes if specified.

```text
node scripts/claude-review.mjs probe --model <exact-opus-id>
```

With no pin, omit `--model` for this probe only. The CLI resolves `opus` in an empty
temporary directory. Require exit 0, `verified: true`, the single reported model and
the answer "ok". Use that exact id on every subsequent call. The probe consumes
Claude usage but no review round. On failure report the problem before the opening
questions. Check installation and sign-in locally with `claude --version` and
`claude auth status`. Do not put account details in the build.

Name Claude Code, the resolved model and the material it will receive when presenting
the design. Record the reviewer in the kickoff and "What is agreed" in both modes.
A different provider or model then needs an approved change. On resume respect the
existing agreement, counts and attempts. Never switch an older run's agreed reviewer
merely because the local default changed.

## Prepare each round

1. Use a private review directory outside the project, one per build. Keep the request,
   JSON responses and triage there. Check existing numbers before allocating N.
2. Export selected paths from the gated commit to a fresh `packet-N/` there. For example
   use `git archive --format=tar --output=<archive> HEAD -- <paths>` from the build and
   `tar -xf <archive> -C <packet>`. Include the design, product, contracts, tests and
   necessary tooling. Check the file list and contents for secrets, private data and
   instructions or history that would prime the reviewer. Leave out run logs, plans,
   prior findings, review artifacts and working directories. The runner rejects some
   common mistakes including links. It cannot judge privacy or completeness.
3. Write `review-N.md` in UTF-8 **beside** the packet. Apply `references/briefs.md`
   and `references/limits.md`. For discovery give just the scope, commitments and
   relevant paths. For confirmation include the acted-on findings, changes and repro
   steps. Include a focused diff if needed. The reserve covers only the remaining blocker.
4. Log the request against the review count at dispatch, including commit and scope.
   Allow time for triage and closeout. Set `--timeout` in whole seconds to fit the
   remaining budget (defaults are 90 for a probe and 900 for a round).

## Dispatch from the skill folder

```text
node scripts/claude-review.mjs review --model <exact-opus-id> --packet "<review-dir>/packet-1" --timeout 900
node scripts/claude-review.mjs confirm --model <exact-opus-id> --packet "<review-dir>/packet-2" --timeout 900
```

These are separate stages. Skip confirmation if the reviewed product did not change.
Use `confirm` for packet 3 only under the agreed blocker reserve, or follow an explicitly
approved larger count. Each invocation starts a fresh process in the packet, sends the
request on stdin and enables only Read, Grep and Glob in plan mode. Restricted and safe
modes limit file tools and suppress local customizations. Managed policies may apply.
Never weaken these settings to recover a failed call.

## Read the result

- The runner reserves `review-N.attempt-1.json` before dispatch. Preserve it, including
  failed or interrupted attempts. An existing file is never overwritten. The record
  includes the submitted file list, CLI result and model usage. The file list describes
  available material, not what Claude read. Keep it outside version control.
- Exit 0 and `verified: true` establish a successful CLI response with the requested
  model, recorded API time and output tokens. Verify scope, cited evidence and every
  finding yourself. A tool turn does not prove a file was read. An empty, irrelevant,
  refused or incomplete review cannot satisfy the release requirement. Record gaps.
- Exit 1 indicates an unverified response or process failure. Exit 2 indicates a
  setup or runner error. Inspect the private record and check whether a call ran.
  The helper never retries. For a wrong model discard the findings, log the incident
  and retry once with `--attempt 2` on the same packet and request. A failed call with
  no findings may be retried under the same round after resolving the cause, within
  the ceiling. A substantive reply consumes its round. Never retry to solicit a better
  verdict. If the agreed reviewer remains unavailable, follow SKILL.md section 8.
- Use the reported model id and output file time in the Reviews table. Summarize findings,
  triage, attempts and fixes there. Claude usage is separate from Codex session totals.
  If reporting Claude's `total_cost_usd`, label it a CLI estimate for that call, separate
  from subscription billing. Never present it as a price for the entire build.
