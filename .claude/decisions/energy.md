# Energy and reports: the record

The dated record behind `.claude/rules/energy.md`. A rule says what holds
now; an entry here says what was measured, and what was refused, on its
day. When the two disagree, the rule is right and this file is history.

## MELCloud Home

- Home telemetry: `/telemetry/telemetry/actual/{id}` validates
  `measure` (unknown → 400, so the vocabulary is enumerable; only
  `rssi` and `power` — the on/off boolean history — exist; live-probed
  2026-07-17 on a guest account — guests DO get telemetry).
  `/telemetry/telemetry/energy/{id}` did not then and does now: probed
  on an air-to-water unit on 2026-11-21, every measure name answers
  `400` with an empty body — the two interval measures the SDK read
  until 61.0.0 (`interval_energy_consumed`, `interval_energy_produced`),
  a made-up one, none at all — except the air-to-air one,
  `cumulative_energy_consumed_since_last_upload`, which answers `200`
  with no point, indistinguishable from an idle window on a unit that
  is not idle. Never conclude "no data" from an empty payload without
  re-checking the measure name against a known-good one.
- The energy telemetry was narrowed on 2026-11-20 around noon UTC
  (com.melcloud's last read that passed on the owner's Homey is of
  11:08, the first that failed of 12:08). What it serves an air-to-air
  unit since, live-probed 2026-11-21: `interval` is `Hour` or `Day`,
  and `Minute`, `Week` and `Month` answer `400` whatever the window,
  the casing or the date format, where the grammar was a
  case-insensitive .NET enum of the five (anything else → 500,
  missing → 400; the `PT1H` ISO style never worked). Buckets are UTC
  hours and UTC days, sparse (only active periods return points), and
  the hour in progress is answered, moving in the counter's 100 Wh
  steps.
  `to` is NOT APPLIED: a response runs from `from` for a span of its
  own, or to now. At `Hour` the span is 24 buckets: a one-hour and a
  three-hour window, a day old, each came back with the 24 buckets
  that follow their `from`, and a 30-hour window with those 24 and no
  more. At `Day` it is 31 days: a 30-day window answered the 31st day
  too (charted double before it was caught), a month came back whole,
  and three months empty for a unit active on its last three days. A
  `from` inside a bucket does not answer that bucket whole: at 03:30
  and at 03:59 the 03:00 bucket was not answered at all, while a read
  from 06:38 did carry a 06:00 one. `fetchAtaEnergy`
  (`src/facades/home-energy.ts`) owns all of it: chunks of 24 hours or
  30 days counted on the UTC clock from a bucket boundary, a bucket
  answered twice kept once, and the hour buckets cut back to the
  window they were asked for. It sends `to` on the next bucket
  boundary all the same: the wire applied `to` before it was narrowed,
  and should it again, a bound cut to the minute would leave out the
  bucket that starts on it (found in review, by simulation).
- An air-to-water unit's energy is `/report/v1/combined-energy`
  (`getAtwEnergy`), the endpoint the MELCloud Home apps read
  themselves (public record: andrew-blake/melcloudhome, ADR-027),
  live-probed 2026-11-21. One report per request, with the datasets
  `interval_energy_consumed` and `interval_energy_produced` in kWh
  beside an `outside_temperature` one the SDK does not read. `period`
  is `Daily` (hour buckets), `Weekly` or `Monthly` (day buckets);
  `Hourly` and `Yearly` answer 500, and so does an air-to-air unit
  (probed at `Daily`). Idle buckets are left out; the hour in progress is
  there and grows (one bucket read 0.333 kWh at :51 and 0.467 once
  closed). THE TRAP: past one period — a day at `Daily`, seven days at
  `Weekly`, a calendar month at `Monthly`, counted from `from` — the
  wire repeats the previous point at each period boundary. Under a
  label the real bucket also carries it reads as a duplicate; where
  the real bucket is idle it stands alone under that label, so nothing
  can sift it out afterwards, and the report's own totals count it (a
  two-day `Daily` total read 8.2 for 8.07 of real buckets). A request
  therefore never spans more than one period and starts on a midnight
  of the unit: one day at `Daily`, 28 days at `Monthly`, which no
  month is shorter than — `fetchAtwEnergy`'s whole job. Checked
  against the wire with the built SDK the same day: its 30- and 92-day
  totals equal a single request's minus exactly the repeated points.
  The oldest chunk, at the edge of the ~91-day retention, answered 500
  twice before passing: the core's retry of a read is what carries it.
  The requests are built from calendar DATES of the unit
  (`toPeriodWindows`), each bound the start of a date: where a clock
  change skips midnight (the Azores, Chile, Egypt, Lebanon, Cuba) the
  day opens at 01:00, and spans counted from that instant opened every
  later request at 01:00 too (found in review, by simulation). The day
  the clocks go back was probed, 2026-10-25 on a unit of the EU: its
  25 hours came back whole from one request, no point repeated, and
  the two passes of the hour the clock reads twice carry ONE label —
  `02:00` twice in the produced dataset, once in the consumed one, the
  report's totals counting each. Which pass a lone label is cannot be
  told, so `toAtwEnergySeries` reads every such label on its LATER
  instant: read on the earlier one, a pass still in progress would
  pass for an hour that has closed, and a consumer counting closed
  hours would count it while it grows and never the rest.
