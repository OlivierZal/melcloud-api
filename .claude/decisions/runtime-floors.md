# Runtime floors: the record

The dated record behind `.claude/rules/runtime-floors.md`. A rule says what holds
now; an entry here says what was measured, and what was refused, on its
day. When the two disagree, the rule is right and this file is history.

- Shipped regexes stay on the `u` flag, and the reason outlives the
  firmware gap that first surfaced it: the consuming apps bundle this
  package into their PHONE WEBVIEWS. `/constants` and `/protection`
  are imported for values, not types, and esbuild inlines them —
  `coolingMin:16` sits in com.melcloud's shipped widget bundle — so
  every `src` module is a candidate for the worst webview engine the
  Homey mobile app admits: iOS 16.4's WebKit (its App Store minimum,
  read 2026-08-11), which predates the `v` flag. Under the apps'
  sub-es2024 esbuild target an escaped `v` literal ships as a
  `new RegExp` call and throws at runtime inside the feature that
  runs it — the parse-time crash of incident 45.x was this library's
  tsc output on device Node, a different path. No Homey update lifts
  that floor; the App Store minimum reaching 17.4 re-opens es2024.
  Scoping the rule to the reachable subset would drift with every
  import change, so the overlay pins `require-unicode-regexp` to `u`
  across all of `src`. The FULL es2023 floor (`webviewFloorBlock` —
  no `Object.groupBy`/`Map.groupBy`, no iterator helpers) applies on
  top of that to the browser-reachable closure alone: the flat subpath
  modules plus their value-import closure, held against drift by
  `tests/unit/webview-floor.test.ts`, which recomputes the closure and
  fails in both directions. Two answers are compared there, each from
  the tool that owns it: the lint says which files it floors,
  TypeScript which modules a file takes a VALUE from, by an import, a
  re-export or a dynamic import, in whatever directory it lands. An
  `import type` or `export type` declaration erases and is free; an
  inline `type` specifier is not, its statement stays. A package is
  not followed, being its own repository's to floor (`temporal.ts`
  re-exports the core's `/temporal`, on the floor there). Until
  2026-12-23 the test read the flat `import` statements alone, by
  regex, and the list as text, whether the lint applied it or not:
  `utils.ts` took `HOURS` and `ok` through the `types/` barrel unseen,
  so that barrel, `hour.ts` and `result.ts` were reachable by a value
  and linted for Node alone. Nothing of them was in a page (esbuild
  drops what no export touches, measured that day) and nothing in them
  was above the floor; the three joined the list. A value re-export
  added to the `types/` barrel now brings its module onto the floor
  with it. The test loads the lint's config, so it needs the install
  floor like the lint does.
  Node-only layers (facades, entities, HTTP, observability) keep the
  modern-API freedom the device Node allows.
