# CLAUDE.md

Typed client for the two clouds of Mitsubishi Electric, MELCloud
(Classic) and MELCloud Home, published to GitHub Packages as
`@olivierzal/melcloud-api`. Its hosts are the Homey app `com.melcloud`
and the connector `melcloud-mcp`, which pin it exactly.

ESM only. The code runs on the Homey, Node 22.20 or later (`engines`),
and its flat modules also reach the web pages of the phone app. `.nvmrc`
names a newer Node, the one the tooling needs. `erasableSyntaxOnly` is on:
no enum, no parameter property, no namespace that exists at run time.

## Commands

Run the full suite before any push. Read the exit codes: never judge a
check through `tail` or `grep`.

- `npm run typecheck`
- `npm run lint`, `npm run lint:fix`
- `npm run format`, `npm run format:fix`: Prettier, which ESLint does not
  cover.
- `npm run test:coverage`: 100 % on the four axes.
- `npm run docs`: typedoc, which fails on a warning.
- `npm run lint:package`: a build, then `publint --strict`.
- One suite: `npx vitest run tests/contracts/session-lifecycle.test.ts`.

The scripts name the compiler by its path,
`node ./node_modules/@typescript/native/bin/tsc`. Never shorten it to
`tsc`: two installed packages declare that bin, and the path says which
one is meant.

## Always

- The wire is MELCloud's. Quote its names verbatim, keys and values alike,
  and state no fact about it without what it rests on: a dated
  measurement, or "not measured".
- An investigation reads. A write to a real unit takes the owner's go, and
  nobody signs in with a wrong password to see what happens: it counts
  against somebody's account.
- A write to a MELCloud Classic unit is one request, and nothing reads
  around it to confirm it.
- A log line names a unit by its type and id, never by a string its owner
  typed: diagnostic reports end up in public issues.
- A mechanism (session, retries, HTTP, redaction, timers) belongs to
  `@olivierzal/api-core`. It changes there, and arrives here as a release
  and a reviewed pin bump.
- `heatzy-api` is the twin of this library on another wire. A fix to one
  asks the question of the other the same day, and the answer is read in
  its code, never assumed.
- Version by the contract, not by who uses it: a changed public shape is a
  major even when both hosts already comply.
- README.md speaks to the package's user: what it gives, how to install
  it, how to use it, with examples that compile. How it is built, and
  why, goes under `.claude/`; the workflow, in CONTRIBUTING.md.
- CHANGELOG.md takes an entry for every change a host can see.

## Process

- `main` takes pull requests only, squashed. The title is the commit that
  lands, so it follows Conventional Commits.
- A change updates its companion docs in the same pull request: README.md,
  CONTRIBUTING.md, SECURITY.md and the doctrine files below.
- After a push, follow the pipelines to their end and act on the result:
  rerun an infrastructure failure, fix a real one.
- Every review thread, Copilot's or a person's, ends resolved: a code
  change when the point holds, a reasoned reply when it does not. Check a
  claim against its source before acting on it either way.
- Merge by hand, on the final head, once every check is green, Sonar
  shows no open issue and no duplicated line, on the new code and on the
  whole project alike, and every thread is settled. Never arm auto-merge
  on an authored pull request: only the Dependabot lane does.
- A rule about lint, tsconfig or the shared workflows changes in
  `@olivierzal/configs` and arrives here as a reviewed pin bump.

## Where the rest lives

`.claude/rules/` holds the rules of one area each. A file there loads by
itself when a file its `paths` name is read. Read it yourself before
planning or reviewing a change in its area.

- `session.md`: refused sign-ins, what ends a session, the registry hooks.
- `writes.md`: `EffectiveFlags`, the snapshot, the setpoints.
- `groups.md`: zones, merged houses, the failures of a combined write.
- `settings.md`: frost protection and holiday mode.
- `energy.md`: energy, reports and charts on both wires.
- `clocks.md`: which clock each date is on.
- `availability.md`: `isAvailable`, the lines about a lost link, faults.
- `wire.md`: schemas, closed vocabularies, what a listing may drop.
- `redaction.md`: secret keys and personal data.
- `core-boundary.md`: what is api-core's and what is ours.
- `surface.md`: subpaths, exports, breaking changes.
- `runtime-floors.md`: what the Homey and a web page can run.
- `code-style.md`: disables, doc comments, tests.
- `tooling.md`: Node floors, typedoc, the workflows.

`.claude/decisions/` is the dated record behind them, under the same
names, with `process.md` for this file. Nothing loads it: read the entry
before questioning or changing the rule it stands behind.

`.claude/skills/release` is the release, stable or alpha, and its adoption
by the hosts. Only a person starts it, with `/release`.

A change to a rule edits its line in `.claude/rules/` and adds its dated
entry to the record, in the same pull request. This file keeps what every
session needs, under 200 lines.
