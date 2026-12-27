# Frost protection and holiday mode: the record

The dated record behind `.claude/rules/settings.md`. A rule says what holds
now; an entry here says what was measured, and what was refused, on its
day. When the two disagree, the rule is right and this file is history.

## The holiday window on MELCloud Home

- The Home holiday window (`POST /monitor/holidaymode`, `holidayMode` in
  `/context`), measured by writes on ONE unit on 2026-11-21 (the owner's
  go, a UTC+1 unit, every window disabled afterwards). Five facts, and
  what the SDK does with each (62.0.3, and 62.1.1 for the fifth).
  (1) Both bounds are read on the UNIT's wall clock. A window written
  with its start three minutes ahead on that clock answered 200 and was
  `active`, the unit off (`Power` `False`), within two seconds of its
  start; the same window written in UTC wall clock, so an hour earlier
  on the unit's, answered 404 and did not arm. A full cycle (start 30 s
  ahead, 90 s long) was active at its start and, one second after its
  end, inactive with the unit back on by itself: the end is read on the
  same clock. So an enabled window goes out as the caller's instants on
  each unit's clock (`pushHomeHolidayMode`, one write per clock the
  units sit on, a building's or a batch's units being free to differ),
  and a read projects each unit's bounds from its own clock
  (`toHomeHolidayModeState`). A bound in the hour a clock repeats is
  ambiguous on the wire itself, which carries no offset: a read takes
  its first pass.
  (2) The wire arms a window AT its start and takes none that has begun.
  An enabling write whose start is not ahead of the unit's clock (now,
  ten minutes earlier, about an hour earlier) answers 404 with an empty
  body, and the window is STORED all the same, enabled, without arming
  (each watched 75 s at the least, close to five minutes at the most).
  Starts 20 s, 30 s, a minute and 3 min ahead answered 200 and were
  found armed at the first read after their start, zero to ten seconds
  past it. So a start that is not a minute ahead of now is sent a minute
  ahead (`HOLIDAY_START_LEAD`): "from now" is what the consumer's flow
  cards ask, and the minute is what a slow request, or a host clock
  running late, needs to arrive before the start it carries.
  (3) Over a window that is RUNNING, the same two answers, and the
  refusal costs more. An enabling write carrying the running window's
  own start, past by then, answered 404, stored its new end and left the
  window inactive with the unit still off for the 30 s it was watched,
  nothing armed to bring it back; a disabling write sent then did not
  bring it back either, in the 26 s before another window armed. One
  carrying a start a minute ahead answered 200: the unit stayed off
  through that minute, the window inactive, and active again at its new
  start. Changing a holiday in progress, or setting it again, is
  therefore the same write as "from now", and (2) covers it.
  (4) The wire does not check the order of the bounds: a window ending
  two minutes before its start answered 200 and was stored enabled
  (disabled before its start; what it would have done at it is not
  known). So the order is judged on what each clock's write carries, the
  bounds on that clock to the second, and a window that ends before it
  can start is refused before any request (a `RangeError`,
  `toClockWindow`): two instants in order still read backwards on a
  clock in the hour it repeats, and as one second when less than a
  second apart. Every clock's write is built before the first goes out.
  (5) `enabled` says a window is set, `active` that it is in effect:
  `enabled` was still `true` 102 s after a window had closed (how long
  it stays so is not known). So the read state's `isEnabled` is the
  flag AND an end not yet past, judged on the wire's own clock each
  time the state is read (`toHolidayModeState`, 62.1.1, in
  `src/facades/holiday-mode-state.ts`), and on BOTH dialects, the
  neutral state meaning one thing. What Classic's `HMEnabled` does
  once a window has ended is NOT measured, and neither is what it then
  answers as `HMEndDate`: the state does not depend on the flag for as
  long as the wire still answers the end. The end is read as the
  bounds are projected, one parse: an end the wire left unset, or one
  that cannot be read, the value or the unit's clock, closes nothing
  and leaves the flag as it is (a read never takes a sync down). A
  window set ahead reads as its flag says before its start (`true` on
  MELCloud Home, measured); `active` is left unread. A window
  written a minute ahead over such a closed one, still enabled, was
  taken like the first: a 200, armed at its start, closed at its end,
  the unit back on by itself. A disabling write answers 200 and its
  dates are ignored: one sent with other dates left the stored ones as
  they were. After one that cut a RUNNING window short the unit was
  back on within ten seconds twice, and still off 8 s later once
  (re-applied by hand).
  THE LIMIT of all five: one unit, an hour ahead of UTC, its `timeZone`
  the same as its building's `timezone`. "The unit's clock" cannot be
  told there from a fixed UTC+1, nor from the building's or the
  account's zone; the unit's is taken, as for the reports, which rest on
  the same kind of unit.
  THE HISTORY: 42.6.0 (2026-07-23) sent the caller's wall clock as
  given, which the wire of today takes right wherever caller and unit
  share a zone, "from now" apart. 49.0.0 (tagged 2026-08-17) projected
  BOTH wires onto UTC, on com.melcloud#1593 (a window an hour late in
  the MELCloud UI and an hour early back, the offsets of a wire that
  stores UTC, which the Classic path had projected for until 2024). Of
  the Home wire `CLAUDE.md` said "UTC wall-clock everywhere (live-probed
  2026-07-18)", and the write's own comment "live-probed" with it, until
  62.0.1 (2026-11-21) recorded the holiday bounds as not measured apart.
  From 49.0.0 to 62.0.2 a Home window therefore went out early by the
  unit's UTC offset: an hour on the clock measured, two in a Central
  European summer if the wire's clock follows the unit's zone, which a
  November measure cannot tell. One starting sooner than that offset,
  "from now" included, was refused as already begun and left stored,
  unarmed (the UTC window of (1), three minutes ahead); one starting
  later started and ended that much early (deduced from (1), no such
  window was watched). A round trip hid it, the read undoing the write's
  projection. A window those versions stored reads back early by that
  offset from 62.0.3 on, which is when the wire will arm it.

