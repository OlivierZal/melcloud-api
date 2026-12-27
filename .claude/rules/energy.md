---
paths:
  - 'src/report.ts'
  - 'src/api/classic.ts'
  - 'src/facades/{classic-base-device,home-energy,home-report,report-types}.ts'
  - 'tests/contracts/energy-report.test.ts'
  - 'tests/types/report-surface.ts'
  - 'tests/unit/home-report.test.ts'
---

# Energy, reports and charts

The record is `.claude/decisions/energy.md`.

## MELCloud Home

- An empty answer is not "no data": check the measure's name against one
  known to work first. A wrong one answers a bare `400`, or a `200` with
  no point.
- Air-to-air telemetry takes `Hour` and `Day` alone, in sparse UTC
  buckets, and does not apply `to`: an answer runs 24 hours or 31 days
  from its `from`. `fetchAtaEnergy` owns the chunks, the bucket answered
  twice and the cut back to the window.
- Air-to-water energy is `/report/v1/combined-energy`. Past one period it
  repeats the previous point at each boundary, which nothing can sift out
  afterwards. `fetchAtwEnergy` never asks for more than one period, from a
  midnight of the unit, and builds its requests from calendar dates.
- A bucket is final once it has closed. The hour in progress still grows.
- `getEnergySeries` answers hour buckets in kWh, each start an epoch
  instant, on both types of unit. A garbled sample reads `null` and keeps
  its entry. `HomeDeviceAtaFacade.getEnergy` stays as the wire gives it.
- No live power exists on this wire: a power figure is an average over
  buckets.
- Whether an indoor unit of a multi-split answers its own energy or its
  outdoor unit's is not known, and the wire gives no divisor.
- The grain of a chart follows the span asked for, never the time of day:
  hours up to one day, days beyond.
- A report's datasets are irregular samples, carried forward to a common
  grid. An annotation with a label is an operation mode; one without marks
  missing data.

## MELCloud Classic

- Its reads over POST pass `...READ_OVER_POST`, so that the core retries
  them like a GET. A write never does.
- Keep the client's time limits: a read never answered would stop a host's
  report until it restarts. A longer one does not cure MELCloud's silent
  minutes; the host's own instant and its retry do.
- `/EnergyCost/Report` counts the days of the week from Sunday = 0, where
  `Report/*` counts from 1.
- `CurrentEnergyConsumed` is a power in kW on an air-to-water unit, and on
  an air-to-air one an unreliable counter: never feed a meter from it.
