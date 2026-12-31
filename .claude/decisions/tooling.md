# Tooling and workflows: the record

The dated record behind `.claude/rules/tooling.md`. A rule says what holds
now; an entry here says what was measured, and what was refused, on its
day. When the two disagree, the rule is right and this file is history.

## Commands

- `npm run lint` / `npm run lint:fix` — ESLint (runs with an 8 GB heap).
- `npm test` / `npm run test:coverage` — vitest; coverage must stay at 100%.
- `npm run typecheck` — the native TypeScript 7 compiler, reached by its
  explicit path `node ./node_modules/@typescript/native/bin/tsc`; covers
  `src`, `tests` and the `*.config.ts` files (tsconfig `include`) — only
  `typedoc.config.js` stays outside it (JSDoc-typed under `@ts-check`;
  the lint still covers it). Official 6/7 side-by-side layout: the
  `typescript` name aliases `@typescript/typescript6` (the TS6 JS API)
  for the tools that import it (typedoc, typescript-eslint), while
  `@typescript/native` is the native 7.x compiler running typecheck and
  build. TypeScript 7.1 ships its programmatic API, which typescript-eslint
  reaches only through an experimental backend: its packages and typedoc
  still declare a TypeScript 6 peer, so the alias stays until they move.
  Never shorten the path. Not because a bare `tsc` runs the wrong
  compiler today:
  re-measured 2026-11-22, in this tree and in fresh installs under npm
  10.9.8 and 11.20.0, `.bin/tsc` is the native 7.x compiler and `tsc6`
  the only shim of the TypeScript 6 compat package (it was the other way
  round when the layout was adopted, in August 2026). Two installed
  packages declare a `tsc` bin, `@typescript/native` and
  `@typescript/old` (the TypeScript 6 the compat package depends on),
  and npm gives the shim to one of them: the explicit path names the
  package the script means, so a layout change fails loudly instead of
  swapping the compiler behind the shim.
- `npm run build` — purges `dist` before emitting, because `tsc` overwrites
  but never deletes: a module renamed or removed in `src` would otherwise
  survive in `dist`, and `files` ships that directory, so `prepare` would
  pack the fossil. The purge is inline rather than a `prebuild` hook so it
  cannot be skipped with `--ignore-scripts`.
- `npm run format` / `npm run format:fix` — prettier.
- `npm run docs` — typedoc. The config is `typedoc.config.js` (JSDoc-typed
  with `@ts-check`: typedoc cannot load `.ts` configs and silently ignores
  them); validation warnings fail the build. A symbol forwarded from the
  core renders under the core's own comment, so a `{@link}` in it that
  names a symbol this package does not export fails the gate here, and
  nothing local can patch it: `externalSymbolLinkMappings` is consulted
  only for TypeScript-resolved or `{@link !name}` references, and a JSDoc
  block on the export specifier is read only when the symbol has no
  comment of its own — the comment is fixed in api-core (2.3.1 did, for
  `failureCauseChain`), never worked around here. The core is NOT
  external to this reference (`externalPattern` leaves `@olivierzal`
  out, 62.2.0): the theme hides an external package's members until its
  reader ticks "External", and under the default pattern that hid, on a
  first visit, eleven of the members of each client (`authenticate`,
  `logOut`, `dispose`, `setSyncInterval`…) and every member of the
  interfaces forwarded from the core (measured 2026-11-23: 514 hidden
  members, 423 after, what is left being `Error`'s own and Temporal's).
  `LifecycleEvents` is an alias of the core's generic, which typedoc
  renders as a name and no more: TypeDoc's `@interface` tag makes it
  render the seven callbacks. `jsdoc/check-tag-names` reads that tag as
  JSDoc's (redundant in TypeScript) and has no exemption for it, hence
  the described disable around that one block.

## Tooling boundary (@olivierzal/configs)

The shared tooling lives in `@olivierzal/configs` (exact pin): the
eslint `library` preset (plugins are the package's dependencies — no
plugin devDeps here), the prettier config (`"prettier"` key in
package.json, no local file), the `tsconfig/library` base, `typedocBase`
and the vitest fragments — `swcPlugin` and `coverageDefaults` (the
`text`/`lcov` reporters and the four 100 % thresholds, spread into the
coverage block since configs 4.5.0). The overlays keep ONLY per-repo
verdicts, and this ledger names every one of them — re-count it
whenever an overlay changes:

- `eslint.config.ts`: the ignores (`coverage/`, `dist/`, `docs/`,
  `scripts/`); two `wireNamingEntries` — the PascalCase/UPPER_CASE wire
  fields, the snake_case OAuth/Home/Homey vocabularies;
  `wireNamingFiles`, the ten globs of the layers that
  speak to MELCloud (the strict core applies to the rest); the
  `classic-flags.ts` no-magic-numbers ledger; `webviewFloorBlock` over
  the fourteen-module browser-reachable closure (ten flat subpath
  modules, `utils.ts`, and the `types/` barrel with `hour.ts` and
  `result.ts`); and the `require-unicode-regexp` `u` pin over all of
  `src` (the last two are argued in `runtime-floors.md`).