## Where MELCloud Classic keeps the settings

- `FPDefined`/`HMDefined` are DECLARATIONS, not guarantees: MELCloud
  can refuse the zone-level read the flag promises. Measured on
  2026-08-26 (a shared building's zone-level `GetSettings` answers
  `401` on a valid session) under the prefixed table name of 30.0.0 to
  60.9.0 (`wire.md`), and again on 2026-11-21 under the restored one: of
  five buildings of one account, both building-level reads of ONE
  answer `401` while its unit answers at device level, and it is the
  one the listing gives `AccessLevel: 1` and `DirectAccess: false`
  (the four others, at 3 or 4 with direct access, answer `200`). The
  protection/holiday reads are therefore zone-first with a device-level
  fallback on failure whenever the flag is `true` or unknown — the
  original 2024 design; a 2026-03 refactor silently gated the fallback
  on the flag being unknown and shipped five months of dead fallback
  under a comment claiming otherwise. The fallback is deliberately
  ONE-WAY: a `false` flag reads the device level only, because no
  device-level refusal has ever been observed (the fourteen units read
  on 2026-11-21 included) and a zone answer for a building the flag
  excludes reads as "never configured" (`ok(null)`) — a wrong answer
  masking a real failure (review catch, 2026-08-28). All three clauses
  are kernel-pinned. Writes keep branching on the flag (the wire's own
  addressing).
- Where the Classic frost and holiday settings live, live-probed
  2026-11-21 (five buildings, fourteen units, read-only). The listing
  carries a BUILDING's own `FP*`/`HM*` fields and nothing for a floor,
  an area or a unit: a unit's settings cost one `GetSettings` each. A
  building with no definition of its own answers `200` at building
  level, `FPDefined: false` with the defaults (14 and 16), not a
  failure. And the units of one building do not share their settings:
  three units of one answered `HMDefined` true, true and false, and a
  unit holds an enabled frost protection (12 to 14) under a building
  that defines none. So the device-level read a building facade falls
  back on is a SAMPLE — one unit's answer given as the building's, the
  first in registry order — while its write goes to every unit. On the
  five buildings measured the sample and a fold of every unit read the
  same (single-unit buildings, or units that differ only in the
  `Defined` flag of a feature that is off), which is why the read
  stays as it is: the fold the Home building facade answers from
  `/context` for free would cost a request per unit here, and change
  the zone facades' return type, for a divergence nobody has seen. A
  report of a zone panel showing settings its units do not all hold is
  where that fold comes back.
