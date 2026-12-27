# Writes to a unit: the record

The dated record behind `.claude/rules/writes.md`. A rule says what holds
now; an entry here says what was measured, and what was refused, on its
day. When the two disagree, the rule is right and this file is history.

## MELCloud Classic

- `EffectiveFlags` bitfields: `src/facades/classic-flags.ts` is the one
  sanctioned home of hex magic numbers (files-scoped `no-magic-numbers`
  off); the two bitfield operators live in one module, `src/facades/classic-flag-bits.ts` (`combineFlags`, `hasFlag`), behind the family's two documented `no-bitwise` disables; their call sites (the `classic-update-devices.ts` flag test, the `classic-base-device.ts` flag accumulation, one facade test) name the operation instead of spelling it (2026-10-15).
- `EffectiveFlags` is AUTHORITATIVE on the Classic set endpoints: the
  unit keeps the flagged fields and lets everything else in the body
  fall back to its previous value. So the POST's answer SUFFICES, read
  through its flags: the fields its `EffectiveFlags` mark are what the
  registry model takes (`convertToListDeviceData`), and the rest of the
  answer, the body echoed back, is ignored. **No read confirms a write,
  before it or after it** (the owner's rule, from five years of field
  experience, 2026-09-08, restated 2026-11-23). A read there spends a
  request to learn the value just sent: measured 2026-11-23, the listing
  answers the WRITTEN value until the unit has communicated (an off-grid
  18.4 stayed listed for 8 min 18 s before the previous 18 came back),
  and a host taking that for the unit's state would be wrong for
  minutes. What the unit made of a write shows in the regular sync, in
  its own time. That is also what the half-degree grid protects (below):
  for a setpoint the unit will not hold, the flagged answer itself said
  what the unit never took. A probe on 2026-09-05 read the UNFLAGGED
  echo and concluded the opposite ("flags decorative, omitted fields
  zero-filled"); 56.0.0 built a live read around every write on that
  premise and 57.0.0 reverted it. `updateValues` therefore diffs the
  change set against the registry snapshot, computes the flags from that
  diff, and posts `{ ...setData, ...delta }` with no read of its own,
  the shape that had worked for years. Three writes reach a unit and all
  three are ONE POST: a device write (the model takes the answer's
  flagged fields), a power write and a group write (MELCloud only
  acknowledges them, so the member models take what was sent).
  `tests/contracts/classic-write-wire.test.ts` pins both halves where
  they matter, on the transport. One: each of the three is one request
  (an air-to-water unit's route included), a write that changes nothing
  none at all, and nothing leaves in the ten minutes that follow, so a
  read added by any route (a decorator, a helper, a new adapter call, a
  timer that waits for the unit to settle) fails the suite. Two: the
  answer IS read, through its flags — staged with another setpoint than
  the one sent and another fan speed than the unit's, under the
  setpoint's flag alone, the model takes that setpoint and keeps its
  fan speed; after a group or a power write the members hold what was
  sent. An INVESTIGATION that needs the unit's verdict on a write waits
  until `LastTimeStamp` has moved (seconds when MELCloud reads the unit
  online, up to its ten-minute cadence otherwise) and reads then: a
  probe's method, never the product's. What stands OUTSIDE the rule,
  read in the code on 2026-11-23 and stated so that nobody takes it for
  a regression nor copies it onto a unit write:
  - Frost protection and holiday mode are settings of a building, with
    neither state nor flags in their answer: they re-read the listing
    AFTER their POST (`@fetchDevices({ when: 'after' })`), and a facade
    that does not know yet at which level the setting lives reads it
    BEFORE the POST (`/FrostProtection/GetSettings`,
    `/HolidayMode/GetSettings`, once per facade).
  - The session layer is the core's and serves every request alike. A
    write that meets a session due for renewal is preceded by the
    sign-in and the listing every sign-in enforces; a write answered
    401 is followed by a sign-in, that listing, then ONE replay of the
    POST. In both the listing lands before the POST's answer, so the
    model still ends on that answer's flagged fields.
  - The periodic listing is never brought forward by a write: the core
    parks it for the write and three seconds more, and it then comes at
    its own time, the regular sync being how a unit's verdict shows.
- Because the flags decide, the question is always WHICH FIELDS GET
  FLAGGED — and `updateValues` filters the caller's change set against
  the snapshot before computing them, so **the flag set is always a
  subset of the fields the caller named**. A stale snapshot cannot
  invent a flag for a field nobody asked about; it SUPPRESSES one. The
  caller asks for a value the stale snapshot already holds, the field
  is filtered out, `flags === 0`, `NoChangesError`, and the write never
  leaves — so the unit keeps the value the user was trying to change
  away from, and `#pushUpdate` in com.melcloud swallows that refusal
  without a warning. That silent no-op window is up to one sync
  interval wide (5 min default).
- A field a per-type rule DERIVES must be flagged like the ones the
  caller named, or the unit drops it. `deriveUpdateData` therefore runs
  BEFORE `#computeFlags`, and `prepareUpdateData` only assembles the
  body afterwards. `ClassicDeviceAtwFacade` couples the companion zone
  there — the rule the official MELCloud app imposes, so it is ours to
  enforce too — and until 57.1.0 it ran after the flags, which meant it
  held only when the caller named both zones and silently failed in the
  one-zone case it was written for. The ATA setpoint rule is not a
  derivation at all: it reads what the caller asked, before the filter
  (`normalizeUpdateData`, in the half-degree bullet below).
- The snapshot is the write's BODY, so only a sync may write it. A
  group READ hands out a new state and touches no member. It was
  `/Group/Get` until 63.1.0 (`groups.md`), MELCloud's state for the
  GROUP and not what each member reports; until 59.2.1 `getGroup()`
  patched every ATA member with it, mirroring the write decorator's
  propagation for a read, and a member in Cool whose zone read Auto
  carried
  `OperationMode: Auto` — unflagged, then echoed back into the
  registry by the write's own decorator — on its next temperature
  write. The widget calls that read on load and on every real-time
  update, so the wrong snapshot was the normal state while a dashboard
  showed it — consistent with the field report of 2026-09-24
  ("repeatedly changes the operating mode from Cool back to Auto", no
  Flow involved), unconfirmed against its log: a displayed Auto is
  explained with certainty, a real mode change only if MELCloud applies
  the unflagged fields of a body. Only the registry sync and a write's
  own echo may update a device model.
- A `Result`-returning method never wears `@syncDevices()`: the
  decorator fires once the method has resolved, and a `Result` resolves
  on a failure too. `BaseDeviceFacade.getValues` announced a sync after
  a failed read until 62.0.2 (reproduced by a test before the fix); it
  notifies inline now, after the model update. The registry cycle holds
  the same rule from the other side, by throwing: a failed refresh
  never announces a completed sync, or a host would rewrite stale
  values as if they were fresh.
- The write that DOES re-impose a field is one whose caller names it.
  A form prefilled from the snapshot and applied later is the shape to
  watch: if a sync moves the snapshot between the prefill and the
  apply, fields the user never touched now differ from it, get flagged,
  and are written back. `ClassicDeviceAtaFacade.updateGroupState`
  sends a whole form that way. That is the first hypothesis to test for
  the "vertical vane keeps resetting to Auto" report (2026-09-04) and
  com.melcloud #1408 ("cooling reverts to 24° every 10 min",
  2026-07-15) — measured by a probe that reads once the unit has
  communicated (above), never by the unflagged echo of a POST. Home is
  unaffected: its PUT carries a real delta and
  has no flags (live-verified 2026-09-05: a vane write sticks across
  unrelated writes, mode changes and power cycles). The probe scripts
  were investigation artifacts kept out of the repo.

## MELCloud Home

- Home has no client-side no-change check. `updateValues` refuses only
  a payload with no defined value (`NoChangesError`), never one the
  unit already holds, so a Home group write PUTs every ATA member — and
  pays the `/context` sync that follows each PUT — even when the member
  already matches; the `NoChangesError` tolerance of the Home group
  writes only ever meets a delta whose every field failed to translate.
  Classic is the opposite: `updateValues` diffs against the snapshot and
  refuses a change set the unit already holds before any wire call.
- The Home ATW wire speaks two dialects: `/context` settings report zone
  modes in PascalCase (`HeatCurve`, `CoolFlowTemperature`) but the PUT
  endpoint only accepts camelCase and answers a bare 400 otherwise — the
  API keeps PascalCase canonical and lowers on write. The
  weather-compensation member is `HeatCurve`; `Curve` never existed
  (live-probed against `/monitor/atwunit`, 2026-07-12).
- A 200 from the Home ATW PUT proves nothing by itself: the BFF binder
  silently ignores unknown fields (a garbage key is accepted). Only a
  `/context` readback showing the change proves a write path exists —
  never add a `HomeAtwValues` field on acceptance alone.

## Setpoints

- Setpoint increments: both Home facades expose a derived
  `temperatureStep` (ATA from `hasHalfDegreeIncrements`, ATW from the
  FTC's own `temperatureIncrement` declaration — the direct field wins
  over a re-derivation from `hasHalfDegrees` whenever the wire states
  the step itself), and since 62.3.0 so does the Classic ATA facade,
  from the listing's `HasHalfDegreeIncrements` (one reader for both,
  `ataTemperatureStep` in `facades/ata-setpoint.ts`). What stays
  deliberately unexposed is Classic
  `CanSetTemperatureIncrementOverride`: a device PERMISSION, never a
  step declaration — reading it as a step would be wrong, and its
  absence from the public surface remains a verdict, not a gap.
