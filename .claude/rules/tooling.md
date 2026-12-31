---
paths:
  - '/package.json'
  - '/package-lock.json'
  - '/.nvmrc'
  - '/tsconfig*.json'
  - '/{eslint,vitest}.config.ts'
  - '/typedoc.config.js'
  - '/sonar-project.properties'
  - '.github/**'
---

# Tooling and workflows

The record is `.claude/decisions/tooling.md`.

- `.nvmrc` is the Node the family is developed on, `26`, decided in configs.
  It says nothing of the Homey's, Node 22: `engines` states that one, and
  the Node 22 leg of the CI is alone in testing on it.
- An overlay (`eslint.config.ts`, `vitest.config.ts`, the tsconfigs) keeps
  this repository's own verdicts alone, and the record lists every one of
  them: count them again when one changes.
- `typedoc.config.js` stays JavaScript: typedoc ignores a `.ts` config
  without a word. A symbol forwarded from the core renders the core's own
  comment, so a `{@link}` that cannot resolve here is fixed in api-core.
- `build` empties `dist` before it emits, in the same script: `tsc` never
  deletes, and `files` ships that folder.
- Every workflow is a stub over configs' reusables. The npm pin and every
  `uses:` ref carry one version and move in the same commit.
- After an adoption of configs, dispatch `docs.yml` with `dry-run: true`
  and watch the build half: it is the only rehearsal of the release path.
- `Test (Node latest)` stays out of the required checks.
