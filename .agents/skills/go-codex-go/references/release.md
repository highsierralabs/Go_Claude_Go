# Around the release

Read this when the opening questions are written (the checkpoint), at the closeout (the
lessons for the next run), and whenever the operator asks for something after the release
tag. It was written from the run logs of the first sixteen builds: what each run did in
its last hours and what was asked of it in the days after, most of which every run had
worked out again for itself.

Contents: [The operator's checkpoint](#the-operators-checkpoint) |
[Lessons for the next run](#lessons-for-the-next-run) |
[After the release](#after-the-release) | [Going public](#going-public)

## The operator's checkpoint

Some things no check on the build machine can judge: sound by ear, a real phone or touch
screen, how a gesture feels in the hand. A run that names them as gaps and releases is
complete by this skill's rules. On most of the builds so far the operator then asked for
more within a day or two of the tag, and some of it was what only they could have found:
on both builds that shipped a film with sound the mix was changed after their first
listen, and on one build a control failed only on a real phone. A checkpoint puts that
try before the tag.

- **Offer it, do not assume it.** When the brief describes something of that kind, one
  opening question offers it (SKILL.md section 2): the release waits for the operator's
  own try of a candidate, or it does not and the gap is named in the design. Many
  operators want no part in a run after the design approval, and that is theirs to
  choose, each build. Recommend the checkpoint when what cannot be judged here is what the
  build is for (a film's sound, an app for a phone), and the named gap otherwise. A gap
  that only shows while the design is written is offered with the approval question.
- **Chosen, it is an agreed row** ("A checkpoint before the release: the operator tries
  the candidate on their phone") and a row of the design's verification table that says
  what they are asked to try and what would count as wrong. Not chosen, it is a gap in
  section 1 of the design and a line under "Not verified, and why" in the closeout.
- **When.** By default on the release candidate, after the repairs and their
  confirmation and before the closeout is written: the file or package the tag would
  carry. The closeout's gate result, the README's figures and, with the evidence harness,
  the frozen product all come after the answer (SKILL.md section 10). Where the try could change
  something dear to make again (a long render, a recording), put it before that expense,
  on a preview that is cheap to remake (a film's sound over a low-resolution cut), and
  say so in the design.
- **How.** Hand the candidate over and ask one question that stands alone: what it is,
  where it is, what to try and in what order, the known weaknesses left as they are, and
  options of good, something to fix, and release without the try. Record the handover
  (the file, its size and hash, the commit) and the answer word for word under "Operator
  checks" in the run log, and say what the answer does not cover: which device, how long,
  what was not tried. With the evidence harness it is an observation
  (`evidence-harness.md`, "Human observations").
- **While waiting**, work on what does not depend on the answer: the README, the build
  page, the closeout's draft. The wait is idle time only while nothing of the run is
  working (`limits.md`, "The ceiling").
- **What comes back.** Something to fix that stays inside the design is work for the plan
  that owns it. If it moves only what a person judges (a level, a colour, a timing, a
  default, a word) and the gate passes, it goes in with no round, and the Reviews table
  says it was made after the last round and seen by none (`limits.md`, "The review
  count"). Anything more is a product change after the last round and needs a round. The
  reserve is not for this (it is for a blocker the confirmation left open), so the round
  is the operator's to give: ask for it in the same exchange, with what it would take.
  Something that changes what was agreed is a design change request (SKILL.md section 8). After a change, the operator tries the new candidate only if they ask to.

## Lessons for the next run

A run closes its incidents in its own `AGENTS.md` and run log, which the next build does
not read. A harness refusal met and worked round on the first build was met again on the
sixth; one build's cure for evidence that went stale at every plan closure was missed by
the build made the day after; the same shell fault was recorded on five builds. So the
closeout hands on what it learned.

- **Write them down.** Under "For the next run" in the run log's closeout: what a later
  run should do differently, one line each, with the incident or decision it comes from.
  Only what would change what a run does. Not this build's own defects, and not what the
  skill or the local notes already say.
- **Mark each one** "machine" (a tool's quirk, what a version really does, what this
  machine refuses) or "run" (how a build is conducted: a brief that lacked a line, a step
  taken in the wrong order, a rule that words did not hold).
- **Append them to the lessons file** the local notes name, under a heading with the
  build's name and the date. With none named, leave them in the closeout and say so in
  the closing report. The local notes name it, as they name the review folder, and that
  is what lets a run write to it outside the build folder: it is appended to and never
  rewritten, only by the orchestrator, and it holds nothing private (no account or
  machine name, no path under a home folder; `briefs.md`, "A private string is never
  written down").
- **Read it at the start** (SKILL.md section 1), whole. An entry is one run's report and
  not a rule: follow it where it fits, carry the "machine" entries into the new build's
  `AGENTS.md` tagged as observed on a neighbouring build, and put the "run" entries that
  apply into the briefs you write.
- **It is a queue, not a second rule book.** The operator moves what has proved itself
  into the local notes or the skill and clears it from the file. Say in the closing
  report how many entries the file holds when it is long, so that they know to.

## After the release

The run ends at the tag. From there the profile says commits and pushes are made only
when the operator asks, the review count is spent, and what was agreed has been
delivered. What the operator asks for next is new work at their word. Ten of the first
thirteen builds had some within two days, and each run made up its own form for it. This
is the form.

- **Their words open it.** Record the request word for word, with the time, under "After
  the release" in the run log. A request that changes an agreed row is a design change
  (`DC-nn` and a new design tag) as during the run; the operator raised it, so there are
  no options to put unless something has to be chosen between.
- **A plan owns it.** A change to the product reopens the plan that owns the paths (`done`
  back to `in-progress`, a new milestone). Work with paths of its own (a showcase film, a
  public release) gets a new plan with the next number. `plans-check --unowned` still
  passes, and commits still carry their owner's id.
- **Say what it will take before starting**, in one message: what will change, the
  version it becomes, whether a review round is part of it, and what waits for their word
  (the commit, the tag, the push). Ask only what you cannot choose; then do it.
- **A round, or not.** No count is agreed any more, so it is said each time. Propose a
  round for a change to how the product behaves or to anything a commitment's check
  reads. Propose none for a tuning a person judges (a level, a colour, a default, a
  word), for a change to documents alone, and for a repair to a check that is shown by a
  test which fails once and then passes. Whichever it is, the entry says "reviewed by"
  with the model as it reported itself, or "seen by no round".
- **The version.** A repair or a tuning is a patch (`v1.0.1`); something the user could
  not do before is a minor version (`v1.1.0`). An earlier tag is never moved. The release
  file is put in its place before the gate runs, as at the first release.
- **The gate, always.** The gate and the release checks run over the commit that is
  tagged, whatever the size of the change. A check the change makes untrue is brought up
  to date by its owner, and a repair brings its one case (`limits.md`, "The check
  budget").
- **A candidate the operator is still judging stays out of history**: in the working
  tree or an ignored folder, with its copies for them made outside the tree. The commit,
  the tag and the push each wait for their word unless the request already gave it
  ("release it", "commit and push").
- **The record.** One entry under "After the release" for each version or piece of work:
  the request, what changed, what was verified and how, what was not, who reviewed it or
  that nobody did, the tag. The closeout above it is left as written: it says what was
  known at the release. The README and the build page are brought up to date where a
  number or a limit in them changed. With the evidence harness, later evidence is a
  supplement (`evidence-harness.md`, "After the release").
- **An incident after the release is still an incident.** It gets its row, and its line
  for the next run.

## Going public

Nothing is made public by a run. When the operator asks afterwards it has been the same
work every time, and each of the builds that went public worked it out afresh. Do it as
a plan of its own, which owns the licence file and the publishing workflow, in this
order, and stop for the operator's word where a step says so.

1. **Ask what only they can say**, in one call: the licence; whether the history goes out
   as it is (the run log holds times and usage and cost figures); whether a site should
   serve the build; anything the public pages should leave out.
2. **Scan all of what would be published**: every commit reachable from any ref, every
   tag, text and binary files alike. One build published a home-folder path inside a
   packed scene file that a scan of text files had passed. Look for the machine's name,
   the account name, paths under a home folder, private network names and addresses, and
   credentials, and report a hit by file and line, never by its text. A hit in the
   history is the operator's to decide: publish it as it is, or publish a new repository
   without the history. Pushed history is not rewritten.
3. **The licence file** the operator chose, and the README's licence section. Material
   from others keeps its own terms, and the notices say so.
4. **The README is already a showcase** (`plans.md`, "The README and the build page"). It
   gains the link to the site once the site answers, and not before.
5. **A site**, where the build has something a browser can open: a workflow that
   publishes the committed release file as it is and rebuilds nothing, so that the site
   changes only when the release file does. A host may refuse a site for a private
   repository on the operator's plan. That is a question for the operator (make the
   source public, publish a separate repository that holds only the built file, or have
   no site) and never something to work round.
6. **The profile** (`docs/GOVERNANCE.md`): that a push now publishes, who pushes, and the
   date. Hooks older than the kit's current version are brought up to date first.
7. **Show the operator what a public reader would see, and wait** for their word on each
   of: the commit, the push, the change of visibility, the site.
8. **Afterwards, read it back without a credential.** The site returns the committed
   release file byte for byte; the README's pictures and links resolve. Offer protection
   of the main branch against force-push and deletion, and propose the line for the
   operator's workspace notes.
9. **Record it** as a design change where "nothing public" or "no licence" was an agreed
   row, and as an entry under "After the release".
