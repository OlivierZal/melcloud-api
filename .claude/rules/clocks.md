---
paths:
  - 'src/{atw-state,error-log,holiday-mode,temporal,utils}.ts'
  - 'src/facades/{classic-device-atw,holiday-mode-state,home-base-device,home-energy,home-report}.ts'
  - 'tests/{contracts,unit}/error-log.test.ts'
---

# Clocks and dates

The record is `.claude/decisions/clocks.md`.

- MELCloud Home speaks two clocks. Telemetry (`/telemetry/telemetry/*`)
  is in UTC. Reports (`/report/v1/*`) and holiday windows are on the
  unit's own wall clock, the `timeZone` of `/context`: a report read goes
  through `onUnitClock`.
- Home's error log is read as UTC, which was not measured.
- MELCloud Classic writes the wall clock of the building and names no
  zone. A date is read in the client's `timezone`, the host's when unset,
  so it can be hours off: reason on it in days. One date is in UTC,
  `LastCommunication`, in the answer to a device's write.
- An instant is normalized here once, as `…EpochMs`, and no host derives
  it again. What cannot be parsed reads `null`, never `NaN`, which JSON
  would turn into `null` without a word. A date of year one is MELCloud's
  "never".
- The pages of the error log are this library's on both accounts
  (`resolveErrorLogWindow`, `isWithinErrorLogWindow`). Both bounds are
  days of the host's zone, inclusive. The newest page alone has no end,
  and it alone holds an entry with no date.
