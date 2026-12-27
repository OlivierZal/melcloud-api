---
paths:
  - 'src/decorators/**'
  - 'src/facades/{ata-setpoint,classic-base-device,classic-base-zone,classic-device-ata,classic-device-atw,classic-device-erv}.ts'
  - 'src/facades/{classic-flag-bits,classic-flags,home-ata-group,home-base-device,home-device-ata,home-device-atw}.ts'
  - 'src/temperature-range.ts'
  - 'tests/contracts/{ata-setpoint-clamp,classic-write-wire,no-changes}.test.ts'
  - 'tests/unit/{classic-atw-zones,classic-facades,decorators}.test.ts'
  - 'tests/unit/home-device-*-facade.test.ts'
---

# Writes to a unit

The record is `.claude/decisions/writes.md`.

## MELCloud Classic

- A write is one POST, and its answer suffices, read through its
  `EffectiveFlags`: the model takes the flagged fields and ignores the
  rest, which is the body echoed back. No read confirms it, before or
  after: until the unit has communicated, the listing answers the value
  just sent. `classic-write-wire.test.ts` pins that on the transport.
- The unit keeps the flagged fields alone. `updateValues` compares what
  the caller asked with the last sync, then flags what differs. So a stale
  snapshot never flags a field nobody named; it can only suppress a write
  it believes useless.
- A field that a rule derives, such as the companion zone of an
  air-to-water unit, is derived before the flags are computed
  (`deriveUpdateData`), or the unit drops it.
- The snapshot is the body of the next write: only a sync, or what a write
  sent and was answered, updates a device model. Reading a group updates
  none.
- A method that answers a `Result` never wears `@syncDevices()`: it
  resolves on a failure too, and would announce a sync that did not
  happen.
- The flag values live in `classic-flags.ts`, the two bitwise operators in
  `classic-flag-bits.ts`, and nowhere else.
- Frost protection and holiday mode do read again after their POST:
  `settings.md` says why. Never copy that onto a unit's write.

## MELCloud Home

- There is no check for "nothing changed": `updateValues` refuses only a
  payload with nothing defined, and a `/context` sync follows each PUT.
- `/context` reports zone modes in PascalCase, and the PUT takes camelCase
  alone, with a bare `400` otherwise. The weather-compensation mode is
  `HeatCurve`.
- A `200` proves nothing: the server ignores the fields it does not know.
  Add one to `HomeAtwValues` once a `/context` read has shown the change.

## Setpoints

- An air-to-air setpoint goes to the nearest half degree, a tie upwards,
  then within the unit's bounds for its mode (`toAtaSetpoint`), before the
  comparison with the last sync. Classic drops a value between two steps;
  Home rounds it by itself, later.
- The grid is the half degree for every unit, one that advertises whole
  degrees included. The app and the extension compute on half degrees, so
  a coarser grid has to arrive with them. `temperatureStep` is a read.
- A Classic zone's setpoint leaves as asked, on the half degree alone: one
  request reaches units of several modes, and what each does with it is
  MELCloud's to settle. Only a unit's own write is held within its bounds,
  and MELCloud Home writes each unit of a building apart.
- `rangeForHomeMode` answers `null` for a mode it does not know, and for
  bounds that are missing or reversed.
- `CanSetTemperatureIncrementOverride` is a permission, never a step, and
  stays unexposed.
