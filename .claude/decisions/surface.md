# The published surface: the record

The dated record behind `.claude/rules/surface.md`. A rule says what holds
now; an entry here says what was measured, and what was refused, on its
day. When the two disagree, the rule is right and this file is history.

## Subpaths, namespaces and internals

- Every FLAT module the root barrel re-exports earns its own subpath in
  the `exports` map, and `tests/unit/export-map.test.ts` holds that 1:1.
  The barrel reaches the HTTP stack, so a browser bundler resolving a
  VALUE through it fails on `undici`'s `node:` builtins (measured: 118
  errors); a consumer that cannot reach a published symbol copies it
  instead, which is the drift these subpaths exist to prevent — and the
  copy surfaces only later, at the cost of a release plus an adoption
  round everywhere, which is what the missing `/protection` cost. A
  subpath does NOT widen the API: the barrel already exports those
  symbols, so it only restores reach where the barrel cannot load. The
  criterion is the EMITTED closure, not the absence of edges —
  `/temperature-range` reached `utils` until 60.0.0 (through
  `enum-mappings`, for `rangeForClassicMode`) and bundled to 2 052 B:
  esbuild shakes out what no export touches. What forecloses a subpath
  is reaching the HTTP stack, never importing a sibling. Directory
  barrels (`errors/`, `types/`, `http/`…) are exempt by verdict, not by
  oversight: they are grouped surfaces rather than leaves, and none has
  been needed from a browser — the test pins their set so a new one
  forces that decision. `./package.json` is published too: an `exports`
  map otherwise hides the manifest from the tooling that reads it.
