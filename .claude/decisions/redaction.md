# Redaction: the record

The dated record behind `.claude/rules/redaction.md`. A rule says what holds
now; an entry here says what was measured, and what was refused, on its
day. When the two disagree, the rule is right and this file is history.

- Secrets never travel inside a thrown error. `HttpError` redacts its
  whole snapshot at construction — request headers, BODY and query
  parameters, plus the response headers — because that object reaches
  every host logger and lands verbatim in the diagnostic reports users
  paste into issues; one leaked a live bearer token before the fix.
  The body matters as much as the header: Classic's
  `/Login/ClientLogin3` posts the account's password and email, so a
  header-only redaction (the first attempt, caught in review) still
  leaked the credential. Redaction sits in the constructor rather than
  at the logging sites so no future call site can reintroduce the
  leak; the sensitive-key vocabulary is the ONE bound `redaction`
  engine in `src/observability/context.ts`, seated into the core's
  call shells and log lines through `BaseAPI`'s super() options —
  never re-declared, never wrapped locally. The RESPONSE is redacted
  too, headers and body:
  an upstream echoes the credential it just rejected (a Classic 500
  returns `LoginData.ContextKey`, the OIDC token endpoint names the
  refresh token in its error text), which is why `response.data` is
  typed `unknown` — a failed body is a diagnostic payload, never a
  contract. Two rounds of review were needed to reach that: the first
  attempt redacted headers only, the second still left the response
  body raw. When adding a wire field that names a credential, extend
  the ONE vocabulary — `owneremail` is there because the Classic list
  payload carries the account address on every device of every
  successful sync, the single entry that blanks a routine 200.
- Personal data is the vocabulary's SECOND tier, declared apart from
  the credentials (api-core 1.10.0, adopted with 59.4.0) because it
  answers a different rule: a credential never reaches a log because
  it opens an account; a user-entered string never reaches one because
  the user typed it, and a diagnostic report pasted into a public
  issue reproduces it — the "type and id only" rule the connectivity
  lines follow (`availability.md`), applied to the dumps that print bodies up to the
  core's 4 KiB bound (api-core 1.12.0). The engine blanks both tiers the same way,
  case-insensitively, through every seat the one bound engine reaches.
  `PERSONAL_DATA_KEYS` in `src/observability/context.ts` declares
  thirty-three keys, in three lots. Nineteen from this SDK's own types
  (59.4.0, 59.5.0): Home `/context`'s `givenDisplayName`, `firstname`,
  `lastname`; Classic `/User/ListDevices`'s `DeviceName`,
  `BuildingName`, `AreaName`, `FloorName`, `Zone1Name`, `Zone2Name`,
  `OwnerName`, `AddressLine1`, `AddressLine2`, `City`, `District`,
  `Postcode`, `Latitude`, `Longitude`; and the network identifiers
  `MacAddress` and `LocalIPAddress` (Home's `macAddress` rides the same
  match) — Recital 30 lists IP addresses among the online identifiers
  (CJEU C-582/14 _Breyer_, for a dynamic public address), the Article
  29 Working Party treated a MAC address as personal data (Opinion
  13/2011), the LAN address maps the owner's home network, and none of
  the three serves a diagnosis.
  Five from what real payloads still PRINTED (62.3.0). A com.melcloud
  report of 2026-11-23 carried the full name of a Classic account
  holder, so every exchange of one account was read through the bound
  engine that day, key paths and value shapes only, never a value. It
  found the bare `name` key (the account holder under
  `LoginData.Name`, printed whole at every sign-in; a building at the
  root of the Classic listing and under Home's `buildings` and
  `guestBuildings`; a Classic floor and area), `MapLatitude` and
  `MapLongitude` (the account's map, same sign-in answer),
  `WeatherObservations` (the weather at the building, which
  `/Group/Get` and `/Device/Get` carry: its sunrise and sunset, to the
  second, place the house about as well as the coordinates) and
  `connectedInterfaceIdentifier` (how Home addresses a unit's adapter:
  twelve hexadecimal digits on four units of five, the form of a MAC
  address — that it IS the adapter's MAC is not established, none
  equalled a Classic `MacAddress` on an account whose units are not the
  same ones).
  `name` had been EXCLUDED until then, by decision: Home spells a
  device setting's name with the same word (`HomeDeviceSetting.name`,
  the key `setting()` in `home-base-device.ts` reads), a key is blanked
  wherever it rides, and a dump with its setting names blanked
  diagnoses nothing. api-core 2.5.0 gave the vocabulary a way to take
  ONE seat back (`notPersonalUnder`), so the word is declared and
  `NOT_PERSONAL_UNDER` exempts it under `settings` alone: every other
  `name` either wire grows is blanked until someone argues for it.
  Never turn that around into a list of the parents where `name` IS
  personal: the Classic building sits at the root of its listing,
  where nothing encloses it.
  Nine on the key's NAME alone, each read `null` or empty on the
  accounts measured, so what they carry when set is not known:
  `CustomerName`, `BuildingAddress`, `BuildingCity` (the energy
  report), `Owner` (a building's owner record, of unknown shape; a
  number on a unit), `ListPendingInvite`,
  `ListOwnershipChangeRequest` (the sign-in answer) and, since 62.3.1,
  `Scene`, `SceneOwner` (a device read) and `WeatherForecast`, which
  carries what `WeatherObservations` does in the same body. Blanking a
  key that carries nothing costs a reader one thing, which the second
  reading of 62.3.1 named: the engine writes the mask over a `null`
  too, so a dump no longer tells a scene that is SET from none, on a
  unit whose setpoint "comes back". Printing a `null` as `null` under a
  blanked key gives that back at no cost to privacy, and api-core 2.6.0
  does it, for every key and both SDKs at once. The same reading listed
  two keys the wire names a SECRET by, `Passcode` (a device read) and
  `RandomKey` (the sign-in answer): they joined the credential tier in
  62.3.1, on their name too. The five were in the measure's own output
  and the first pass decided nothing on them; an independent reading
  found them there.
  KEPT, as trades: `SerialNumber`, a unique device identifier but not
  observable on the network, and the figure a report and the owner name
  the unit by; the account and unit ids and the country, what a report
  names a thing by; and a Classic building's `Location` — a number that
  maps one to one to the building's city on the account measured (five
  buildings, three cities), so a place at city grain, but the engine
  matches a key wherever it rides, headers included, and `Location` is
  the HTTP header a sign-in diagnosis reads. `OwnerEmail`/`email` were
  already the credential tier's. When a wire field the user types is
  added, extend THAT list, never a log-site filter;
  `observability.test.ts` pins the list key by key, the exemption, the
  kept keys by name, and the dumps of a sign-in, a listing, a
  `/context` and a group read.
