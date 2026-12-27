# Groups and merged houses: the record

The dated record behind `.claude/rules/groups.md`. A rule says what holds
now; an entry here says what was measured, and what was refused, on its
day. When the two disagree, the rule is right and this file is history.

- A Classic zone's group is read OFF ITS UNITS, as last synced (63.1.0),
  by the fold the Home building has always used
  (`aggregateClassicAtaGroupStates`), never from `/Group/Get`. Three
  facts against that route. It FAILS for some buildings whose units the
  listing gives well: read through the MELCloud connector for Claude on
  2026-12-22, one building answered a `server` failure at every try
  while its unit read fine, and the owner had met it on other zones.
  Why is not known; the account holds a shared building whose zone-level
  `GetSettings` is refused too (the `FPDefined` entry of `settings.md`), which may
  be the same one. It answered no value at all for a group of mixed
  setpoints (com.melcloud, 2026-11-23). And it cost a request at every
  read, the ones a widget makes behind each device sync included, a
  write's own among them: the listing that sync had just read holds the
  same values.
  What changes for a host: the state is as old as the last sync (five
  minutes by default) or the last write's echo, so a refresh the USER
  asks for syncs first, then reads; and it says what the units hold,
  where MELCloud's own group state could differ from them. The `Result`
  stays, one contract with the groups that can fail. `ClassicAPI.getGroup`,
  the request itself, had no caller left and went with 64.0.0.
  NOT measured: whether a group WRITE (`/Group/SetAta`) is taken by a
  building whose group read fails.
- Combining ATA groups is the SDK's, deciding which groups belong
  together is the host's (60.8.0), under one rule the SDK states since
  62.4.0 (`/zones`, the bullet after the settings'). `combineAtaGroups`
  takes any
  `AtaGroup` — the Classic zone facades, both dialects' ATA device
  facades, the Home building facade — and answers the same contract:
  com.melcloud's merged building, a Classic building and a Home
  building of one name, is the use it was cut for, and it knows no
  building's name. Its read FAILS CLOSED: the groups are read at once
  and the first failed `Result` in group order comes back unchanged,
  never a fold of
  the groups that answered — half a house shown as the whole is a wrong
  answer, not a degraded one. Otherwise it folds through
  `aggregateClassicAtaGroupStates`, the member fold of both dialects'
  zones, which carries six fields: the Classic wire's swing flags
  (`VaneHorizontalSwing`, `VaneVerticalSwing`) never reach a group
  read, and no family consumer reads them. A write sends the same delta
  to every group at once, tolerates each group's `NoChangesError` (a
  Classic zone refuses an empty delta with it) and settles through the
  policy the Home building's member writes use
  (`src/facades/settle-writes.ts`): one failure rethrown as itself,
  several as one `AggregateError` in group order. There is no rollback —
  a group that accepted the delta keeps it when another refuses, so a
  rejected combined write may have landed in part. Each failure can be
  thrown under the name of its group since 65.1.0 (`labels`, the bullet
  after `/zones`).
- The settings follow the same rule (62.1.0): `combineSettingsTargets`
  takes any `SettingsTarget`, the frost-protection and holiday-mode
  contract every Classic facade, both dialects' device facades and the
  Home building facade answer, and returns one. Same read policy, in a
  module of its own now (`src/facades/settle-reads.ts`, which
  `combineAtaGroups` shares): at once, fail closed, and a read that
  THROWS where a failed one answers a `Result` (a Classic facade that
  covers no device, a Home unit gone from the registry) rejects the
  combined read at once, whatever its place. Same write policy:
  every target at once, no rollback. The fold is the Home building's own
  (`aggregateProtectionStates`, `aggregateHolidayModeStates`), which
  takes a fold among its members since then: a field one target already
  reads as mixed stays mixed, where the member fold would have read its
  `null` as off and answered a house that is off everywhere. What a
  Classic building answers is still a SAMPLE of its units when its
  settings live at device level (the settings-levels entry of
  `settings.md`): the
  combination folds answers, it does not deepen them. Overheat
  protection is outside the contract, Home alone having it: a host
  addresses the Home building for it. And a holiday window reaches each
  wire on that wire's clock, the two writes being each dialect's own.
