---
paths:
  - 'src/**/*.ts'
  - '/eslint.config.ts'
  - 'tests/unit/webview-floor.test.ts'
---

# Runtime floors

The record is `.claude/decisions/runtime-floors.md`.

- Regexes stay on the `u` flag in all of `src/`. com.melcloud bundles this
  package into its web pages, whose oldest engine, the WebKit of iOS 16.4,
  predates `v`: such a literal throws once its feature runs.
- The flat subpath modules, with what they take a value from, also keep to
  es2023 APIs: `WEBVIEW_FLOOR_FILES` in `eslint.config.ts`. The suite
  computes that closure again and fails when the list drifts either way.
  An `import type` is free; an inline `type` specifier is not, its
  statement stays.
- Every other module runs on Node alone, and may use what Node 22.20 has.
