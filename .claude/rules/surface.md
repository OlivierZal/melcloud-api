---
paths:
  - 'src/*.ts'
  - 'src/facades/classic-manager.ts'
  - 'src/types/ids.ts'
  - '/package.json'
  - 'tests/types/**'
  - 'tests/unit/export-map.test.ts'
---

# The published surface

The record is `.claude/decisions/surface.md`.

- Every flat module the root barrel re-exports has a subpath of its own,
  held one to one by `export-map.test.ts`: the root barrel reaches the
  HTTP stack, so a web page cannot take a value through it. Only reaching
  that stack bars a subpath, never importing a sibling.
- The directory barrels have no subpath. The test pins their list, so that
  a new one forces the decision.
- `/classic` and `/home` re-export the root's `Classic*` and `Home*` names
  without the prefix.
- The four decorators are internal: they bind to this library's own
  classes.
- The id schemas are not exported, so that no id is branded outside.
- A breaking change too small for a major waits in the record, under
  "Waiting for the next major". Nothing waits today.
