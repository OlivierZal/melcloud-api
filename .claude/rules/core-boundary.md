---
paths:
  - 'src/{errors,http,observability,resilience}/**'
  - 'src/api/{base,types}.ts'
  - 'src/decorators/index.ts'
  - 'tests/helpers.ts'
  - 'tests/unit/{base-api,decorators,errors,type-helpers}.test.ts'
---

# The boundary with api-core

The record is `.claude/decisions/core-boundary.md`.

- What stays here: the wire types and schemas, the facades, the secret
  keys, the `Result` boundary (`requestData`, `safeRequest`,
  `classifyError`), `ensureAuthenticated`, `isRateLimited` and the labels
  `[Classic]` and `[Home]`. Everything else is a mechanism of the core.
- The transport check binds this repository's `HttpClient`, never the
  core's: a bare core client knows none of our secret keys. `BaseAPI`
  hands the bound `redaction` engine to `super()` for the same reason.
  `base-api.test.ts` fails without either.
- `classifyError` keeps the thrown error on `cause` in every failure it
  describes. `not-found` alone has none: nothing was thrown.
- A failure line goes through `logFailure`. Never spell a chain of causes
  here.
- An error class extends the core's through the package's name, never
  through `src/errors/index.ts`: that is a cycle at load.
- The suites here pin what is ours: the keys, the wiring, and that a
  re-exported class is the core's own. They never re-test the core.
- Test doubles come from `@olivierzal/api-core/testing`, which needs
  `vitest` among our devDependencies. `tests/helpers.ts` keeps `okValue`
  and `matchObject`.