- A bucket is FINAL once it has closed, on both endpoints. Watched
  around one close on 2026-11-21 (07:58Z to 08:15Z, ten reads): an
  air-to-air bucket and an air-to-water one read the same from 45 s
  before their close to 15 min after it, while the air-to-water hour
  in progress went on growing. The public record has the same for an
  air-to-water unit over a day-long soak (andrew-blake/melcloudhome,
  ADR-027: every completed hour equal to its final value from the
  first fetch after the close, 806 responses). One close and one
  account here: com.melcloud's lifetime meters count a closed hour on
  that footing, and a report showing a meter short of the MELCloud
  app's own figures is where to look first.
- Energy units and the series: the air-to-water datasets are kWh per
  bucket; the ATA `cumulative_energy_consumed_since_last_upload` is
  Wh, in 100 Wh quanta. The READ half of both dialects is
  library-owned: `getEnergySeries` on both Home device facades answers
  HOUR buckets — the finest grain the wire serves, and the one grain
  the two endpoints agree on, an instant each — in ONE unit, kWh, the
  ATA watt-hours DIVIDED by 1000 (division, not `* 0.001`: it is the
  exact arithmetic and the one consumers ran themselves), each
  bucket's start as an epoch-ms instant, per direction: `{ consumed }`
  on an air-to-air unit, `{ consumed, produced }` on an air-to-water
  one, which the wire answers together. A garbled sample degrades
  field-by-field to `null` (never `NaN`, never a throw) and keeps its
  entry. `HomeDeviceAtaFacade.getEnergy` stays wire-verbatim by
  decision — the escape hatch for consumers needing the raw
  `measureData` envelope, one request, the caller's to chunk — and
  consumers must never re-decode either dialect on top of the series.
