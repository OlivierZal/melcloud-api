# Clocks and dates: the record

The dated record behind `.claude/rules/clocks.md`. A rule says what holds
now; an entry here says what was measured, and what was refused, on its
day. When the two disagree, the rule is right and this file is history.

- The Home wire speaks TWO clocks, by endpoint family (live-probed
  2026-11-21). The telemetry endpoints (`/telemetry/telemetry/*`) are
  UTC wall clock, stamps and bounds alike. The report endpoints
  (`/report/v1/*`) are the UNIT's own wall clock: their stamps carry no
  zone and mean the unit's `/context` `timeZone`, a zoneless bound is
  read on that clock too, and a bound sent as an instant (`…Z`) is
  converted, and echoed back local. `CLAUDE.md` said "UTC everywhere"
  from 2026-07-18, on the observation that the freshest report sample
  equals "now" in UTC — which tells nothing apart: the wire appends a
  point at the `to` it understood, so the newest stamp equals `to` on
  either reading. Asking one window twice does: with its bounds sent
  as instants, a UTC+1 unit answers an hour more of samples, stamped
  later than "now in UTC" (449 points against 398 on `trendsummary`,
  the two other reports alike). `combined-energy` is read on the
  unit's clock since 62.0.0, the three temperature reports since
  62.0.1 (#1859): until then `#fetchReport` sent zoneless UTC bounds
  and `home-report.ts` read every stamp as UTC, so for a unit outside
  UTC every Home temperature chart, band and operation-mode pie missed
  its newest hours and showed the rest shifted by the unit's offset.
  Every report read goes through the base facade's `onUnitClock`,
  which hands it the unit's `timeZone` and answers `not-found` for an
  id the registry no longer holds. The holiday window is on the unit's
  clock too (`settings.md`). NOT MEASURED APART, and still read as
  UTC on the 2026-07-18 note alone: the `/monitor/*/errorlog` stamps.
  An error entry off by the unit's offset would be this, and telling
  needs an event whose time is known: the three units read on
  2026-11-21 held no entry at all.
  `HomeAPIConfig.timezone` anchors chart label rendering and day/hour
  windows in the facades, is the clock a holiday window is given and
  read back on (the host's zone when unset), and reads nothing on the
  wire.
- Timestamp normalization is library-owned: `ErrorLogEntry.atEpochMs`
  (+ its `clearedAtEpochMs` twin),
  `AtwHotWaterState.lastLegionellaActivationEpochMs` and
  `HomeEnergySeriesPoint.atEpochMs` carry the epoch
  instant, each dialect anchoring its own wall-clock discipline at its
  boundary — Classic timestamps are building-local wall clock anchored
  in the client's configured timezone (host zone when unset), Home
  telemetry stamps are UTC and the combined-energy labels the unit's
  own clock. The Classic instant is therefore exact only
  insofar as the configured timezone IS the building's: a building in
  another zone skews it by the zone delta (worldwide skew reaches
  ±14 h), so day-scale reasoning stays safe where sub-hour does not.
  Consumers never re-derive an epoch from the wall-clock `at`; the
  cannot-parse marker is `null`, never `NaN` (these instants cross
  JSON boundaries, where `JSON.stringify` silently rewrites `NaN` to
  `null`), an unparseable Classic `at` keeps its entry, and the
  legionella stamp's year-1 sentinel — any offset spelling, judged as
  UTC year <= 1 — reads `null`.
- The error-log page window is library-owned on BOTH sides (60.9.0):
  `resolveErrorLogWindow` tiles the pages, `isWithinErrorLogWindow`
  files an entry into one — the rule the Classic wire applies
  server-side, needed for the Home entries, which the Home wire answers
  as one unwindowed log. Days are read in the host's timezone and both
  bounds are inclusive; the newest page (no `to`) has no end and alone
  holds an entry with no instant, so such an entry shows once. Every
  other page passes its resolved end: a chained page's `to`, an offset
  page's `toDate` (its query carries no `to`, so left unset it would
  read as the newest page and file newer and undated entries again). A
  consumer merging the two dialects never re-derives the membership.
