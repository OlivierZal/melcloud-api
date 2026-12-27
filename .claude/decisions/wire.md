# The wire boundary: the record

The dated record behind `.claude/rules/wire.md`. A rule says what holds
now; an entry here says what was measured, and what was refused, on its
day. When the two disagree, the rule is right and this file is history.

- Wire-format types mirror the MELCloud APIs verbatim (PascalCase fields,
  one-letter report keys); do not rename them to satisfy style rules.
  That covers VALUES as much as keys, and a rename of this SDK's own
  names must never reach a string the wire reads: the 30.0.0 rename
  that prefixed every Classic export (2026-04-16) also prefixed the
  three zone literals of `ClassicSettingsParams['tableName']`, and for
  seven months every zone-level frost-protection and holiday-mode read
  asked MELCloud for `ClassicBuilding`, `ClassicFloor` or `ClassicArea`,
  tables it does not have (restored in 61.0.0; found by reading the
  rename's diff, the tests having been renamed with the code). A test
  that pins a wire value says so (`settings-table-names.test.ts`), and
  a rename's diff is read for string literals before it lands.
- The FTC operating mode 5 is the FREEZE STAT, the frost protection of
  the installation, not a defrost cycle. This SDK named it `defrost` until
  64.0.0, and com.melcloud #1803 waited for a defrost there that no unit
  will ever show. MELCloud names it itself: `FreezeStat` in Classic's
  mode report, `FREEZE_STAT` in Home's comfort graph, and `FreezeStat` in
  Home's `/context`, captured at 0 °C outdoors (andrew-blake/melcloudhome),
  which was unknown here and read `null`. The members are `freezeStat`;
  the zone and top-level VALUE stays `'defrost'`, because Homey flows have
  it stored. A real defrost cycle is Classic's `DefrostMode` (0 normal, 1
  standby, 2 defrost, 3 waiting for restart), which goes on under any
  mode; Home reports it nowhere, neither in `/context` nor in its app.
- **A unit's capability rides a FLAG in a uniform payload, never the
  payload's shape — which is why heatzy-api's type-level fix does not
  cross here.** Every Classic ATW answers the same keys: the Zone 2
  fields are declared on all of them (`FlowTemperatureZone2`,
  `RoomTemperatureZone2`, `SetTemperatureZone2`…) and `HasZone2` says
  whether they mean anything, exactly as `CanCool`, `FPDefined` and
  `HMDefined` do for their own features. So the capability is DATA read
  per unit at runtime, and the honest expression is what this SDK
  already does: a nullable read (`zone2` answers `null` on a
  single-zone unit, `classic-device-atw.ts`) and runtime guards on the
  write path. heatzy-api 20.0.0 could put the equivalent capability in
  its TYPES — the presence derogation moved to `DeviceProFacade` alone —
  because its wire is the opposite: the KEYS and the value encodings
  differ per product generation (`cft_temp` against
  `cft_tempH`/`cft_tempL`, a label against a number), over a product
  identity resolved once at construction and already shaped as a facade
  class hierarchy. Making `HasZone2` a type here would take a per-unit
  generic over a single facade class — a far larger change than the one
  it would mirror, and one nothing has asked for. Recorded so the twin
  question is answered rather than re-opened: the fix does not cross,
  and the reason is the wire's shape.
- The Classic `/User/ListDevices` boundary DROPS what it cannot model
  and must never do so silently. The drop exists because the REGISTRY
  sync is bulk — one call carries every device of the account — and the
  schema used to validate each entry's `Type` against a closed union
  INSIDE an atomic array, so one unmodelled device failed the whole
  payload; combined with the propagating hook (`session.md`), that would have
  read as "cannot sign in at all" for every user owning a model newer
  than this release. The closed `Type` union therefore no longer lives
  in `ClassicBuildingListSchema` (its device entries are `z.unknown()`)
  but in `ClassicMinimalDeviceSchema`, applied per entry at the
  boundary. The predicate is the whole minimal
  header (`ClassicMinimalDeviceSchema`), not the `Type` alone — a null
  `DeviceName` or a non-numeric `AreaID` drops its entry too — so the
  two verdicts are reported apart (`unmodelled device type` = a model
  newer than this release; `malformed header` = a wire regression on a
  device already modelled) because they call for opposite responses.
  Reporting is ONE aggregated line per sync cycle naming every dropped
  id, never one line per entry: the listing carries every device of
  the account on every cycle, and a whole-payload regression is
  exactly when the diagnostic report must stay readable. A dropped
  entry that reaches the consumer unmentioned is the failure mode the
  line exists to end — com.melcloud degrades a pruned device to a
  warning over frozen values, so the report has to say which device
  went stale and why. `inspectClassicListingEntry` owns the verdict
  and, since 59.7.1, is the predicate's only reader: the boolean face
  `isModelledClassicDevice` went once the boundary had moved to the
  inspector and nothing read the boolean any more.
- The Home drift line is a STREAK, not a line per fetch (59.2.0).
  While `/context` drifts from the strict schema, every fetch salvages
  the device entries — and used to log the drift each time, 1,440
  lines a day at Home's one-minute default cadence (five minutes is
  Classic's), the kind of storm 59.1.0 ended for the cycle line. The drift is keyed on its refused paths through the
  core's `FailureStreaks` (subject `GET /context (strict)`, cleared
  with the registry): reported when it opens, when the paths change,
  at most every five minutes, and closed by one `log` line when the
  strict parse holds again. This is heatzy-api's device streak's twin
  on the SAME class rather than a copy — the twin question #1789
  answered for capabilities, answered here for logging: the mechanism
  crosses, each SDK names its own subjects.
- A READ closes a vocabulary only where the SDK CONSUMES it (59.0.0).
  Home's `connectedInterfaceType` was the closed pair
  `fourthGenWifi | melCloudWiFi` on a label nothing reads, so the next
  adapter family would have failed the strict `/context` parse, been
  salvaged out of the registry, and logged the drift on every fetch.
  It is a `string` now. heatzy-api shipped that exact shape for two
  months (from its 10.0.0 rewrite until 19.0.0: closed literals on
  calibration and mode registers broke every radiator of three
  generations). A closed literal stays
  legitimate where the SDK depends on the value: the Classic `Type`
  discriminator, `LabelType` (the label formatters cannot render an
  unknown one), and the OAuth `token_type` — nothing reads it, but it
  guards the hard-coded `Bearer` authorization header against a server
  that switched schemes. `parseOrThrow` names the failing PATHS only —
  for a refused union, its closest branch's, since the union's own path
  is `(root)` for the energy report — never the received values (the
  login, token and `/context` payloads carry credentials and personal
  data), and leaves the issues to the ZodError `cause`, so a logged
  error prints them once.