- Linked units on Home are an OPEN question, and the wire gives no
  divisor (live-probed 2026-11-21, one account, read-only). On Classic
  an indoor unit that is off still reports energy while another unit of
  its outdoor unit runs (the owner's field experience), and the energy
  report carries `UsageDisclaimerPercentages`, a comma-separated list
  com.melcloud counts the entries of and divides by. Home has nothing
  of the kind: `/context` carries no unit count, the energy answer is
  `deviceId` and `measureData` (`type`, `values`) and no more, and the
  only trace of a link is a unit's `capabilities.isMultiSplitSystem`.
  `systemId` does not group siblings: it was `null` on the one
  multi-split unit read (a first-generation adapter, `melCloudWiFi`)
  and set on a unit that is not multi-split (`fourthGenWifi`). That
  multi-split unit answered no hour bucket over a day and 0.9 kWh over
  92 days, and its siblings are not in the account: whether Home
  answers a unit's own energy or its outdoor unit's on each is NOT
  measured. It takes an account holding two units of one outdoor unit;
  until then the Home meters count what the wire answers per unit,
  undivided.
- The grain of a Home energy CHART follows the span asked for, never
  the time of day (62.0.2): hour buckets up to one day of window, day
  buckets beyond, as the Classic report does (its wire answers hours
  for a one-day report alone). The cutoff sat at a day and a half
  until then, "halfway to the next whole-day option", which holds for
  whole days counted back from now: com.melcloud anchors "N days" on
  local midnight, so its "2 days" spans one to two days and charted
  hours before noon, days after. The minute of margin left above one
  day is for a rolling day, whose `from` the caller stamps a beat
  before the library stamps `to`.
- No instantaneous power exists anywhere on the Home API: not in
  `/context` settings (raw enumeration 2026-07-17: 11 ATA / 15 ATW
  names, none energy-bearing — no `CurrentEnergyConsumed/Produced`
  analog to Classic ATW's list fields), not as an `actual` measure.
  Any Home power figure must be derived from energy buckets ÷ duration,
  and the finest bucket is an hour since 2026-11-20.
- Historical telemetry windows mix semantics: May–June 2026 ATA daily
  values are counter samples (~10^5 Wh), not consumption — bound any
  backfill by plausibility or restrict it to recent windows. Observed
  retention ≥ 75/91 days (ATA/ATW), possibly just device onboarding
  age.
- Home report semantics (comfort-graph / internaltemperatures /
  trendsummary): the BFF rounds the window down to full days of the
  unit (`clocks.md`);
  datasets are irregular event-driven samples (each series has its own
  time grid — the facades resample with LOCF); `previousTriggers`
  carries the last pre-window sample per series (`value: null` with a
  `9999-12-31` sentinel when none) and seeds the resampler;
  comfort-graph annotations WITH a label
  (`REPORT.COMFORT_GRAPH.OVERLAY_KEY.<MODE>`, ATW only) are
  operation-mode bands — the same vocabulary as the Classic pie
  (`LEGIONELLA` ↔ `LegionellaPrevention`) — while annotations WITHOUT
  a label (internal-temperatures) mark missing-data ranges. Dataset
  `label` fields are i18n keys, useless for display.

## MELCloud Classic

- The Classic listing's `CurrentEnergyConsumed` is two things under
  one name. On an air-to-water unit it is the instantaneous power in
  kW, with `CurrentEnergyProduced` (typed, and what com.melcloud's
  `measure_power` reads since 2023). On an air-to-air unit, where this
  SDK does not type it, public clients read it as a counter in Wh
  behind `HasEnergyConsumedMeter` (pymelcloud, and Home Assistant's
  energy sensor through it); the untyped field survives into
  `ClassicDevice.data`, the listed payload being kept whole. Nothing of
  the air-to-air counter was measured here, and it is NOT a source for
  a meter: the public record has it reading 0 at times, moving 3.3 to
  7.7 times less than `/EnergyCost/Report` where MELCloud's energy
  correction is active, and no lifetime figure (com.melcloud's
  energy-reports record, the cures weighed and left).
- Classic serves its reads over POST (`/EnergyCost/Report`, `/Report/*`,
  `/Tile/Get2`): each passes `...READ_OVER_POST`
  (`idempotent: true`) so api-core retries it like a GET on a 500/502/
  503/504 and holds no sync tick for it. Measured 2026-10-21 on a Homey:
  the :05 bursts (sixteen Home reads, thirteen Classic reports) draw
  empty-bodied 500s and 502s from MELCloud on some devices every hour;
  without the retry, three consecutive misses on one device hold the
  host's "energy reports failing" warning. A write never gets the flag.
- The nightly Classic failure was never an HTTP status: at 01:05 the 23
  `EnergyCost/Report` reads a Homey fires within half a second drew 14
  `TypeError: fetch failed` at undici's 10 s connect timeout and 9
  `TimeoutError` at the client's 30 s budget (2026-10-22), while the
  same burst passed 30 s later from a second host on the same public
  IP. Those two limits are also where the nights began to be lost.
  Until 24.0.0 (2026-04-12) the client waited without limit, and a
  slow answer after 01:05 was a late write: on the owner's Homey,
  January to April 2026, up to 190 s late with no read provably lost.
  Since then it is a lost read, from 2026-04-25 on, before the host's
  wall-clock anchoring of July made the loss near total (com.melcloud's
  energy-reports record dates both onsets). The limits stay all the same: a read
  never answered would otherwise stop its report until the host
  restarts.
  api-core 2.2.0 retries a read on those too (`isTransientFailure`),
  and every failure line the SDK writes goes through the core's
  `logFailure` (api-core 2.3.0, adopted with 60.3.0): a failure the core
  has a class for — an `HttpError`, the `APIError` family, a transport
  failure, anywhere in the `cause` chain — is ONE line naming that
  chain and carries no error object, because a host logger prints only
  the message and a transient's ten transport frames read as a crash in
  a report; anything else keeps the object and its stack. The seats
  here are `safeRequest`, the refresh-token exchange and the after-write
  refresh of `fetchDevices`; the cycle and resume lines are the core's
  own. Never spell a chain locally again (60.2.0's `describeCauses` went
  with the adoption) and never log a classified failure as
  `(label, error)`. The apps reach the same three helpers through the
  root barrel (60.4.0: `src/errors/index.ts` forwards `logFailure`,
  `isKnownFailure` and `failureCauseChain` beside the core's error
  family), so their own lines — com.melcloud's
  `Energy report fetch failed:` — take the one-line form without a
  direct api-core pin: the SDK stays the apps' only API boundary. The
  nights did still fail under the retry, and com.melcloud 46.16.1
  pulled the next lever, the burst itself: each device takes its own
  instant in a report's slot, the Classic nightly reads left 01:05, and
  a failed report run is retried by the host a quarter of an hour
  later. A connection pool per origin is NOT that lever: in diagnostic
  report 2acb0764 (2026-11) a Homey firing only two `EnergyCost/Report`
  reads at 00:05:00Z had both spend their five 30 s attempts, about
  165 s, on three nights running, and its device listing timed out
  until about 00:10Z — the silence is not one host's burst. Whether it
  is MELCloud's own or the doing of the app's installs firing together
  is not known. A longer timeout stays the wrong lever either way: it
  would have saved the slow nights of spring 2026 and not these, silent
  for five minutes and more, which the host's own instant and retry
  answer.
- Classic `/EnergyCost/Report` returns per-bucket arrays for BOTH types
  (ATA per-mode consumption; ATW consumed + produced per category) with
  numeric `Labels`/`LabelType` — day-of-week labels are .NET 0-based
  (Sunday = 0) unlike the 1-based ISO labels of `Report/*`. ATA Home
  daily energy buckets are watt-hours and idle days are omitted
  entirely; ATW buckets are kWh.
