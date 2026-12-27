---
paths:
  - 'src/entities/**'
  - 'src/facades/{classic-base-device,home-base-device}.ts'
  - 'tests/contracts/{is-available,is-in-error}.test.ts'
  - 'tests/unit/{classic-device,classic-registry,home-device,home-disconnections,home-registry}.test.ts'
---

# Reachability and faults

The record is `.claude/decisions/availability.md`.

- `isAvailable` is the contract for every host. It waits for a day of
  silence on Classic, dated by `LastTimeStamp`, and for an hour of
  `isConnected: false` on Home. The two constants differ on purpose:
  Classic's date names no zone, so nothing finer than a day can be told.
- Never read Classic's raw `Offline` flag: it flaps on healthy units.
- A line about a lost link is an edge, never one per sync: when Home's
  flag first reads `false`, when the wait is over, as an error so that a
  report keeps it, and when the unit is heard again. It reads the same
  predicate as `isAvailable`. Classic's quotes the date it was given and
  claims no duration, that clock being unknown.
- The start of a Home disconnection is stored (`disconnections`), since
  the wire dates nothing. `#syncUnits` is the only way to the registry's
  `syncDevices`, so that the stored starts mirror it, and it writes on a
  change alone: a host may pay for each write.
- `/context` can list a unit twice, owned and as a guest. The list is
  collapsed with the owned entry last: keep that order.
- `readAnsweredSilence` gives a host the date of a Classic unit's last
  contact, past an hour. It holds no state and moves no `isAvailable`: a
  Homey device made unavailable refuses its flows too.
- A unit's own fault is another contract, `isInError` and `errorMessage`,
  and never touches availability: a faulted unit still answers.