- `vitest.config.ts`: the decorator transform pairing (`oxc: false` +
  `plugins: [swcPlugin]`, the shape the configs README prescribes), the
  coverage `include` (`src/**/*.ts`) and the test `include`
  (`tests/**/*.test.ts`). `clearMocks` left the ledger with vitest 5,
  which clears before every test by default.
- `tsconfig.json` `outDir`/`include`; `tsconfig.build.json`
  `outDir`/`rootDir`/`include`.
- `typedoc.config.js`: the identity (name, links, `hostedBaseUrl`,
  `categoryOrder`, `intentionallyNotExported`), the
  `externalSymbolLinkMappings` pointing core symbols at the api-core
  docs site and the `externalPattern` that keeps the core's members in
  this reference.

Do not re-declare family policy locally — a rule evaluation or version
bump happens in configs, adoption is a reviewed pin bump.
`tsconfig.json` and `tsconfig.build.json` both extend the plain
`tsconfig/library` base and keep only the path-bearing keys local
(`outDir`/`include`, plus `rootDir` on the build side): a base carrying
paths would resolve them against `node_modules`. The `-build` alias
bases configs used to ship were content-free `{ extends }` shells of
the plain ones and left with configs 5.0.0 — nothing here ever
extended them.
Ten workflows are stubs calling the family reusables in
OlivierZal/configs, pinned `@<sha> # vX.Y.Z`: `ci`, `claude`,
`claude-code-review`, `claude-issue-triage`, `dependabot`,
`dependency-review`, `pr-title`, `zizmor` (`claude-dependabot-fix` went
with configs 6.0.0, which retired that workflow and the
`.github/zizmor.yml` ignore that existed only for it — the file is back
since zizmor 1.31 for one line-scoped entry, the `claude` stub's
owner-gated `issue_comment`; the home-made
`audit` workflow is gone — `dependency-review` replaced it with configs
3.1.0, 2026-08-10) and, since configs 5.0.0, `docs` and `publish` over
`reusable-docs.yml` / `reusable-publish.yml`. The caller keeps the
`release` trigger and the grants the called jobs need (docs: contents
read, id-token write, packages read, pages write; publish:
attestations write, contents read, id-token write, packages write —
the `github-pages` and `npm` environments travel inside the
reusables), and `docs` keeps a `workflow_dispatch` with a boolean
`dry-run` input: the one rehearsal a release-only path gets, it runs
the build half on the reusable and skips the deploy — dispatch it once
after each configs adoption, before any release. The composite action
`.github/actions/setup-node-and-install` is gone since the configs
6.1.0 adoption: the called jobs reach configs' own copy through
`$/`, GitHub's self-repository syntax (the repository that defines the
workflow, at the running commit; GitHub.com only, runner 2.336.0 or
newer), and it
passes `npm-token` on both installs (the configs dependency lives on
GitHub Packages, where even reads need auth). The zizmor
`use-trusted-publishing` ignore that excused the local publish step
left with the step — the reusable's ignore lives in configs.
`.nvmrc` is the INSTALL floor, derived in configs from the tree it
imposes on every consumer (22.23.0 today, from `eslint-plugin-es-x`'s
`^22.23.0 || ^24.18.0 || >=26.4.0` — configs 7.0.0 declares the same
range as its own `engines`; `eslint-plugin-package-json`'s
`^22.22.2 || >=24.15.0`, the previous binding floor, is now the looser
one); it is not `engines`, which stays at the device floor (22.20 —
what the code needs where it runs). It moves with a configs adoption
that re-derives it, never by hand.

`.nvmrc` stopped naming a floor on 2026-12-31: it is the Node to develop
on, 26, decided in configs, whose record on dependencies has the reasons
and the measures. `engines` did not move, and `dist` comes out the same to
the byte on 22.24.0 and on 26.15.1.

## The pipelines

- GitHub merge queue is impossible here: the feature is gated on
  ORGANISATION ownership and this repo is user-owned (verified 2026-08
  against the docs source). The workflows therefore declare no
  `merge_group` trigger — an event that cannot fire needs no handling,
  and "inert but harmless" is not a reason to keep configuration.
  Dependabot PRs auto-merge via `gh pr merge --auto`.
- The docs site deploys only on release or `gh workflow run docs.yml`;
  `gh workflow run docs.yml -f dry-run=true` builds it on the reusable
  without deploying (the rehearsal to run once after each configs
  adoption).
- CI: `Test (Node latest)` is `continue-on-error` by design — keep it out
  of required status checks. Sonar coverage runs on the `22` leg only.
