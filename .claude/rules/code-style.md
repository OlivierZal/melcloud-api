---
paths:
  - 'src/**/*.ts'
  - 'tests/**/*.ts'
  - '/eslint.config.ts'
---

# Lint, types and tests

The record is `.claude/decisions/code-style.md`.

- The code adapts to the rules. Add no disable, inline or through an
  option: refactor until the rule passes. Those that stand each state a
  protocol or a pair of rules that imposes them; remove one when you touch
  the code it guards, and never copy it.
- A metric cap holds a stated bound. Past it, refactor; never raise it.
- Hoist the keyword when every export is a type (`export type { A, B }`),
  and keep it inline in a mixed export. No rule holds this.
- `readonly` on an array parameter only when leaving it out fails to
  compile.
- `toStrictEqual` compares an error's `cause` only when the expected one
  has a cause. Assert that there is none by reading `cause`, and that a
  failure is kept as it is with `toBe`.
- Under fake timers, route `Temporal.Now` as well, through
  `mockTemporalNowInstant` or `mockTemporalNowZoned` of
  `@olivierzal/api-core/testing`. A runtime that ships `Temporal` keeps
  reading the real clock otherwise: such a suite passes on Node 22 and
  fails on the latest one.
