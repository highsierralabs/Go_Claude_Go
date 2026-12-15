# Product name

<!-- The form of a build's README: a showcase of the product, for someone who has never
seen it. The rules are in the skill's references/plans.md, "The README and the build
page". Replace every line in angle brackets, leave out a section that does not apply,
and delete these comments. The record of the build goes in docs/BUILD.md, not here. -->

**<The way in, on one line. With a site: a link, "Open the app", and "it runs in your
browser, with nothing to install". With no site: the release file's path and the one
action that opens it.>**

<One paragraph in a user's words: what it is, what you see, and the one thing that makes
it worth opening. No stack, no build, no task names.>

<The lead picture: the product at its best, in one still. With a site, the picture is a
link to it.>
![What the picture shows](docs/screenshots/lead.jpg)

<A grid of four to six more stills that show the range: different modes, looks and
viewpoints, never six of the same.>

| | |
|---|---|
| ![What it shows](docs/screenshots/one.jpg) | ![What it shows](docs/screenshots/two.jpg) |
| ![What it shows](docs/screenshots/three.jpg) | ![What it shows](docs/screenshots/four.jpg) |

## What it does

<Six to ten bullets, each opening with a bold phrase, by what a user gets and not by how
it is made. Every number is true of the release file.>

- **<A feature>:** <what it gives you.>
- **<Another>:** <what it gives you.>
- **<Its form>:** <one file of so many kB with no library, works offline; or whatever is
  true of how it ships.>

## How to use it

<The moving picture, where the machine has a tool to make one: the product in use with the
controls hidden, and a line under it saying what is shown.>
![What the moving picture shows](docs/screenshots/in-use.gif)

<Tables read from the product's own code at the release, not from the design: every
gesture, then every key.>

| Do this | To |
|---|---|
| <Drag (mouse, or one finger)> | <What it does> |

| Key | What it does |
|---|---|
| `<key>` | <What it does> |

<Where the rest of the controls are, in a sentence, with a still of them. On a phone, where
they go.>
![The controls](docs/screenshots/controls.jpg)

<!-- Here: a short section for anything this product does that a user would ask about
before trusting it or sharing it. What happens to the microphone's sound or a chosen file;
what a shared link holds; what is kept on the device. Say plainly what leaves the page, or
that nothing does, only as far as it was checked. Leave it out when there is nothing. -->

## Good to know

- <What it needs: a browser feature, a device, a permission. What it does without it.>
- <The limits a user will meet in the first minutes, one a bullet, three or four at most.>
- <What it was built and checked on, and what has not been verified on real hardware.>
- Every known limit is listed in [docs/BUILD.md](docs/BUILD.md#known-limits).

## Under the hood

<One paragraph: the stack in a sentence and the one idea that makes it work.> The stack,
the build commands, what was checked and by whom, and the design are in
[docs/BUILD.md](docs/BUILD.md), [architecture.md](architecture.md) and the
[run log](docs/RUN_LOG.md).

## Build cost

<Written by the orchestrator at the closeout, from the run log and the cost tool. Until
then this section holds the one line "Filled in at the closeout.">

Built on <date> by an autonomous run of the go-codex-go skill in Codex.

| | |
|---|---|
| Time | <h min> from the brief to the release, <h min> of it active |
| The operator's part | <n> questions answered and the design approved; <nothing after that, or what> |
| Agents | <the orchestrating model>, with <n> subagents on <models>; reviewed by <tool and model> in <n> rounds |
| Output | <output tokens and API responses, with any omissions, or "not available"> |
| Metered cost | <"not metered" unless a run-specific money meter exists, then give the reading and coverage> |

The breakdown by agent and by stage, and how to read these figures, is in
[docs/BUILD.md](docs/BUILD.md#build-cost).

## License

<Only what the operator chose: the licence and a link to its file, then where the
third-party notices are and whether anything from a third party ships in the product.
With no licence chosen: "No licence has been chosen for this repository yet.">