- An ATA setpoint goes on the HALF DEGREE before it is clamped, on
  both dialects and in a Classic group write (62.3.0, narrowed to this
  in 62.3.1), because a unit holds a setpoint on its step and nothing
  else, and every such step lies on the half degree. Measured by writes
  on one half-degree unit of each dialect on 2026-11-23 (the owner's
  go, each unit restored). Classic DROPS an off-step value: `18.4`
  answered `200`, echoed and listed as `18.4` until the unit next
  communicated (8 min 18 s later, the unit reporting every ten minutes
  that evening), then the listing read `18`, the setpoint held before;
  `18.5` written next was held. The field report behind it
  (com.melcloud, the same day): an automation lowering a target by
  0.4 °C every half hour, re-sent every four minutes, of which only the
  whole degrees landed — `16.4` read back as `18`, `15.6` and `15.2` as
  `16`, six read-back lines in 86 minutes — read by its owner as
  "reverts to an old setting". Home ROUNDS it itself, late: `20.6` read
  `20.5` a minute later, `20.8` read `21`, `20.25` read `20` (a tie
  ended on the whole degree), and `20.75` still read `20.75` after two
  and a half minutes on a unit holding `21`: what the wire answers is
  the last write until the unit reports a CHANGE, so a value that
  rounds to the setpoint already held stays on display as written.
  `toAtaSetpoint` (`facades/ata-setpoint.ts`) is the ONE writer's rule:
  nearest half degree, a tie going UP (`roundToStep`), then the bounds;
  on Home it moves the `x.25` tie half a degree up from where the unit
  alone put it, by decision (one rule for both dialects).
  THE GRID IS THE HALF DEGREE FOR EVERY UNIT, a unit that advertises
  whole degrees included, and that is a retreat: 62.3.0 rounded to the
  unit's own `temperatureStep`, and an independent reading the same day
  reproduced what that does to com.melcloud.extension on a whole-degree
  unit. The extension computes its target on a hard-coded half-degree
  grid and reads any tile value that is not its target as a change made
  by hand: `23.5` asked, `24` sent, `24` read back, `24` recorded as the
  user's comfort setpoint, which then ratchets up a degree at a time.
  No whole-degree unit could be measured, and no host can learn a
  unit's step through Homey today (com.melcloud publishes none as a
  capability option), so a whole-degree rounding has to arrive WITH its
  hosts: the app publishing the step, the extension reading it. Until
  then such a unit is sent half degrees as before; what it does with
  one is NOT measured (the extension's own half steps on such a unit,
  re-sent after each drop, would fit com.melcloud #1408, "cooling
  reverts to 24° every 10 min", at the ten-minute cadence measured
  above: a hypothesis, the report was not re-read against it).
  `temperatureStep` stays a READ on both ATA facades (Classic since
  62.3.0, from `HasHalfDegreeIncrements`; a listing that does not carry
  the flag reads as half degrees, the type saying optional because
  nothing validates a unit's listed payload). NOT measured either: the
  ATW zone setpoints, which keep their clamp alone, and the Classic
  GROUP endpoint, whose state is put on the half degree all the same
  (`toWireGroupState`, and no bounds: the next bullet) so that the two
  halves of a combined house are sent one value; the zone facade's
  decorators read the state the write is GIVEN, which is why
  `updateGroupState` normalises and hands over to a private
  `#writeGroupState`.
  On Classic the rule is the device facade's `normalizeUpdateData`,
  applied to what the caller ASKED, before the no-change filter: what
  is compared with the snapshot is what would be SENT. A request the
  grid or the bounds bring back to the setpoint held is refused with
  `NoChangesError` and nothing leaves (the clamp, sitting in
  `deriveUpdateData` after the filter, used to re-send the held value),
  a setpoint held OUT of its mode's bounds is brought back in when it
  is asked again, and a mode change whose setpoint comes back to the
  one held flags the mode alone. That extends the stale-snapshot
  suppression described above (a request equal to a stale snapshot is
  not sent) to every request that normalises to it: same class, wider
  door. `deriveUpdateData` is the ATW's alone now (the companion zone,
  derived from what CHANGED, flagged before the body is assembled) and
  it still holds the ATW target-temperature clamp, so AFTER the filter:
  asking 70 for a tank whose ceiling of 60 the unit already holds
  re-sends 60, flagged — one redundant POST, nothing wrong on the unit
  (reproduced by the second reading of 62.3.1, left as it is there).
  Moving that clamp before the filter, like the ATA rule, is the natural
  follow-up, with ONE trap to mind: its `data[key] ?? range.min`
  fallback is dead only because the filter has already dropped every
  `undefined` key, so moved as written it would send the MINIMUM for a
  present-`undefined` key.
  Pinned on both dialects by `tests/contracts/ata-setpoint-clamp.test.ts`
  (the grid, the unclamped case, bounds that are no interval, the three
  no-change refusals, the flags) and, for the group write, by
  `classic-facades.test.ts`.
