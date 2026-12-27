# Reachability and faults: the record

The dated record behind `.claude/rules/availability.md`. A rule says what holds
now; an entry here says what was measured, and what was refused, on its
day. When the two disagree, the rule is right and this file is history.

## MELCloud Classic

- Classic reachability: the list `Offline` flag is garbage — live-probed
  2026-07-28, it flaps minute-to-minute on healthy units (9 of 13 alive
  devices flagged offline, membership changing between two runs one
  minute apart). The trustworthy signal is `LastTimeStamp` staleness,
  but it speaks building-local wall clock, not UTC (09:33 read at
  07:35 UTC in a UTC+2 building): worldwide skew reaches ±14 h, so only
  day-scale thresholds are safe. The device facades encapsulate this as
  the cross-dialect `isAvailable` contract (Classic: 24 h staleness;
  Home: an hour of the `/context` `isConnected` flag reading `false`) —
  consumers must never map
  the raw `Offline` flag to anything (com.melcloud #1479/#1481).
- One Classic date IS on a known clock: `LastCommunication`, in the
  answer to a device write, is UTC. On 33 answers of healthy units
  (thirty of five air-to-air units, three of an air-to-water one,
  September to November 2026) it was never more than four minutes behind
  the server's own `date` header, `Offline: true` or not. It was almost 22
  hours behind on a unit its owner sent seven orders to in two minutes
  (report of 2026-12-20): seven `200`, none received, and nothing told
  them. `readAnsweredSilence(answer)` gives a host that date past an hour,
  to word. It holds NO STATE and moves no `isAvailable`, by choice: a
  first draft of 64.0.0 made the unit unavailable until its listing dated
  a new contact, an independent reading found three ways for that evidence
  to outlive the silence, and a Homey device made unavailable refuses its
  Flows too. Not measured on a ventilation unit; a group or a power write
  carries no such date.
- Classic communication lines are EDGES too (62.3.0), the twin of the
  Home connectivity lines below. A com.melcloud report of 2026-11-23
  showed a unit greyed as "not communicating" and nothing to date it:
  the listing body is over the core's 4 KiB bound, so `LastTimeStamp`
  never prints, and no line was written when the predicate flipped
  (its energy history placed the silence in May). `ClassicDevice`
  remembers the verdict of `hasStoppedCommunicating` — the ONE
  predicate, in `entities/types.ts`, the facade's `isAvailable` reads —
  and `trackCommunication()` answers the edge a listing sync crosses:
  `stale` on the first that reads the stamp over the window old, a unit
  that JOINS the registry that way included, so a host that starts over
  a silent unit says so at its first sync; `resumed` on the first that
  reads it fresh again. The registry collects them
  (`syncDevices` returns `ClassicCommunicationEvent[]`) and the cycle
  logs each, the unit by TYPE and ID, the stamp as the wire gave it
  (building-local wall clock, day-scale reasoning only). `stale` is an
  ERROR on purpose, and that is what makes an edge enough without a
  reminder: a Homey report keeps its error stream apart from the
  hundred lines of stdout (one line in the report above, hours old), so
  the line outlives the routine traffic that buries a `log`. Only a
  listing sync moves the record: a write's echo merges a partial
  payload and judges nothing.
  Three corrections of 62.3.1, each reproduced by an independent
  reading of 62.3.0. The line quotes the stamp and CLAIMS NO DURATION:
  the predicate judges a building-local stamp against a UTC clock, so a
  building west of UTC reads a day of silence after thirteen (UTC-11)
  to twenty-three (the Azores) hours of it, and "over 24 h" was false
  there (availability itself flips at that same instant, as it always
  did: only the written claim was new). A stamp that CANNOT BE READ
  still reads as heard from, for the line as for `isAvailable` (no unit
  is greyed on a stamp nobody can read), so it ends a silent unit's
  episode; what changed is the WORDING, which claimed "communicates
  again, last at null" and now says the listing gives no readable date
  (`readCommunicationSilence`, the three-way reading, tells the
  reporter which). A first cut of 62.3.1 made such a stamp move nothing
  for the line alone, and a second independent reading caught what that
  cost before release: the tile read available again with no line, and
  greyed again with none, the line and the tile no longer on ONE
  predicate. The edge is back on it. And the year-one stamp, MELCloud's
  marker for "never happened" (`isUninitializedWireDate`), is worded
  ("has never communicated with MELCloud") rather than dated. That the
  wire puts that marker in `LastTimeStamp` is NOT measured.

## MELCloud Home

- Home connectivity lines are EDGES, unthrottled by design (59.3.0). The
  only availability signal a Home unit has is the `/context`
  `isConnected` boolean, tracked as a streak (its start stored,
  below) that
  `isAvailable` reads against `STALE_DISCONNECTION_HOURS`; until 59.3.0
  nothing wrote a line when the flag flipped or the window closed, so a
  report could not date a Homey "unavailable". `HomeDevice.sync` answers
  the edge a sync crosses (`disconnected` on the first `false`, `stale`
  once per streak on the first sync past the window — the same
  predicate `isAvailable` reads, so the line follows the greyed tile at
  the next sync, up to a minute late, logged as an error so the report
  dates it —
  `reconnected` with the streak's start and sync count), the registry
  collects them and the sync cycle logs each one. That count is CYCLES,
  which holds only because the cycle hands the registry ONE entry per
  unit id (59.3.1): `/context` may list a unit under both `buildings`
  and `guestBuildings`, and the flat guest-then-owned list used to
  reach the registry as is — the upsert's last-write-wins kept the
  owned tag, at the price of two `sync()` passes per cycle, invisible
  until 59.3.0 started counting and then doubling its count. The list
  is collapsed through a `Map` in the same order, so the owned entry
  still wins (the order is load-bearing — never "drop repeats") and the
  unit is synced once; the buildings `fetch()` returns stay
  wire-verbatim, a cross-listed unit under both. No reminder and no
  coalescing, unlike the drift streak (`wire.md`): whether a healthy unit ever
  reads `false` is not known (12/12 `true` on the ones probed), so if the
  flag flaps the open/close pairs ARE
  the finding a report must show, and at the one-minute cadence that is
  two lines per flap, never a line per fetch. The unit is named by TYPE
  and ID only — `givenDisplayName` and every other user-entered string
  are personal data and never reach a log line — and the drift line
  names the pruned unit the same way (id salvaged loosely from the raw
  entry, paths relative to the entry, never values).
  `HomeBaseDeviceFacade.isConnected` is the RAW flag, back after 44.0.0
  removed it, for comparison with the official app and never for
  availability: `isAvailable` stays the contract. The motivating report
  (2026-10-02): an Ecodan ATW on Home reads "offline for hours" while
  the ATA on the same account never does; the availability code is
  identical for both, so the asymmetry can only come from the per-unit
  flag, from the wider ATW strict schema (a drifting ATW entry is
  salvaged out of the registry — pruned, not offline — which the named
  drift line now tells apart) or from the Homey itself.
- Home waits an HOUR before a unit reads unavailable, Classic a day
  (63.3.0, the owner's word of 2026-12-22). Both waited 24 h from July
  2026 on, for two reasons that are not one. Classic's is the clock:
  `LastTimeStamp` is the building's own wall time, so nothing finer than
  a day can be told from a time zone. Home's was that nobody had seen
  `isConnected` read `false`. It has been seen: one air-to-air unit whose
  link was down read `false` at every sync for 4 h 52 min, one a minute
  and a restart of the host included (2026-12-22), while the MELCloud
  Home app showed it offline and Homey showed it available, taking
  orders that nobody received. The flag is MELCloud's own verdict and
  needs no clock; the hour is what is left of the caution, and a router
  that restarts comes back inside it. The two constants are two on
  purpose (`STALE_COMMUNICATION_HOURS`, `STALE_DISCONNECTION_HOURS`), and
  `tests/contracts/is-available.test.ts` states each leg's wait. NOT
  known: whether a healthy unit ever reads `false`, and for how long; the
  public record has the question and no answer (andrew-blake/melcloudhome,
  issue 440). Nothing was watched on an air-to-water unit, and the one
  report there is, the Ecodan of 2026-10-02 shown offline for hours, was
  never compared with the MELCloud Home app: under the day, its tile
  meant more than 24 h of `false` each time, and it reads offline sooner
  and for longer now. A report of a unit greyed while that app shows it
  online is what would bring a longer wait back, for its type.
- The START of a Home disconnection streak is stored (63.2.0, the
  `disconnections` setting), because the wire dates nothing. It lived in
  memory until then, so a host that restarted read a unit cut off for
  days as available for the whole wait again, 24 h then: seen red end to
  end, two clients over
  one store (`tests/integration/api-lifecycle.test.ts`). The old comment
  called starting over "deliberately conservative". What the window
  protects from is a flag that flaps, and a stored start takes no risk
  the one in memory did not: a host whose own network is down for three
  days syncs nothing and keeps its start all along, and a stopped host
  now does the same. The unit has to read `false` at the last sync before
  and at the first after, and one `true` closes the streak a sync later.
  Classic has nothing to store, its listing carrying `LastTimeStamp`;
  heatzy-api has no availability contract at all.
  What is stored MIRRORS the registry: `HomeAPI.#syncUnits` is the one
  door to `registry.syncDevices`, it hands the stored starts to the units
  that join and then writes down what the registry holds, so a unit that
  reconnects, leaves the listing or drifts out of it, a sign-out and an
  account with no home each drop theirs. `clearPersistedSession` leaves
  it alone on purpose: that runs at every accepted sign-in and at a
  refused renewal, over the same units, and the next listing drops what
  it does not hold. Written on a CHANGE, never per sync (a host may pay
  for each write: melcloud-mcp keeps its settings in a key-value store),
  hence the sorted ids; `''` when every unit is connected, the settings'
  cleared value. A text nobody can read dates nothing and is written over
  at that sync.
  A wrapper built over a stored start reports where the unit stands at
  its first sync: `disconnected` with that start inside the window (a
  report's log begins with its host, so the line has to carry the date),
  `stale` past it, as Classic does for a unit that joins silent, and
  `reconnected` with a count of 0 when the unit came back while no client
  ran. That count is this client's own, the syncs of the one before it
  being nowhere: `0 disconnected syncs` after three hours is no defect.
  Every stored key is NAMED by the published settings type, on which a
  host types its own store. 63.0.0 wrote `renewalBackoffUntil` and did
  not name it, and com.melcloud's contract test, which reads the type,
  stayed green over a key the app did not declare. The kernel's list of
  written keys now `satisfies` that type, on both legs.

## A unit's own fault

- A unit's OWN fault is a second contract, `FaultAware` (60.5.0):
  `isInError` (Classic `HasError`, Home `isInError`) and `errorMessage`
  (Classic `ErrorMessages`, trimmed; Home the `ErrorCode` entry of the
  unit's `/context` settings array, the code alone, gated on the flag —
  60.7.0). Home was read as flag-only until a unit in `E6` was read on
  2026-11-18: its settings array carried `IsInError: True` and
  `ErrorCode: E6` beside the top-level `isInError` — the `/context`
  device schemas are loose, so the entry was in the registry all along,
  and 60.5.0 had pointed consumers at the error log for a wording the
  listing already gave. Orthogonal to availability by measurement: a unit in `E6` (the
  indoor/outdoor communication fault) stayed `Offline: false` and echoed
  every `SetAta` with `200`, the fault attached (diagnostic report of
  2026-11-06), so nothing but the flag says the unit is faulted — and the
  listing has always carried the three fields (live-probed 2026-11-07 on
  the three device types). `tests/contracts/is-in-error.test.ts` pins the
  contract on both dialects as `is-available` does.
