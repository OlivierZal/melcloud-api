# Lint, types and tests: the record

The dated record behind `.claude/rules/code-style.md`. A rule says what holds
now; an entry here says what was measured, and what was refused, on its
day. When the two disagree, the rule is right and this file is history.

## Lint

- Code adapts to the rules, never the reverse. Never add a disable — not
  inline, not through config options or ignore regexes: refactor until the
  rule passes (rename the binding, drop the unused parameter, restructure
  the seam). Existing disables are debt: remove them when touching the
  code they guard, never replicate them.
- The only tolerated exceptions are protocol- or rule-pair-imposed, each
  documented with a `-- reason`: bitfield operators, parse-boundary
  casts, wire-imposed single-letter keys, namespace
  merging over type-only packages, and synchronous mocks of async
  contracts
  (`promise-function-async` autofixes the `Promise.resolve` escape back
  to `async`, then `require-await` fires). The TC39 decorator
  protocol keeps the `files`-scoped exceptions in `src/decorators/**`:
  the `this` rule-off (there is no class body to put `this` in) and the
  `_context` unused-parameter pattern (the context parameter pins the
  decorator kind at type level even when unused — do not remove it).
- A config-level `'off'` with a one-line reason is not a disable: it
  is the triage ledger for opt-in rules that were evaluated and
  refused (tool-ownership overlap, platform floor, absent domain).
  Disables suppress an adopted rule; ledger entries record a verdict —
  re-evaluate one when its stated reason expires (target bump, new
  tooling).
- Zero-warning policy: every enabled rule is at `error`.
- All-type exports hoist the keyword (`export type { A, B }`); mixed
  exports keep inline `type` specifiers, mirroring the
  inline-type-imports style. No shipped rule enforces the export side
  (`consistent-type-exports` tolerates inline specifiers once present;
  `import-x/consistent-type-specifier-style` covers imports only): the
  convention is maintained by hand, in review — a bespoke
  `no-restricted-syntax` selector for it was removed by decision
  (2026-07-28).
- Metric caps (`complexity`, `max-depth`, `vitest/max-nested-describe`)
  hold a stated bound (McCabe's 10, three levels of nesting), never a
  ceiling measured on this code: exceeding one means refactor, not bump.
  A stricter option is taken on the practice it holds and the code adapts
  in the adoption that brings it; an instrumented run measures what that
  costs and decides nothing (the criterion configs' CLAUDE.md states).
- Config comments are sober: one short line, only for non-obvious
  constraints (ownership by another tool, ordering, Node-version gates,
  stated bounds).

## TypeScript & docs conventions

- Tool ownership: prettier = formatting, perfectionist = all sorting,
  `@typescript-eslint/naming-convention` = naming, import-x = imports,
  jsdoc plugin = doc comments on `src/**`.
- `readonly` on array parameters only when omitting it causes a type error
  — lean signatures over defensive typing for internal code.
- TSDoc (`flat/recommended-tsdoc-error`): documented functions need
  `@param name - Description.` for every parameter, `@returns` for
  non-void, `@template` per generic, `@throws` where relevant; no blank
  line between the description and the first tag. One-liner `/** … */` is
  fine for consts, types, and schemas.
- `src/temporal.ts` is the only sanctioned `temporal-polyfill` entry point
  (enforced by `no-restricted-imports`).
- Tests import vitest APIs explicitly (no globals) and use `it` inside
  `describe`, `.each` for tables, `describe(fn)` function titles.
  `toStrictEqual` compares the `cause` of an error only when the
  EXPECTED one carries a cause (vitest 5.1.2, read in its
  `isErrorEqual` on 2026-12-23): that an error has NO cause is asserted
  by reading `cause`, and that a failure is kept as it is by `toBe`.
  Boolean names take a semantic prefix (`is`, `has`, `should`…); `device`
  is the one sanctioned exception (its `false` is a sentinel, not a flag).