- **A group has no setpoint range, and a Classic zone's write is held to
  none** (the owner's rule, 2026-12-23; 66.0.0). MELCloud's own API is
  trusted: `/Group/SetAta` hands ONE state to units of several modes and
  models, and what each of them does with it is MELCloud's to settle. The
  setpoint leaves as asked, on the half degree alone (above). The one
  guard on a setpoint is a UNIT's own write, held within the bounds that
  unit advertises for the mode: `getTemperatureRange` is on the two ATA
  device facades and nowhere else. MELCloud Home has no group request, so
  its building writes each unit apart and each unit's guard applies.
  Nothing is added around a group write either, neither a read nor an
  answer worked out in place of MELCloud's.
  65.0.0 had done otherwise for a day: a range on every `AtaGroup` (the
  one its units shared, `null` where they differed), and the zone's
  write held to it, so that 12 asked of units that cool left as 16. No
  host read the range, and the hold replaced MELCloud's verdict with the
  SDK's. What MELCloud does with a value a unit does not take is known
  from the owner's field experience: it may show it for a few minutes,
  then the setpoint held before comes back. That is its answer, not a
  defect to make up for here. Pinned on the transport by
  `tests/contracts/classic-write-wire.test.ts`.
- `rangeForHomeMode` is TOTAL since 65.0.0, over the mode and over the
  ends of a pair. A pair is a range when both ends are finite and the
  lower one is under the upper one, and reads `null` otherwise. Nothing
  validates what a Classic unit is listed with (`Device` is a loose
  object), and a clamp to a missing end answers `NaN`, `null` once in
  JSON. No listing was seen without its bounds: the reader is total so
  that the first one costs the hold and nothing else. A mode is a STRING
  among the table's OWN keys (`typeof`, then `Object.hasOwn`): it is a
  wire value nothing validates, and a plain read of the table answers for
  every name an object inherits (`constructor`) and takes the key a value
  coerces to (`['Heat']`). That a pair is THERE stays the type's: the SDK
  builds the three itself, on both dialects.
