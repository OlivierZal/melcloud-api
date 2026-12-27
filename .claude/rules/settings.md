---
paths:
  - 'src/{holiday-mode,protection}.ts'
  - 'src/facades/{classic-base,classic-base-zone,classic-building,holiday-mode-state}.ts'
  - 'src/facades/{home-base-device,home-building,home-manager,home-protection,settings-union}.ts'
  - 'tests/contracts/{holiday-mode,protection}-*.test.ts'
  - 'tests/contracts/settings-{table-names,union}.test.ts'
  - 'tests/unit/{home-facade-manager,protection}.test.ts'
---

# Frost protection and holiday mode

The record is `.claude/decisions/settings.md`.

## A holiday window on MELCloud Home

Measured by writes on one unit, an hour ahead of UTC (2026-11-21).

- The wire reads both bounds on the unit's own wall clock. A window goes
  out as the caller's instants on that clock, one write per clock the
  units sit on.
- It arms a window at its start and takes none that has begun: it answers
  `404`, and stores that window all the same, enabled and unarmed. So a
  start that is not a minute ahead of now is sent a minute ahead
  (`HOLIDAY_START_LEAD`), a change to a holiday in progress included.
- It does not check the order of the bounds. `toClockWindow` refuses a
  window that ends before it can start, on what each clock's write
  carries, before the first request leaves.
- `isEnabled` is the wire's flag and an end that is not past, on both
  dialects: the flag outlives the window. An end that cannot be read
  closes nothing.

## Where MELCloud Classic keeps them

- `FPDefined` and `HMDefined` are declarations, not guarantees: MELCloud
  may refuse the building's read with a `401` on a valid session. A read
  asks the zone first, then falls back on a device when the flag is true
  or unknown. A false flag reads the device level alone, where the zone
  would answer "never configured".
- What a building answers from its devices is a sample, the settings of
  one unit, while its write reaches every unit. The units of one building
  can differ.
- A write goes to the level the flag names.
- These settings read the listing again after their POST, whose answer
  carries neither state nor flags.