- `/classic` and `/home` are the two NAMESPACED barrels, not flat
  modules: each re-exports the root's `Classic*` or `Home*` symbols with
  the prefix stripped, so `import * as Classic from '…/classic'` reads
  `Classic.API`, `Classic.FanSpeed`. That is their whole reason: a
  modern alternative to a TypeScript `namespace`, which this repo could
  not use for values anyway (`erasableSyntaxOnly`).
  The README shows the usage only (owner's rule, `process.md`): the reason
  lives here.
- The four SDK-internal decorators (`classicUpdateDevice`,
  `classicUpdateDevices`, `fetchDevices`, `syncDevices`) are NOT
  public since 56.0.0, by verdict: they bind to SDK internals
  (`classicUpdateDevices` takes `this: ClassicZoneFacade`,
  `fetchDevices` binds an explicit refresh callback typed against the
  host class), no repo in
  the family ever applied one, and typedoc already hid their option
  types (`UpdatePatchKind`) as wiring consumers never call.
  `src/decorators/index.ts` stays the internal barrel; the root and
  namespace barrels no longer re-export it, `export-map.test.ts` no
  longer exempts it, and there is no `Decorators` docs category.
  heatzy-api's twin export (`setting`/`syncDevices`/`updateDevice`)
  crosses in the same wave — the removal had to cross both twins at
  once.

## The facade manager

`ClassicFacadeManager.get` ships the typed required overloads,
`get(): null`, and ONE optional catch-all (`get(instance?: ClassicModel):
ClassicFacade | null`) — the shape the Home and heatzy managers had too
until 60.0.0 and heatzy-api's paired major dropped their `get(): null`
rung (one model class each, and their only production caller
null-checks the registry lookup first); the Classic manager keeps its
rung because its own `getById` feeds `get` the registry lookup's
`undefined`. The four typed optional mirrors it carried until 57.3.0
were cut as a BREAKING change (a caller holding `ClassicDevice<T> |
undefined` now reads `ClassicFacade | null` and narrows itself); no
family consumer held one — com.melcloud resolves by id through
`getById`. Owner's call 2026-09-14, cut alone rather than parked for a
bundled major.

## 60.0.0 — shipped 2026-10-14

Each item below was confirmed on `main` by an independent reading
(consumer grep over the eight repositories, behaviour trace, recorded
decisions): zero production hits outside this package, and each is a
semver major because it narrows or removes a published type or option.
None justified a 60.0.0 on its own — a major for nothing is the cost
this ledger refuses — so they rode the major together. The verdicts:

- **`ClassicAPIConfig.shouldVerifySSL` and `undici` — shipped in
  60.0.0** (the lead item). A TLS kill switch left a library that
  handles account credentials, and `undici` left the whole dependency
  tree (api-core does not carry it). Added deliberately in 5dd3293
  (2024-05), never asserted, never passed by a consumer; the sanctioned
  seam for a self-signed proxy is `transport: new HttpClient({
dispatcher })`.
- **Branded ids, made real — shipped in 60.0.0** (direction set by the
  owner, 2026-10-14: a brand is TypeScript's strength when it verifies
  something). A brand is minted in ONE place, the zod schema that reads
  the id off the wire: `ClassicAreaIdSchema` and its three siblings in
  `validation/schemas.ts` (`z.number().brand<'AreaID'>()`), seated in
  the `/User/ListDevices` schema's device header, building, floor and
  area entries — so the listing now validates the floor and area id
  fields and `Name` it reads, where it validated only the building's.
  `ClassicAreaID`/`ClassicBuildingID`/`ClassicDeviceID`/`ClassicFloorID`
  are `z.infer` of those schemas; the wire types, the models
  (`BaseModel<TId>`, `ClassicModel` the discriminated union), the
  facades (`id: T['id']`) and the registry's relationship indexes carry
  them, and the six lookups take them again (59.7.0's widening to
  `number` was the compatible step). Zero cast in `src` and `tests`: the
  `toClassic*Id` helpers, their `no-unsafe-type-assertion` block and
  the `__brand` lint exemption are gone; the fixture factories take
  plain numbers and mint through the schemas (`classicBuildingId(1)` is
  `ClassicBuildingIdSchema.parse(1)`). HOST-FACING lookups stay
  `number` — `getById` on the four collections, the manager's
  `getById`, `getErrorLog(query, deviceIds)` (so
  `ClassicErrorLogPostData.DeviceIDs` is `number`),
  `ClassicGetDeviceDataParams` — because a Homey device stores a plain
  number and a branded id is assignable to `number`; a host that holds
  a number reaches the entity by id and reads the brand off the model.
  The schemas stay out of the package exports (typedoc lists them as
  intentionally not exported) so no id can be minted outside the SDK.
- **`getTiles` flat shapes — shipped in 60.0.0**: one signature per
  layer, `ClassicTilesData`/`ClassicTilesPostData` non-generic, the
  `as` and its `mapResult` gone (0 callers in the family; the narrowed
  `SelectedDevice` was unsound in the not-in-zone branch).
- **`rangeForClassicMode` deleted — shipped in 60.0.0**: the Classic
  ATA facade calls `rangeForHomeMode(bounds, operationModeFromClassic[mode])`
  as the Home facade does (same result for the four input classes).
- **`HomeBaseDeviceFacade.clampValues` abstract — shipped in 60.0.0**:
  both Home types implement it; the 49.2.0 "type with no bounds to
  enforce" was the ERV, a Classic type.
- **`ClassicArea` without its phantom `T` — shipped in 60.0.0** (and
  `syncArea`; `ClassicAreaData` no longer extends `ClassicFloorData`,
  whose `ID` is a floor id).
- **`HomeFacadeManager.get(): null` rung — shipped in 60.0.0**, with
  heatzy-api's `FacadeManager.get` ladder in the paired release: the
  only production caller null-checks the registry lookup before calling.
- **Kept, not removed**: `TransportConfig`'s `{ timeoutMs }` arm. It is
  the deliberate successor of `requestTimeout` (PR #1477), and its
  removal would leave no public way to tune the timeout, the base URL
  being module-private. Documented in the README instead (59.7.1).

## Waiting for the next major

A breaking change that does not justify a major on its own is written
here and rides the next one. Nothing waits: 64.0.0 took the last two
(`ClassicAPI.getGroup()`, and the Home temperatures that read `0` when
the listing does not carry them, `null` since).