- Which buildings are one house is stated ONCE, in `src/zones.ts`
  (62.4.0, `/zones`). The rule was com.melcloud's own, in its
  `public/zones.mts`, while one host applied it; the MELCloud connector
  for Claude (`melcloud-mcp`) made a second, with a twin of that file to
  keep in step by hand, and two hosts on one rule is the threshold for
  the SDK to hold it: a drift between the copies lists a house once here
  and twice there, on the same accounts. What the module states: the
  same-house key (`toBuildingKey`: trimmed, NFC, letter case kept), the
  pairs (`pairSameNameBuildings`: exactly one building per account under
  that key, a name either account holds twice pairing nothing), the one
  entry a pair becomes (`mergeSameNameBuildings`, and `toMergedItem` in a
  flat list), the order (`sortByBuilding`, stable, so a Home building
  keeps its devices behind it), the tags of a name that could not merge
  (`tagSameNameBuildings`, AFTER the sort, which keys on the untagged
  names) and the value a zone is addressed by (`getZoneId`,
  `toMergedValue`, the prefix predicates: a Home id may hold
  underscores, so a value is told by its prefix and a merged house is
  looked up whole among the pairs, never split). The division of 60.8.0
  stands: `combineAtaGroups` and `combineSettingsTargets` know no
  building's name, the strings they put on a failure being the host's,
  and a host still chooses what it lists (every building, or the ones
  that hold an air-to-air unit) and resolves each half of a pair to its
  facade. What stayed with the hosts is what one host alone does:
  com.melcloud's picker indentation and the two helpers that carry a
  stored or a live selection across a list that moved (`toHouseDefault`,
  `toFollowedValues`), the connector's flat `{ id, level, name }`
  entries. The module imports types alone, so its emitted closure is
  itself: it has its subpath, and it is on the webview floor
  (com.melcloud's settings page and widgets import it for values). The
  buildings are compared with the collation of whoever calls
  (`localeCompare`, no locale given): a phone's in a webview, the
  process's on a server.
- Naming the failures of a combined write is the SDK's too (65.1.0),
  under that same threshold. Both hosts had written the same three
  things around `combineAtaGroups`, com.melcloud in `app.mts` and the
  connector in `failures.ts` and `targets.ts`: a wrapper around each
  group that rethrew the failure of its write under the account's name,
  a walk of the `AggregateError`s, and one message made of what the walk
  gives, for a surface that shows a message and nothing else.
  com.melcloud alone did two things more: it logged each failure the
  walk gave, and it wrapped its settings targets the same way (the
  connector combines no settings). `combineAtaGroups` and
  `combineSettingsTargets` take the names now (`{ labels }`, in the
  order of the groups or targets), and `flattenFailures` and
  `joinFailures` are published beside `logFailure`. So `flattenFailures`
  and the `labels` of `combineSettingsTargets` are there for one host
  each, and both come with the rule the two hosts share: the walk is
  what the joined message is made of, and the labels are put on in the
  one `settleWrites`.
  The names are an OPTION of the combination and not a wrapper around a
  group, for two reasons. A wrapper forwards every member of the
  contract by hand (a facade's methods live on its prototype, a spread
  copies none), so a member added to `AtaGroup` breaks each host's
  wrapper: `getTemperatureRange` did for the one day it was there
  (65.0.0, taken back by 66.0.0). And the label is put on in
  `settleWrites`, where the place of a write among the others is still
  known, and AFTER `tolerateNoChanges`: a group's `NoChangesError` never
  meets a label, so the tolerance needs no special case, where both
  wrappers had one.
  What it costs is that the names are positional: a host that lists them
  in another order than its groups names the wrong account, and nothing
  here checks it, one test of the host's own does. A list shorter than
  the groups names the first ones and the others keep their failures as
  they are; the published type has no way to skip a place in the middle,
  no host leaving one unnamed, and widening it later breaks nothing.
  The division of 60.8.0 stands: the combination makes up no name and
  reads none off a building, it puts the host's strings on the failures.
  What a host must know of a named failure. It is a plain `Error`: the
  class and the fields of the failure are on `cause`, so a host that
  tells failures apart reads `cause`, never the text (a refusal by
  MELCloud Classic already spells its fields with `: ` and `; `, the two
  separators of the joined message: pinned in `fan-out.test.ts`,
  accepted). The core judges a failure by its whole chain of causes, so
  `logFailure` still writes ONE line for a named `HttpError`,
  `UpdateRejectedError` or transport failure (`isKnownFailure`, which it
  goes by, is pinned there on the three, and the two contract suites of
  the combinations pin it on the real facades of both dialects, a
  refusal by MELCloud Classic and an error status of MELCloud Home). A
  group that wrote to several units has each of its failures named, and
  its `AggregateError` is built anew under its own message, with no
  `cause`. What naming, flattening and joining go into is stated once
  (`isBundle`): an `AggregateError` that holds failures. One that holds
  none is a failure by itself, so a failed write always gives a failure
  to log and a label always shows; so is one met again inside itself,
  which no write of this SDK builds and a walk would never leave. The
  guard reads the way down and not what was seen before: a bundle held
  at two places gives its failures at each.
  What a thrown value SAYS is stated once (`failureMessage`, in
  `src/errors/fan-out.ts`): the message of an `Error`, and for anything
  else the core's `failureReason`, a text, a number, a boolean, a bigint
  or a symbol by its value, the rest (`undefined`, `null`, an object, a
  function) by its type alone. A thrown object is never read for what it
  holds, it could hold a credential: that protects the MESSAGE, the text
  that reaches a surface. The object stays on `cause`, and a logger that
  prints the error object prints it, as it prints the fields of any
  `Error` a host's own group throws (the core's `logFailure` hands over
  the object of a failure it has no class for). `settleWrites` reads a
  rejection that is no `Error` through `failureMessage` since 65.1.0. A
  host's own group can reject so, and so does a request whose
  `abortSignal` was aborted with a text. Until then the message was what
  JSON makes of the value (what both hosts' own walks did for a thrown
  object): empty for a symbol, `undefined` or a function, and for a
  bigint or an object that holds itself a `TypeError` in place of every
  failure of the write. A host's own reader of thrown values (the
  connector's `getErrorMessage`, homey-kit's) is outside what 65.1.0
  replaces and still spells a thrown object as JSON wherever the host
  does not go through `joinFailures`, whose message is the published
  reading.
  `labelFailure` and `toError` stay internal by verdict (the errors
  barrel alone, `fan-out.test.ts` holds them out of the root): a host
  names its groups to the combination. These helpers are this SDK's and
  not the core's, the core having no write to several units.
  NOT covered: a combined READ that fails is not named, the failed
  `Result` of its group coming back unchanged and what a read throws
  thrown as it is. A `NoChangesError` thrown by a SETTINGS write would
  be named like any failure and lose its class, kept on `cause`, where
  com.melcloud's wrapper let it through as itself (one helper served its
  group and its settings wrappers). No settings write throws one today,
  and no host reads one there. And reading a failure is assumed not to
  throw: one that cannot be read (a `message` getter that throws, an
  `AggregateError` whose `errors` is gone) takes a labelled write's
  other failures with it. The core's own reading of a chain of causes
  assumes the same of a `message`. Nor does a write that is ONE request
  for several units go through `settleWrites` (every write of a Classic
  zone, Home's frost and overheat protection, holiday mode switched
  off): aborted with a text, it still rejects with that text.
