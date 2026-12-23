# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [66.0.0] - 2026-12-23

### Fixed

- **A group write on MELCloud Classic sends the setpoint you ask for again.** 65.0.0 brought the setpoint of a building, a floor or an area within the range its units share: 12 asked of units that cool left as 16. It leaves as asked, on the half degree, as it did up to 64.0.0, and the limits of each unit are left to MELCloud. A write to one air-to-air unit is still held within the range that unit advertises, and so is each unit of a MELCloud Home building, which is written unit by unit.

### Removed

- **BREAKING**: `getTemperatureRange` on a group, added in 65.0.0: on the facade of a MELCloud Classic building, floor or area, on the facade of a MELCloud Home building, on what `combineAtaGroups` returns, and so on the `AtaGroup` and `ClassicZoneFacade` types. A group holds units of several modes and models, and has no range of its own. The facade of an air-to-air unit keeps it, on both APIs.
- **BREAKING**: the `null` that `getTemperatureRange` took for its mode on a unit, added with it. Leave the mode out to read the range of the mode the unit is in.

## [65.1.0] - 2026-12-23

### Added

- **A combined write says which group it failed on.** `combineAtaGroups(groups, { labels })` and `combineSettingsTargets(targets, { labels })` take a name for each group or target, in the same order: the name of its account, say. A write that fails on one throws that failure under its name: an `Error` whose message opens on it (`MELCloud Classic: …`) and whose `cause` is the failure itself, with its class and its fields. A group that wrote to several units, a MELCloud Home building, has each of its failures named so. A list shorter than the groups or targets names the first ones, the others keep their failures as they are, and a host that gives none gets every failure unnamed, as before. A host no longer needs to wrap each group or target to name its failures.
- `flattenFailures(error)`: the failures of a write to several units, one by one and in order. Such a write throws one failure as itself, or under the name given to its group or target, and several as one `AggregateError`, which can hold another: this gives each of them, to log with `logFailure`. An error that bundles no other is the one entry.
- `joinFailures(error)`: a failed write as one `Error` whose message lists its failures, for where a message is all that can be shown. It opens on the message of the `AggregateError` that bundled them, gives each distinct reason once, and keeps that `AggregateError` as `cause`. What caused each failure is not in the message: `flattenFailures` gives them, to log with their causes. An error that bundles no other comes back as itself.
- `CombinationOptions`, the type of `{ labels }`.

### Changed

- Where a write can take several requests (a combination, the group state or the power of a MELCloud Home building, MELCloud Home's holiday mode switched on), a rejection that is no `Error` is thrown as an `Error` that says what was thrown: the value for a text, a number, a boolean, a bigint or a symbol (`raw refusal`), and its type alone for anything else (`a thrown object`, `a thrown undefined`), which is never read for what it holds. The message was what JSON makes of the value (`"raw refusal"`), and a value JSON refuses, a bigint or an object that holds itself, threw a `TypeError` in place of every failure of the write. The value is kept as `cause`. Such a rejection comes from a host's own group or target, or from an `abortSignal` aborted with a text: every failure of MELCloud's is an `Error` already, and is unchanged.
- `combineAtaGroups` and `combineSettingsTargets` take a second, optional argument, which `map` would fill with an index: `pairs.map(combineAtaGroups)` no longer compiles, though it runs as before, and is written `pairs.map((groups) => combineAtaGroups(groups))`. A direct call compiles unchanged.

## [65.0.0] - 2026-12-23

### Added

- **A group answers the setpoint range its units share.** `getTemperatureRange(mode)` is on the facade of a MELCloud Classic building, floor or area, on the facade of a MELCloud Home building, and on what `combineAtaGroups` returns: `{ min, max }` in °C, for the mode named or, with none, for the mode each unit is in. It is `null` when the air-to-air units do not all resolve the same range (units in modes of different ranges, one that is off included, or units of different bounds), and when there is none. What `combineAtaGroups` returns answers a range only when every group answers the same one. It reads what the units held at the last sync, or after the last write, and sends no request. A host reads a group's bounds there first, and falls back on `ClassicTemperature` only where it answers `null`.
- `getTemperatureRange` takes `null` for no mode named, on a unit as on a group: the mode of a group state is handed over as it was read, `null` where the units differ.

### Fixed

- **A group write on MELCloud Classic holds its setpoint within the range the units share.** A building, a floor or an area sends one setpoint to all its units, and sent it on the half degree with no bounds. In the field, MELCloud shows a setpoint outside a unit's bounds for a few minutes, then the one the unit held before: the change is lost on that unit. No write was made to measure it. The setpoint is now brought within the range the units share, for the mode the write names or, with none, for the mode each unit held at the last sync, or after the last write. When they share none, it is sent as given, on the half degree, as before. It is still one request. What is sent can therefore differ from what was asked, and the registry models take what was sent: a host that shows a setpoint after a group write reads the group, which sends no request. A MELCloud Home building already held each unit within its own range.
- **Bounds that are no range hold nothing.** A unit listed without one of its bounds, or with a lower bound that is not under the upper one, had its setpoint clamped all the same: to no number at all for a missing bound, to the upper bound whatever was asked for bounds the wrong way round. `getTemperatureRange` and `rangeForHomeMode` now answer `null` for such a pair, and for one with a bound that is not a finite number (a numeral in a string was clamped to the number it reads as): the setpoint is sent as given, on the half degree. They answer `null` as well for a mode that is none and names what every object holds (`constructor`), where they answered `undefined`: a write that named such a mode threw a `TypeError` before any request, on both APIs, and is now sent as given, on the half degree.

### Changed

- **BREAKING**: `AtaGroup` and `ClassicZoneFacade` require `getTemperatureRange`. Every facade that answers `getGroup` has it: a MELCloud Classic building, floor or area, an air-to-air unit on either API, a MELCloud Home building, and what `combineAtaGroups` returns. A host that builds one itself, to wrap a group or as a test double, adds the new member. `getTemperatureRange` on `ClassicDeviceAtaFacade` takes `null` too: a double that spells the type of that parameter adds `| null`, or leaves the parameter untyped.
- `ClassicTemperature` is documented as what the units read so far advertise, a fallback where a facade answers no range, and no longer as limits that hold for every unit.

## [64.0.0] - 2026-12-22

### Added

- `readAnsweredSilence(answer)`: since when a MELCloud Classic unit has been silent, read off the answer to a write. MELCloud takes an order for a unit it has lost contact with as it takes any other, and answers `200`: a host had nothing to tell its user, whose order the unit had not received. The answer dates the last contact on the UTC clock, so an hour is enough to tell. No request is added, and `isAvailable` is unchanged.

### Fixed

- **A refused MELCloud Home sign-in says why.** MELCloud Home sends a refused sign-in back to its login page, which gives the reason. The client did not look there, and threw `No authorization code in callback`. It now throws the page's own sentence (`MELCloud Home rejected the sign-in: …`) when there is one.
- **An outage of MELCloud Home's sign-in pages no longer passes for wrong credentials.** When the page a sign-in ended on answered `429`, `502`, `503` or `504`, the client read a refusal: it set the stored credentials aside and called `onAuthenticationLost`. It now throws an `HttpError` (`AuthenticationThrottledError` for a `429`) and tries the stored credentials again.
- A sign-in that MELCloud Home blocks after too many wrong passwords is an `AuthenticationThrottledError`, no longer a refusal of the credentials: automatic sign-ins wait 15 minutes, then resume.
- **A MELCloud Home air-to-water unit on its frost protection has an operational state.** MELCloud Home calls that mode `FreezeStat`, which the client did not know: `operationalState` read `null`, and the zones read `idle`. They read `freezeStat`, as on MELCloud Classic.
- With no credentials stored, a client that starts during a sign-in pause no longer logs that it will restore the session later.

### Changed

- **BREAKING**: the `defrost` member of `ClassicOperationModeState`, `ClassicOperationModeStateZone` and `HomeAtwOperationalState` is named `freezeStat`. The mode it reads is the frost protection of the installation, never a defrost cycle of the outdoor unit. The values stay `5` and `'defrost'`, so what a host has stored still reads. For a defrost cycle, read `DefrostMode` on MELCloud Classic; MELCloud Home reports none, and `HomeAtwOperationMode` no longer names one.
- **BREAKING**: a temperature that MELCloud Home does not report reads `null`. It read `0`, which is a temperature. `roomTemperature` and `setTemperature` of an air-to-air facade, every temperature of an air-to-water facade, and those of `AtwZoneState` and `AtwHotWaterState` are now `number | null`. `ClassicZoneState` and `ClassicHotWaterState` keep `number`.
- An `authenticate()` that fails logs why, in one error line (`Sign-in did not complete: …`), before it throws as it did.
- A `null` under a redacted key is logged as `null`. The mask over it told a reader of a value where there is none.

### Removed

- **BREAKING**: `ClassicAPI.getGroup()`, with its types `ClassicGetGroupData` and `ClassicGetGroupPostData` (`Classic.GetGroupData` and `Classic.GetGroupPostData`). Call `getGroup()` on the facade of a building, a floor or an area, which has read the units themselves since 63.1.0.

## [63.3.0] - 2026-12-22

### Added

- `STALE_DISCONNECTION_HOURS`: how long a MELCloud Home unit may be cut off before it reads unavailable.

### Changed

- **A MELCloud Home unit reads unavailable after an hour without its link, no longer after a day.** `isAvailable` waited 24 h on both accounts. MELCloud Classic needs them, its listing stamping the last contact with each unit on the building's own clock, and keeps them (`STALE_COMMUNICATION_HOURS`). MELCloud Home says itself that a unit has lost its link; the day was there because that flag had never been seen to say so. It has now: a unit whose link was down read `isConnected: false` without a break for the hours it was watched, while the MELCloud Home app showed it offline and this library available. The hour lets a router restart pass. The log lines that date a disconnection follow: the line of a unit that reads unavailable comes after an hour too.

## [63.2.0] - 2026-12-22

### Fixed

- **A MELCloud Home unit cut off for more than a day stays unavailable when the host restarts.** MELCloud Home says that a unit has lost its link, never since when, so the client counts the day `isAvailable` waits for from the first sync that finds the unit cut off. It kept that start in memory: after a restart, a unit cut off for a week read available for one more day. The start is now stored with the settings, and the next client counts on from it. MELCloud Classic is not concerned: its listing dates the last contact with each unit.
- `HomeAPISettings` names every key the client stores. `renewalBackoffUntil`, stored since 63.0.0, was missing from the type a host checks its own store against.

### Changed

- `HomeAPI` stores one more key, `disconnections`: a JSON object of instants by unit id, absent while every unit is connected. It is written when a unit loses its link and when it finds it again, never once per sync, and a sign-out clears it. A host that keeps only the keys it knows should keep this one too, or the day starts over with each client.
- The log line of a unit that reads disconnected says since when, and so does the `disconnected` transition of `HomeRegistry.syncDevices` (`since`, which `stale` and `reconnected` had). A client that starts over a unit already cut off reports at its first sync where the unit stands: disconnected since that instant, unavailable when the day has passed, or connected again. The disconnected syncs that `reconnected` counts are those the client itself read.

## [63.1.0] - 2026-12-22

### Fixed

- **A MELCloud Classic zone whose group MELCloud cannot answer is read all the same.** `getGroup()` on a building, a floor or an area asked MELCloud for the state of the group (`/Group/Get`). That request fails for some buildings whose units the device listing gives well, and it answered no value at all for a group of mixed setpoints, so a host had nothing to show for a zone while each of its units was read.

### Changed

- `getGroup()` on a MELCloud Classic building, floor or area now reads the zone's air-to-air units, as the registry holds them, and sends no request. It is the read a MELCloud Home building has always made: the shared value where the units agree, `null` where they differ. The signature is unchanged. Two things to know. The state is as fresh as the last sync, or the last write: a host that lets its user ask for a refresh should sync, then read. And it says what the units hold, which can differ from the state MELCloud kept for the group.
- `ClassicAPI.getGroup()` still sends the request itself, and nothing in this package calls it any more.

## [63.0.0] - 2026-12-21

### Fixed

- **A MELCloud Home start that gets no usable answer no longer signs in, nor announces a lost session.** At start-up the client checks its stored session with one `/context` read. When MELCloud answered that read with a `503` through every retry, with a `429`, or with a `200` that named nobody, or when the host aborted the start, the client took the session for dead. With credentials stored it signed in again, at every such start, over tokens nobody had refused; with none it called `onAuthenticationLost` and stopped refreshing. The session now stands: nothing is signed in, nothing is announced, and the next refresh reads the devices. Measured on 66 ways a client can start over a stored session: 52 are unchanged and 14 change, on which sign-ins go from 4 to none and announced losses from 7 to none.
- **A MELCloud Home session is no longer thrown away when its renewal fails without being refused.** After a `401` the client renews its access token, and any failure of that renewal cleared the session before the sign-in that followed: a server error, a throttle, a network failure or the host's own abort ended a session whose refresh token nobody had refused, for good where no credentials were stored. Only the token endpoint's own refusal clears it now, a `400` or a `401` (RFC 6749, section 5.2). Anything else keeps the tokens: another status, a page that is no token response, an answer cut short, a transport failure however the runtime words it (workerd's `Network connection lost.` included), the host's abort. With credentials stored, the client still signs in again as before, unless the host has given up: a sign-in begun then was refused before it left and paused sign-ins for a minute.
- **A renewal that gets no answer is not asked again at every request.** The client keeps a session its token endpoint gave no answer on, so it now leaves that endpoint alone for the time it asks (`Retry-After` in seconds), two hours at most, and a minute when it names none. The pause is stored with the session, so a host that builds a client per request honours it too. Measured on a token endpoint that throttles: one token request for a burst of four requests in a second, and none in the half-hour that follows, where an expired token was renewed ahead of every request and again on its `401`.
- **A renewal that lands after `logOut()` no longer signs the client back in.** The tokens it brings are dropped, and so is the answer to a renewal whose session was replaced meanwhile by a sign-in or another renewal: that session stays as it is.

### Changed

- **BREAKING**: `HomeAPI.isAuthenticated()` is `true` for a session the client holds, before MELCloud Home has named its user. It read `true` only once `/context` had named who is signed in, or had answered that the account has no home; it now also reads `true` while the client holds an access token that has not expired, or a refresh token, that no answer has refused. `ClassicAPI.isAuthenticated()` has always answered that way, on its context key. `user` and `context` stay `null` until `/context` names the user: where the devices matter, read the registry or wait for `onSyncComplete`.
- **BREAKING**: `ensureAuthenticated()` no longer lists the account before it signs in. A session that stands answers `true` at once, on either client, and a sign-in runs only where none stands. The listing it issued in between existed for a MELCloud Home session held but not yet named, which now stands.
- `HomeAPI` stores one more key, `renewalBackoffUntil`: the pause above. A host that keeps only the keys it knows should keep this one too, or the pause lasts the life of the client.

## [62.4.1] - 2026-12-21

### Fixed

- **A MELCloud Home session the server has just answered for is no longer signed in again when its buildings cannot be read.** At start-up the client checks its stored session with one `/context` read. When that read named the account but its buildings could not be parsed, even leniently, the client took the session for unusable and ran a full sign-in. That sign-in bought a second read of the listing and nothing else. It cost one sign-in at every start while the payload lasts, two when the stored tokens had been refused as well, on a sign-in MELCloud throttles: a host that builds a client per request paid it at every request. For a host that stores no credentials it cost an `onAuthenticationLost` over a session that was alive; where the stored password had changed, the sign-in was refused, with the same event and a fifteen-minute pause. The stored session is now kept, as MELCloud Classic has always kept its own: the client reads authenticated over an empty registry, the failed listing is logged, and the next sync reads it again. One difference to know: a listing that could not be read once and could right after was read a second time before `create()` returned, and is now read at the next sync.

## [62.4.0] - 2026-12-21

### Added

- **`/zones`: the zone list the two accounts make together.** A house can be listed by both MELCloud accounts, its older units on Classic and its newer ones on Home, and a host that shows both wants it once. The rule that decides it was com.melcloud's own; a second host now applies it, the MELCloud connector for Claude, and two copies would end up listing a house once here and twice there. It is the library's from now on, as pure functions a browser bundle can import (`@olivierzal/melcloud-api/zones`, also exported by the root). Which buildings are one house: `pairSameNameBuildings` pairs a name that exactly one building holds in each account, compared under `toBuildingKey` (trimmed, NFC, letter case kept). How the list reads: `mergeSameNameBuildings` puts one entry in place of a pair's two buildings, over the units of both accounts, then the Classic areas and floors (`toMergedItem` is the same house as one flat item); `sortByBuilding` orders the top level by building name, each Home building followed by its devices; `tagSameNameBuildings` marks `[Classic]` and `[Home]` on a name both accounts hold that could not merge, one account holding it twice; `getSubzones` walks one level down. How a zone is addressed: `getZoneId` joins a model and an id (`buildings_1`, `homeDevices_<id>`), `toMergedValue` gives a pair's `mergedBuildings_<classicId>_<homeId>`, and `isHomeDeviceValue`, `getHomeDeviceId`, `isHomeBuildingValue`, `getHomeBuildingId` and `isMergedBuildingValue` read a value back, by prefix and never by splitting, a Home id being free to hold underscores. The types are `TopLevelZone`, `ListedZone`, `MergedBuildingZone`, `MergedBuildingItem` and `SameNamePair`. Nothing changes for a caller that does not import them: `combineAtaGroups` and `combineSettingsTargets` still take any groups and know no name, and a host still resolves each half of a pair to its facade.

## [62.3.1] - 2026-11-23

### Changed

- **The exact `@olivierzal/api-core` pin advances from 2.5.0 to 2.5.1.** The redaction refuses two more exemptions that would do nothing; this package's own builds as before.
- **`ataTemperatureStep` leaves the `/temperature-range` entry point.** 62.3.0 put that helper in a published module without announcing it, and it appears in no barrel and no reference: it was the facades' own. It is internal again, with the rounding beside it, and `/temperature-range` exports what it did in 62.2.0. The step a unit advertises is read where it was announced, on `temperatureStep` of both air-to-air facades.
- **The README no longer says that building, floor and area names stay readable in the logs.** They have been masked since 62.3.0.
- **A MELCloud Classic write to a unit is pinned on the transport: ONE request, answered by all the model needs.** A new contract counts what leaves the wire for a device write (air-to-air and air-to-water), a group write, a power write and a write that changes nothing: one POST each, and nothing, in the ten minutes that follow as well. It also stages an answer that differs from what was sent and checks what the model takes of it: the fields its `EffectiveFlags` mark, and no other (where MELCloud only acknowledges, a group or a power write, the models take what was sent). No read confirms a write, before it or after it: the shape 57.0.0 restored, which a read added by any route now fails the suite on. `CLAUDE.md` says why with a measurement: once a POST has landed, the listing answers the value just written until the unit has communicated (8 min 18 s on 2026-11-23). Frost protection and holiday mode, whose answer carries no state, still re-read the listing as before. Nothing changes for a caller.

### Fixed

- **An air-to-air setpoint is rounded to the half degree, whatever step the unit advertises.** 62.3.0 rounded to the unit's own step, so a unit that advertises whole degrees was sent `24` for `23.5`. An independent reading of that release reproduced what it does to a host that computes its own targets on half degrees, as the MELCloud extension for Homey does: it asks `23.5`, reads `24` back, takes it for a change made by hand and records it as the user's setting, which then climbs a degree at a time. No unit of that kind could be measured, and a host has no way to learn a unit's step through Homey today. Such a unit is sent half degrees again, as before 62.3.0; a half-degree unit is unchanged (`16.4` goes out as `16.5`). `temperatureStep` still reads the step the unit advertises.
- **A group write on MELCloud Classic puts its setpoint on the half degree too.** `updateGroupState` on a building, a floor or an area sent the setpoint as given, where the same value addressed to one unit was rounded: the two halves of a house combined across both APIs could be sent different setpoints by one write. The registry models take the value that was sent.
- **The line that dates a silent MELCloud Classic unit says only what the listing says.** It claimed "over 24 h" beside the stamp; the stamp is on the building's clock and is judged against UTC, so a building west of UTC read a day of silence after thirteen to twenty-three hours of it. The line now quotes the stamp and claims no duration. A stamp that cannot be read still reads as heard from, as it does for `isAvailable`, so the line and the tile keep moving together; the line now says so (`…: MELCloud's listing gives no readable date for its last communication (null); it reads available`) where it claimed `communicates again, last at null`. And a unit whose stamp is MELCloud's year-one marker is said to have never communicated, not dated to the year one. `readCommunicationSilence` is the three-way reading that tells the three wordings apart.
- **Five more keys are blanked in the request and response dumps.** The reading that 62.3.0's list came from also listed `Passcode` and `RandomKey`, which the wire names a secret by, and `Scene`, `SceneOwner` and `WeatherForecast`, of the kind 62.3.0 declared on their name alone. None was decided on. The first two join the credential keys, the three others the personal ones.

## [62.3.0] - 2026-11-23

### Added

- `temperatureStep` on the MELCloud Classic air-to-air facade, as the MELCloud Home one has it: `1` on a unit whose listing says it holds whole degrees only (`HasHalfDegreeIncrements: false`), `0.5` otherwise, a listing that does not say included.
- **A MELCloud Classic unit that stops communicating is dated in the log.** A Classic unit reads unavailable once MELCloud has not heard from it for over a day, and nothing was written when that happened: a diagnostic report showed a greyed unit and no way to tell since when. The first listing that stamps a unit's last communication over 24 hours old now writes one error line, `ATA unit 123 has not communicated with MELCloud since 2026-05-03T14:22:00 (building time), over 24 h; it reads unavailable`, a client that starts over a silent unit included, and the first that stamps it fresh again writes `ATA unit 123 communicates with MELCloud again, last at … (building time); it reads available`. The unit is named by type and id, never by its name, and the stamp is the listing's own, on the building's clock. `ClassicRegistry.syncDevices` answers those edges (`ClassicCommunicationEvent`), as `HomeRegistry.syncDevices` answers the connectivity ones, and `hasStoppedCommunicating` is the predicate `isAvailable` reads.

### Changed

- **The exact `@olivierzal/api-core` pin advances from 2.4.3 to 2.5.0.** It brings the option the fix below needs: a personal-data key can keep its value under the one parent where it names something else.

### Fixed

- **Names and positions no longer print in the request and response dumps.** A diagnostic report carried the full name of a MELCloud Classic account holder: the answer to a sign-in is small enough to be printed whole, and its `LoginData.Name` was not blanked. Reading every exchange of an account through the redaction showed more of the kind. Now blanked (`******`), in the dumps and in the `HttpError` snapshot: the account holder's name and the position of the account's map (`MapLatitude`, `MapLongitude`) in the Classic sign-in answer; the names of buildings, floors and areas on Classic and of buildings on Home; the weather at the building that a group read and a device read carry (`WeatherObservations`: its sunrise and sunset place the house); and the identifier MELCloud Home addresses a unit's adapter by (`connectedInterfaceIdentifier`, a MAC address in form on older adapters). Six more keys are blanked on their name alone, having read empty on the accounts measured: `CustomerName`, `BuildingAddress`, `BuildingCity`, `Owner`, `ListPendingInvite` and `ListOwnershipChangeRequest`. The names of a Home unit's settings (`Power`, `OperationMode`…) stay, as do the serial number, the ids and the country. Nothing changes in what the client returns: redaction is applied to what is logged and to thrown errors, never to the data.
- **A setpoint between two steps of an air-to-air unit is rounded before it is sent, instead of being lost.** A unit holds a setpoint on its own step, half a degree or a whole one, and both clients sent the value a caller gave as it was. Measured on a half-degree unit of each API: MELCloud Classic accepts `18.4`, lists it until the unit next communicates (eight minutes that day), then answers the setpoint the unit held before, the write being dropped; MELCloud Home accepts `20.6` and answers `20.5` a minute later, and keeps answering `20.75` when the unit already holds the `21` it rounds to. A field report showed the Classic case as a target temperature that "reverts to an old setting": an automation lowered it by 0.4 °C at a time, and only one value in five landed on a step. The setpoint is now rounded to the unit's step, a tie going up, then clamped as before: `16.4` goes out as `16.5` on a half-degree unit, as `16` on a whole-degree one. On MELCloud Classic the rounding and the clamp now come before the check for a write that changes nothing, so a request for a value that comes back to the setpoint the unit holds throws `NoChangesError` and sends nothing, where it used to send that setpoint again. On MELCloud Home a tie between two half degrees used to end on the whole degree (`20.25` on `20`); it now ends on the half degree above. Air-to-water zones are unchanged: no such unit could be measured.

## [62.2.0] - 2026-11-23

### Added

- A `rate-limited` read failure carries the `RateLimitError` it came from as `cause`, as the other kinds of failure carry theirs.

### Changed

- **The exact `@olivierzal/api-core` pin advances from 2.4.2 to 2.4.3.** It brings the MELCloud Home fix below, and nothing else.
- **The reference shows what the clients take from the core.** On a first visit, the generated reference hid the members a client inherits from the core (`authenticate`, `logOut`, `dispose`, `setSyncInterval` and seven more on each of `ClassicAPI` and `HomeAPI`) and every member of the interfaces forwarded from it, such as the request events: the theme hides an external package's members until the reader asks for them. `LifecycleEvents` named the core's type without its callbacks. The core is now part of this reference, and `LifecycleEvents` lists its seven callbacks. Nothing changes in the package.

### Fixed

- **A MELCloud Home session that ends while no credentials are stored is announced.** A Home client holding a stored session and no credentials, whose token MELCloud refused, cleared that session, read `isAuthenticated()` `false` and stopped refreshing without a word: `events.onAuthenticationLost` never fired, the cleared session leaving nothing to tell the client from one that had never signed in. The event now fires once, as it does when the stored credentials are refused, and `events.onAuthenticationRestored` follows the next accepted `authenticate()`. MELCloud Classic is unchanged: it keeps its session on a 401, which there can name an endpoint rather than the session.
- **Below a building, a first frost-protection or holiday-mode write throws `RateLimitError` while requests are paused.** A floor, an area or a single unit of MELCloud Classic reads where the settings live before its first write. While the rate-limit gate held requests, that read was refused and the write threw a plain `Error` (`Could not resolve location: rate-limited`), where every other write throws `RateLimitError` with `retryAfter` and `unblockAt`. The write now throws the gate's own error.
- **The requests of a MELCloud Home sign-in and session renewal hold to the transport's timeout.** Those requests go out beside the transport, on `fetch`, and carried no limit of the client's own: the `abortSignal` given to `create()` was all that could end one the server never answered. Each of them now takes the transport's limit (`transport: { timeoutMs }`, 30 seconds by default, `0` for none), and the caller's abort still ends it. One that runs past the limit fails as a transport fault does: an automatic sign-in is retried a minute later with no loss announced, and a renewal falls back to the full sign-in.

## [62.1.1] - 2026-11-22

### Fixed

- **A holiday window that has ended reads as off, on both accounts.** `getHolidayMode` answered the wire's flag as `isEnabled`, and MELCloud Home keeps `enabled: true` once a window has closed (measured 2026-11-21: still `true` 102 s after an end, the unit back on by itself; how long it stays so is not known), so a host read a holiday that was over as still on. `isEnabled` now says that a window is set and that its end has not passed: the wire's flag until the end, `false` from it, the end judged on the wire's own clock (UTC on Classic, the unit's on Home) each time the state is read. The bounds are answered as before. The rule is one for both dialects, so that `isEnabled` means the same on each: what MELCloud Classic's own flag does after a window's end is not measured, and the state no longer depends on it for as long as that wire still answers the window's end. Before its start a window set ahead reads as the wire's flag says, as before. A window with no end, or with an end that cannot be read (the value, or the clock of its unit), reads as the wire's flag says too: nothing tells it has ended. The fold of a Home building or of `combineSettingsTargets` takes each member's state as it now reads.

## [62.1.0] - 2026-11-21

### Added

- **`combineSettingsTargets(targets)` reads and writes several settings targets as one, so a host can join one house's buildings across the two MELCloud accounts for frost protection and holiday mode, as `combineAtaGroups` does for the ATA group.** It takes any `SettingsTarget` — the contract every Classic facade, both dialects' device facades and the Home building facade already answer (`getFrostProtection`, `getHolidayMode`, `updateFrostProtection`, `updateHolidayMode`), now a published type — and returns one that answers the same contract. The targets are read at once, and a read fails closed: the first failed `Result`, in target order, comes back unchanged, never a fold of the targets that did answer. A target whose read throws, where a failed read answers a `Result`, rejects the combined read at once, whatever its place; `combineAtaGroups` does the same, and now says so. Otherwise the states fold field by field, a field the targets disagree on reading `null`, the mixed marker, and a target never configured reading as off. A write sends the same update to every target at once, lets every write run to its end, rethrows a single failure as itself and bundles several into one `AggregateError` (`Frost protection update failed on targets`, `Holiday mode update failed on targets`), in target order. There is no rollback: a target that accepted the update keeps it when another refuses. Overheat protection stays outside the contract, MELCloud Home alone having it.

### Changed

- `aggregateProtectionStates` and `aggregateHolidayModeStates` take a fold among their members: a field a member already reads as mixed (`null`) stays mixed, where a member never configured still reads as off. A Home building's answer can therefore be folded with another target's. Their results for the states they took until now are the same.
- **Internal**: the fail-closed read of several targets leaves `combineAtaGroups` for a module of its own (`src/facades/settle-reads.ts`), which `combineSettingsTargets` shares. Nothing in the package's surface changes.

## [62.0.3] - 2026-11-21

### Fixed

- **A MELCloud Home holiday window is written and read on the unit's own clock.** The Home wire reads both bounds of a holiday window on the unit's wall clock, arms the window at its start and closes it at its end (live-probed 2026-11-21 by writes on one UTC+1 unit: a window written three minutes ahead on that clock was active, the unit off, within two seconds of its start; another was inactive, the unit back on by itself, a second after its end; the same window written in UTC wall clock was refused). Since 49.0.0 the SDK wrote both bounds in UTC wall clock and read them back as UTC: the projection the Classic wire needs (com.melcloud#1593), given to both wires, the Home one unmeasured. A Home window therefore went out early by the unit's UTC offset: an hour on the clock measured, two in a Central European summer if the wire's clock follows the unit's zone, which one unit read in November cannot tell. A window whose start lay further ahead than that offset started and ended that much early (deduced from the clock measured, no such window was watched); one starting sooner was refused as already begun (the next entry). A round trip hid it, the read undoing the write's projection. `updateHolidayMode` (device facade, building facade, `HomeFacadeManager`) now sends an enabled window as the caller's instants on each unit's `/context` `timeZone`, to the second, in one write per clock where the units sit on several, and `getHolidayMode` reads each unit's bounds on its own clock before a building folds them. Classic is unchanged: its wire stores UTC. A window that 62.0.2 or an earlier version stored reads back early by that offset from now on, which is when the wire will arm it. What one unit cannot tell: its clock from a fixed UTC+1, or from its building's or its account's zone.
- **"From now" arms a MELCloud Home holiday window, and so does a change to one that is running.** The wire takes no window that has begun: an enabling write whose start is not ahead of the unit's clock answers `404` and stores the window all the same, enabled, without arming it (measured the same day for a start of now, of ten minutes and of about an hour before, each watched 75 s at the least; starts 20 s, 30 s, a minute and 3 min ahead were found armed at the first read after their start). Over a window that was running, the same refusal left it inactive with the unit still off and nothing armed to bring it back. A start of now is what a host stamps for "from now", and a start already past is what it sends back to change the end of a holiday in progress; the SDK sent either with no lead (and in UTC wall clock since 49.0.0, an hour behind the clock measured), and the write failed on the `404`. A start that is not a minute ahead of now is now sent a minute ahead; over a running window that write was accepted, the unit staying off through the minute.
- **A Home holiday window that ends before it can start is refused before any request**, with a `RangeError`. The wire stores a window that ends before it starts without a word (a `200`, the window enabled as sent, measured the same day), so the order is judged on what each write carries: the bounds on the unit's clock, to the second.

### Changed

- Enabling holiday mode through a Home device facade whose unit the registry no longer holds throws `EntityNotFoundError` before any request, as the facade's accessors do: the window is written on the unit's clock, which only the registry's model tells. Disabling still goes out, its dates being ignored.

## [62.0.2] - 2026-11-21

### Fixed

- **A Home energy chart keeps one grain for one span asked, at any time of day.** `getEnergyReport` charted hour buckets for a window up to a day and a half, a cutoff set "halfway to the next whole-day option" for windows counted back from now. A host that anchors "2 days" on local midnight asks for one to two days: that one choice charted hours before noon and days after. Hour buckets now go up to one day of window (a minute of margin for a rolling day, whose `from` is stamped a beat before `to`), day buckets beyond, as the Classic report does. Both Home device types.
- **A failed `getValues()` on a Classic device facade announces no sync.** The read is `Result`-returning, so it resolves on a failure too, and the `syncDevices` decorator fired `onSyncComplete` once it had: a host re-read every device after a read that had changed nothing. The notification now follows a read that updated the model, and nothing else.

### Changed

- `ClassicAPIAdapter` names the parameter of its seventeen function-typed members that destructured it (`options`): the published docs read `__namedParameters` in its place. The type is the same.
- **Documentation only: the doc comments follow the tables of `@olivierzal/configs` 8.11.0.** Every public member of the Classic facades and of `ClassicAPI` carries a block of its own, where the class side had none; a destructured parameter is documented under a name (`options`, `data`, `filter`, `report`, `range`) where the published pages read `root0`; a `@throws` names the class it raises inside a sentence, and a documented generic names its type parameters. Two blocks now say what the code does: `ClassicAPI.updateValues` routes on `type`, not on a `DeviceType` of the body, and the sync a device facade's `fetch()` runs first is best-effort, so the data answered is that of the last sync that passed. The README's retry section named `GET` and three statuses: it lists what the client has retried since api-core 2.1.0 and 2.2.0, a 500 too, a failed connection or a request timeout, on any read, the Classic ones served over `POST` included. No behaviour, signature or export changes.

## [62.0.1] - 2026-11-21

### Fixed

- **The temperature charts of a MELCloud Home unit are read on the unit's own clock.** The three temperature reports (`trendsummary`, `comfort-graph`, `internaltemperatures`) stamp their samples and their operation-mode bands on the unit's wall clock, and read a zoneless bound on that clock too (live-probed 2026-11-21: the same window asked with its bounds as instants answered an hour more of samples for a UTC+1 unit, stamped later than "now in UTC"). The SDK sent zoneless UTC bounds and read every stamp as UTC, so for a unit outside UTC `getTemperatures`, `getHourlyTemperatures`, `getInternalTemperatures` and `getOperationModes` missed the newest hours of their window, an hour in a UTC+1 winter and two in a UTC+2 summer, and charted the rest later by as much. The bounds are sent as instants now, and the stamps are read on the unit's `/context` `timeZone` (#1859). `HomeAPI.getTemperatures` and `getAtwInternalTemperatures` send their bounds the same way: a zoneless one is UTC wall clock, as documented, where the wire took it for the unit's.
- On a Home device facade, a temperature or operation-mode chart of an id the registry no longer holds answers `not-found` without a request, like the energy reads.

### Changed

- api-core 2.4.2: the transient-retry line names what failed (`Transient failure on <url> (<cause chain>): retry 1 in 1041 ms`) and prints its delay in whole milliseconds.

## [62.0.0] - 2026-11-21

### Fixed

- **The energy of a MELCloud Home unit reads again, in hour buckets, an air-to-water unit's from the report the MELCloud Home apps read themselves.** On 2026-11-20 around noon UTC (the last read on record that passed is of 11:08, the first that failed of 12:08) MELCloud's energy telemetry stopped answering requests it had served for months, with a `400` and an empty body: an air-to-water read at any interval, an air-to-air one at `Minute`, the grain com.melcloud read. Live-probed on 2026-11-21: on an air-to-air unit the `Minute` interval is refused whatever the window, `Week` and `Month` too, and `Hour` and `Day` still answer; on an air-to-water unit the two interval measures (`interval_energy_consumed`, `interval_energy_produced`) are refused at every interval. `getEnergySeries` is rebuilt on what the wire serves:
  - an air-to-air unit keeps the telemetry endpoint, at `Hour`. The endpoint no longer applies `to`: a response carries the 24 buckets that follow `from`, whatever the window asked. A window is therefore read in 24-hour chunks counted on the UTC clock from the hour that holds `from`, and cut back to its own end. `to` is sent on the next hour boundary all the same, so a wire that applied it again would not leave out the hour that holds it;
  - an air-to-water unit reads `/report/v1/combined-energy`, consumed and produced energy in one request, in kWh, labelled on the unit's own wall clock (its `/context` `timeZone`) and with the hour in progress, which grows. Past one period (a day at `Daily`, a month at `Monthly`) the wire repeats the previous point at each period boundary, under a label of its own wherever the real bucket is idle, and counts it in the report's own totals; a window is therefore read one calendar day of the unit at a time, from the start of the day to the start of the next: a 23- or 25-hour day included, and a day whose midnight a clock change skips. The day the clocks go back, the wire gives the two passes of the repeated hour one label (live-probed for 2026-10-25), and each is read on its later instant: on the earlier one, a pass still in progress would read as an hour that has closed.
- **The Home energy charts show their whole window again.** `getEnergyReport` asked an air-to-air unit's hour buckets in one request for any window up to a month, of which the wire answers the first 24 hours: every day after the first charted as idle (how long the wire has cut its responses is not known). It is read in chunks now: hour buckets up to a week, charted as they are up to a day and a half and summed per calendar day of the display timezone beyond, then the wire's UTC day buckets in 30-day chunks (a `Day` response runs 31 days from `from`: a month came back whole and three months empty for a unit active on its last three days, live-probed 2026-11-21), a day two chunks both answer being charted once. An air-to-water unit's chart, which failed with the telemetry measures, reads the report: hour buckets up to a day and a half, on a grid of the unit's own hours, and the unit's own day buckets beyond, 28 days per request.

### Changed

- **BREAKING**: `getEnergySeries` takes `{ from, to }` and answers hour buckets, the finest grain the wire still serves, per direction: `{ consumed }` on `HomeDeviceAtaFacade` (`HomeEnergySeries`), `{ consumed, produced }` on `HomeDeviceAtwFacade` (`HomeAtwEnergySeries`), where it took an `interval` (and a `measure` on air-to-water units) and answered a flat list. Every bucket the window touches is answered, the one that holds `from` and the one in progress included; the window is clamped to the wire's retention span like every Home report window, and costs one request per day it covers, none when it ends where it starts or before. On an air-to-water unit an id the registry no longer holds answers `not-found`, as before: the read needs the unit's `timeZone`. `HomeEnergySeriesQuery` is no longer generic, and `HomeEnergyInterval` is gone with the three intervals the wire refuses.
- **BREAKING**: the Home API client names its two energy reads by type, because one verb can no longer answer both: `getAtaEnergy(id, { from, interval, to })` is the telemetry read `getEnergy` was for an air-to-air unit, and `getAtwEnergy(id, { from, period, to })` the combined-energy report (`HomeEnergyReportData[]`), whose bounds are sent as instants: that endpoint reads a zoneless bound as the unit's own wall clock. Neither routes on the registry any more, so an id the registry does not hold goes to the wire instead of answering `not-found`. `HomeAPI.getEnergy` and its `measure` option are gone.
- **BREAKING**: the raw `getEnergy` of the device facades is `HomeDeviceAtaFacade`'s alone, the telemetry endpoint serving no air-to-water energy any more, and `HomeEnergyQuery` is no longer generic. The protected `wireUnitsPerKilowattHour` leaves `HomeBaseDeviceFacade`: only the telemetry read has a unit to scale.
- An air-to-air energy chart sums hour buckets per calendar day of the display timezone up to a week, where it did up to a month: past a week a month of hour buckets would be thirty requests, and the wire's UTC day buckets are charted as they are.

### Added

- `HomeEnergyReportData`, `HomeEnergyReportDataset` and `HomeEnergyReportPoint` type the combined-energy report as far as the SDK reads it: the datasets, a `null` sample admitted. The period totals, the SCOP and the echoed window the wire also carries are left untyped.

## [61.0.0] - 2026-11-20

### Fixed

- **A zone-level frost-protection or holiday-mode read names MELCloud's table again: `Building`, `Floor` or `Area`.** `tableName` is a value of the wire, the table MELCloud reads the settings from, and the rename that prefixed every Classic export in 30.0.0 (2026-04-16) had prefixed these three literals with it: every read at a building, a floor or an area has since asked for `ClassicBuilding`, `ClassicFloor` or `ClassicArea`, tables MELCloud does not have. Such a read then fell back to the device level (it simply failed until 52.0.2 restored that fallback), so a zone answered the settings of one of its units, and its next write addressed every unit of the zone (`DeviceIds`, `Devices`) in place of the zone (`BuildingIds`, `Buildings` and their floor and area twins): a definition held at the building's level, made in the MELCloud app or through this SDK before April, could be neither read, changed nor lifted from here. The three names are back as they stood from 2024 to 30.0.0, a contract test pins the table each facade kind reads, and the fallback stays for the refusals MELCloud does make. Not probed against the live API: what MELCloud answers an unknown table is not on record, and the `401` measured on 2026-08-26 went out under a prefixed name, so its attribution to a shared building is no longer established.
- **The `ClassicAPI` reference page describes the class again.** Since 60.1.0 a constant sat between the class and its doc block, so the block documented that constant, which is not exported, and the generated page opened on the bare class name. The block is back on the class. Other comments now say what their code does: the `updateGroupState` of the two ATA device facades no longer announces a return value on a `Promise<void>`, five key guards name the parameter they declare (`key`), a `{@link}` to `HomeRegistry.sync`, a method that does not exist, points at `syncDevices`, and a line comment that had slipped between a doc block and its method is gone. No behaviour changes.

### Changed

- **BREAKING**: `ClassicSettingsParams['tableName']` is `'Area' | 'Building' | 'DeviceLocation' | 'Floor'` again, and `EntityNotFoundError#tableName`, which is typed from it, follows: an unresolved Classic zone reads `Building with id 1 not found`. A caller passing one of the three prefixed literals no longer compiles; none of them ever named a table.

## [60.9.0] - 2026-11-20

### Added

- **`isWithinErrorLogWindow(entry, bounds, timeZone?)` files an error-log entry into a page, so a host merging the Home entries into the Classic pages applies the window rule the Classic wire applies server-side.** The Home wire answers each unit's whole log with no window; until now a host paging both dialects re-derived the membership itself. An entry belongs to a page when the day of its instant (`atEpochMs`), read in `timeZone` (the host's zone when omitted), falls on or after `bounds.fromDate` — the page's resolved start, `ErrorLogPage.fromDate` or `resolveErrorLogWindow(…).fromDate` — and, on an older page, on or before `bounds.to`, the page's resolved end: a chained page's `to`, an offset page's `resolveErrorLogWindow(…).toDate` (its query carries no `to`, so left unset it would read as the newest page). The newest page alone (`to` unset or empty) has no end, so an entry dated after today is never lost, and it alone holds an entry whose instant could not be parsed, so that entry shows exactly once. Both bounds are days, inclusive; an unparseable bound throws with the `Invalid DateTime` prefix `resolveErrorLogWindow` uses. Exported with its bounds type, `ErrorLogWindowBounds`, from the root barrel and the `/error-log` subpath, which stays browser-bundleable.

## [60.8.0] - 2026-11-18

### Added

- **`combineAtaGroups(groups)` reads and writes several ATA groups as one, so a host can join one house's buildings across the two MELCloud accounts.** It takes any `AtaGroup` — the group contract the Classic building, floor and area facades, the ATA device facades of both dialects and the Home building facade already answer (`getGroup`, `getMemberOperationModes`, `updateGroupState`), now a published type — and returns one that answers the same contract. The groups are read at once, and the read fails closed: the first failed `Result`, in group order, comes back unchanged, never a fold of the groups that did answer, which would show part of the house as the whole; otherwise the states fold field by field with the fold the Home building applies to its members, a field the groups disagree on reading `null`, the mixed marker. The member modes concatenate in group order, each group read with the same filter. A write sends the same delta to every group at once: a group's `NoChangesError` counts as success, as on the members of one group, a failed group never stops the others, and the outcomes settle the way the Home building's member writes do — one failure rethrown as itself, several bundled into one `AggregateError` in group order. The combination holds no client, makes no wire call of its own and knows nothing about names: which groups belong together is the host's call.

### Changed

- **Internal**: the fan-out failure policy of the Home building's member writes — every write runs to its end, one failure is rethrown as itself, several are bundled into an `AggregateError` — leaves `src/facades/home-building.ts` for a module of its own, which `combineAtaGroups` shares. Nothing in the package's surface changes.

### Fixed

- **The Home group writes no longer document a no-change check they do not make.** `HomeBuildingFacade.updateGroupState` and `HomeDeviceAtaFacade.updateGroupState` said a member already matching the delta was skipped through a tolerated `NoChangesError`; Home's update refuses only a payload with no defined value, so every ATA member gets the PUT, one already holding the values included. An all-null delta still resolves without a wire call. The behaviour is unchanged; the doc comments now say what it is.

## [60.7.0] - 2026-11-18

### Fixed

- **A MELCloud Home unit words its fault: `errorMessage` reads the code `/context` carries.** The Home device facades returned `null` for `errorMessage` on the claim that Home flags a fault without words, which sent consumers to the unit's error log for a wording. A unit in `E6` read on 2026-11-18 shows the listing gives it: its `/context` settings array carries `IsInError: True` and `ErrorCode: E6`. `errorMessage` now returns that `ErrorCode` value, trimmed, while the unit reports a fault (`isInError`), and `null` otherwise — whatever the setting reads on a healthy unit — or when the setting is empty or absent. Home gives the code alone where Classic's `ErrorMessages` adds a sentence (`E6 : …`). A host that rendered a dialect-neutral sentence for a Home fault now gets the code to show.

## [60.6.0] - 2026-11-07

### Fixed

- **A sign-in that failed without a refusal is retried every minute instead of leaving the client dormant.** api-core 2.4.0 adopted: when an automatic session restore fails and the server did not refuse the credentials — a transport blip, a 5xx, and on Home an OIDC flow fault (a redirect loop, a missing login form, a PAR or token-exchange failure) — automatic sign-ins pause for one minute (`loginBackoffUntil`, persisted) and one retry is scheduled at its end; the log reads `Session resume failed, retried every minute:` once per streak and `Signed in again after N failed attempts` when it recovers. Until now such a failure armed nothing, and the sync cycle after it announced `onAuthenticationLost` and disarmed the auto-sync for the life of the process, telling the user to sign in again over credentials a restart would have accepted (field report of 2026-11-07, on the Heatzy SDK sharing the same core). An explicit `authenticate()` that fails at transport still rejects without pausing anything.

### Changed

- **`onAuthenticationLost` fires only for a definitive loss**: the stored credential was refused (Classic `LoginData: null`, a Home `401`, a Cognito refusal), or a persisted session died with no credential to sign back in with. A refusal announces itself the moment it is recorded instead of at the end of the next sync cycle — still once per episode, still answered by `onAuthenticationRestored` once a sign-in is accepted. A sync cycle that ends signed out over credentials nobody refused announces nothing and keeps the client trying — the scheduled retry, or the auto-sync when nothing was attempted — so no `onAuthenticationRestored` follows it either. A host that prompts "sign in again" on `onAuthenticationLost` now prompts only when signing in again is the fix.
- The exact `@olivierzal/api-core` pin advances from 2.3.1 to 2.4.1 — 2.4.0's behaviour, with the `LifecycleEvents` docs this package forwards rewritten to match it.

## [60.5.0] - 2026-11-07

### Added

- `FaultAware`, the cross-dialect fault contract every device facade now implements: `isInError` (the unit's own fault flag — Classic `HasError`, Home `isInError`, which MELCloud relays from the unit) and `errorMessage` (the fault as MELCloud words it, from Classic's `ErrorMessages`; `null` on Home, which only flags it, and while there is none). A faulted unit stays reachable and keeps answering writes — live-read on a unit in `E6` — so a consumer has to read the flag on its own to say so. `ClassicBaseListDeviceData` gains the `HasError`, `ErrorCode` and `ErrorMessages` fields the listing has always carried (live-probed on the three device types).

## [60.4.0] - 2026-11-03

### Added

- **The root barrel re-exports api-core's `logFailure`, `isKnownFailure` and `failureCauseChain`, so the apps log their own cloud failures as one line without a direct api-core dependency.** 60.3.0 gave this SDK's own seats the one-line form, but a host's lines — com.melcloud's `Energy report fetch failed:` — still printed the error object for every failure, ten transport frames for the transient the SDK's lines had reduced to one, because the helpers lived in api-core alone and the SDK is the apps' only API boundary (one exact pin for the family). The three ride the errors barrel beside `AuthenticationError` and `RegistrySyncError`, under the core's names: `logFailure(logger, 'Energy report fetch failed:', error)` writes the label and the cause chain for a failure the core has a class for (an `HttpError`, the `APIError` family, a transport failure, anywhere in the `cause` chain), the label and the error object for anything else, so a programming error keeps the stack that locates it; `isKnownFailure` and `failureCauseChain` are its two halves, for a host that writes the line itself. The `Logger` type the first argument takes was already exported. Nothing else of api-core's surface is forwarded. api-core 2.3.1 pinned — its only change is the helpers' JSDoc: `failureCauseChain`'s `{@link failureReason}`, a symbol a consumer forwarding only the helper cannot resolve, is now code font, and the three carry `@category Errors` — which is what lets the bare forward pass the docs build, since typedoc renders a forwarded symbol under the core's own comment.

## [60.3.0] - 2026-10-31

### Changed

- **A failure the SDK has a class for is logged as ONE line naming its cause chain, with no stack.** api-core 2.3.0 adopted: an `HttpError`, one of the `APIError` family (`AuthenticationError`, `ValidationError`, …) or a transport failure (`fetch failed`, the client's `TimeoutError`, a caller's abort), anywhere in the `cause` chain, is an expected condition of the wire, and its stack names only the transport and the library — ten frames that read as a crash in a diagnostic report (measured by the core on a com.melcloud report of 2026-10-31: MELCloud's nightly window printed one `TimeoutError` over ten transport frames, under a transient the streak had already reduced to one line per episode). The sync cycle's `Failed to fetch devices:` and the session resume's `Session resume failed:` lines are the core's and change with the pin: `Session resume failed: AuthenticationError: MELCloud rejected the credentials — caused by HttpError: Unauthorized` on Home, `Session resume failed: AuthenticationError: MELCloud Classic rejected the credentials (ErrorId 1)` on Classic. This SDK's three own seats go through the core's `logFailure` the same way: `safeRequest`'s line — `[GET /Device/Get] request or validation failed: TypeError: fetch failed — caused by Error: Connect Timeout Error (UND_ERR_CONNECT_TIMEOUT)` —, the Home refresh-token exchange's — `Refresh token exchange failed: HttpError: Request to https://auth.melcloudhome.com/connect/token failed with status 400` — and the after-write registry refresh's `Failed to refresh registry after mutation:`. A programming error — anything the core has no class for — keeps its error object, so the host prints the stack that locates it; a `RegistrySyncError` is judged by what it wraps; a validator's multi-line issue list folds onto the one line.
- **Internal**: `describeCauses`, the 60.2.0 hand copy that spelled the chain beside the error object on `safeRequest`'s line, is gone — module-private to `src/api/base.ts` and never exported, so nothing in the package's surface changes. `refreshAccessToken` (internal to the Home sign-in) takes the `Logger` it is always handed instead of an optional `{ error }` sink.

## [60.2.0] - 2026-10-22

### Fixed

- **A read whose transport failed is retried.** api-core 2.2.0 adopted: `TypeError: fetch failed` (DNS, connect timeout, reset, TLS) and the client's own 30 s `TimeoutError` are transient on a read, like a 500/502/503/504, so the Classic reports and the Home telemetry get four retries with backoff when the connection itself fails. Measured 2026-10-22 at 01:05 on a Homey: the 23 `EnergyCost/Report` reads fired within half a second drew 14 connect timeouts and 9 request timeouts — no HTTP status at all — while the same burst passed thirty seconds later from a second host on the same public IP.
- **The log line of a failed request spells out its `cause` chain** (`— caused by ConnectTimeoutError: Connect Timeout Error (UND_ERR_CONNECT_TIMEOUT)`): a host logger prints an error as its message, and `TypeError: fetch failed` on its own named nothing in the diagnostic reports.

## [60.1.0] - 2026-10-21

### Fixed

- **Classic reads over POST are retried on a transient failure.** The Classic wire serves its reports, logs, tiles and group reads over POST (`/EnergyCost/Report`, the six `/Report/*` endpoints, `/Group/Get`, `/Tile/Get2`); declared `idempotent` to api-core 2.1.0, they get the transient retry a GET gets (500, 502, 503, 504 — four retries, a second to sixteen with jitter) and hold no sync tick, while the writes stay single-shot. Measured 2026-10-21 on a Homey: the hourly and nightly report bursts drew empty-bodied 500s and 502s from MELCloud for some devices, and a report that fails once an hour or once a night is what the host's "energy reports failing" warning counts.
- **api-core 2.1.0 adopted**: a 500 on a read is transient like 502/503/504, and a POST can be declared an idempotent read.

### Changed

- **Internal**: the two `EffectiveFlags` bit operations live in one module (`combineFlags`, `hasFlag`), named at their three call sites instead of spelled; `matchObject` funnels vitest's `any` through `unknown`; one integration mock uses the suite's `resolved` helper. From the 2026-10-15 audit of the family's `eslint-disable` directives; no API or behaviour change.

## [60.0.0] - 2026-10-14

### Changed

- **BREAKING — the four Classic id brands are minted on the wire, and nothing else mints one.** `ClassicAreaID`, `ClassicBuildingID`, `ClassicDeviceID` and `ClassicFloorID` (aliased `AreaID`/`BuildingID`/`DeviceID`/`FloorID` on `/classic`) used to verify nothing: the `/User/ListDevices` schema parsed plain `z.number()`, the models declared `id: number`, the facades only `declare`d a branded `id`, and every sink stamped the brand itself with a `toClassic*Id(plainNumber)` cast — so a floor id handed to a building lookup compiled. Each brand is now born in ONE place, the zod schema that reads the id off the wire (`.brand<'AreaID'>()` and its siblings, seated in the listing schema's device header, building, floor and area entries), the four types are inferred from those schemas, and the brand travels untouched through the wire types (`ClassicFloorData.ID`, `ClassicAreaData.ID`, the device header), the models (`ClassicArea.id: ClassicAreaID`, `ClassicDevice.buildingId: ClassicBuildingID`, …), the facades (`id` is the model's) and the registry's relationship indexes. The six `ClassicRegistry` lookups (`getAreasByBuildingId`, `getAreasByFloorId`, `getDevicesByAreaId`, `getDevicesByBuildingId`, `getDevicesByFloorId`, `getFloorsByBuildingId`), widened to `number` in 59.7.0 as the compatible step, take their branded id again — their callers hold one. The host-facing entries keep `number`: `registry.{areas,buildings,devices,floors}.getById(id)`, `ClassicFacadeManager.getById(kind, id)`, `getErrorLog(query, deviceIds)` and `ClassicGetDeviceDataParams` — a Homey device stores a plain number, and a branded id is assignable to `number`, so a host reading `device.id` or `facade.id` is unaffected. The `toClassicAreaId`/`toClassicBuildingId`/`toClassicDeviceId`/`toClassicFloorId` helpers are gone (and with them the only `no-unsafe-type-assertion` block of `src` and the `__brand` lint exemption): a host that spells a Classic id itself reaches the entity through a `number`-typed `getById` and reads the branded id off the model; a host or test that builds a wire entry by hand (`ClassicListDevice`, `ClassicBuildingData`, `ClassicFloorData`, `ClassicAreaData`) now needs branded ids, which only a parse produces. `ClassicErrorLogPostData.DeviceIDs` is `number | readonly number[]`: the error log is the one read a host addresses by device id itself, so the body takes what the host holds.
- **BREAKING — the `/User/ListDevices` boundary validates the floor and area ids it reads.** Each floor's `BuildingId` and `ID`, and each area's `BuildingId`, `FloorId` and `ID` — the fields where their brands are minted — are checked as numbers like the building's `ID` already was; a listing carrying a non-numeric floor or area id is refused as a `ValidationError` instead of silently building a model under a garbage id. Nothing else about floors and areas is validated: their `Name` stays an unchecked passthrough, as before, so a MELCloud oddity on a label cannot refuse an account's listing. The device entries keep their per-entry drop verdict (`inspectClassicListingEntry`).
- **api-core 2.0.0 adopted.** The core's auto-timer drives `syncRegistry()`; the `syncCallback: async () => this.fetch()` line, which wired the same best-effort cycle a second time, is gone from `BaseAPI`. Same refresh, same log lines.
- **configs 8.0.0 adopted** on both channels (npm pin and workflow refs; the eslint presets import from the single `./eslint` entry point).
- **BREAKING — `ClassicModel` is the union `ClassicArea | ClassicBuilding | ClassicDeviceAny | ClassicFloor`**, discriminated by `modelKind`, instead of the abstract base; each member carries the branded id of its own domain, and a `switch` on `modelKind` narrows. `ClassicArea` and `syncArea` lose the phantom type parameter `T` that no member read (`floorId` was `number | null` whatever `T`); the constructor takes `ClassicAreaData<ClassicFloorID | null>`. `ClassicAreaData<T>` no longer extends `ClassicFloorData` (its `ID` is an area id, not a floor id), `T` is bounded by `ClassicFloorID | null`, and `ClassicAreaDataAny` is `ClassicAreaData<ClassicFloorID> | ClassicAreaData<null>`.
- **BREAKING — `getTiles` has flat shapes.** `ClassicTilesData` and `ClassicTilesPostData` (aliased `TilesData`/`TilesPostData` on `/classic`) lose their type parameter: `SelectedDevice` is `ClassicGetDeviceData<ClassicDeviceType> | null`, and the body is `{ DeviceIDs; SelectedBuilding?; SelectedDevice? }` with branded ids. The three overload ladders — `ClassicAPI.getTiles`, the zone facades' `getTiles(device?: ClassicDeviceAny | false)` and the device facades' `getTiles(device?: ClassicDeviceAny | boolean)` — collapse to one signature each, and the `as` cast that carried the narrowing through the facade goes with the `mapResult` around it. No caller in the family read the narrowed branch, which was unsound anyway: a device outside the zone fell through to the whole-building response under the device-scoped type.
- **BREAKING — `rangeForClassicMode` is gone** (root barrel and `/temperature-range`). `ClassicDeviceAtaFacade.getTemperatureRange` calls `rangeForHomeMode(bounds, typeof mode === 'number' ? operationModeFromClassic[mode] : mode)` exactly as the Home facade does, instead of mapping a Home mode to Classic and back; for every input class (known or unknown, number or string) the answer is the same.
- **BREAKING — `HomeBaseDeviceFacade.clampValues` is abstract.** Both Home device types implement it, so the optional-hook call (`this.clampValues?.(changes)`) never short-circuited; a future Home type must now clamp (or say it has nothing to clamp) at compile time. The "type with no bounds to enforce" the 49.2.0 doc described was the ERV, a Classic type.
- **BREAKING — `HomeFacadeManager.get` takes a device.** The `get(): null` rung and the `instance === undefined` branch are gone: `get(instance)` returns `HomeDeviceAtaFacade`/`HomeDeviceAtwFacade` (or the union). The by-id read stays `getById(id): HomeDeviceFacadeAny | null`, which is how com.melcloud resolves every Home facade; heatzy-api's `FacadeManager.get` drops the same rung in its paired major.
- **BREAKING — `ClassicAPIConfig.shouldVerifySSL` is gone, and `undici` leaves the dependency tree.** The option built a `rejectUnauthorized: false` dispatcher: a TLS kill switch on a library that handles account credentials, added in 2024-05, never asserted and never passed by a consumer. A host behind a self-signed proxy keeps the sanctioned seam, `transport: new HttpClient({ baseURL, dispatcher })`. `undici` was imported for that `Agent` alone and api-core does not carry it (its `fetch`-backed transport only types the `dispatcher` it forwards), so the dependency leaves the whole tree.

### Migration

- **com.melcloud / com.melcloud.extension: nothing.** Grepped 2026-10-14: neither imports the four brand types, the `toClassic*Id` helpers, `rangeForClassicMode`, `getTiles`, the tiles shapes, `ClassicArea<…>`, `syncArea`, `shouldVerifySSL`, or calls the six branded registry lookups or the Home manager's `get`; com.melcloud resolves facades through `getById` with a plain number, calls `getErrorLog(query)` without ids, and the extension creates no API client.
- A host that passed `shouldVerifySSL: false` drops it (or seats a dispatcher through `transport`); one that held `ClassicTilesData<T>`/`ClassicTilesPostData<T>` drops the argument; one that called the Home manager's `get` with a possibly-undefined device null-checks the registry lookup first or calls `getById`; one that imported `rangeForClassicMode` maps the mode through `operationModeFromClassic` and calls `rangeForHomeMode`; one that subclassed `HomeBaseDeviceFacade` implements `clampValues`.

## [59.7.1] - 2026-10-14

### Changed

- **Internal**: `isModelledClassicDevice` is folded into `inspectClassicListingEntry`, its only reader since the listing boundary moved to the inspector. Unreachable from the package's exports; no API change.
- **Docs**: the README documents `transport` — a pre-built `HttpClient`, or `{ timeoutMs }` to change the 30 s per-request timeout.

## [59.7.0] - 2026-10-14

### Changed

- **The Classic facades read the registry from their adapter.** `ClassicBaseFacade`/`ClassicBuildingFacade` constructors and `createFacade`/`createDeviceFacade` take `(api, instance)`; `protected get registry()` answers `api.registry`, the way the Home facades already did, and the door `ClassicFacadeManager`'s doc said was closed — pairing a facade with a foreign registry — is closed. Internal (`createFacade` and the facade classes are exported from `facades/index.ts` only); the production path (`ClassicFacadeManager.get`) already passed `api.registry`, so no runtime change. Test doubles hand the registry to `createMockClassicApi({ registry })`.
- **The six `ClassicRegistry` lookups take `number`** (`getAreasByBuildingId`, `getAreasByFloorId`, `getDevicesByAreaId`, `getDevicesByBuildingId`, `getDevicesByFloorId`, `getFloorsByBuildingId`): every internal caller re-branded a plain `number` at the call, so the brand verified nothing there; the parameters accept a superset, so every existing call compiles. The wire types keep their brands.
- **Test helpers**: the five hand-rolled `new ClassicRegistry()` + four `sync*` chains use `populatedClassicRegistry`, whose doc promised exactly that; `createZone2Facade` (a twin of `createFacade` differing by its default) is gone; the local `mockResponse` envelope twin and the `wrap` third copy give way to the core's `mockHttpResponse` (api-core 1.13.0); the hand-built 401 uses `createUnauthorizedError`; three fixture rename aliases and the never-passed Home fixture options (`isOwner`/`building` bags, `csrf`) are gone.

## [59.6.0] - 2026-10-14

### Changed

- **The simplification wave, first part: no behaviour change, every log line and wire body byte-identical.** `BaseAPI` owns what both dialects answered identically — the two-hour rate-limit window (`RATE_LIMIT_HOURS`), the auto-sync runner (`async () => this.fetch()`) and `syncRegistry()` — behind a `public abstract fetch()`; `BaseAPIConstructorOptions` keeps only `defaultSyncIntervalMinutes`, `httpConfig`, `logLabel`. `SyncParams` is exported from `src/api/types.ts` (module-level, not from the package) instead of being recomputed from the `SyncCallback` alias. In `home.ts`, `#fetchEnergy` and `#fetchErrorLog` (one caller each since the 45.0.0 collapse) are inlined, and the write path is one decorated `putAndSync(isAta, id, values)` instead of `putAtaAndSync`/`putAtwAndSync`/`#putDeviceValues`. In `token-auth.ts`, `authRequest` is one flat function (`body`, `headers`) with `fetchRaw` and the nested `config` bag gone. In `classic.ts`, the dropped-device collector (interface + closure factory) is a loop inside `#list`. In the facades, the four private protection/holiday wrappers inline at the two `getWithZoneFallback` compositions, `#hasDevices`/`#getDevicesByZone` become a predicate over the list the adjacent `.map` reads, `now()` inlines at its one caller, the per-locale `Intl.DateTimeFormat` cache (a mutable `Map` shipped into the webviews) gives way to the per-read allocation the file's other label helpers use, the ATW facade uses the repo's `TemperatureRange`, and `bucketUnit`/`gridUnit` are required where every production caller passes them. `src/time-units.ts`, a re-export shim with three importers, is gone.
- **The exact `@olivierzal/api-core` pin advances to 1.13.0** (`mockHttpResponse` on `./testing`, in-package twins ended, a dead streak field removed).

## [59.5.0] - 2026-10-12

### Changed

- **The diagnostic dumps blank the network identifiers: Classic `MacAddress` and `LocalIPAddress`, and Home's `macAddress` through the same case-insensitive match.** GDPR Recital 30 lists IP addresses among the online identifiers a person may be associated with (CJEU C-582/14 _Breyer_, under the 1995 directive, held a dynamic public address personal data where legal means to identify the holder exist), and the Article 29 Working Party treated a MAC address — a unique device identifier — as personal data (Opinion 13/2011). `LocalIPAddress` is the adapter's LAN address, which identifies no one on its own; it goes with them because it maps the owner's home network beside the account's data and, like the MAC, serves no diagnosis — a unit is named by `DeviceID`/`id`. `SerialNumber` stays, as a trade: a unique device identifier too, but not observable on the network, and the figure a report and the owner name the unit by. Consumer effect: a report no longer shows these three fields; nothing else in the dump moves. `observability.test.ts` pins the two declarations, the Home spelling and the serial's exclusion.
- **A refused Classic sign-in names MELCloud's reason code: `MELCloud Classic rejected the credentials (ErrorId 1)`.** A refusal is a 200 with `LoginData: null`, so the thrown `AuthenticationError` has no `HttpError` cause for the "Session resume failed:" line to print, and without the code a wrong password and a server-side refusal read alike — the com.melcloud #1708 report held seven refusals and no way to tell. The throttle (`ErrorId` 6) keeps its own `AuthenticationThrottledError` and message; a refusal without a numeric `ErrorId` keeps the bare message. Log-only in the apps, which show their own localized text; nothing in the family decides on the text.
- **The exact `@olivierzal/api-core` pin advances to 1.12.0: one request/response record per line, bodies bounded at 4 KiB.** A Homey diagnostic report keeps about the last hundred lines of an app's stdout (measured on a com.melcloud report), and one indented `/User/ListDevices` body filled that window alone, hiding every other line. A record is now one line, and a body above 4 KiB is omitted whole and counted, so a hundred records also fit the report's upload (Athom's tracker holds a report refused with 413). The `/User/ListDevices` and `/context` bodies are therefore no longer in a report; the SDK-authored lines name what they hold.

## [59.4.0] - 2026-10-10

### Changed

- **The diagnostic dumps blank the personal data the two wires carry: device display names, account holder names and postal addresses.** The exact `@olivierzal/api-core` pin advances to 1.10.0, which adds a second redaction tier, declared apart from the credential keys because it answers a different rule — a credential must never reach a log because it opens an account; a user-entered string must never reach one because the user typed it, and a diagnostic report pasted into a public issue reproduces it — and blanked the same way (`******`) wherever the one bound engine reaches: the request/response dumps, the log lines and the `HttpError` snapshot. This SDK declares seventeen keys, matched in any casing: Home `/context`'s `givenDisplayName`, `firstname` and `lastname`; Classic `/User/ListDevices`'s `DeviceName`, `BuildingName`, `AreaName`, `FloorName`, `Zone1Name`, `Zone2Name`, `OwnerName`, `AddressLine1`, `AddressLine2`, `City`, `District`, `Postcode`, `Latitude` and `Longitude`. Two exclusions, by decision: the bare `name` key, which on Home carries the building name but also every device setting's name (`Power`, `OperationModeZone1`…) that a diagnosis needs to read — a key is blanked wherever it rides, so Home building names and the Classic building/floor/area `Name` entries stay in the dump, a known trade; and the hardware identifiers (`MacAddress`, `SerialNumber`, `LocalIPAddress`, Home's `macAddress`), which are not user-entered and are how a report names a unit. `OwnerEmail` and `email` were already the credential tier's. Nothing the SDK returns changes: redaction is a reporting concern, and the parsed payloads, the thrown statuses and the registry are untouched.

## [59.3.1] - 2026-10-09

### Fixed

- **A unit listed under both `buildings` and `guestBuildings` is synced once per cycle, so the reconnected line counts cycles.** `/context` may list the same unit under the account's own buildings and again among the guest ones. The sync cycle handed the registry one flat list, guest entries first, and relied on the upsert's last-write-wins per id to keep the owned tag — so such a unit went through `HomeDevice.sync` twice per `/context` cycle. Invisible until 59.3.0 (the streak start is stamped once and a connected read clears it however many passes land, and `isAvailable` reads the timestamp, not a count), the second pass doubled the per-sync count 59.3.0 introduced: `ATW unit <id> reads connected again after 1 h 0 min (4 disconnected syncs)` over two disconnected cycles — right about when, wrong about how many. The cycle now collapses the list through a `Map` keyed by unit id in the same guest-then-owned order, so the LAST — owned — entry is the one the registry sees: the owned tag survives (the ordering stays load-bearing, never "drop repeats"), each unit is synced once per cycle, and `(N disconnected syncs)` keeps its wording, now exact — N is the number of cycles the unit read `false`, which is what the line always meant. The buildings `fetch()` returns are unchanged: a cross-listed unit still appears under both of its buildings there, as the wire reports it (#1804).

## [59.3.0] - 2026-10-03

### Added

- **Three connectivity lines for Home units, edge-triggered and unthrottled.** The only availability signal a Home unit has is the `isConnected` boolean of `/context`, tracked in memory as a disconnection streak that `isAvailable` reads against a 24-hour window — and nothing wrote a line when the flag flipped or when the window closed, so a diagnostic report could not date a Homey "unavailable". `HomeDevice.sync` now answers the edge each sync crosses (`HomeConnectivityTransition`: `disconnected` on the first `false`, a constructing payload included; `stale` once per streak, on the first sync past the window — the same predicate `isAvailable` reads, so the line follows the flip at the next sync, up to one sync interval (a minute at the default cadence) later; `reconnected` with the streak's start and its disconnected sync count), `HomeRegistry.syncDevices` returns them as `HomeConnectivityEvent`s where it returned `void`, and the sync cycle logs each one, naming the unit by type and id only — never its display name, which is user-entered personal data: `ATW unit <id> reads disconnected (isConnected: false); it reads unavailable after 24 h of continuous disconnection`, `ATW unit <id> has read disconnected for 24 h since <ISO UTC>; it now reads unavailable` (an error, so the report shows it beside the greyed tile) and `ATW unit <id> reads connected again after 26 h 12 min (<n> disconnected syncs)`. No reminder and no throttle, by design: the flag's negative side is unproven (12/12 `true` on healthy units, live-probed), so a flag that flaps minute to minute is reported as the open/close pairs it produces — that IS the finding — and at Home's one-minute cadence that is two lines per flap, never a line per fetch. Motivated by the 2026-10-02 report of an Ecodan ATW on Home reading "offline for hours" while the ATA on the same account never does, over availability code identical for both.
- **The Home drift line names the unit it prunes, with the refused paths relative to the entry.** While `/context` drifts, the salvage parse drops the units the per-type schema refuses, and the drift line named the refused PATHS but never WHICH unit went — unlike Classic's `Dropped N of M /User/ListDevices entries: device <id> (<reason>)`. The line now reads `Home context drifted from the strict schema; salvaging device entries: dropped ATW unit <id> (capabilities.immersionHeaterCapacity, macAddress)`, one segment per pruned unit in payload order, the id salvaged loosely from the raw entry (`unknown` when the wire did not spell one) and the paths cut to the entry; a drift outside the unit entries keeps the bare line. The streak is still keyed on the refused paths — the unit list is message, not identity — and received values never appear: the ZodError `cause` carries types only. `collectDroppedHomeUnits` reads the pruned set off the strict refusal itself (both parses apply the same per-unit schema), so the line is right even when the salvage then throws.
- **`isConnected` on the Home device facades is the raw `/context` flag.** 44.0.0 removed the raw getter when `isAvailable` replaced it; it returns as what it is — the wire flag of the latest sync, exposed for comparison with what the official app shows and explicitly NOT availability: `isAvailable` stays the contract consumers act on, and a unit one minute into a disconnection reads `isConnected: false` and `isAvailable: true` at once. One predicate (`hasOutlivedStaleWindow`, entity-internal) now sits behind both `isAvailable` and the `stale` transition, so the facade and the entity read the same clock against the same threshold.

### Changed

- **The exact `@olivierzal/configs` pin advances to 7.0.0** (`@eslint-community/eslint-plugin-eslint-comments`, `eslint-plugin-es-x` and `eslint-plugin-regexp` join the preset, `capitalized-comments` is on). Fourteen findings adapt, the code every time: eight test comments opening on an identifier or a wire name (`ensureSession()`, `offset=2`, `comfort-graph`, `list()`, `timezone`…) take backticks around that name — the rule's fixer would have capitalised the identifiers, so those hunks were reverted and written by hand — and one plain word takes its capital; the four `eslint-enable` lines closing an `id-length` or `no-unsafe-type-assertion` block now say what they close; the `clause` group of the webview-floor import regex, never read, is no longer a capture.
- **The install floor is Node 22.23.0** (`.nvmrc`, CONTRIBUTING): `eslint-plugin-es-x`'s `^22.23.0 || ^24.18.0 || >=26.4.0`, the range configs 7.0.0 declares as its own `engines`, supersedes `eslint-plugin-package-json`'s `^22.22.2`. `engines.node` stays at the device floor `>=22.20.0` — the floor of what the code needs where it runs, unchanged.
- `package.json` declares `publishConfig.registry` (`https://npm.pkg.github.com`), the shape `@olivierzal/api-core` already carries, so the manifest states the registry it publishes to (`package-json/require-publishConfig`).
- Ten fake awaits leave the tests: nine transport mocks and the `resolveVoid` decorator target used to open with `await Promise.resolve()` so that `require-await` would accept an `async` body answering synchronously available data. They now answer through `resolved()`, the SDK's own named escape for exactly that contract — the value is computed when the mock is called and delivered through the microtask queue, and the `require-await`/`promise-function-async` pair holds with no decoy. The non-async spelling (`(config) => resolved(…)`) was measured to trip `promise-function-async`, so the `async` one is the form. Behaviour of the suites is unchanged; the one observable difference is that a mock reading the call count (`homeContextCount()`) now reads it at call time, "this call included", which is what its documentation always said.

## [59.2.1] - 2026-09-24

### Fixed

- **A group read no longer overwrites the members' snapshots.** `ClassicBuildingFacade`, `ClassicFloorFacade` and `ClassicAreaFacade` `getGroup()` patched every ATA member's registry model with the non-null fields of the group state `/Group/Get` answers — the group's `OperationMode`, `Power`, `SetTemperature` and vanes — as if the read had been a write. That state is MELCloud's state for the GROUP, not what each member reports, and a member's snapshot is the body of its next write: a unit in Cool whose zone reads Auto carried `OperationMode: Auto` in its next temperature write, unflagged (so the flags doctrine says the unit ignores it), then echoed back into the registry by the write's own decorator, so the consumer's tile showed Auto until the next sync — and MELCloud's own display, which holds the posted body until the unit reports back, showed it too. com.melcloud's ATA group widget calls this read on load, on Refresh and on every real-time device update, so a widget kept open on a dashboard re-patched every member after every sync. Consistent with the field report of 2026-09-24 ("the app repeatedly changes the operating mode from Cool back to Auto", no Flow involved), whose log was not available to confirm it: the mechanism explains a displayed Auto with certainty, and a real mode change only if MELCloud applies the unflagged fields of a body. The read now returns the group state and touches nothing; the write path (`updateGroupState`, whose decorator propagates the payload it actually posted) is unchanged.

## [59.2.0] - 2026-09-22

### Changed

- **The Home `/context` drift is one event in the log, not one line per fetch.** While the strict schema refuses the payload, the salvage keeps every unit that still validates — and used to log the drift on every fetch — 1,440 lines a day at Home's one-minute default cadence, each carrying the whole ZodError. The drift now rides `@olivierzal/api-core`'s `FailureStreaks` (public since 1.9.0; the exact pin advances to it), keyed on the refused paths: reported when it opens, when the paths change and at most every five minutes while it lasts, then closed by one line counting the drifting fetches when the strict parse holds again. heatzy-api 20.1.0 streaks its device reads on the same class — the mechanism is shared, the subjects are each SDK's own. `describeRefusedPaths` is exported from the validation module for it (`parseOrThrow` already computed it inline).
- Two assertions the 59.1.0 changelog stated without a test now pin them: the `/context` `404` of an account with no MELCloud Home home stays silent under the core's streaks, and a `404` from any other endpoint reaches the pipeline's error entry (beside `safeRequest`'s own line for the failed `Result`).

## [59.1.0] - 2026-09-18

### Changed

- **The exact `@olivierzal/api-core` pin advances to 1.8.0: a repeated failure is ONE event in the log.** A call that keeps failing and a registry cycle that keeps failing were each written once per attempt — at this SDK's five-minute cadence that is 288 cycle lines a day, and heatzy's five-second one turned the same shape into 34,560. The core now reports a failure when its streak opens, when its reason changes and at most every five minutes while it stands, then closes it with one line counting the episode. Home's `logError` override still silences the expected `/context` 404 — its error ENTRY; the recovery line follows the pipeline's own verdict, as api-core's README now states. Behaviour only, so the adoption is the pin.
- **The exact `@olivierzal/configs` pin advances to 6.4.1** (unicorn 75, jsdoc 64.5, `prefer-ternary` bounded to single-line expressions). Seven sites adapt to the widened rules: an object built by conditional spreads rather than by immediate mutation, an early `continue`, and five ternaries.

## [59.0.0] - 2026-09-17

### Changed

- **BREAKING — `HomeAtaDeviceData.connectedInterfaceType` is an open `string`, and the `HomeDeviceConnectedInterfaceType` alias is gone** (also as `DeviceConnectedInterfaceType` on the `/home` subpath). The field was the closed union `'fourthGenWifi' | 'melCloudWiFi'`, and `HomeAtaDeviceDataSchema` refused any other value; once opened, the alias would only have restated `string`. Nothing in the SDK or in com.melcloud reads the field, yet a unit on the next adapter family would have failed the strict `/context` schema: the salvage parse pruned it from the registry, and the drift line was logged on every fetch for as long as the family stayed unknown. heatzy-api 19.0.0 fixed the same shape on its wire, where it had already broken every Glow, Onyx, Shine, calibrated Pro and V1 radiator: a read checks the wire's types, and new vocabulary never breaks a consumer's sync. The two known values stay documented on the field. A consumer that imported the alias types the value as `string`.

### Fixed

- **A refused payload prints its issues once.** `parseOrThrow` interpolated the ZodError's message, the JSON of every issue, into its own message while also attaching that ZodError as `cause`, so a logged `ValidationError` printed the issue list twice. The message now names each failing path once (`Invalid API response shape (GET /context (salvage)): buildings.0.id`, `(root)` for the payload itself), and the issues stay in the `cause`. For a refused union it names the paths of the branch the payload came closest to, so a refused energy report names its `LabelType` rather than `(root)`. The `issue` of a `validation` `Result` (`ApiRequestError`) is that message, so it shrinks accordingly: from the JSON of every issue to the failing paths, the full detail still on its `cause`. No received value is named: the login, token and `/context` payloads carry credentials and personal data.

## [58.0.0] - 2026-09-14

### Changed

- **BREAKING — `ClassicFacadeManager.get` drops its four typed optional mirrors.** The manager now ships the shape its Home and heatzy twins have always had: the typed required overloads (`ClassicDevice<T>`, area/floor, building, `ClassicDeviceAny`, `ClassicModel`), `get(): null`, and one optional catch-all `get(instance?: ClassicModel): ClassicFacade | null`. A caller passing a value that may be `undefined` used to get the matching typed facade `| null` back; it now gets `ClassicFacade | null` and narrows itself (the per-type guards `isClassicAtaFacade`, `isClassicAtwFacade` and `isClassicErvFacade`, or resolve the model first and call the required overload). Passing a defined model is unchanged, and so is `getById`, which is how com.melcloud resolves every facade. Nothing runs differently — the eleven overloads shared one implementation.

## [57.3.0] - 2026-09-14

### Changed

- **The exact `@olivierzal/api-core` pin advances to 1.7.1: the auto-sync tick is parked around every mutation.** A refresh that overlapped a write read the pre-write state back into the registry — and through `onSync` into a Homey capability, which flipped back for one cycle — and one that followed the write too closely read a unit that had not applied it yet (a Classic unit keeps only the flagged fields a few seconds after the POST). The core now holds the tick for the duration of any non-GET request and for a 3-second settle window after it. The hold only ever delays the planned tick, never advances it: the 5-minute cadence stays a 5-minute cadence, and a write costs no extra refresh — which matters under MELCloud's rate limits. Reads hold nothing. The `HttpClientConfig.describeFailure` reader that 1.7.x also adds is not seated here: MELCloud's refusals carry no reason in their body that the status line does not already say.

## [57.2.1] - 2026-09-14

### Changed

- **The exact `@olivierzal/api-core` pin advances to 1.6.0: two session-epilogue fixes, behaviour only.** A stored pair that the server has definitively refused is now parked until the next accepted sign-in — it was replayed every 15-minute backoff window for the life of the process, the hammering the disarm-on-refusal verdict exists to prevent; a throttle (MELCloud's `ErrorId` 6) keeps its retry, since it says nothing about the pair. And only a sign-in that began after the last sign-out claims the session: a stale flight answered after a sign-out no longer leaves a session standing behind it. No surface moves, so the adoption is the pin.
- **The fifteen one-line re-export modules of `@olivierzal/api-core` are gone; the directory barrels forward the core's names directly.** Each shim was imported by its own barrel and by nothing else. The three local `APIError` subclasses now extend the core's class through the package specifier — never through the errors barrel, which would form an eval-time cycle under `class extends`. Public names, types and subpaths are unchanged; `export-map.test.ts` proves it.
- **`classicUpdateDevice` is a bare method decorator, not a no-option factory.** The factory form was kept for "signature symmetry" with `classicUpdateDevices` and for options that never came; heatzy-api's twin `updateDevice` already had the bare shape. Internal since 56.0.0, so no consumer sees it.
- **`isUpdateDeviceData` folds into `isKeyOf`.** It was `Object.hasOwn` restated under a second signature; both call sites now hoist `isKeyOf(record)` like the five other key guards the SDK derives from it.
- **`fetchDevices` takes the refresh it runs as an explicit callback typed against the host**, instead of resolving `syncRegistry()`-else-`api.fetch()`-else-`TypeError` at runtime over a structural host that nothing type-checked. Each of the ten sites already had exactly one path (`HomeAPI` → `syncRegistry()`, the Classic facades → `api.fetch()`), so behaviour is identical; the three test clauses that existed only to exercise the dispatch over fabricated hosts go with it, and so does the stale docstring that named `registry.syncDevices()`.
- **Two `.filter` predicate annotations the compiler infers are dropped** (`home-building.ts`): a `this is` method call and a `PromiseSettledResult` discriminant, both derived by TypeScript since 5.5. The predicates the native compiler does not derive keep theirs.

## [57.2.0] - 2026-09-11

### Changed

- **The exact `@olivierzal/api-core` pin advances to 1.5.0: three session-lifecycle fixes, behaviour only.** No twin crosses and no surface moves, so the adoption is the pin. Each of the three was reproduced before it was fixed.

- **A boot inside the login-backoff window no longer goes dormant for the life of the process.** The gate refused an automatic resume WITHOUT a wire call, so no sync cycle ran, so `planNext()` — the only thing that arms the auto-sync timer — was never reached. The client emitted `onAuthenticationLost` it could never retract and left nothing in the log to explain the silence. MELCloud's `ErrorId` 6 throttle is exactly what arms that window, for up to two hours, while saying nothing about the credential pair. The refusal now schedules one retry at the deadline it already knows.

- **`ensureSession` can no longer await itself.** The enforced post-auth registry sync a refresh triggers re-entered the gate and joined the promise that was waiting on it, hanging every request on the client with no log line and no timeout. That is reachable from this dialect: `ClassicLoginDataSchema` types `Expiry` as `z.string()`, so the ASP.NET `DateTime.MinValue` sentinel passes validation and leaves the expiry predicate reading `true` forever, which closes the loop. The refresh now runs inside a per-instance async scope its own descendants are excluded by.

- **A raced sign-in's epilogue can no longer destroy a newer session.** It was gated on the logOut epoch alone — which answers "did a sign-out land after me?" and was used to answer "is what I stored still current?". An account switch silently reverted to the previous pair, and with a sign-out in between, the stale flight deleted the session and both credentials a newer sign-in had just established, after that sign-in had reported success. The verdict is now gated on the most recent sign-in as well.

## [57.1.0] - 2026-09-09

### Fixed

- **The ATW zone coupling now carries its own flag, so it actually applies.** `ClassicDeviceAtwFacade` adjusts the companion zone when one zone's operation mode changes — the rule the official MELCloud app imposes: zone 2 follows zone 1's cool/heat status, and the two zones may not both sit in a room-based mode. That adjustment was made in `prepareUpdateData`, which runs AFTER `EffectiveFlags` is computed, so the companion zone was posted without a bit of its own and the unit dropped it. The rule therefore held only when the caller named both zones in one write, and silently failed in the case it was written for — one zone changed, the other left to follow.

  The per-type rules move to a new `deriveUpdateData` step that runs BEFORE the flags are computed, so a field a rule derives is flagged with the ones the caller named. ATA and ERV are unaffected in behaviour: ATA's clamp only rewrites a field the caller already named, and ERV derives nothing.

  Effect on a two-zone ATW: changing one zone's mode from Homey now really moves the companion zone, as the official app does. Installations where the pair had drifted apart will see the second zone follow on the next mode change.

### Changed

- **`prepareUpdateData` is no longer the per-type hook**; it assembles the body from the derived change set and is not overridden. `deriveUpdateData` is the seat a device type overrides. Both stay protected, so no published signature moves.

## [57.0.0] - 2026-09-09

### Breaking changes

- **The Classic write path returns to the shape it had before 56.0.0, and 56.0.0's premise is withdrawn.** `EffectiveFlags` is AUTHORITATIVE on `/Device/Set{Ata,Atw,Erv}`: the unit applies the flagged fields and lets every other field in the body fall back to its previous value a few seconds later. The probe that led to 56.0.0 read the endpoint's immediate response, which echoes the whole body it received, and concluded the opposite — that the flags were decorative and that omitted fields were zero-filled. Both readings are artefacts of reading the echo instead of re-reading the device. A Classic write can only be judged by re-reading the unit seconds afterwards.

  `BaseDeviceFacade.updateValues` therefore diffs the change set against the registry snapshot again, computes `EffectiveFlags` from that diff, and posts `{ ...setData, ...delta }` with no read of its own; `getValues` is once more a plain read that catches the model up. The pre-write `/Device/Get`, the live-state `NoChangesError` and the four private helpers 56.0.0 added are gone.

  Migration: a Classic `updateValues` no longer throws `StateReadError` and no longer spends a second request; `NoChangesError` is judged against the last synced state, as it was through 55.x. A host that branched on `StateReadError` drops that branch. Note the cost of that last clause, which 56.0.0 had closed: a write back to a value the stale snapshot still holds is folded away silently, so up to one sync interval after a change made elsewhere, a Homey command can do nothing without saying so.

- **`StateReadError` leaves the surface.** It was introduced in 56.0.0 for the pre-write read that no longer exists, so it can never be thrown; keeping it exported would misdescribe the API. Removed from the root barrel and from `errors/`.

### Changed

- **The `EffectiveFlags` verdict in `CLAUDE.md` is rewritten around the corrected mechanism**, with the method note that makes it falsifiable: judge a write by a delayed re-read, never by the POST's response. It also records what a stale snapshot really costs. Since the change set is filtered against the snapshot before the flags are computed, the flag set is always a subset of the fields the caller named: a stale snapshot cannot invent a flag, it SUPPRESSES one, and the write is folded away as `NoChangesError` while the unit keeps the value the user was trying to leave. The write that does re-impose a field is one whose caller names it — a form prefilled from the snapshot and applied after a sync moved it, which is the shape `updateGroupState` sends and the first hypothesis to test for the "vane resets to Auto" and "cooling reverts to 24°" reports (com.melcloud #1408).

## [56.0.0] - 2026-09-07

> Superseded by 57.0.0: the premise below — that `EffectiveFlags` is decorative and that omitted fields are zero-filled — was read from the endpoint's immediate response and is wrong.

### Breaking changes

- **Classic writes merge onto a LIVE read of the unit, never onto the last sync's snapshot.** Live-probed 2026-09-05 on `/Device/SetAta`: `EffectiveFlags` is decorative — a POST flagging `SetTemperature` alone still APPLIED the carried, unflagged `VaneVertical` and `OperationMode` — and a partial body is not the remedy, because an omitted field is ZERO-FILLED. Full-state posting is therefore mandatory, and the only thing a write can get wrong is the state it merges the delta onto. Until now that was the registry snapshot from the last sync (up to the 5-minute default interval old), so any write re-imposed every field another writer had changed since: the "vertical vane keeps resetting to Auto" and "cooling reverts to 24° every 10 minutes" (com.melcloud #1408) field reports are this one mechanism, on every Classic ATA and ATW field alike. `BaseDeviceFacade.updateValues` now reads the unit (`/Device/Get`) immediately before posting, catches the registry model up with the answer, and merges the delta onto THAT — one extra `GET` per DEVICE write: a zone facade's `updateGroupState` posts `/Group/SetAta` once and spends none, so only a per-member fan-out (`ClassicDeviceAtaFacade.updateGroupState`, one `updateValues` each) spends one per member. Two verdicts follow: a read that fails REFUSES the write with the new `StateReadError` (never a fallback to the snapshot — a rollback is worse than a retry), and `NoChangesError` is judged against the unit's live state, not the snapshot's — a write refused that way leaves the registry model caught up with the read but announces no sync (`@syncDevices` notifies a resolved write only), so the caught-up fields reach `onSyncComplete` observers with the next sync tick or `getValues`, as before. Kernel-pinned on the real Classic leg, wire to wire (`tests/contracts/classic-write-freshness.test.ts`). Home is unaffected: its PUT is a delta, live-verified the same day. What this cannot fix is IR-remote lag (the unit-to-MELCloud reporting delay).

  Migration: a Classic `updateValues` can newly throw `StateReadError` (`failure.kind` says whether to retry) and newly throws `NoChangesError` for a value the unit already holds even when the snapshot disagreed; budget one more request per write against the rate-limit window.

- **The four SDK-internal decorators leave the public surface.** `classicUpdateDevice`, `classicUpdateDevices`, `fetchDevices` and `syncDevices` were exported from the root barrel and aliased on `/classic` (`updateDevice`, `updateDevices`, `fetchDevices`, `syncDevices`) and `/home` (`fetchDevices`, `syncDevices`) with zero consumers in the family: they are wiring bound to SDK internals (`classicUpdateDevices` binds `this: ClassicZoneFacade`, `fetchDevices` resolves a host over `ClassicAPIAdapter`), and typedoc already hid their option types as "SDK-internal wiring consumers never call". `src/decorators/index.ts` stays the internal barrel; the `Decorators` docs category and the export-map exemption go with the exports. heatzy-api's twin export crosses in the same wave.

  Migration: none known — no repo imported them. A host that did applies its own decorator over the public facade methods instead.

### Added

- **`StateReadError`** — thrown by a Classic `updateValues` whose pre-write live read failed: `entityId` names the device, `failure` carries the read's classified `ApiRequestError` (the same variant `getValues` answers), and the read's underlying error rides `cause` when it has one. Exported from the root barrel and the `errors/` surface like its siblings.

### Changed

- **`@olivierzal/api-core` 1.3.0: three more twins and the test helpers cross to the core.** `ValidationError` is now the core's class re-exported under its existing name and path (the `RegistrySyncError` pattern — the class imports nothing from zod, so the coupling that keeps `parseOrThrow` here never applied to it; a host now classifies drift by one `instanceof` across both SDKs). The `syncDevices` decorator factory is the core's, generic over this SDK's `SyncParams` — call sites are unchanged, with one observable delta inside the SDK: a bare `@syncDevices()` forwards `undefined` to `notifySync` where the local copy forwarded `{ type: undefined }` (`onSyncComplete` observers already treated the payload as "registry changed, re-inspect"). The sign-in normalization is the core's protected `SessionAPI.toAuthFailure(error, message)`, reading the `authFailureStatuses` vocabulary the reactive-401 rung already owns (the default `[401]` here): `normalizeUnauthorized` is deleted and Home's `doAuthenticate` binds to it in two statements — `const authError = this.toAuthFailure(error, 'MELCloud rejected the credentials')`, `if (authError !== null) { throw authError }`, then a bare `throw error`; never a `throw … ?? error` one-liner, which the family's `only-throw-error` rule refuses (the `??` expression is typed `unknown`; a catch variable rethrown bare is admitted) — same wrapping, same message, one owner. And `tests/helpers.ts` keeps only what is this SDK's own (`okValue`, `matchObject`, `mockResponse`); everything else the three SDK suites carried as a hand-maintained twin (`cast`, `defined`, `mock`, the logger and setting-store doubles, the transport spy, `mockFetchResponse` — which now nulls the body on 204, 205 AND 304 —, the `HttpError` factories, the native-`Temporal` clock spies) comes from the new `@olivierzal/api-core/testing` subpath, proven in the core's own suite before a consumer inherits it. `createMockHttpClient(HttpClient, baseURL)` now takes THIS repo's transport class first, so the spy-wrapped client is the redaction-seating one the resolver accepts. The subpath imports `vitest` from this repo's devDependencies and is never re-exported by the core's root barrel, so production imports are untouched. With the helpers gone, so are the suite blocks that re-ran the core's own clauses against re-exported symbols: `errors.test.ts` and `type-helpers.test.ts` keep only clauses naming SDK classes or pinning the wiring (an SDK error extends the core's base and passes the family guard; a re-exported class IS the core's), `base-api.test.ts` drops the `normalizeUnauthorized` table, `decorators.test.ts` the `syncDevices` one — re-testing core behavior would let coverage be satisfied by the wrong suite.
- **The redaction vocabulary module keeps only the bound engine.** The 55.2.0 shim sweep left three tests-only wrappers in `src/observability/context.ts` (`isSensitive`, `redactValue`, `redactUrl` — one-line forwards to the engine's own members) and three zero-importer re-exports of the core (`APICallLogData`, `REDACTED`, `LoggableRequestConfig`); they are gone, and the vocabulary suite calls the engine directly. Nothing public moves: the module was never reachable from the root barrel, any subpath or the `exports` map.

### Fixed

- **Two lagging `Result` kind lists in the rendered docs.** The `ApiRequestError` doc comment now names the sixth variant, `not-found` (Home's registry reads answer it instead of throwing), and the `ClassicAPIAdapter` comment now names `validation`, which every Classic best-effort getter can yield through the zod boundary (and the error-log read synthesises for a rejected query) — matching the README, which already carried all six.

## [55.2.0] - 2026-09-05

Folds the unreleased 55.1.1 sweep (below) — no 55.1.1 was ever published.

### Added

- **`getEnergySeries` — the normalized Home energy-history read.** The Home telemetry wire dialect was half-owned: this SDK wrote the queries while consumers decoded the answers — com.melcloud parsed the nanosecond-padded UTC wall-clock stamps, knew the `interval` vocabulary from this repo's own documentation, and carried the per-type energy units (`Wh` vs `kWh`) in its report strategies. Both Home device facades now project `getEnergy`'s bundle onto a normalized series so that decode dies entirely: every sample carries `atEpochMs` (the UTC wall-clock stamp anchored as an epoch-ms instant) and `kilowattHours` (one documented unit whatever the device type — the ATW interval measures are kWh per bucket on the wire and cross unscaled; the ATA cumulative measure is watt-hours and is divided by 1000, the exact arithmetic consumers ran themselves, so adopted values are bit-identical). A sample the wire garbles degrades field-by-field to `null` — never `NaN`, which `JSON.stringify` silently rewrites, and never a throw — and keeps its entry. The query is `getEnergy`'s with `interval` narrowed to the wire's closed .NET vocabulary (`HomeEnergyInterval`: `Minute`/`Hour`/`Day`/`Week`/`Month`), and `measure` still selects the direction on ATW only. The wire-verbatim `getEnergy` deliberately stays: it is the escape hatch for consumers that need the raw `measureData` envelope (measure names, unscaled values), and removing it would be a breaking change this release has no cause for. New exports: `HomeEnergyInterval`, `HomeEnergySeriesPoint`, `HomeEnergySeriesQuery` (aliased `EnergyInterval`/`EnergySeriesPoint`/`EnergySeriesQuery` on the `/home` barrel).
- **`operationalState` on the Classic ATW facade.** The Home ATW facade has shipped the device-level derived state since 53.x while Classic's twin was projected app-side (com.melcloud's `operationModeStateFromDevice` table). The getter now sits beside its `hotWater.operationalState` and per-zone siblings, deriving the same cross-dialect vocabulary (`HomeAtwOperationalState` — the `Home` prefix is history, not a branch, like `ClassicGroupState`'s) from the wire's numeric `OperationMode` through the new total bijection `atwOperationalStateFromClassic` (exported from `/enum-mappings` like its zone-mode sibling). The six known states map exactly as the app displays them today; an out-of-vocabulary wire number reads `null` like the Home facade's unknown FTC strings, so new wire vocabulary can never break a consumer's sync. The cross-dialect ATW-state contract table gains the top-level clause on both legs.

### Changed

- **`@olivierzal/api-core` 1.2.0: the auto-sync failure lines now name their dialect.** The extraction crossed `SyncManager` receiving the RAW host logger where every other seat got the labelled one — a latent bug pinned AS IT WAS, its fix recorded for its own PR "after both adoptions land". Both adoptions landed 2026-09-04, the deferral expired, and api-core 1.2.0 hands the manager the labelled logger like every other seat: a rejected auto-sync tick now reports as `[Classic] Auto-sync failed: …` / `[Home] Auto-sync failed: …` in the diagnostic reports users paste into issues, so a host running both dialects can finally tell which account a line was about. The kernel's deliberate-asymmetry clause flips with the adoption and now holds the fix.
- **The SessionAPI extraction's stranded shims are gone.** The 55.1.0 move left thirteen zero-importer re-export/binding modules behind; this sweeps them: six resilience shims (`disposable-timeout`, `retry-backoff`, `auth-retry-policy`, `policy`, `rate-limit-policy`, `transient-retry-policy` — the pipeline that composed them is `SessionAPI`'s own now), `src/api/sync-manager.ts` and `src/fire-and-forget.ts`, and the pre-bound `APICall*` shells plus the `LifecycleEmitter` shim and their barrel (`src/observability/{request,response,error,events-emitter,index}.ts` — the core constructs the shells itself, seated with the engine `BaseAPI` injects; heatzy-api deleted its twins the same way). `src/resilience/` keeps only what is still named — `RateLimitGate` (the `BaseAPI` narrowing), `RetryGuard` (the session-lifecycle kernel) and `isSessionExpired` (both dialects) — with its header comment retold around the core-owned pipeline; `formatDurationHuman`/`RateLimitDurationLike` forwards and the barrel's `toClassicDeviceId` detour (`ClassicAPI` now reaches it through `types/` like everything else, finishing #1677) are dropped with it, and two module-local consts (`resolveHomeDayWindow`, `homeTestRegistry`) lose their unused `export`. PATCH because nothing public moves: none of the deleted modules were reachable from the root barrel, any published subpath, or the `exports` map, and the export set is name-for-name identical before and after.

## [55.1.0] - 2026-09-04

### Changed

- **The session lifecycle and the request pipeline now come from `@olivierzal/api-core` 1.1.0.** `src/api/base.ts` — the mechanism the boundary section of CLAUDE.md had marked as next to cross — is now a thin layer over the core's `SessionAPI`: the persisted credentials, the login backoff, the logOut-epoch protocol, the single-flight `resumeSession`/`ensureSession`, the refusal record, the resilience pipeline around every request and the sync-cycle template all live in the core, at exactly melcloud's amended 55.0.0 level (the core carried this repo's verdicts before this repo adopted the core). What stays here is this SDK's own verdicts: the zod/Result boundary (`requestData`, `safeRequest`, `classifyError`, `normalizeUnauthorized` — zod is refused entry to the core), the `ensureAuthenticated` and `isRateLimited` surfaces (kept off the shared class by decision), the transport RESOLUTION (the `instanceof` gate keeps binding THIS repo's redaction-carrying `HttpClient`, so a bare core client is rebuilt rather than adopted), and the `[Classic]`/`[Home]` log labels (the core's optional `logLabel`). `AuthenticationError`, `AuthenticationThrottledError`, `RegistrySyncError`, `LoginCredentials` and the `setting` decorator are now re-exports of the core under their existing names and paths; `ClassicAPI` and `HomeAPI` are untouched.

  The proof the contract is unchanged: the cross-dialect session-lifecycle kernel crossed byte-identical and green on both legs; the export set is name-for-name identical before/after (556 = 556 across the root barrel and every subpath); the emitted `.d.ts` public surface has a zero delta on public names (protected members reshaped — see below).

  MINOR rather than patch because the move is observable at the edges without breaking anyone: the transient-retry log line now redacts sensitive query values from the URL it names; the request lifecycle events' `durationMs` is now measured on the monotonic clock (`performance.now()`), so a system-clock adjustment mid-request can no longer report a negative duration; and the protected (never public) class surface reshaped — `api`, `retryGuard` and the `syncManager` accessor left the emitted declarations with the mechanism, `username`/`password`/`loginBackoffUntil` became private, and the core's `protected isSessionServable()` arrived. The dialect classes are `private`-constructed, so no consumer can extend them and reach that surface.

### Fixed

- **The MELCloud redaction vocabulary is seated in the core's session log lines.** The core serializes the request/response/error log lines and the transient-retry URL; its `SessionAPIOptions.redaction` option now receives the ONE bound engine from `src/observability/context.ts`, so `contextkey`, the OAuth tokens and `owneremail` stay masked on every route — the 2026-08-21 leak's failure class, closed at the dispatch seam before it could reopen there. Pinned by wiring clauses that fail on a key the BASE vocabulary does not know.

## [55.0.0] - 2026-08-31

### Breaking changes

- **`authenticate()` now wraps an enforced post-auth sync failure in the new `RegistrySyncError`.** 54.0.0 made that failure propagate instead of resolving over an empty registry — the right verdict, unchanged here — but it propagated RAW, so a consumer telling "signed in, stale list" from "sign-in refused" had to fall back to judging by the session (`error instanceof AuthenticationError || !isAuthenticated()`), the discriminator this line of releases exists to retire — and with a real false positive: a transport failure during `doAuthenticate` over a PRE-EXISTING live session (a user switching accounts; `ClientLogin3` answering 500 over a stale key) reads "signed in, stale list" while the new credentials were never accepted. The failure now surfaces as `RegistrySyncError` with the sync's own error preserved as `cause`; a refused credential is never wrapped — it stays `AuthenticationError`. Both halves are kernel-pinned on both dialect legs.

  Migration: a caller matching the enforced-sync failure by its concrete type (`ValidationError`, a transport error) now finds it on `error.cause`; classification becomes `instanceof RegistrySyncError`, with no session re-derivation.

- **A definitively-refused stored credential is no longer served as "signed in".** Three deliberate verdicts composed into an unintended whole: Classic never wipes on a refusal (a Classic `401` does not name the session), a refusal changes the verdict but not the stored session, and every loss-surfacing path keyed on `isAuthenticated()` — which the surviving context key answers `true` indefinitely. Net effect, measured end to end: after a server-side password change the app showed "signed in" over a dead account forever, and `onAuthenticationLost` could NEVER fire while the stale key stood. The refusal VERDICT itself is now recorded — set where `resumeSession` swallows a DEFINITIVE rejection (never a throttle, whose lockout says nothing about the pair; never a transport blip), lifted by the next ACCEPTED sign-in — and consulted where the loss surfaces: `ensureAuthenticated()` answers `false`, and the sync-cycle epilogue emits `onAuthenticationLost` once per episode and leaves the auto-sync disarmed, exactly the existing lost-session shape. The stored session itself still stands: no clearing verdict changed. The record is in-memory by design, like the loss-episode marker — a restart re-witnesses the refusal on its first gated sign-in, and the persisted login backoff keeps that sign-in honest.

  Migration: `ensureAuthenticated()` newly answers `false` — and `onAuthenticationLost` newly fires — where the stored credentials are refused while an older session still stands. That is the honest report: the account is dead even though requests on the surviving key may still be served.

- **`resumeSession()` no longer reports a REFUSED sign-in as a resumed session.** 54.0.0 made it judge by the session rather than by the throw and claimed two shapes for that one `isAuthenticated()` reading. The first is right and is unchanged here: a sign-in the server ACCEPTED whose enforced post-auth sync then failed IS a resume — the session was established, and answering `false` there had `initialize()` emit a spurious `onAuthenticationLost` over credentials that had just worked. The second — "a refused re-sign-in over a session that is still live" — is wrong: a refusal refreshes nothing, so reporting it as a resume hands the caller the credential the server has just rejected. The two are distinguishable exactly where they diverge, at whether the `doAuthenticate` round-trip resolved, so the method now judges by that and needs no heuristic.

  Migration: a caller branching on the return value newly takes its failure branch when the stored credentials are refused while an older session still stands. Nothing else about that path changes — the refusal still clears nothing, `isAuthenticated()` still reads `true` over the surviving session, and the accepted-then-sync-failed shape still answers `true`. `initialize()` can newly emit `onAuthenticationLost` there, which is the honest report: the stored credentials really were refused.

### Fixed

- **Classic's reactive 401 no longer replays the request with the context key MELCloud just rejected.** `AuthRetryPolicy` replays on the strength of `reauthenticate()` alone, and Classic's `reauthenticate()` is `resumeSession()` — which, judging by the session, answered `true` over the very context key the 401 had just refused. The replay then spent a guaranteed-401 round-trip against an upstream that throttles; the retry guard capped it at exactly one per window, which is how it stayed invisible. Fixed by the verdict change above, at the one place both dialects share.

  Classic deliberately does NOT clear the persisted session on a reactive 401, and that stays: a Classic `401` does not name the session — a shared building's zone-level `GetSettings` answers `401` while the same context key keeps serving `/User/ListDevices` (measured 2026-08-26) — so clearing there would destroy a working session over one endpoint's authorization verdict. Home clears, because a BFF `401` is its access token being refused. Both halves are now pinned in the cross-dialect session-lifecycle kernel, which also drops the two dialect-local copies of the old verdict: the same claim recorded in three places is how it came to be corrected in one.

- **`resumeSession()` is single-flight.** Both consuming apps boot with `shouldResumeSessionInBackground: true`, so the background `initialize()`'s resume and the first request's `ensureSession` → `performSessionRefresh` → resume could both pass the login-backoff gate before either refusal armed it — two refused sign-ins nearly simultaneously, against an upstream whose measured field threshold was four in seventy seconds. Concurrent calls now share ONE in-flight attempt (the `ensureSession` memo pattern, one lifecycle layer up), and every caller's verdict describes that shared attempt; N concurrent calls spend one `doAuthenticate` round-trip, kernel-pinned on both legs. One deliberate asymmetry: a caller joining AFTER the shared sign-in was accepted, while its enforced registry sync still runs, reads the already-determined verdict instead of awaiting the shared promise — the one real caller in that window is the reactive-401 path that sync itself triggered (`reauthenticate` → `resumeSession`), and awaiting there would wait on its own caller.
- **`runSyncCycle`'s doc no longer contradicts its body, on three counts.** It claimed the template "log + swallow failures" while the body propagates (`runBestEffortSyncCycle` is the swallowing variant its own `@throws` links); it claimed to "always reschedule the next sync" while the epilogue reschedules only a cycle that settles signed-in — re-applying a raced sign-out or surfacing a lost session otherwise; and it claimed to return "the fetched entries" while it returns whatever the work resolves. Ported from api-core's already-corrected copy.

### Added

- **`RegistrySyncError`** — the dedicated type of the enforced post-auth sync failure, carrying the sync's own error as `cause` (see the breaking entry above). Exported from the root barrel and the `errors/` surface like its siblings.

## [54.1.0] - 2026-08-30

### Added

- **Every entry the Classic listing drops now says so, with its id and the reason.** 54.0.0 made the `/User/ListDevices` boundary drop entries the registry cannot model instead of failing the whole payload — the right degradation, and unchanged here — but it dropped them in SILENCE. Downstream the device is pruned from the registry and com.melcloud degrades it to a warning over frozen values: a unit that looks present and is stale, with nothing anywhere saying why. This SDK's logged strings are its primary evidence channel — they land verbatim in the diagnostic reports users paste into issues — so the boundary now reports what it dropped:

  ```text title="one line per sync cycle"
  [Classic] Dropped 1 of 12 /User/ListDevices entries: device 42 (unmodelled device type)
  ```

  The two reasons stay apart because they call for opposite responses, and until now nothing could tell them apart: `unmodelled device type` is a MELCloud model newer than this release, answered by a release that adds it; `malformed header` is a wire regression on a device this SDK already models, answered by an issue against the payload. An entry too broken to spell a numeric `DeviceID` is still reported, as `device unknown` — a device missing from the registry unmentioned is the failure this line exists to end, and being unnamed is the lesser half of it.

  ONE aggregated line per sync cycle, never one per entry: the listing carries every device of the account and runs on every cycle, so a per-entry line would storm the host's logger — hardest exactly when a wire regression takes the whole payload down and the report most needs to stay readable. The single line still names every dropped id, which is what makes it actionable: the report has to say WHICH device went stale.

  MINOR rather than patch: nothing existing changes shape — no signature, no type, no return value, no reworded string — and the drop behaviour itself is untouched, but the SDK emits an observable line it never emitted, on the surface this repo treats as contracted. Consumers' diagnostic reports and log assertions can newly depend on it.

### Fixed

- **The 54.0.0 entry below described the drop wrongly, on two counts; both are corrected there and recorded here.**
  - It presented the filter as rejecting an unmodelled `Type`. The predicate is `ClassicMinimalDeviceSchema.safeParse(…).success` — the WHOLE minimal header — so a null `DeviceName`, a non-numeric `AreaID` or a missing `Device` object drops its entry too. Reading the entry as written, a wire regression on one field and a genuinely new MELCloud model were the same invisible event; the log line above is what separates them at runtime.
  - It closed the twin question with "The heatzy twin has no equivalent exposure: its sync is per-device." That is false, and a sentence that closes a question wrongly is how the twin was left a month behind on the sign-in fix recorded in the very same release. heatzy-api validates `/bindings` atomically, fans `getValues` out through a `Promise.all` that one throwing member rejects whole, and resolves `product_key` through a `getProduct` that throws on an unknown one — which blocks sign-in outright for an account owning a just-released Heatzy product. The claim is withdrawn; closing that exposure is heatzy-api's, not this repo's.

## [54.0.0] - 2026-08-29

### Breaking changes

- **`authenticate()` now rejects when its enforced post-auth sync fails.** Its documented guarantee — "successful return guarantees the registry reflects server state" — was void: the enforced sync ran through `fetch()`, whose catch-all logs the failure and returns an empty list. A `ValidationError`, a device type this SDK predates or any registry error therefore resolved as a successful sign-in over an EMPTY registry, which consumers read as "this account has no devices". Callers that only handle `AuthenticationError` now see the real error instead; the credential check happened first, so the session is left signed in. The probe path is untouched — `tryReuseSession()` still swallows, because a boot-time network blip must not destroy a valid persisted session, and that split is now explicit: `syncRegistry()` is the best-effort hook, `enforceRegistrySync()` the propagating one.

  heatzy-api shipped exactly this fix a month ago (its 11.0.0); it never crossed to this twin. Found by a cross-repo audit, 2026-08-29.

- **A device type this SDK does not model no longer invalidates the whole account listing.** The Classic REGISTRY sync is bulk — one `/User/ListDevices` call carries every building — and the schema validated each entry's `Type` against a closed union inside an atomic array, so ONE unmodelled device made the whole payload fail. (The SDK's other sync kind, the per-device merge that follows a read or write response, takes its type from an already-modelled device and is unaffected.) Swallowed, that reported an empty registry; propagating (above), it would have read as "cannot sign in at all" for every user owning a model newer than this SDK. Entries the registry cannot model are now dropped at the listing boundary (`isModelledClassicDevice`), which is also what the registry has always relied on — it builds a model per entry with no runtime guard of its own. The guard is the whole minimal header, not the `Type` alone: a null `DeviceName`, a non-numeric `AreaID` or a missing `Device` object drops its entry just as surely — a wire regression rather than a new model. That, and the false claim this paragraph first made about the heatzy twin, are corrected in 54.1.0 below.

### Fixed

- **`resumeSession()` judges the outcome by the session rather than by the throw.** A sign-in that the server accepted before its registry sync failed — or a refused re-sign-in over a session that is still live — is reported as authenticated, which is the method's documented meaning. Returning `false` there had `initialize()` emit a spurious `onAuthenticationLost`, prompting the user to sign in again over credentials that were working.
- **A failed sync cycle no longer announces a completed sync.** Both dialects' `fetch()` carried the `@syncDevices` notification outside the swallow, so a refresh that failed still told consumers the registry was fresh — and they rewrote stale values as if they were. The notification now rides the cycle that actually landed.

## [53.1.1] - 2026-08-28

### Fixed

- **The level fallback of the protection and holiday reads is one-way again.** 52.0.2 restored the zone→device fallback but added a symmetric device→zone fallback for `FPDefined`/`HMDefined` `false` buildings that nothing motivated and that could actively lie: a zone-level answer for a building the flag excludes reads as "never configured" (`ok(null)`), so falling back there would mask a real device-level failure with a wrong answer. A `false` flag now reads the device level only, kernel-pinned alongside the restored direction. Caught in owner review of the 52.0.2 diff.

## [53.1.0] - 2026-08-27

### Changed

- **The API-client mechanisms are now imported from `@olivierzal/api-core` 1.0.0 (exact pin) instead of living here.** The HTTP client and `HttpError` (whole-snapshot redaction seated in the constructor), the redaction engine, the observability shells and `LifecycleEmitter`, the resilience primitives, `SyncManager`, the temporal entry point, the time units and the `APIError` base become thin re-exports of the shared package. These modules used to be heatzy-api's byte-identical twins ("edit both or neither"); the 2026-08-21 redaction fix took four days to cross to the twin, which expired that discipline — a mechanism now changes once, in api-core, and arrives everywhere as a pin bump. This repo keeps only its protocol layer: the MELCloud sensitive-key vocabulary (`src/observability/context.ts` builds the one bound redaction engine and injects it into every seat), the wire types, the schemas and the facades. Zero public-surface change: the export set is name-for-name identical before and after (283 = 283 symbols across the subpaths), so no consumer code changes.

### Added

- **`HttpStatus.BadRequest`** (400) — present in api-core's status vocabulary, now re-exported here.
- **An optional `zone` parameter on `isSessionExpired`** — offset-less expiry strings can be interpreted in a supplied IANA timezone instead of the runtime's.
- **`RetryGuard` implements `Disposable`** — usable with `using` for scope-bound release.

## [53.0.0] - 2026-08-27

### Changed

- **BREAKING — every error-log entry carries its normalized instants.** `ErrorLogEntry` (the `/error-log` subpath) grows a REQUIRED `atEpochMs: number | null`: the epoch instant of `at`, projected at each dialect's boundary so no consumer re-derives it wrong — which is exactly what happened: `at` is wall clock in two different disciplines (Classic building-local, Home UTC), and a consumer parsing it host-locally shifts every Classic entry by the host/building offset. Classic anchors `at` in the client's configured timezone (`ClassicAPIConfig.timezone`, host zone when unset — the same anchor the holiday projection uses), which makes the Classic instant exact only insofar as that timezone IS the building's: a building in another zone skews it by the zone delta (the recorded worldwide skew reaches ±14 h), so day-scale reasoning stays safe where sub-hour does not — the caveat is stated on the type. Home anchors in UTC (the live-probed Home-wire verdict) and is exact. `at` itself is UNCHANGED, and Classic's kept-garbage policy carries over: an unparseable `at` keeps its entry with `atEpochMs: null` — `null`, not `NaN`, because these instants cross JSON boundaries where `JSON.stringify` silently rewrites `NaN` to `null`; saying `null` ourselves keeps both sides of the boundary identical. `clearedAt` gains its optional twin `clearedAtEpochMs?: number | null`, present exactly where `clearedAt` is (Home, once cleared), UTC-anchored the same way — closing the same re-derivation gap for the cleared stamp. Migration: code CONSTRUCTING `ErrorLogEntry` values (hand-rolled adapters, test doubles) must add `atEpochMs`; readers are unaffected and can start trusting the instants instead of parsing the wall clocks.
- **BREAKING — the ATW hot-water snapshot says when legionella prevention last ran.** `AtwHotWaterState` (the `/atw-state` subpath) grows a REQUIRED `lastLegionellaActivationEpochMs: number | null`. Classic projects its `LastLegionellaActivationTime` list field — building-local wall clock like every Classic timestamp — through the same configured-timezone anchoring, under the same exactness caveat (a building in another zone skews the instant by the zone delta); the year-1 "never ran" sentinel — any offset spelling, judged as UTC year ≤ 1 — and an unparseable value read `null`. Home answers `null`: its `/context` settings carry no counterpart (verified against the enumerated settings), and `null` = "this wire cannot say" is the recorded pattern, nothing emulated. Migration: code constructing `AtwHotWaterState` values must add the field; readers are unaffected.
- **BREAKING — the published group interfaces grow a required member.** `ClassicZoneFacade` and `ClassicDeviceAtaFacade` (the interfaces carrying `getGroup`) now REQUIRE `getMemberOperationModes` — a consumer-side implementation of either interface (test doubles included) no longer compiles without it. Migration: implement it by projecting your members' `Power`/`OperationMode` (or delegate to a real facade); consumers merely CALLING facades are unaffected.
- **BREAKING — every flat device zone node names its device type.** `ClassicDeviceZone` grows a REQUIRED `deviceType: 'ata' | 'atw' | 'erv'`, projected by the registry (which always knew it) so a flat picker filters its leaves without resolving the model behind each id. Same precedent as `hasAta`/`hasAtw` in 50.0.0: code CONSTRUCTING zone nodes must add the field — concretely, com.melcloud's `app.mts` chart-zones mapper (`getClassicDeviceZones`) builds `{ id, level, model: 'devices', name }` nodes by hand and must now carry `deviceType` through (the registry node it maps from already has it); readers are unaffected.

### Added

- **`getMemberOperationModes({ poweredOnly })` on the whole ATA group surface** — every facade answering `getGroup` answers it: the Classic zone facades project their ATA members' `Power`/`OperationMode` straight off the synced list data, the Home building facade projects its members through the operation-mode bijection, and both ATA device facades answer their own as a group of one. One answer shape — `ClassicOperationMode[]`, the ONE group vocabulary, Classic-numbered whichever API served the members — so the consumers' mixed-mode scene resolvers (com.melcloud's `getClassicAtaDetailedStates` mode read and `getHomeBuildingAtaModes`) collapse into one neutral call. A Home member whose mode the bijection cannot say (the facades pass unknown wire modes through unchecked) is DROPPED like a non-ATA member, never projected as a hole in the array; a Classic member's off-vocabulary wire NUMERIC passes through verbatim — the wire already speaks the vocabulary's own namespace. The required interface growth this entails is its own BREAKING entry above; `isHomeOperationMode` joins the `/enum-mappings` guards.
- **The published report contract** — the new `/report` subpath names the five cross-dialect chart reads as neutral target interfaces (`EnergyReportTarget`, `HourlyTemperaturesReportTarget`, `OperationModesReportTarget`, `SignalStrengthReportTarget`, `TemperaturesReportTarget`) plus the two honest compositions: `ReportSurface` (what every device-level target answers) and `FullReportSurface` (Classic devices and Home ATW). The Home ATA facade deliberately stays on `ReportSurface` — its wire has no hourly-temperatures and no operation-modes report, and absence stays absent instead of being emulated. Type-only by construction, so the subpath pulls nothing into a browser bundle; type-level pins hold every facade to the interfaces, the Home ATA absence included.
- **Contract kernels for the three shipped-but-unpinned cross-dialect contracts** — a contract without a kernel is not unified, and these three ran unpinned: `tests/contracts/ata-group.test.ts` (getGroup/updateGroupState/member modes across Classic zone, Classic ATA device, Home building and Home ATA device — one `ClassicGroupState` vocabulary, the null mixed/leave-unchanged sentinel, the emulated legs' no-op tolerance, the native zone wire's own null), `tests/contracts/protection-write.test.ts` (frost writes clamped identically on five implementations, overheat on its two Home targets) and `tests/contracts/ata-setpoint-clamp.test.ts` (both ATA dialects clamp a setpoint against the unit's advertised per-mode bounds, and both pass an out-of-vocabulary mode through unclamped). The kernel-duplicated dialect-local clauses in the unit suites are deleted — the kernels are the one home of cross-dialect clauses.

## [52.0.2] - 2026-08-27

### Fixed

- **The zone→device level fallback of the Classic protection and holiday reads is restored.** The wire's `FPDefined`/`HMDefined` are declarations, not guarantees — a level they promise can still refuse the read (observed again 2026-08-26: a shared building's zone-level `GetSettings` answers `401` while the session is valid, `ListDevices` succeeding the second before). The original 2024 design read the declared level and fell back to the other on ANY failure; the 2026-03 module-architecture refactor (#1415) silently gated that fallback on the flag being _unknown_, which disabled it everywhere the flag was known — buildings included — while the helper's comment kept claiming the old semantics. The flag now orders the two attempts and a failed first read tries the other level once, exactly the 2024 behavior inside the `Result` world; both contract kernels pin the clause so a future refactor cannot drop it unnoticed a second time.

## [52.0.1] - 2026-08-25

### Security

- **The OIDC token endpoint's failure text is now actually redacted.** 52.0.0 overclaimed this: it stated the value the token endpoint echoes was covered ("every one of those values is now redacted"), but the endpoint's non-2xx body is kept as raw TEXT and the string redaction only understood form-encoded strings — JSON text such as `{"error":"invalid_grant","refresh_token":"…"}` passed through verbatim into the thrown `HttpError`, which the host then logs ("Refresh token exchange failed:"). The shared redaction vocabulary now attempts a JSON parse on every string: on success the parsed value is redacted recursively and re-serialized, so a token-bearing field inside JSON text reads `******` in the error snapshot and the call loggers alike; any other string keeps the form-encoded/raw behavior.
- **The request URL's query string is redacted in the `HttpError` snapshot.** A token can ride inline in the URL (`?code=…`) rather than in the `params` record; the query portion now passes through the same form-encoded redaction as the bodies. Latent hardening — no SDK call site puts a credential there today.

## [52.0.0] - 2026-08-21

### Changed

- **BREAKING — a thrown `HttpError` no longer carries a typed, verbatim payload.** `HttpError` loses its `T` type parameter and `response.data` is now `unknown`, because a failed response body is a DIAGNOSTIC payload rather than a contract: upstreams echo the credential they just rejected (a Classic 500 returns `LoginData.ContextKey`, a 401 can mirror the bearer, the OIDC token endpoint names the refresh token in its error text), and every one of those values is now redacted. Migration: an `HttpError<Foo>` annotation becomes `HttpError`, and code reading `error.response.data` narrows it itself — nothing in this SDK ever did.

### Security

- **Credentials no longer travel inside a thrown `HttpError`.** The error carried a verbatim snapshot of the exchange that failed, and that object reaches every host logger — including the diagnostic reports users paste into issues, where a live bearer token was found on 2026-08-21. It leaked far more than that token: the Classic sign-in posts the account's **password and email in the request body**, the context key rides `X-MitsContextKey`, a session cookie comes back in the response headers, and the response BODY echoes secrets of its own. Every field naming a secret now reads `******` — request headers, body and query parameters, response headers and body alike — redacted in the constructor, so no call site can reintroduce the leak by forgetting to sanitize. What the retry policies read (`retry-after` and friends) passes through untouched. Verified by probe against `util.inspect`, `console.error`, `JSON.stringify(error)` and the `{ ...error }` spread.
- **The account's email address no longer appears in a routine sync log.** `OwnerEmail` — which the Classic list payload carries on every device of every successful poll — was outside the redaction vocabulary, so a 200 response wrote it to the host log. It is now blanked like every other credential, along with the OAuth vocabulary (`access_token`, `refresh_token`, `id_token`, `token`, `code`, `code_verifier`, `client_secret`).

### Fixed

- **A `404` on Home's `/context` is an account with no home, not a stale session.** The BFF answers `404` when the signed-in account has no MELCloud Home home — the token was accepted, since a rejected one answers `401` — but the SDK read the missing context as a failed session reuse and escalated to a full sign-in, which then failed, armed the 15-minute login backoff and reported an authentication loss, indefinitely. Such an account now settles: `isAuthenticated()` reads `true`, `fetch()` answers `[]` with an empty registry, and no sign-in is attempted. The situation is stated once per episode, not once per poll, and the expected `404` is no longer filed as an API failure — a `404` from any other endpoint is classified exactly as before. Polling continues, so a home created later is picked up on its own.

### Added

- **`HttpStatus.NotFound`** — the 404 the Home context branch now names.

### Adoption note

`isAuthenticated()` no longer implies an identity: for an account with no home it reads `true` while `user` and `context` stay `null`. Consumers deriving a display name or an email from `getUser()` after checking `isAuthenticated()` should handle the `null`; consumers that only ask "can this session serve requests" need no change.

## [51.0.1] - 2026-08-18

### Changed

- Post-wave cleanup sweep, no public-surface change. Internal factorings: the Classic energy report chart is built in one pass from the neutral extract (no intermediate re-shaping); the Home "today or one hour" chart window (day-on-five-minutes with a "now" cutoff vs hour-on-minutes) resolves in ONE shared helper for the signal and hourly-temperature reads; the ATW dual-zone write coupling drops guards its own construction already proves; the building member-unit fold rides the shared `toHomeProtectionUnits`; the recurring `await Promise.resolve(…)` rule-pair escape is one named `resolved` helper carrying the single documented disable. Docs: README examples fixed to the current constructor and typed device reads; doc categories align the neutral contract modules (`/atw-state`, `/error-log`) with the protection/holiday precedent. Tests: kernel-duplicated cases deleted (the contract kernels are the one home of cross-dialect clauses), registry/API mock scaffolding unified on shared fixtures.

## [51.0.0] - 2026-08-18

### Changed

- **BREAKING — a second ATW zone is a capability, not a type.** `ClassicDeviceAtwHasZone2Facade` (class and published interface) and the `hasClassicZone2` guard are gone: the one `ClassicDeviceAtwFacade` answers `zone2: ClassicZoneState | null` (`null` on a single-zone unit), matching the Home facade's `hasZone2`-keyed nullable reads — the shape both dialects share. The dual-zone write coupling and the dual-zone chart legends stay, keyed on the unit's own `HasZone2` (a physical property, bound at construction). The two legend orders — whose tank pair deliberately diverges between variants (inherited wire order) — are now codified and test-pinned instead of implicit. Migration: replace `hasClassicZone2(facade)` with `facade.zone2 !== null`, and any `ClassicDeviceAtwHasZone2Facade` annotation with `ClassicDeviceAtwFacade`.
- **BREAKING — the ATW state speaks one cross-dialect vocabulary.** The new `/atw-state` subpath publishes `AtwZoneState` and `AtwHotWaterState`: the zone/hot-water snapshots BOTH dialects answer through the same `zone1`/`zone2`/`hotWater` reads. The Home ATW facade gains those reads; the Classic shapes stay precise through extensions (`ClassicZoneState`/`ClassicHotWaterState` keep boolean flags, the eco flag and the reported tank maximum) while the neutral fields the Home wire cannot produce are nullable (`null` = this wire cannot say). One migration note inside the Classic shape: `ClassicZoneState.operationMode` now speaks the shared STRING vocabulary (`HomeAtwZoneMode` — the Classic member names, the Home wire-normalized values and the consumer capability ids are one vocabulary); the numeric wire form projects through the total bijection at the facade boundary. Wire types (`OperationModeZone1/2` fields, update payloads) are untouched.

### Added

- **`FlatZone`** — the cross-dialect picker-node union (`ClassicFlatZone | HomeFlatZone`), so a consumer's zone picker speaks one published type; the `model` tags discriminate and the option-value convention stays `<model>_<id>`, split at the first underscore.
- Contract kernel `tests/contracts/atw-state.test.ts` (shared snapshots + the per-dialect precision quarantines), and pins for both ATW legend orders.

## [50.0.0] - 2026-08-18

### Changed

- **BREAKING — the error log speaks one cross-dialect vocabulary.** The new `/error-log` subpath publishes `ErrorLogEntry` (`at`/`deviceId` on every dialect, `message` when the wire carries a text, `code`/`clearedAt` where it has them — Home), the Classic page wrapper `ErrorLogPage` (`entries` + the chained window bounds) and the pure window arithmetic `resolveErrorLogWindow(query, timeZone?)` — the exact tiling the Classic API applies, published so a consumer paging without a Classic session tiles identical windows instead of re-deriving them. Migration: Classic pages rename `errors` → `entries` and each entry's `date`/`error` → `at`/`message` (`ClassicErrorDetails` is gone; `ClassicErrorLogQuery` aliases the neutral query, while `ClassicErrorLog`/`ClassicErrorLogEntry` stay PRECISE — a Classic entry keeps `deviceId: number` and a required `message`, so no numeric sink or message read loosens); the Home facade `getErrorLog()` now answers neutral entries (`timestamp`/`errorCode`/`errorReason`/`clearedTimestamp` → `at`/`code`/`message`/`clearedAt`, the facade's own id as `deviceId`) — the raw wire entries stay on `HomeAPI.getErrorLog`, reachable at the root as `HomeErrorLogEntry`; the `/home` subpath's `ErrorLogEntry` alias now names the NEUTRAL shape its facades return, no longer the raw wire one.
- **BREAKING — Home protection and holiday reads are the same async methods Classic answers.** The Home device facades' sync getters `frostProtection`, `holidayMode` and the ATA-only `overheatProtection` are replaced by `getFrostProtection()`, `getHolidayMode()` and `getOverheatProtection()` returning `Promise<Result<… | null>>` — same names and shapes as the Classic facades, answered from the synced `/context` without a wire call. `getOverheatProtection` lives on the base: an ATW unit answers `null` like a never-configured ATA unit, so the last consumer type-guard dies; the new `supportsOverheat` getter says which targets can hold one.
- **BREAKING — `HomeBuildingAtaFacade` grew into `HomeBuildingFacade`.** The building facade now holds BOTH connection types (`devices` covers ATA and ATW; `HomeFacadeManager.getBuilding` resolves for any building with a registered device, ATW-only included) and carries the per-target settings surface: aggregated `getFrostProtection`/`getHolidayMode`/`getOverheatProtection` (per-field folds — `AggregatedProtectionState`/`AggregatedHolidayModeState`, `null` the mixed marker, published with their `aggregate*States` folds), batch `updateFrostProtection`/`updateHolidayMode`/`updateOverheatProtection`, and a fan-out `updatePower`. The ATA group contract (`getGroup`/`updateGroupState`) is unchanged and keeps covering the ATA members only.

### Added

- **Per-device Home protection writes**: `updateFrostProtection`, `updateHolidayMode` and `updateOverheatProtection` on every Home device facade (single-unit batches; the overheat write on an ATW unit resolves without a wire call, mirroring the batch semantics) — the Classic facades' write surface, now uniform across dialects.
- **`HomeBuildingZone.hasAta`/`hasAtw`** on the flattened zone list, so a consumer no longer positionally scans the flat list to learn a building's connection-type membership. The flags state the building's FULL membership even under a type-filtered `getZones` view — a batch write always touches every member, so a filtered view must not misreport the scope. Required fields on a published interface: code CONSTRUCTING zone nodes must add them (readers are unaffected).
- **`getTemperatureRange` takes either dialect's mode** on both ATA facades — the total `operationMode` bijection resolves a Classic numeric mode on the Home facade and a Home string on the Classic one.
- **`HomeAPIAdapter.notifySync`** — the sync hook `HomeAPI` always had, now visible through the adapter contract like on the Classic side. Note: a REQUIRED member on a published contract — hand-rolled adapter implementations (tests' mocks aside) must add it, which is part of why this release is a major.
- Contract kernel `tests/contracts/error-log.test.ts`; the protection and holiday-mode kernels now ask both dialects the SAME method.

## [49.2.0] - 2026-08-18

### Added

- **The `ClassicOperationModeZone` ↔ `HomeAtwZoneMode` bijection** (`atwZoneModeFromClassic` / `atwZoneModeToClassic` on the `/enum-mappings` subpath): the two vocabularies name the same five FTC control bases, and the mapping now exists in one place instead of waiting to be hand-rolled by a consumer — the prerequisite for a future shared ATW state.
- **New readable surface**: `inStandbyMode` on every Home device facade (the ATW getter, hoisted; ATA units report the same setting and gain the read), and `temperatureStep` on the Home ATW facade (the FTC's advertised `temperatureIncrement`, the ATW counterpart of the ATA derivation from `hasHalfDegreeIncrements`).
- **`HomeDeviceValues`** names the ATA-or-ATW update payload the device-update endpoint accepts, and **`HomeEnergyQuery`** names the per-type energy-telemetry query (`measure` required on ATW, absent on ATA) — both shapes are now pinned by type-level tests.
- **`ClassicDeviceErvFacade` is published** — the one device type whose facade had no published name. It is exactly `ClassicDeviceFacade<typeof ClassicDeviceType.Erv>` (the ERV ventilation-mode filtering refines behavior, not shape); `ClassicDeviceFacadeAny` now spells its ERV member through it.

### Changed

- **The Home device base now carries everything the types share.** `capabilities` (narrowed per type through `TData`), `power`, `inStandbyMode`, `getEnergy`, `getErrorLog`, the constructor and the `updateValues` pipeline (omit-undefined → `NoChangesError` → per-type setpoint clamp → push) moved from the ATA/ATW facades into `HomeBaseDeviceFacade`; the subclasses keep only their genuine divergences (setpoint vocabulary, report merging) behind the protected `clampValues` hook — declared OPTIONAL on the base (the optional-method mirror of the Classic `extractEnergyReport` null hook), so a type with no bounds to enforce declares nothing and no existing subclass of the published base breaks. Every member remains reachable on the facade classes with a compatible signature — the move is inheritance, not removal. One deliberate looseness to know about: a reference typed `HomeBaseDeviceFacade<HomeDeviceData>` (the "any home device" supertype) accepts the union shapes on `updateValues` and `getEnergy`; the concrete facade types keep the narrow per-type contracts, which the new type-level tests pin.
- **The two Classic energy extractors collapsed into one factory** (`makeEnergyExtract(buckets)`): the ATA and ATW hooks were the same function modulo their bucket tuple, and now say so.

## [49.1.0] - 2026-08-18

### Added

- **Contract kernels for the two remaining de-facto cross-dialect contracts** — signal strength and energy report. `getSignalStrength` answers the same chart shape in dBm on every dialect (Classic's hour-by-hour zone fan-out and Home's five-minute single fetch are mechanics, not contract), and `getEnergyReport` answers the same chart shape in kWh on every dialect and type that has an energy wire. The holiday-mode write asymmetry on a disabled window is now pinned too: neither dialect projects the ignored bounds (Classic clears them to null components, Home forwards them untouched), so a malformed leftover date can no longer fail a disable on either side.

### Fixed

- **Classic report reads no longer touch the wire for device types whose report does not exist.** `getInternalTemperatures` and `getHourlyTemperatures` on ATA and ERV devices used to make a real `Report/GetInternalTemperatures` call only to render zero series (the wire is ATW-only, as the interface docs always said); they now resolve an empty chart without any I/O, driven by the same per-type descriptor idiom as the energy extractor (`internalTemperaturesLegend`, empty = the report does not exist for this type). ERV `getEnergy` — typed `never` since the beginning — now throws `No energy report exists for this device type` before any I/O instead of firing a request whose answer nothing could consume.

### Changed

- **The Classic report surface no longer leaks `shouldUseExactRange`.** The device classes took a second boolean parameter the published interfaces never declared; the classes now match the interfaces (`getInternalTemperatures(query?)`, `getOperationModes(query?)`, `getTemperatures(query?)`), the internal exact-range choice being each method's own. The published interface parameters are now optional, matching the classes — a widening, so existing callers compile unchanged.

## [49.0.0] - 2026-08-18

### Fixed

- **Holiday-mode windows are no longer shifted by the caller's UTC offset** ([com.melcloud#1593](https://github.com/OlivierZal/com.melcloud/issues/1593)). Both MELCloud wires store holiday-mode datetimes as UTC wall clock, but the facades passed the caller's wall clock through verbatim in both directions — so every window landed late by the caller's offset on write (+1 h in BST, +2 h in CEST) and displayed early by the same amount on read. The Classic write, the Home batch write and both dialects' reads now project between the caller's clock and UTC at the facade boundary. A projection existed once (`7ba6364f`, 2023) and was lost in a 2024 refactor; the contract tests that pinned the buggy verbatim round-trip now pin the projection, across both DST offsets.

### Changed

- **BREAKING — the holiday-mode contract now names its timezone.** `HolidayModeUpdate` and `HolidayModeState` datetimes are wall clock in the API's configured `timezone` (`ClassicAPIConfig.timezone` / `HomeAPIConfig.timezone`), falling back to the host's zone when unset. Any consumer that compensated for the missing projection by passing pre-converted UTC must stop: pass local wall clock and let the facade project. Consumers that passed local wall clock all along (the intended reading) need no change and simply start getting correct behavior.
- New internal projection helpers `toUtcWallClock` / `toZonedWallClock` carry the boundary conversion: writes throw on malformed input before any I/O; reads pass unparseable values through verbatim, so a bad wire value cannot take a sync down. DST-gap wall clocks resolve per Temporal's `'compatible'` disambiguation.

## [48.2.0] - 2026-08-11

### Added

- **Every flat module the root barrel re-exports now has its own subpath** — `/enum-mappings`, `/holiday-mode`, `/temperature-range` and `/temporal` join `/constants` and `/protection`. The root barrel cannot load in a browser bundle (it reaches the HTTP stack, whose `node:` builtins esbuild cannot resolve), so anything published only through it — including the shared `rangeForHomeMode`/`rangeForClassicMode` setpoint resolvers — was unreachable from a webview however browser-safe the module itself was (measured: `temperature-range` bundles to ~2 kB once addressed directly, esbuild pruning the unreached neighbours). The criterion is recorded and held by a test: subpaths mirror the barrel's flat re-exports one-to-one, so a future module cannot silently miss its path. Strictly additive — nothing is removed and no existing import changes.
- **`./package.json` is exposed through the export map**, so tooling that reads package metadata resolves it instead of being blocked by the map.
- **The browser-reachable closure now holds the es2023 webview floor** under lint and a closure-recomputing test: the modules the subpaths open to phone webviews are guaranteed to stay loadable on the engines those webviews run.

### Fixed

- **`build` purges `dist` before emitting**, so a module deleted from `src` can no longer survive as a stale compiled file and ship in a locally packed tarball — CI's fresh checkout made that safety circumstantial, not guaranteed.

## [48.1.0] - 2026-08-10

### Added

- **`/protection` subpath export**, so a browser bundle can read the published protection bounds instead of copying them. `FROST_PROTECTION_RANGE`, `OVERHEAT_PROTECTION_RANGE` and `PROTECTION_GAP` were reachable only through the root barrel, which pulls in the HTTP stack: bundling a _value_ from it for the browser fails on `undici`'s `node:` builtins (measured: 118 resolution errors), so a consuming webview copied the numbers into its own source instead. `dist/protection.js` imports nothing, so the new path bundles to 78 bytes with the three values inlined and the clamping helpers tree-shaken away. Strictly additive: nothing is removed and no existing import changes.

## [48.0.0] - 2026-08-10

### Changed

- **Breaking:** `engines.node` raised to `>=22.20.0` (was `>=22.19.0`). The floor now states the measured device fleet rather than the requirement of a bundled dependency: every up-to-date Homey Pro runs Node 22.20 (Early 2019) or 22.23 (2023), measured on-device 2026-08, so 22.19 was a number nothing executed. `undici`'s own `>=22.19.0` stays satisfied — the floor remains the highest of the dependency floors and the fleet floor. Nothing changes at runtime (`engines` is advisory absent `engine-strict`), but the package no longer claims support for Node 22.0–22.19.x.

## [47.1.1] - 2026-08-10

### Fixed

- **`getTemperatureRange` is now declared on the `ClassicDeviceAtaFacade` interface**, not only on the class behind it. Since 46.0.0 the published facade names resolve to the interfaces the manager returns, so a method absent from the interface is invisible to consumers however faithfully the class implements it — the Home side declared it, the Classic side did not, and calling it through a Classic ATA facade failed to typecheck. The signature mirrors the class exactly; no runtime behaviour changes.

## [47.1.0] - 2026-08-10

### Added

- **Per-mode ATA setpoint bounds, resolved identically whichever API backs the device.** `getTemperatureRange(mode?)` on the ATA facades answers the interval a unit enforces for an operation mode, defaulting to the active one, and returns `null` for a mode outside the known vocabulary — an unrecognised wire value passes through unclamped rather than borrowing another mode's bounds. Both dialects advertise the same three intervals and differ only in field spelling, so each facade supplies its own bounds and a single shared table resolves them.
- `TemperatureRange` and `AtaTemperatureBounds` types, plus the `rangeForHomeMode` and `rangeForClassicMode` resolvers, exported from the root barrel for callers who hold bounds directly.

## [47.0.1] - 2026-08-10

### Fixed

- **The library parses again on Homey Pro (2016–2019) running older firmware.** Three regexes in the token-authentication flow and one in the HTTP client carried the `v` flag, which is an ES2024 addition: the pre-Node-20 engine on those firmwares rejects it at _parse_ time, so importing the library threw `SyntaxError: Invalid regular expression flags` and took the host app down at boot before any code ran. All shipped regexes now use `u`, which is equivalent for these patterns — none uses the set notation `v` exists for — and a lint rule holds the constraint.

## [47.0.0] - 2026-08-07

### Changed

- **Breaking:** the snake_case members of two published constants are now camelCase — `ClassicLabelType.day_of_week` → `dayOfWeek`, `ClassicLabelType.month_of_year` → `monthOfYear`, and `ClassicTemperature.cooling_min` → `coolingMin`. These names are the library's own, not the wire's: **every numeric value is unchanged**, so no request or response shape moves and only source references need updating.

## [46.0.1] - 2026-08-06

### Fixed

- **Credentials are persisted only once the server accepts them.** `authenticate()` used to write the attempted username/password to the settings store and wipe the persisted session before the sign-in round-trip, so a mistyped login overwrote the working stored pair and tore down a live session. A rejected or failed attempt now leaves both untouched (the login backoff still arms); on success the session is replaced wholesale — the `doAuthenticate` hooks wipe before storing, so nothing from a previous account survives, including a refresh token the token response happens to omit.

## [46.0.0] - 2026-08-06

### Changed

- **Breaking:** the published facade type names `ClassicBuildingFacade`, `ClassicDeviceAtaFacade`, `ClassicDeviceAtwFacade` and `ClassicDeviceAtwHasZone2Facade` now resolve to the interfaces the SDK actually returns (from `ClassicFacadeManager.get` and the `isClassic*Facade` guards), not the implementation classes — annotating a narrowed facade with a published name now typechecks. The classes are no longer published; facades are obtained through the manager.
- `toHomeEnergyOptions` sources take an optional `scale` (defaults to `1` for measures already in kWh).

### Removed

- **Breaking:** `NetworkError` — the `Result` `network` variant carries transport failures (#1677).
- **Breaking:** `ClassicDevice.isAta()`/`.isAtw()`/`.isErv()` — narrow with `isClassicDeviceOfType(device, type)` or query `registry.getDevicesByType(type)`; the predicates had no remaining callers.

### Added

- `/home` barrel: the missing `DeviceFacadeAny`, `isAtaFacade`/`isAtwFacade` guards, `FrostProtectionPostData`, `HolidayModePostData`, `OverheatProtectionPostData`, `ProtectionUnits`, `ReportAnnotation`, `ReportTrigger`, and the dialect-neutral `fetchDevices`/`syncDevices` decorators.
- `/classic` barrel: the missing `BaseListDevice`, `BuildingOwner`, `DevicePermissions` and `QuantizedCoordinates` types.
- Root barrel: `HttpStatus`, `HttpErrorRequestConfig` and `TransportConfig` — reachable from public members (`HttpError.config`, `BaseAPIConfig.transport`, `error.response.status` narrowing), so consumers can now name them.

### Fixed

- Log redaction now recurses into nested objects: a sensitive key one level down (`{ body: { password } }`) was logged verbatim, while the same payload nested in an array was redacted.
- The retry backoff detaches its abort listener once a wait completes: a long-lived `abortSignal` (the documented Homey shutdown-signal use) no longer accumulates one listener per retried request.

## [45.1.0] - 2026-07-29

### Fixed

- **The sign-in backoff now waits the lockout MELCloud announces, instead of a flat two hours.** `ClientLogin3` counts the remaining lockout down in `LoginMinutes` on every throttle rejection (`ErrorId 6`), and the schema parsed neither it nor `LoginStatus`. A user report showed a 60-minute lockout answered with a 120-minute pause — an extra hour of a heat pump nobody could control, asked for by nothing. The two-hour constant is now the cap and the fallback: an absent window (the Home 429 carries none) or an absurd one cannot shorten the pause below what a blind caller would have waited, and a non-positive `LoginMinutes` reads as "none announced" (the endpoint sends sentinels such as `-10033`).

### Added

- **`AuthenticationThrottledError.retryAfter`** — the window the server announced, as a `Temporal.Duration`, mirroring `RateLimitError.retryAfter` so a consumer can phrase "try again in N minutes" without parsing the message. `null` when the upstream announced none. The constructor's options bag stays optional, so existing `new AuthenticationThrottledError(message)` call sites are unaffected.
- `ClassicLoginData.LoginMinutes`, typed and validated alongside the fields the login flow already consumed.

## [45.0.2] - 2026-07-28

### Fixed

- `ensureAuthenticated()` no longer signs the user out while probing. It went straight to `resumeSession()`, which routes through `authenticate()` and wipes the persisted session _before_ re-logging in — so a session that was merely unexercised (a boot-time context fetch that lost the network reads unauthenticated while a valid refresh token sits in storage) was destroyed by the probe meant to restore it, and a failing re-login then left the account signed out. The probe is now a non-destructive registry sync, with `resumeSession()` kept as the fallback.
- Classic `isAvailable` no longer swallows `EntityNotFoundError`: the registry lookup moved outside the guard that tolerates an unparsable timestamp, so a pruned id propagates like it already did on the Home facade instead of reading as reachable. A consumer that syncs availability before touching device data was calling `setAvailable()` on a vanished device.

## [45.0.0] - 2026-07-28

### Changed

- **Breaking — one settings vocabulary:** `ProtectionUpdate`/`ProtectionState` (frost and overheat) and `HolidayModeState` join `HolidayModeUpdate` as the cross-dialect contracts. Classic maps its `FP*`/`HM*` wire fields (`*Defined: false` surfaces as `null`); the Home getters map their camelCase `/context` descriptors. `ClassicFrostProtectionQuery` is replaced by `ProtectionUpdate` (`isEnabled` now explicit).
- **Breaking — one mutation outcome:** every facade mutation resolves `Promise<void>` and throws typed errors. Classic converts its `Success`/`AttributeErrors` wire union through the new `UpdateRejectedError` (carrying `attributeErrors`), including the power endpoint's bare-boolean acknowledgment; the Home and device-level group writes drop their faked success envelopes; `updatePower` drops its unread boolean echo. Building group writes settle every member and bundle concurrent failures into an `AggregateError`.
- **Breaking — one registry vocabulary:** `HomeRegistry.getAll` → `getDevices`, `getByType` → `getDevicesByType` (with Classic's narrowing overloads), `getBuildingsByType(type)` → `getBuildings({ type? })` (optional type merges both connection types; name-sorted), `sync` → `syncDevices`.
- **Breaking — manager parity:** `HomeFacadeManager` gains `getBuildings({ type? })`, `getZones({ type? })` (the flattened picker list, `HomeFlatZone`) and `getById(id)`; `ClassicFacadeManager` gains `getById(kind, id)` and its constructor takes `(api)` only — `ClassicAPIAdapter` now declares the `registry` it always had.
- **Breaking — one wire-method vocabulary on Home:** `updateAtaValues`/`updateAtwValues` → `updateValues`, `getAtaEnergy`/`getAtwEnergy` → `getEnergy`, `getAtaErrorLog`/`getAtwErrorLog` → `getErrorLog`, `getAtaTemperatures`/`getAtwTemperatures` → `getTemperatures`; the registry model's connection type routes the wire path. Reads fold an unknown id into the new `not-found` `ApiRequestError` variant (a cold open may query before the first fetch); writes throw `EntityNotFoundError`. `getAtwInternalTemperatures` stays ATW-only.
- **Breaking — one heartbeat name:** Home `list()` → `fetch()` (same sync-the-registry contract as Classic); Classic's raw no-registry `list()` is now private, and its low-level `login()` is protected behind `authenticate()`.
- **Breaking — facade identity parity:** Home device facades expose a literal-typed `type`, the `HomeDeviceFacadeAny` union and `isHomeAtaFacade`/`isHomeAtwFacade` guards; Classic device facades gain the `power` and `rssi` getters; `Identifiable` is generic (`Identifiable<TId>`, default `number`) and the Home facades implement `Identifiable<string>`; `ClassicDevice` gains `isAta()`/`isAtw()`/`isErv()`.
- **Breaking:** Home device facades resolve their model by id through the registry on every access instead of pinning the wrapper captured at construction — a pinned wrapper froze its data once the registry was rebuilt (logout/login), leaving a healed unit unavailable until restart. Accessors throw `EntityNotFoundError` (widened to Home GUID ids); the new `exists` getter is the non-throwing probe.

### Added

- `BaseAPIAdapter` — the session/infrastructure surface both dialect adapters extend, declaring the members consumers already used (`logOut`, and Classic's whole session half); `BaseAPISettings` declares the shared persisted material including the previously undeclared `loginBackoffUntil`; `ensureAuthenticated()` runs a sync check plus one best-effort `resumeSession` probe.

## [44.1.0] - 2026-07-28

### Changed

- Home `isAvailable` now applies the same day-scale persistence as Classic: the unit reads unavailable only after 24 hours of continuous `isConnected: false` (`HomeDevice.disconnectedSince` tracks the streak, in-memory). The flag's negative side is unproven — its live-probed record is 12/12 `true` on healthy units — and the persistence window makes a Classic-`Offline`-style tight-threshold boolean harmless, since such a flag never stays `false` through a report cycle. The shared threshold is exported as `STALE_COMMUNICATION_HOURS`.

## [44.0.0] - 2026-07-28

### Changed

- **Breaking:** the Home facade getter `isConnected` (introduced in 43.3.0) is replaced by a cross-dialect availability contract: every device facade — Classic and Home — now exposes `isAvailable` (the `AvailabilityAware` interface), `true` while MELCloud can still deliver writes to the unit. Home derives it from the `/context` `isConnected` flag; Classic from `LastTimeStamp` staleness with a 24-hour threshold — the `Offline` flag flaps minute-to-minute on healthy units (live-probed 2026-07-28), and the timestamp is building-local wall clock (±14 h of worldwide skew), so only day-scale staleness is trustworthy. An unparsable or future-skewed timestamp reads available.

### Fixed

- **Breaking:** Home device facades now resolve their model by id through the registry on every access, mirroring the Classic facades, instead of pinning the wrapper captured at construction. A pinned wrapper froze its data forever once the registry was rebuilt (logout/login, transient prune) — a cached facade could then report a healed unit unavailable until app restart. Accessors throw `EntityNotFoundError` (whose `entityId`/`tableName` widen to accept Home GUID strings and `'Device'`) when the id is gone, and the new `exists` getter offers the same non-throwing staleness probe as Classic.

### Added

- Classic list device data now types `LastTimeStamp` (already on the wire), the signal behind Classic `isAvailable`.

## [43.3.0] - 2026-07-28

### Added

- `isConnected` getter on the Home device facades, exposing the `/context` connectivity flag.

## [43.2.0] - 2026-07-27

### Added

- Home overheat-protection write path (Home ATA only, mirroring frost protection): `HomeAPI.updateOverheatProtection` (`POST /monitor/protection/overheat`) and `HomeManager.updateOverheatProtection` (bulk by device ids, non-ATA ids filtered out, no-op without at least one ATA).
- Generic `clampProtection` with `OVERHEAT_PROTECTION_RANGE` (31–40 °C) alongside the frost range, sharing the 2 °C min–max gap; `clampFrostProtection` is now a wrapper. The module moved from `frost-protection.ts` to `protection.ts`.

## [43.1.0] - 2026-07-23

### Added

- `ClassicFacadeManager.getZones` / `ClassicRegistry.getZones` now stamp each flattened zone with its owning building's display name — the new `ClassicFlatZone` (`ClassicZone & { buildingName }`) return type — so a flat picker (e.g. a Flow autocomplete with no tree) can tell same-named zones on different buildings apart. `buildingName` equals the zone's own name for a building zone.

## [43.0.1] - 2026-07-23

### Fixed

- Home `/context` no longer drifts from the strict schema when a unit reports frost/overheat protection or holiday mode without the runtime `active` flag (observed on live guest ATW units). `active` is now optional on `HomeFrostProtection`, `HomeOverheatProtection`, and `HomeHolidayMode`; previously the strict parse failed on every sync and fell back to the salvage schema, dropping that unit's protection data and logging a `ZodError` each cycle.

## [43.0.0] - 2026-07-23

### Changed

- **Breaking:** unified the holiday-mode write contract across the Classic and Home APIs. `ClassicFacade.updateHolidayMode` and `HomeFacadeManager.updateHolidayMode` now both take the shared `HolidayModeUpdate` shape `{ isEnabled, startDate, endDate }` (ISO 8601 wall-clock), replacing the Classic-only `ClassicHolidayModeQuery` `{ from?, to? }` presence-encoding. `isEnabled` is now explicit rather than inferred from the presence of `to`; `startDate`/`endDate` are ignored when disabling. Callers pass the full window — the start is no longer defaulted to "now" (the Home API carries no timezone context to anchor such a default, and unifying the contract means one caller-supplied window drives both sides). `ClassicHolidayModeQuery` and its `/classic` alias `HolidayModeQuery` are removed; import `HolidayModeUpdate` from the package root.

## [42.6.0] - 2026-07-23

### Added

- MELCloud Home frost protection and holiday mode. `HomeFacadeManager.updateFrostProtection(deviceIds, { isEnabled, min, max })` and `updateHolidayMode(deviceIds, { isEnabled, startDate, endDate })` write a set of Home devices in one per-account batch (`POST /monitor/protection/frost` / `/monitor/holidaymode`, grouped by ATA/ATW), with the frost bounds clamped to 4–16 °C with a ≥2° gap — the same limits the Classic side enforces (the clamp is now a shared helper). Each Home device facade exposes the current `frostProtection` / `holidayMode` from `/context`, and `HomeHolidayMode` gained its real `{ enabled, startDate, endDate, active }` shape (it was previously a structural placeholder).

## [42.5.0] - 2026-07-20

### Added

- New `LifecycleEvents.onAuthenticationRestored` callback: fires when a sync cycle ends authenticated after an `onAuthenticationLost` episode — the user logged back in or a retry recovered the session. Fires once per loss episode, so the two events always alternate; hosts can surface a "signed in again" confirmation to mirror the loss notification.

## [42.4.0] - 2026-07-20

### Added

- Every log line is now prefixed with the emitting client's label (`[Classic]` / `[Home]`): the two clients emit identically-worded lifecycle logs ("Session resume failed", "Automatic sign-ins paused"), so a host running both could not tell which account a diagnostics report was about.
- `AuthenticationThrottledError` is re-exported from the package root (it was only reachable through the internal errors module), so consumers can `instanceof` the login throttle instead of matching the error name.

## [42.3.0] - 2026-07-20

### Fixed

- Home sign-in refusals now classify correctly: the OIDC helper raises real `HttpError`s on non-2xx PAR/token responses, so a MELCloud Home HTTP 429 arms the 2-hour login-throttle pause (it previously surfaced as a plain `Error` and kept hammering the throttled endpoint) and transport-level 401s normalize to `AuthenticationError`.
- `logOut()` now clears the cached Home `/context` payload, as the `context` getter always documented — a signed-out client no longer exposes the previous account's buildings and devices.
- `logOut()` wins over async work it overlapped: a background session resume or sync cycle that completes after a sign-out can no longer resurrect the session (re-persisted tokens, repopulated registry, re-armed timer). The stale completion is detected and its state discarded.
- Classic report queries accept Z- and offset-suffixed ISO timestamps (`new Date().toISOString()` output): instants are lowered to wall-clock in the display timezone, mirroring the Home facades, instead of throwing an uncaught `RangeError`.

### Changed

- The login-backoff deadline persists through the `@setting` accessor like every other persisted field (same key, data-compatible), dropping the hand-rolled get/set/unset plumbing.
- Internal dedup: the no-op-tolerant group-write block, the day-grid enumeration, the energy interval table and the day-in-milliseconds constant each live in one place now; redundant credential re-stores in both `doAuthenticate` hooks removed.

## [42.2.0] - 2026-07-19

### Added

- Optional `unset` on the `SettingManager` interface. When a host delegates it, the `@setting` decorator deletes a key outright the moment its accessor is cleared to `''` (credentials, tokens, context key, expiry), and the login-backoff key is deleted when the pause is lifted — so `logOut()` leaves no empty-string leftovers in the host's store. Purely additive: hosts that do not provide `unset` keep the previous behaviour (clearing writes `''`, which reads back as absent all the same).

## [42.1.0] - 2026-07-19

### Added

- Public `logOut()` on the API clients — the inverse of `authenticate()`. In one owned, tested place it clears the persisted session (tokens/context/expiry), the stored username/password and the automatic-login backoff, stops the auto-sync timer, and empties the device/building registry, so `isAuthenticated()` reads `false` and no stale devices linger — identically on Classic and Home. User-initiated, so it neither arms the login backoff nor emits `onAuthenticationLost`. Downstream hosts should call this instead of deleting the SDK's persisted setting keys directly (which drifted per API: Classic de-authed immediately on the live `contextKey` read, while Home kept an in-memory `#user` until a later request happened to 401).

## [42.0.6] - 2026-07-19

### Fixed

- The automatic login backoff now persists its deadline through the `SettingManager`: it lived in memory only, so every host restart re-attempted a rejected sign-in immediately — field diagnostics showed four rejected Cognito sign-ins within 70 seconds across app restarts, each freshly created instance re-attempting despite the announced 15-minute pause (MELCloud throttles logins aggressively, so the hammering keeps a lockout alive). An explicit `authenticate()` — the user re-submitting credentials — still bypasses the gate and clears the persisted deadline on success; a corrupt persisted value reads as "no pause".

## [42.0.5] - 2026-07-19

### Fixed

- Mode bands now chart only within the hourly grid (7 days): on the daily grid of wider windows every burst rounded up to a full-day rectangle and the stacked translucent rectangles read as one solid dark wall that matched no legend swatch (on-device 14-day symptom). The single-chunk band window also ends the on-device load lottery that had reached 21 days; wider temperature charts keep the fast Weekly sampling without annotations.

## [42.0.4] - 2026-07-19

### Fixed

- The Home ATW temperature chart stopped loading at 30 days and wider: each 7-day `Hourly` comfort-graph call costs ~9 seconds at the BFF regardless of concurrency (probed via `scripts/probe-report-load.ts`: wall 9.0-9.9 s for 3, 5 and 9 parallel chunks alike), so windows needing several batches outlive the widget's 10-second budget. Mode bands now chart up to 21 days (one batch); wider temperature windows fall back to the fast Weekly sampling with the annotations dropped — the Weekly wire truncates them anyway.
- Chunk batches widened from 6 to 16 parallel requests (the BFF absorbs at least 10 with no wall-clock penalty), keeping a 90-day operation-modes pie on a single ~10-second batch, and the pie now drops each chunk's minute-grained sample payload before merging (it only reads the annotations), sparing the host's constrained heap.

## [42.0.3] - 2026-07-19

### Fixed

- Home ATW mode bands and operation-mode durations vanished beyond the first ~week of windows wider than 7 days: the BFF truncates the labeled comfort-graph annotations at period `Weekly` (live-probed via `scripts/probe-weekly-annotations.ts`: a 21-day Weekly query carried spans through day 6 only — exactly the on-device symptom — while the same window in 7-day `Hourly` chunks covered it fully). The annotation consumers (temperature-chart bands, operation-modes pie) now chunk at 7 days so every request stays on the faithful `Hourly` period; chunk fan-outs run in batches of 6 requests (a year is 53 chunks) with a failed batch short-circuiting the rest.

## [42.0.2] - 2026-07-19

### Fixed

- Classic ATA multi-day energy reports crashed in 42.0.1 (`RangeError: Non-finite day`): the labels rebuilt as localized dates were handed back to the shared formatter still tagged `day_of_week`, which re-parsed `"18 juil."` as a day number. Rebuilt (and clock) labels now carry `LabelType.raw`, which the formatter passes through untouched — ATW multi-day reports never crashed because their wire labels are `raw` already.

## [42.0.1] - 2026-07-19

### Fixed

- Home report charts failed beyond ~7 days (the widget's "loading problem" on wide ranges): a single wide request either hit the 10-second client timeout (minute-grained payloads) or came back with silently summarized annotations — live-probed: a 90-day query reported _less_ hot-water time than its own 30-day subwindow. The facades now split report windows into chunks of at most 30 days, fetched in parallel with a window-fitted period (`Hourly` within seven days, `Weekly` beyond — `Daily` collapses the mode annotations), and merge the responses: samples concatenated per series, boundary-crossing mode spans deduplicated (the BFF returns them in both adjacent chunks), LOCF seeds from the oldest chunk. A 90-day operation-modes pie now resolves in a few seconds with faithful durations.
- The day-spanning charts (Wi-Fi signal and today's temperatures) keep a full-day axis again on both API sides: the Classic hour-by-hour merge pads the not-yet-elapsed hours with blank samples, and the Home day windows now span midnight to midnight with samples blanked past now — the axis reads 00:00-24:00 all day instead of shrinking to the current hour.
- Home 1-day energy reports bucket hourly again: the day-versus-hour threshold now tolerates the sub-second drift between the caller's `from` stamp and the facade's `to` stamp, which pushed an exact 1-day window just over the limit and collapsed it onto daily bars spanning 2 calendar days.
- Home multi-day energy reports up to a month now bucket per calendar day of the display timezone, aggregated client-side from hourly wire buckets: the wire's own day buckets are UTC days, which stretched a 2-day window over 3 calendar bars and smeared evening usage onto the next bar in UTC+ zones. Beyond a month the raw UTC day buckets remain (the shift is invisible at that zoom).
- Classic multi-day energy report labels rebuild as localized dates anchored on the window's `from` when the bucket count matches its calendar-day span — the wire's vendor-dependent day labels (0-based .NET weekdays for ATA, raw days of month for ATW) now read like the Home charts' date axes.

## [42.0.0] - 2026-07-18

### Changed

- **Breaking:** the Home device facade report methods are now chart-ready, harmonized on the Classic contracts. `getTemperatures` (ATA and ATW) and ATW `getInternalTemperatures` return `Result<ReportChartLineOptions>` instead of raw `HomeReportData[]`: irregular wire samples are resampled onto a regular grid (hourly up to seven days, daily beyond) with last-observation-carried-forward, seeded from the wire's `previousTriggers`, under Classic legend names (`room_temperature` → `RoomTemperature`, `outside_temperature` → `OutdoorTemperature`); the ATW temperature chart merges the comfort-graph and internal-temperatures reports (the Classic wire cannot) and carries the comfort-graph operation-mode spans as background `bands`. Raw access remains available on the `HomeAPI` client methods.

### Added

- Classic `getEnergyReport(query?)` on the ATA and ATW device facades: the `/EnergyCost/Report` bucket arrays (per-mode consumption for ATA; consumed and produced per category for ATW, `CoP` excluded as a non-kWh ratio) as `ReportChartLineOptions` in `kWh`, with the endpoint's .NET 0-based day-of-week labels remapped to the ISO 1-based convention of the shared formatter. ERV resolves an empty chart without a wire call.
- Home ATW `getOperationModes(query?)`: the comfort-graph operation-mode annotations aggregated into Classic-shaped pie data — same mode vocabulary (`HotWater`, `Heating`, `Cooling`, `FreezeStat`, `LegionellaPrevention`), values in fractional days over the window, unannotated time as `Stop`.
- Home ATW `getHourlyTemperatures(hour?)`: the merged temperature series over one hour of today on a minute grid, with mode bands — a superset of the Classic hourly chart, whose wire only carries the internal series.
- Home `getSignalStrength(hour?)` (both device types): RSSI telemetry resampled on a minute grid over one hour of today, unit `dBm`.
- Home `getEnergyReport(query?)`: daily energy chart in `kWh` — ATA scales its watt-hour cumulative measure and charts omitted idle days as `0`; ATW charts one consumed and one produced series.
- `locale` and `timezone` on `HomeAPIConfig`, mirroring the Classic configuration: the Home wire speaks UTC wall-clock (live-probed 2026-07-18), so the timezone only anchors chart windows and label rendering.
- `ReportChartLineOptions.bands` (additive): optional operation-mode background bands as inclusive index ranges on the label grid; absent on every Classic chart.
- Completed wire types (live-probed): `ClassicEnergyDataAta`/`ClassicEnergyDataAtw` now carry `Labels`/`LabelType` (and the six ATW bucket arrays); `HomeReportData` now carries `annotations`, `previousTriggers`, `from` and `to`.

### Other

- Claude automation workflows (mirrors [OlivierZal/com.melcloud#1409](https://github.com/OlivierZal/com.melcloud/pull/1409)): every newly opened issue is triaged automatically — existing labels applied, duplicates looked up, one diagnostic comment posted; collaborator issues that @-mention Claude keep their interactive `claude.yml` handling — and a red `CI`/`Zizmor` run on a dependabot branch triggers one auto-fix attempt that diagnoses from the failed logs, fixes on the branch, verifies the full suite, and pushes through the Claude GitHub App token so CI re-runs and the existing auto-merge completes. The `workflow_run` trigger is deliberate (dependabot-triggered runs get a read-only token and cannot reach `CLAUDE_CODE_OAUTH_TOKEN`; the dependabot actor gate doubles as the loop guard) and is ignored for `dangerous-triggers` in the zizmor config.

## [41.3.0] - 2026-07-18

### Added

- `shouldResumeSessionInBackground` config option: `create()` resolves immediately and the persisted-session restore (probe or full login — tens of seconds on slow networks) runs off the critical path, with the lifecycle contract unchanged (auto-sync arming, `onAuthenticationLost`, login backoff). Keeps host-app inits within tight budgets such as Homey's 30-second `ready` timeout.

## [41.2.3] - 2026-07-18

### Fixed

- Home OIDC refusals (a re-rendered Cognito login page, or a callback ending without an authorization code) threw plain `Error`s, so the login backoff never engaged and doomed sign-ins were retried on every sync. Both paths now throw `AuthenticationError` — engaging the backoff and the session-lost notification — and carry the actual reason: the Cognito error message when the page re-renders, the landing URL plus the OIDC `error`/`error_description` when the callback has no code.

## [41.2.2] - 2026-07-18

### Fixed

- The Classic error-log year-1 sentinel filter only recognized the wall-clock dialect: sentinels arriving as instants (`0001-01-01T00:00:00Z`, live payload) slipped through and surfaced as fake year-1 dates. Year extraction now parses both MELCloud date dialects; unparseable inputs still keep their entries (Luxon-mirroring semantics).

## [41.2.1] - 2026-07-17

### Fixed

- Classic `/EnergyCost/Report` ATW payloads carry `null` CoP entries for idle periods (live payload, 2026-07-17): the schema now accepts them, so ATW energy reports validate again instead of failing since the 41.2.0 hardening. Consumers already coerce `null` to 0.

## [41.2.0] - 2026-07-16

### Added

- `LifecycleEvents.onAuthenticationLost` — emitted once per authentication-loss episode when a sync cycle ends unauthenticated with recoverable persisted state; any authenticated cycle re-arms it.
- `AuthenticationThrottledError`: Classic `ClientLogin3` `ErrorId 6` and Home HTTP 429 now classify as MELCloud-side login throttling.

### Changed

- Login backoff: after a failed credential login, `resumeSession` stops re-attempting doomed logins (15 minutes after a failure, 2 hours when throttled); refresh-token exchanges are never gated.

## [41.1.0] - 2026-07-14

### Added

- **Home account/building ATA groups.** Every registered Home device now carries its source `/context` building (`HomeDevice.building`, a `HomeBuildingRef { id, name }`, restated on every sync like `isOwner`), `HomeRegistry.getBuildingsByType(type)` groups devices per building, and the new **`HomeBuildingAtaFacade`** (via `HomeFacadeManager.getBuilding(id)`, cached per id and dropped when the building empties) speaks the same group contract as the Classic facades: `getGroup()` aggregates its members' states per field — diverging fields fold to `null`, the wire's mixed marker — and `updateGroupState()` translates the Classic delta to the Home vocabulary once and fans it out to every member (members already matching, i.e. `NoChangesError`, don't fail the group write; an all-null delta resolves without a wire call).
- **`HomeDeviceAtaFacade` gains the same `getGroup()`/`updateGroupState()`** (a device is a group of one), so all four target kinds — Classic zone, Classic device, Home building, Home device — share one group contract in the Classic group-state dialect.
- The Home↔Classic ATA group translation is exported: `toClassicAtaGroupState`, `toHomeAtaValues`, `aggregateClassicAtaGroupStates`, `toGroupFanSpeed` and the `HomeAtaGroupSource` slice.

Note: `HomeDevice`'s constructor now takes the typed entry bag (`{ building, device, isOwner, type }`) and `sync()` a required `building` — internal registry plumbing, mirroring the earlier `isOwner` threading.

- **`ClassicDeviceFacade<Ata>` gains `getGroup()` and `updateGroupState()`**, exposed through the new `ClassicDeviceAtaFacade` interface that `isClassicAtaFacade` now narrows to (and which `ClassicDeviceFacadeAny` carries). MELCloud's native group endpoints only address zones (building/floor/area), so a lone ATA device emulates them as a group of one: `getGroup` projects the device's own synced state onto the group keys with no wire call — a silent or unset fan speed reads as `null`, since a group state cannot hold `silent` — and `updateGroupState` writes back through the native per-device `SetAta` path (`FanSpeed`→`SetFanSpeed`, the vane directions drop their `Direction` suffix, `null` fields are the group "leave unchanged" sentinel and are dropped). Consumers can now drive a single device through the same zone-group contract. Purely additive: the narrowed type is a superset of `ClassicDeviceFacade<Ata>`.

## [41.0.0] - 2026-07-13

### Breaking

- **`HomeDeviceAtwFacade.operationModeZone1`/`operationModeZone2` return the normalized `HomeAtwZoneMode` union** (`'room' | 'flow' | 'curve' | 'room_cool' | 'flow_cool'`) instead of raw FTC strings, and **`HomeAtwValues.operationModeZone1/2` accept that union** — the wire dialect (PascalCase reads, camelCase writes) is now fully encapsulated. The external `*Thermostat` variants and unknown firmware strings degrade to the room modes so new FTC vocabulary can never break a consumer's sync.
- **`updateValues`/`updatePower` on the Home facades (and `updateAtaValues`/`updateAtwValues` on `HomeAPI`) resolve `void` and propagate the typed transport errors** instead of swallowing every failure into `false`, aligning the Home dialect with Classic's exception contract.

- **`HomeAtwOperationMode`'s `'Legionella'` member is renamed `'LegionellaPrevention'`.** The wire value `Legionella` was a guess that never existed: a live-captured running cycle (2026-07-13) reports `OperationMode` as `LegionellaPrevention`, which the guessed member left unmapped — Homey read a cleared operational state and an idle tank mid-cycle. Both facade derivations (`operationalState`, `hotWaterOperationalState`) map the observed spelling — the guessed one is dropped everywhere, since neither wire can produce it (Classic reports the state as the number `6`; its `legionella` label is our naming choice, not a wire string). The label members follow the observed word across BOTH dialects — `ClassicOperationModeState.legionella` (the number `6`), `ClassicOperationModeStateHotWater.legionella` and `HomeAtwOperationalState.legionella` are renamed `legionellaPrevention`, their string/number VALUES unchanged (the `'legionella'` capability id ships to Homey as before). Consumers keyed on the old members rename them, like the `HeatCurve` rename below.
- **`HomeAtwOperationModeZone`'s `'Curve'` member is renamed `'HeatCurve'`.** The wire value `Curve` never existed: `/context` settings report the weather-compensation zone mode as `HeatCurve`, and the device-update endpoint rejects `curve`/`Curve` with a bare 400 (live-probed against `/monitor/atwunit`). Consumers keyed on the old member rename it; no runtime behavior existed to preserve.
- **Error constructors now take an `options` bag as the second parameter**, aligning every custom error with the native `Error(message, options)` shape (and with `eslint-plugin-unicorn` v70's stricter `custom-error-definition`):
  - `EntityNotFoundError`: `new EntityNotFoundError(tableName, entityId, options?)` → `new EntityNotFoundError(tableName, { entityId, cause? })`.
  - `HttpError`: `new HttpError(message, response, config?)` → `new HttpError(message, { response, config?, cause? })`.
  - `RateLimitError` and `ValidationError` keep their public signatures but now forward the whole options bag to `super()`, so `cause` still lands on the standard `Error` chain — no observable behavior change.
- **`HomeAPI`'s persisted `expiry` is now produced by `Temporal`** (`Temporal.Now.instant().add({ seconds }).toString()`) instead of `new Date(…).toISOString()`. The value remains an ISO 8601 UTC instant and is parsed by the same session-expiry reader; only the fractional-second rendering may differ (trailing zeros are trimmed). Stored sessions written by earlier versions parse unchanged.
- **`HomeDevice`'s constructor and `sync()` take a required `isOwner` parameter, and `TypedHomeDeviceData.isOwner` is required.** An untagged registry sync is a compile error rather than a guess: an optional flag needs a default, and any default either invents an ownership the sync never observed (a fresh device falling back to guest) or preserves a stale one (an existing device keeping its pre-unshare tag) — for a flag meant to gate write UI, both silently misreport devices. Every sync now restates the origin from the latest `/context`.
- **`HomeBaseDeviceFacade` declares a new abstract `updateValues` method** (it backs the base's new `updatePower`). The class is exported for typing and its constructor is protected — instances are normally obtained via `HomeFacadeManager` — but an external subclass is still possible and must now implement `updateValues(values: { power?: boolean | null }): Promise<boolean>` (both in-package subclasses already did).
- **`HomeErrorLogEntry` now mirrors the real wire shape**: `{ timestamp, errorCode, errorReason, clearedTimestamp }` with nullable reason/cleared fields, per a live capture of a non-empty `GET /monitor/ataunit/{id}/errorlog`. The previous `{ date, errorCode, errorMessage }` shape never matched a real payload — every non-empty error log failed validation, and empty logs parsed vacuously, which is how the drift stayed hidden.
- **`HomeReportData.reportPeriod` is now `number | string`.** `GET /report/v1/comfort-graph` returns a numeric `reportPeriod` (e.g. `0`) while `internaltemperatures`/`trendsummary` return a string; the string-only schema rejected every comfort-graph response, so `getAtwTemperatures` always failed validation.
- **`temporal-polyfill` upgraded to its first stable major, `^1.0.1`** (was `^0.3.2`). The `Temporal.*` types are part of this library's public API (`RateLimitError.retryAfter`, `RateLimitError.unblockAt`, …), so consumers that install their own copy of the polyfill must align it to `^1` — mixing 0.x and 1.x instances would break cross-version `instanceof` checks. None of the upstream 1.0 breaking changes affect this library (ISO calendars only, no `Temporal.TimeZone`/`Temporal.Calendar` usage, ESM-only already, Node ≥ 22.19). Since v1 the polyfill also delegates to the native `Temporal` when the runtime ships one — turning the exit strategy announced in 39.0.0 into actual behavior.
- **For `exactOptionalPropertyTypes` consumers only, the input-type widening (see Changed) is source-breaking in the contravariant and derived-type directions.** Consumers without the flag are unaffected in every direction.
  - Hand-spelled implementations and mocks of the widened function-typed members (`ClassicFacade.notifySync`/`getErrorLog`/`updateHolidayMode`/`updateFrostProtection`, `ClassicAPIAdapter.getErrorLog`, the facade-manager zone filters) stop compiling if they inlined the old narrow parameter shapes — and because these members are `readonly` function-typed _properties_, the method-bivariance exemption does not apply (arrow properties, method shorthand, and `class implements` all fail alike). Migration: spell the parameters with the exported named types (`ClassicErrorLogQuery`, `ClassicHolidayModeQuery`, …), which track the library.
  - Derived types weaken: under the flag, `-?` (hence `Required<T>`) removes optionality but keeps an explicit `| undefined`, so `Required<ReportQuery>` is now `{ from: string | undefined; to: string | undefined }` — it both breaks reads and silently accepts `{ from: undefined }` as a "resolved" query. Where a resolved-defaults witness is needed, use the newly exported `Resolved<T>` (which strips the explicit `| undefined` along with `?`; this library's internal `getDuration`/`getChartPieOptions` use it themselves). Likewise, `BaseAPIConfig` is no longer assignable to `Partial<LoginCredentials>` — by design: that assignment would let a present-`undefined` credential leak into a type whose `exactOptionalPropertyTypes` contract forbids it.
  - One semantic tripwire moved from compile time to runtime: `updateHolidayMode({ from, to: maybeUndefined })` now compiles, and an undefined `to` — exactly like an absent one — _disables_ holiday mode instead of scheduling it. This is the documented semantics (and what plain-JS callers always got), but eOPT callers previously had a compile error forcing the decision.

### Changed

- **Full `eslint.config.ts` strictness audit** — every section reviewed against the installed plugin sources (52 findings adversarially verified), yielding three kinds of change:
  - **Latent config bugs fixed.** All `perfectionist/sort-imports` side-effect groups and `tsconfig-path` groups were dead names that silently disabled the intended ordering (side-effect imports were not pinned first — now they are, via the bare `side-effect`/`side-effect-style` selectors); `sort-exports`' `value-export` swallowed `named-export`/`wildcard-export` (replaced with the four compound groups, which also order named-before-wildcard within each block); `sort-modules` listed impossible `export-default-enum`/`export-default-type` groups; `sort-object-types`/`sort-interfaces` listed the impossible `optional-index-signature`; `settings.perfectionist.locales` was the invalid BCP-47 tag `en_US` (would crash any locale-aware comparison) and the custom alphabet was generated with the host's default locale, making lint results machine-dependent — both now pinned to `en-US`. Dead entries removed (`typedef: 'off'`, `naming-convention: 'off'` in the config-file override, no-op `groups: ['unknown']` options, redundant `languageOptions`, unreachable JSON ignores).
  - **Type-aware and correctness strictness raised** (all verified against typescript-eslint 8.59.4 / eslint 10.4.0 schemas): `strict-boolean-expressions` at full strictness (`allowString`/`allowNumber`/`allowNullableObject: false` — 19 implicit coercions made explicit), `no-shadow` with `builtinGlobals`/`hoist: 'all'` (polyfill re-exports allow-listed), `only-throw-error` disallowing `any`/`unknown` (drove a real API improvement: `normalizeUnauthorized` now returns `AuthenticationError | null` instead of passing `unknown` through), `no-unused-vars` keeps its single sanctioned escape as four inline disables on the decorator `context` parameters (the protocol imposes them; `reportUnusedDisableDirectives: 'error'` self-cleans) — no blanket `^_` pattern, and `naming-convention` now requires the underscore on unused parameters and forbids it on used ones, `no-floating-promises` checking thenables, `no-base-to-string` checking `unknown`, `prefer-nullish-coalescing` inside conditionals, fully explicit `restrict-template-expressions`, `no-magic-numbers` + `enforceConst`, ten core-rule strict options (`array-callback-return` + `checkForEach`, `no-cond-assign` `'always'`, `use-isnan` + `enforceForIndexOf`, `valid-typeof` + `requireStringLiterals`, …), `require-unicode-regexp` requiring the ES2024 `v` flag (25 literals migrated; one character class needed its dash escaped), and `reportUnusedDisableDirectives`/`reportUnusedInlineConfigs` hoisted to `'error'` globally.
  - **Coverage widened at zero or near-zero cost**: the vitest block now lints all of `tests/**` (catching one untyped `vi.fn` in `helpers.ts`) with the `all` preset's 51 `warn` rules hoisted to `error`, `prefer-expect-assertions` scoped to loop/callback expects (7 tests annotated), `warn-todo`, and `checkImportFunctions`; six jsdoc hygiene rules plus four content-quality rules (18 name-echo tag descriptions rewritten, `@throws` documented on `parseOrThrow`); import-x hardened (`no-extraneous-dependencies` restricted to `tests/**` + config files, inline-type `no-duplicates`, `caseSensitiveStrict` resolution, `esmodule` dynamic-require checks, named default exports only, `no-namespace`); `no-bitwise` re-enabled globally with the two bitfield files scoped out; `prefer-await` enabled with four documented fire-and-forget escapes; `unicorn/no-this-outside-of-class` re-enabled outside `src/decorators/` (typed `this` is that category's architecture); `unicorn/try-complexity` returned to its strict default of 1 (three conditional spreads hoisted out of `try` blocks, one rejection-watch extracted); plus package-json `require-*` rules, `yml/key-name-casing`, the full GitHub Actions step-key order, `json/top-level-interop`, and four stricter markdown options.
- **Destructuring enforcement is now scoped to declarations, and `unicorn/no-unreadable-object-destructuring` is enabled.** `@typescript-eslint/prefer-destructuring` keeps the strict `array`/`object` stance for `const` declarations but no longer polices assignment expressions nor forces renamed-property destructuring — mainstream style guides don't (Airbnb explicitly sets `AssignmentExpression.object: false`), and that enforcement manufactured exactly the patterns the unicorn readability rule forbids: destructuring into `this.*` (`;({ ContextKey: this.contextKey } = loginData)`), array-inside-object patterns, and >2-level nesting. The 7 such sites were rewritten as direct reads/assignments, and 3 single-property renamed destructurings that the old enforcement had manufactured (`const { value: data } = result`, `const { 'set-cookie': setCookies } = headers`, `const { setTimeout: realSetTimeout } = globalThis`) were reverted to direct member access; multi-property, rest-pattern, `await`-sourced and `for…of`-header destructurings remain — those are idiomatic, not forced.
- **Chart labels are formatted from `Temporal.PlainDate` values directly**, through the polyfill's Temporal-aware `Intl.DateTimeFormat` export (now re-exported by the internal `temporal` module alongside `Temporal`). This retires the epoch-milliseconds bridge (`PlainDate` → `toZonedDateTime('UTC')` → `epochMilliseconds`) and the `timeZone: 'UTC'` formatter option — plain types format their own calendar fields, per the ECMA-402 Temporal integration. Output labels are unchanged.
- **`eslint-plugin-unicorn` 64 → 70** under the `all` preset — the plugin more than doubled (147 → 325 rules), so the whole delta was audited against the codebase (823 pre-existing violations across 29 rules):
  - 12 new rules stay disabled in `eslint.config.ts`, each with a one-line rationale: naming rules that duplicate or contradict the tuned `@typescript-eslint/naming-convention` (`name-replacements` — the renamed `prevent-abbreviations` — suggests `error_`-style trailing underscores it forbids), JSDoc/TSDoc-hostile comment rules (`no-asterisk-prefix-in-documentation-comments` alone flagged 505 standard doc lines), rules conflicting with `perfectionist/sort-classes` and `@typescript-eslint/prefer-destructuring`, rules whose autofix requires Node 24+ built-ins (`Error.isError()`, `Uint8Array#toBase64()`) while `engines.node` is ≥ 22.19, and project-level false positives (`Symbol.dispose` flagged as non-standard, typed `this` in decorators, zod call-nesting depth).
  - A second audit pass re-enabled 4 rules with tuned options instead of blanket disables: `no-computed-property-existence-check` (the four `key in obj` filter predicates became `Object.hasOwn()` — own-property semantics the surrounding code already assumed), `try-complexity` (re-enabled here, then tightened to its strict default of 1 in the config review below; the session-expiry parser moved its parse expression out of the `try` block, which now wraps a single call — the rule's very intent), `max-nested-calls` at its strict default of 3, with two scoped escapes — two inline disables in `src/validation/schemas.ts` (zod schemas mirror the nesting of the payloads they validate) and `max: 4` for tests (mock builders nest factories; the one depth-5 fixture literal was hoisted into an `emptyTilesResponse()` factory), and `no-non-function-verb-prefix` ignoring the domain nouns `setCookie(s)`/`setData`.
  - The boolean-prefix vocabulary of `@typescript-eslint/naming-convention` grew from `is/has/can/should` to the full modern set (`are/can/did/has/have/is/requires/should/was/were/will`) — a pure widening, and the one genuine smell unicorn's (still disabled) `consistent-boolean-name` had spotted was fixed (`isCallCount`, a number, renamed `callCount`).
  - The rest of the delta was adopted: conditional object spreads use the logical form (`…(cond && { key })`), `NaN`/`Infinity` globals replace `Number.NaN`/`Number.POSITIVE_INFINITY` (unicorn v70 reversed its own doctrine here), iterator helpers replace spread-into-array (`map.values().toArray()`, iterator `filter`/`flatMap` chains), and the remaining `Date` usages moved to `Temporal` (chart-label epochs via `Temporal.PlainDate`, test fixtures via `Temporal.Now`/`Temporal.Instant`) — the single justified exception is `Date.parse` for RFC 9110 `Retry-After` HTTP-dates, which `Temporal` cannot parse.
- **Undefined-tolerant input types now spell `prop?: T | undefined`**, so consumers compiling with `exactOptionalPropertyTypes` can pass a possibly-`undefined` value as a plain property instead of a conditional spread (`...(from !== undefined && { from })` becomes `{ from }`): `ClassicErrorLogQuery`, `ClassicHolidayModeQuery`, `ClassicFrostProtectionQuery.isEnabled`, `ReportQuery`, the `type` filter of `ClassicFacadeManager.getBuildings`/`getZones` and `ClassicFacade.notifySync`, and the entire configuration surface — every optional property of `BaseAPIConfig` (the credential pair, now derived as `UndefinedTolerant<LoginCredentials>` instead of `Partial<LoginCredentials>`, whose mapped `?` does not admit an explicit `undefined` under that flag, plus `abortSignal`/`events`/`logger`/`settingManager`/`syncIntervalMinutes`/`transport`), `LifecycleEvents`' callbacks, `TransportConfig.timeoutMs`, `ClassicAPIConfig` (`language`/`locale`/`shouldVerifySSL`/`timezone`), and `HomeAPIConfig.baseURL`. Each widening is backed by an undefined-tolerant runtime path — destructuring defaults, `!== undefined` guards, optional chaining, or the HTTP layer dropping the key (`encodeParams` filter, `JSON.stringify`). The `updateValues` payloads (`ClassicGroupState`, `HomeAtaValues`, `HomeAtwValues`, `Partial<ClassicUpdateDeviceData<T>>`) intentionally stay exact: a present-`undefined` key used to diverge from an absent one at runtime there — see the fix below. No observable change for consumers without `exactOptionalPropertyTypes`; with the flag, the contravariant/derived-type edges are source-breaking — see the dedicated Breaking entry.

### Added

- **`HomeDeviceAtwFacade.operationalStateZone1`/`operationalStateZone2`** — per-zone derived states on the `ClassicOperationModeStateZone` vocabulary: the top-level `OperationMode` projected onto the zones (`Heating`/`Cooling`/`Defrost` map through, everything else reads `idle`), matching what the MELCloud Home app displays. The Classic flag refinements (`Idle{Zone}`, `Prohibit*`) do not exist on the Home wire, so `prohibited` is never produced.
- **`HomeDeviceAtwFacade.operationalState`** — the FTC `OperationMode` normalized to the Classic state vocabulary (`HomeAtwOperationalState`: `dhw`/`heating`/`cooling`/`defrost`/`legionella`/`idle`; `Stop` reads `idle`, unknown firmware strings read `null`), the top-level sibling of `hotWaterOperationalState`.
- **`HomeDeviceAtwFacade.hotWaterOperationalState`** — derived hot-water operational state mirroring the Classic ATW facade's `hotWater.operationalState` (forced production → `dhw`, prohibit flag → `prohibited`, FTC operation mode → `dhw`/`legionella`, otherwise `idle`), typed on the shared `ClassicOperationModeStateHotWater` vocabulary. The per-zone equivalents are not portable: the Home wire carries none of the `Idle{Zone}`/`Prohibit*{Zone}`/`{Zone}In*Mode` inputs the Classic derivation reads.
- **`HomeAtwOperationMode`** — the top-level FTC operation-mode vocabulary reported by the `OperationMode` device setting (live-captured `Cooling`, `LegionellaPrevention` and `Stop`, plus the states the MELCloud Home app surfaces), for consumers deriving an operational state. The facade's `operationMode` getter keeps returning `string` because firmware revisions may expose further values.
- **Runtime validation of Classic `EnergyCost/Report` payloads.** `ClassicAPI.getEnergy` now validates the response against new Zod schemas (`ClassicEnergyDataAtaSchema`, `ClassicEnergyDataAtwSchema` and their union `ClassicEnergyDataSchema`). Every hourly bucket and total is checked to be a finite number, so a missing or non-numeric field surfaces as a `Result` failure with `kind: 'validation'` instead of propagating as a silent `NaN` through consumers' energy/power/COP arithmetic. This closes the gap on the trust boundary documented in [OlivierZal/com.melcloud#1359](https://github.com/OlivierZal/com.melcloud/pull/1359): the library is the layer responsible for validating MELCloud responses, and the Classic energy endpoint was the last consumed payload without runtime coverage.
- **Device ownership on MELCloud Home devices (`isOwner`).** MELCloud Home's only owner/guest signal is which array a building sits in (`context.buildings` = owned, `context.guestBuildings` = invited); `list()` used to flatten both and drop the distinction. It is now threaded through the registry and exposed as `HomeDevice.isOwner` and `HomeBaseDeviceFacade.isOwner`; a device id duplicated across both arrays stays owned (guest entries sync first, and the registry upsert is last-write-wins per id). The flag reports the structural origin only — live probing shows the BFF accepts guest writes on shared ATA units, so `false` must not be read as read-only.
- **`updatePower(isOn = true)` on the MELCloud Home facade base.** The unit-level master on/off (the app's system OFF/ON toggle — and, for ATW, the only observed way to power the pump off), defined once on `HomeBaseDeviceFacade` for ATA and ATW alike, mirroring where the Classic side defines it (`ClassicBaseFacade.updatePower`). A thin wrapper over the now-abstract `updateValues({ power })` both subclasses already implement.
- **Build-provenance attestations on every published release.** The publish workflow now signs a [SLSA build-provenance attestation](https://docs.github.com/en/actions/security-guides/using-artifact-attestations-to-establish-provenance-for-builds) (via `actions/attest-build-provenance`) that binds each published tarball to the exact workflow run and commit that produced it. Verify a downloaded package with `gh attestation verify <tarball> --repo OlivierZal/melcloud-api`. npm's own `--provenance` is specific to the public npm registry and cannot be used when publishing to GitHub Packages; GitHub Artifact Attestations are the registry-agnostic equivalent.
- **`UndefinedTolerant<T>` and `Resolved<T>` utility types**, the two `exactOptionalPropertyTypes` counterparts the standard library lacks: `UndefinedTolerant<T>` is `Partial<T>` whose properties also admit an explicit `undefined` (the input-side widening this release applies across the package — `BaseAPIConfig` derives its credential pair from `LoginCredentials` through it, keeping the exact type as the single source of truth), and `Resolved<T>` is `Required<T>` that also strips the explicit `| undefined` (the resolved-defaults witness that `Required` no longer provides over widened types — see Breaking).

### Fixed

- **ATW zone-mode writes are serialized to the camelCase wire form.** The BFF reads zone modes back in PascalCase but its PUT endpoint only accepts camelCase — `updateAtwValues({ operationModeZone1: 'HeatCurve' })` used to earn a bare 400 and surface as `false`. The API now lowers `operationModeZone1`/`operationModeZone2` on write (`HeatCurve` → `heatCurve`); the canonical PascalCase form stays the public type.
- **A present-but-`undefined` key in an `updateValues` payload now behaves exactly like an absent key.** Plain-JS consumers (and TypeScript consumers without `exactOptionalPropertyTypes`) can send one, and two update paths diverged on it:
  - Home ATA/ATW facades: `updateValues({ setTemperature: undefined })` defeated the `Object.keys(values).length === 0` emptiness guard, so an effectively-empty update was pushed to the BFF instead of throwing `NoChangesError`. Undefined-valued keys are now dropped (new `omitUndefined` util) before the guard, the clamping, and the forwarded payload.
  - Classic device facades: the change-detection filter counted an `undefined`-valued key as a change whenever the current value was defined, raising a phantom `EffectiveFlags` bit (e.g. `0x4` for an untouched `SetTemperature`) and bypassing `NoChangesError`. The filter now discards `undefined`-valued keys first; `null` keeps its sentinel meaning and still counts as a change.

### Other

- Adopt the stable TypeScript 7.0.2 native compiler (mirrors [OlivierZal/com.melcloud#1386](https://github.com/OlivierZal/com.melcloud/pull/1386)): drop the `@typescript/native-preview` nightlies and install stable `typescript@^7.0.2` under the upstream-recommended `@typescript/native` npm alias. `build` and `typecheck` now invoke `node ./node_modules/@typescript/native/bin/tsc` by explicit path, since two TypeScript packages both declare a `tsc` bin and the `node_modules/.bin/tsc` link is ambiguous. `typescript@~6.0.3` stays as the bare package name because `typescript-eslint` still requires the JS API with a peer range of `>=4.8.4 <6.1.0`; TS 7 is aliased alongside it until the stable programmatic API ships in TypeScript 7.1.
- Dependabot modernization (mirrors [OlivierZal/com.melcloud#1363](https://github.com/OlivierZal/com.melcloud/pull/1363)): auto-merge now squashes instead of creating merge commits (one commit per bump on `main`), all `github-actions` updates are grouped into a single weekly PR, and npm updates keep the 7-day cooldown as supply-chain protection (compromised releases are typically unpublished within days; security updates bypass the cooldown).
- Toolchain and CI hardening (practices already adopted in [OlivierZal/com.melcloud#1359](https://github.com/OlivierZal/com.melcloud/pull/1359)):
  - `tsconfig.json` now declares `"strict": true` explicitly — it is the TypeScript 6 default, but third-party tools that read the config shouldn't have to know that.
  - CI runs coverage and the Sonar upload only on the current-LTS matrix leg (`lts/*` — modern yet stable, and always blocking so the quality gate cannot be skipped silently), and the `latest` leg is `continue-on-error` so brand-new Node releases never block CI.
  - The audit workflow gained the `concurrency` block every other workflow already had.
  - Added `.nvmrc` (`22`) so `nvm use` / editor tooling picks the supported runtime, and `/.claude/` to `.prettierignore` to match.

## [39.0.0] - 2026-05-25

### Breaking

- **Replace Luxon with the Stage-4 Temporal proposal**, polyfilled via [`temporal-polyfill`](https://github.com/fullcalendar/temporal-polyfill) until Node 22 reaches EOL (April 2027). The polyfill defers to native `globalThis.Temporal` once it ships unflagged (V8 14 / Node 26+), so this change is also the on-ramp for shedding the dependency entirely later.
  - `RateLimitError.retryAfter` is now `Temporal.Duration | null` (was Luxon `Duration | null`). Read with `retryAfter.total({ unit: 'seconds' })` (or `'milliseconds'`).
  - `RateLimitError.unblockAt` is now `Temporal.Instant | null` (was Luxon `DateTime | null`). Read with `unblockAt.toString()` or convert with `unblockAt.toZonedDateTimeISO(zone)`.
  - `RateLimitGate` constructor now accepts a `RateLimitDurationLike` shape (`{ days?, hours?, minutes?, seconds? }`) instead of Luxon's `DurationLike`. Existing call sites — both internal — already pass `{ hours: N }` and are unaffected.
  - The Classic API no longer mutates `LuxonSettings.defaultZone`. The configured `timezone` is held on the instance and threaded through `isSessionExpired` and `getErrorLog` so multiple `ClassicAPI` instances with different zones now stay independent (silent fix for a latent global-state bug).
  - The locale used to format report chart labels was previously read from `LuxonSettings.defaultLocale` (a global Luxon could see). It is now an explicit per-instance `locale` field on `ClassicAPIConfig` (BCP-47 tag — independent of upstream `language`), defaulting to the runtime locale when unset.

  See [#1510](https://github.com/OlivierZal/melcloud-api/pull/1510) for the full migration write-up.

### Added

- **`Temporal` re-export from the package root** (the polyfill namespace, falling back to native when available) for consumers that want to format error fields themselves without adding a polyfill dependency of their own.

### Fixed

- **Auto-sync and retry-guard timers no longer keep the Node event loop alive.** A script that just did `await ClassicAPI.create({ username, password })` (or `HomeAPI.create(...)`) and nothing else would sit idle for ~5 minutes until the auto-sync timer fired, because the internal `setTimeout` ref'd the loop. Both internal timers now call `.unref()`, matching the convention used by `undici`, `pg`, `ioredis`, `mongodb` and other modern Node clients. The auto-sync still fires on schedule whenever the host application has another reason to stay alive (HTTP server, other timers, open streams). Apps that previously relied on the auto-sync timer as an implicit keep-alive should now provide an explicit one (e.g. a long-lived server, a user-land `setInterval`, or `process.stdin.resume()` for CLIs). ([#1511](https://github.com/OlivierZal/melcloud-api/issues/1511), [#1512](https://github.com/OlivierZal/melcloud-api/pull/1512))

### Other

- Dependency refresh: `eslint`, `typescript-eslint`, `vitest` (+ `@vitest/*`), `@types/node`, `@swc/core`, `undici`, `@typescript/native-preview`, `@eslint/markdown` to their latest minor/patch.
- **`engines.node` raised to `>=22.19.0`** to align with the floor declared by the bundled `undici@8.3.0` runtime dep (was `>=22`). Consumers on Node 22.0–22.18 should update to the latest 22.x LTS patch.

## [38.0.2] - 2026-05-09

### Fixed

- **`HomeDeviceCapabilitiesSchema` enforced ATA-only fields on every device**, so any account whose `/context` carried `airToWaterUnits` failed Zod validation. The error was swallowed inside `HomeAPI.list()`, leaving `#user` null and `isAuthenticated()` falsely reporting `false` after a successful sign-in — `tryReuseSession`/`resumeSession` flapped on every reboot. Schema now requires `capabilities` to be an object but does not validate its shape; only the ATA facade reads specific fields, and only for ATA devices. ([#1503](https://github.com/OlivierZal/melcloud-api/pull/1503))

## [38.0.1] - 2026-05-01

### Fixed

- **Root export of `Result`, `Failure`, `Success`, `ApiRequestError` types and `ok`, `err`, `mapResult` runtime helpers.** Documented in the README's _Error handling_ section but missing from `dist/index.d.ts` in `38.0.0`, so consumers couldn't type their own helpers around `Result<T>` (the discriminated narrowing on `result.ok` worked, but explicit `Result<T>` annotations did not).
- `.npmrc` is now committed (was `.gitignore`'d). The token reference (`${NODE_AUTH_TOKEN}`) is interpolated at runtime so no secret is exposed; the file just describes the registry binding — committing it removes the friction of recreating it on every fresh clone and aligns this repo with `com.melcloud`'s setup.
- `README.md`: harmonised the documented env var on `NODE_AUTH_TOKEN` (was `GITHUB_TOKEN`) to match the committed `.npmrc` and the publish workflow.

## [38.0.0] - 2026-04-30

### Breaking

- **Result-based error contract on every Classic + Home best-effort getter.** Both `ClassicAPI` (12 methods: `getEnergy`, `getErrorEntries`, `getErrorLog`, `getFrostProtection`, `getGroup`, `getHolidayMode`, `getHourlyTemperatures`, `getInternalTemperatures`, `getOperationModes`, `getSignal`, `getTemperatures`, `getTiles`, `getValues`) and `HomeAPI` (4 methods: `getEnergy`, `getErrorLog`, `getSignal`, `getTemperatures`) now return `Promise<Result<T>>` instead of throwing on transport errors. The `{ data }` envelope is dropped — `result.value` is the unwrapped payload. Migration:

  ```ts title="migrate"
  // before
  const { data } = await api.getEnergy({ postData })
  // after
  const result = await api.getEnergy({ postData })
  if (!result.ok) {
    // result.error.kind is one of:
    //   'network' | 'unauthorized' | 'rate-limited' | 'server' | 'validation'
    return
  }
  const data = result.value
  ```

- **Cascade through facades.** Facade getters (`getEnergy`, `getFrostProtection`, `getGroup`, `getHolidayMode`, `getHourlyTemperatures`, `getInternalTemperatures`, `getOperationModes`, `getSignal`, `getSignalStrength`, `getTemperatures`, `getTiles`, `getValues`, `getErrorLog`) propagate the `Result` to the consumer instead of unwrapping internally. com.melcloud and other downstream consumers must update every facade-getter call site to branch on `result.ok`. Mutations (`update*`, `updatePower`) keep their throw-on-failure contract — the failure shape is unchanged.
- **Renamed**: `HomeError` → `ApiRequestError`. The same five-variant discriminated union (`network` / `unauthorized` / `rate-limited` / `validation` / `server`) now serves both Home and Classic since Classic and Home share the same SDK transport / resilience pipeline. The `HomeError` export is gone; consumers should reference `ApiRequestError` directly.
- **Drop the `{ data }` envelope on Classic API mutations + `list` + `login`.** The seven Classic API methods that previously returned `Promise<{ data: T }>` (`updateFrostProtection`, `updateHolidayMode`, `updateGroupState`, `updatePower`, `updateValues`, `list`, `login`) now return `Promise<T>` directly. The throw-on-failure contract is unchanged. Migration:

  ```ts title="migrate"
  // before
  const { data } = await api.updatePower({ postData })
  // after
  const data = await api.updatePower({ postData })
  ```

  Aligns Classic with Home's existing envelope-free contract on mutations (`updateValues: Promise<boolean>`, `list: Promise<HomeBuilding[]>`). The previous wrapper carried only `{ data }` — no `status`, no `headers` — so it was envelope theater rather than a load-bearing transport metadata carrier (Octokit-style). Modern resource-focused SDK convention (Stripe, Linear) drops the wrapper.

- **`Result<T>` no longer takes a second `TError` generic.** Every `Result<X, ApiRequestError>` instance becomes `Result<X>`; the error type is now baked into the discriminated union. Migration is mechanical (`Result<X, ApiRequestError>` → `Result<X>`). Domain-specific SDKs lock the error type rather than carry a generic-degree-of-freedom that nothing exercises.
- **`ClassicErrorLogQuery` field types and naming.** `limit` and `offset` were typed `string` and silently parsed via `Number(...)` with a `1` / `0` fallback on `NaN`, swallowing typos. They are now typed `number`, with no parsing — invalid input is a TypeScript error at the call site. The `limit` field is also renamed to `period` since its semantic is "days per page" (the variable was already `period` internally), not "max results returned". Migration:

  ```ts title="migrate"
  // before
  await api.getErrorLog({ limit: '7', offset: '2' }, [1])
  // after
  await api.getErrorLog({ offset: 2, period: 7 }, [1])
  ```

  If your consumer was relying on the silent NaN fallback (e.g. `limit: form.value` straight from a string input), parse and validate at the boundary before passing the number — that responsibility belongs to the caller, not the SDK.

### Added

- `ApiRequestError` discriminated union — typed failure surface for both Classic and Home getters.
- `mapResult(result, fn)` helper — standard Result `map` operation. Lets facade getters transform the success branch and propagate the failure branch unchanged in one expression.
- `BaseAPI.requestData(method, url, options?)` and `BaseAPI.safeRequest(method, url, options?)` — protected sibling methods that strip the `HttpResponse` envelope: `requestData` throws on transport failure (used by mutations and required sync paths); `safeRequest` Result-wraps it (used by best-effort getters). Same shape, both accept an optional `options.schema` for Zod validation. Replaces the previous free-function `validateRequest` / `runRequest` helpers (which required `host: this` plumbing and a redundant context string).
- `classifyError(error)` exported from `src/api/base.ts` — pure function classifying any thrown value into the `ApiRequestError` union. Used internally by `safeRequest` and accessible for tests / power users.
- `convertToListDeviceData` exported from the decorators module — used by `BaseDeviceFacade.getValues` to apply the registry update inline on the success branch (replaces the now-removed `@classicUpdateDevice()` decorator on `getValues`).
- `tests/helpers.ts` exposes `okValue(result)` — test-only helper that unwraps a successful `Result` or throws with the failure summary, removing assertion boilerplate.

### Changed

- `BaseFacade<T>` (Classic-only) renamed to `ClassicBaseFacade<T>` for naming consistency with the project-wide `Classic*` / `Home*` convention.
- `clampToRange` moved from `src/facades/classic-base-device.ts` to `src/utils.ts` — it is domain-neutral and consumed by both Classic and Home device facades.
- `SESSION_REFRESH_AHEAD_MS` centralised in `src/time-units.ts` (was duplicated in `src/api/classic.ts` and `src/api/home.ts`).
- `HomeDeviceAtaFacade.#setting` overloads tightened: explicit overloads for every known setting + a `: unknown` catch-all so unknown names force the caller to type-narrow (PR review feedback).
- The private `#errorLog` helper in `ClassicAPI` was renamed `#getErrorLog` to align with the verb-prefixed convention used by the other private methods (`#fetch`, `#getLanguageCode`, `#clearPersistedSession`).

### Removed

- `HomeError` type alias — replaced by `ApiRequestError` (see above).
- `validateRequest` / `runRequest` free-function helpers and their `ValidateHost` / `RunRequestOptions` / `ValidateRequestOptions` interfaces from `src/validation/` — replaced by `BaseAPI.safeRequest`.
- `unwrapOrThrow` helper — no longer needed once Result is propagated through facades to the consumer.

### Other

- New `SECURITY.md`, `CONTRIBUTING.md`, `CHANGELOG.md`, GitHub issue templates, and `pull_request_template.md`.
- `README.md`: subpath list trimmed to the actually exported `./classic`, `./home`, and `./constants`. Quick-start examples now guard the destructured device against `undefined`. Installation section documents the `.npmrc` setup required to pull from GitHub Packages. New Error handling section documenting the canonical `if (!result.ok) { switch result.error.kind }` pattern for the Result-based getters.
- New composite GitHub Action `.github/actions/setup-node-and-install` centralises the `setup-node + npm ci --ignore-scripts` pattern reused across CI / docs / publish workflows.
- CI: `node-version` pinned to `lts/*` for the `audit` and `check` jobs (the `test` matrix still spans `22 / latest / lts/*`).
- `vitest.config.ts`: enable `clearMocks: true`; manual `vi.clearAllMocks()` calls removed from `beforeEach` blocks.
- Tests: `tests/fixtures.ts` renamed to `tests/classic-fixtures.ts` with all exports prefixed `classic*`. New `tests/home-fixtures.ts` consolidating the `HomeDevice` / `HomeDeviceData` factories duplicated across Home tests. Classic-only test helpers (`createMockClassicApi`, `populatedClassicRegistry`, `assertClassicDeviceType`) moved from `helpers.ts` to `classic-fixtures.ts` to keep `helpers.ts` scope-neutral.

## Earlier versions

For releases up to and including `37.2.1`, see the [GitHub releases page](https://github.com/OlivierZal/melcloud-api/releases) — entries were not tracked in this file before.

[Unreleased]: https://github.com/OlivierZal/melcloud-api/compare/v66.0.0...HEAD
[66.0.0]: https://github.com/OlivierZal/melcloud-api/compare/v65.1.0...v66.0.0
[65.1.0]: https://github.com/OlivierZal/melcloud-api/compare/v65.0.0...v65.1.0
[65.0.0]: https://github.com/OlivierZal/melcloud-api/compare/v64.0.0...v65.0.0
[64.0.0]: https://github.com/OlivierZal/melcloud-api/compare/v63.3.0...v64.0.0
[63.3.0]: https://github.com/OlivierZal/melcloud-api/compare/v63.2.0...v63.3.0
[63.2.0]: https://github.com/OlivierZal/melcloud-api/compare/v63.1.0...v63.2.0
[63.1.0]: https://github.com/OlivierZal/melcloud-api/compare/v63.0.0...v63.1.0
[63.0.0]: https://github.com/OlivierZal/melcloud-api/compare/v62.4.1...v63.0.0
[62.4.1]: https://github.com/OlivierZal/melcloud-api/compare/v62.4.0...v62.4.1
[62.4.0]: https://github.com/OlivierZal/melcloud-api/compare/v62.3.1...v62.4.0
[62.3.1]: https://github.com/OlivierZal/melcloud-api/compare/v62.3.0...v62.3.1
[62.3.0]: https://github.com/OlivierZal/melcloud-api/compare/v62.2.0...v62.3.0
[62.2.0]: https://github.com/OlivierZal/melcloud-api/compare/v62.1.1...v62.2.0
[62.1.1]: https://github.com/OlivierZal/melcloud-api/compare/v62.1.0...v62.1.1
[62.1.0]: https://github.com/OlivierZal/melcloud-api/compare/v62.0.3...v62.1.0
[62.0.3]: https://github.com/OlivierZal/melcloud-api/compare/v62.0.2...v62.0.3
[62.0.2]: https://github.com/OlivierZal/melcloud-api/compare/v62.0.1...v62.0.2
[62.0.1]: https://github.com/OlivierZal/melcloud-api/compare/v62.0.0...v62.0.1
[62.0.0]: https://github.com/OlivierZal/melcloud-api/compare/v61.0.0...v62.0.0
[61.0.0]: https://github.com/OlivierZal/melcloud-api/compare/v60.9.0...v61.0.0
[60.9.0]: https://github.com/OlivierZal/melcloud-api/compare/v60.8.0...v60.9.0
[60.8.0]: https://github.com/OlivierZal/melcloud-api/compare/v60.7.0...v60.8.0
[60.7.0]: https://github.com/OlivierZal/melcloud-api/compare/v60.6.0...v60.7.0
[60.6.0]: https://github.com/OlivierZal/melcloud-api/compare/v60.5.0...v60.6.0
[60.5.0]: https://github.com/OlivierZal/melcloud-api/compare/v60.4.0...v60.5.0
[60.4.0]: https://github.com/OlivierZal/melcloud-api/compare/v60.3.0...v60.4.0
[60.3.0]: https://github.com/OlivierZal/melcloud-api/compare/v60.2.0...v60.3.0
[60.2.0]: https://github.com/OlivierZal/melcloud-api/compare/v60.1.0...v60.2.0
[60.1.0]: https://github.com/OlivierZal/melcloud-api/compare/v60.0.0...v60.1.0
[60.0.0]: https://github.com/OlivierZal/melcloud-api/compare/v59.7.1...v60.0.0
[59.7.1]: https://github.com/OlivierZal/melcloud-api/compare/v59.7.0...v59.7.1
[59.7.0]: https://github.com/OlivierZal/melcloud-api/compare/v59.6.0...v59.7.0
[59.6.0]: https://github.com/OlivierZal/melcloud-api/compare/v59.5.0...v59.6.0
[59.5.0]: https://github.com/OlivierZal/melcloud-api/compare/v59.4.0...v59.5.0
[59.4.0]: https://github.com/OlivierZal/melcloud-api/compare/v59.3.1...v59.4.0
[59.3.1]: https://github.com/OlivierZal/melcloud-api/compare/v59.3.0...v59.3.1
[59.3.0]: https://github.com/OlivierZal/melcloud-api/compare/v59.2.1...v59.3.0
[59.2.1]: https://github.com/OlivierZal/melcloud-api/compare/v59.2.0...v59.2.1
[59.2.0]: https://github.com/OlivierZal/melcloud-api/compare/v59.1.0...v59.2.0
[59.1.0]: https://github.com/OlivierZal/melcloud-api/compare/v59.0.0...v59.1.0
[59.0.0]: https://github.com/OlivierZal/melcloud-api/compare/v58.0.0...v59.0.0
[58.0.0]: https://github.com/OlivierZal/melcloud-api/compare/v57.3.0...v58.0.0
[57.3.0]: https://github.com/OlivierZal/melcloud-api/compare/v57.2.1...v57.3.0
[57.2.1]: https://github.com/OlivierZal/melcloud-api/compare/v57.2.0...v57.2.1
[57.2.0]: https://github.com/OlivierZal/melcloud-api/compare/v57.1.0...v57.2.0
[57.1.0]: https://github.com/OlivierZal/melcloud-api/compare/v57.0.0...v57.1.0
[57.0.0]: https://github.com/OlivierZal/melcloud-api/compare/v56.0.0...v57.0.0
[56.0.0]: https://github.com/OlivierZal/melcloud-api/compare/v55.2.0...v56.0.0
[55.2.0]: https://github.com/OlivierZal/melcloud-api/compare/v55.1.0...v55.2.0
[55.1.0]: https://github.com/OlivierZal/melcloud-api/compare/v55.0.0...v55.1.0
[55.0.0]: https://github.com/OlivierZal/melcloud-api/compare/v54.1.0...v55.0.0
[54.1.0]: https://github.com/OlivierZal/melcloud-api/compare/v54.0.0...v54.1.0
[54.0.0]: https://github.com/OlivierZal/melcloud-api/compare/v53.1.1...v54.0.0
[53.1.1]: https://github.com/OlivierZal/melcloud-api/compare/v53.1.0...v53.1.1
[53.1.0]: https://github.com/OlivierZal/melcloud-api/compare/v53.0.0...v53.1.0
[53.0.0]: https://github.com/OlivierZal/melcloud-api/compare/v52.0.2...v53.0.0
[52.0.2]: https://github.com/OlivierZal/melcloud-api/compare/v52.0.1...v52.0.2
[52.0.1]: https://github.com/OlivierZal/melcloud-api/compare/v52.0.0...v52.0.1
[52.0.0]: https://github.com/OlivierZal/melcloud-api/compare/v51.0.1...v52.0.0
[51.0.1]: https://github.com/OlivierZal/melcloud-api/compare/v51.0.0...v51.0.1
[51.0.0]: https://github.com/OlivierZal/melcloud-api/compare/v50.0.0...v51.0.0
[50.0.0]: https://github.com/OlivierZal/melcloud-api/compare/v49.2.0...v50.0.0
[49.2.0]: https://github.com/OlivierZal/melcloud-api/compare/v49.1.0...v49.2.0
[49.1.0]: https://github.com/OlivierZal/melcloud-api/compare/v49.0.0...v49.1.0
[49.0.0]: https://github.com/OlivierZal/melcloud-api/compare/v48.2.0...v49.0.0
[48.2.0]: https://github.com/OlivierZal/melcloud-api/compare/v48.1.0...v48.2.0
[48.1.0]: https://github.com/OlivierZal/melcloud-api/compare/v48.0.0...v48.1.0
[48.0.0]: https://github.com/OlivierZal/melcloud-api/compare/v47.1.1...v48.0.0
[47.1.1]: https://github.com/OlivierZal/melcloud-api/compare/v47.1.0...v47.1.1
[47.1.0]: https://github.com/OlivierZal/melcloud-api/compare/v47.0.1...v47.1.0
[47.0.1]: https://github.com/OlivierZal/melcloud-api/compare/v47.0.0...v47.0.1
[47.0.0]: https://github.com/OlivierZal/melcloud-api/compare/v46.0.1...v47.0.0
[46.0.1]: https://github.com/OlivierZal/melcloud-api/compare/v46.0.0...v46.0.1
[46.0.0]: https://github.com/OlivierZal/melcloud-api/compare/v45.1.0...v46.0.0
[45.1.0]: https://github.com/OlivierZal/melcloud-api/compare/v45.0.2...v45.1.0
[45.0.2]: https://github.com/OlivierZal/melcloud-api/compare/v45.0.0...v45.0.2
[45.0.0]: https://github.com/OlivierZal/melcloud-api/compare/v44.1.0...v45.0.0
[44.1.0]: https://github.com/OlivierZal/melcloud-api/compare/v44.0.0...v44.1.0
[44.0.0]: https://github.com/OlivierZal/melcloud-api/compare/v43.3.0...v44.0.0
[43.3.0]: https://github.com/OlivierZal/melcloud-api/compare/v43.2.0...v43.3.0
[43.2.0]: https://github.com/OlivierZal/melcloud-api/compare/v43.1.0...v43.2.0
[43.1.0]: https://github.com/OlivierZal/melcloud-api/compare/v43.0.1...v43.1.0
[43.0.1]: https://github.com/OlivierZal/melcloud-api/compare/v43.0.0...v43.0.1
[43.0.0]: https://github.com/OlivierZal/melcloud-api/compare/v42.6.0...v43.0.0
[42.6.0]: https://github.com/OlivierZal/melcloud-api/compare/v42.5.0...v42.6.0
[42.5.0]: https://github.com/OlivierZal/melcloud-api/compare/v42.4.0...v42.5.0
[42.4.0]: https://github.com/OlivierZal/melcloud-api/compare/v42.3.0...v42.4.0
[42.3.0]: https://github.com/OlivierZal/melcloud-api/compare/v42.2.0...v42.3.0
[42.2.0]: https://github.com/OlivierZal/melcloud-api/compare/v42.1.0...v42.2.0
[42.1.0]: https://github.com/OlivierZal/melcloud-api/compare/v42.0.6...v42.1.0
[42.0.6]: https://github.com/OlivierZal/melcloud-api/compare/v42.0.5...v42.0.6
[42.0.5]: https://github.com/OlivierZal/melcloud-api/compare/v42.0.4...v42.0.5
[42.0.4]: https://github.com/OlivierZal/melcloud-api/compare/v42.0.3...v42.0.4
[42.0.3]: https://github.com/OlivierZal/melcloud-api/compare/v42.0.2...v42.0.3
[42.0.2]: https://github.com/OlivierZal/melcloud-api/compare/v42.0.1...v42.0.2
[42.0.1]: https://github.com/OlivierZal/melcloud-api/compare/v42.0.0...v42.0.1
[42.0.0]: https://github.com/OlivierZal/melcloud-api/compare/v41.3.0...v42.0.0
[41.3.0]: https://github.com/OlivierZal/melcloud-api/compare/v41.2.3...v41.3.0
[41.2.3]: https://github.com/OlivierZal/melcloud-api/compare/v41.2.2...v41.2.3
[41.2.2]: https://github.com/OlivierZal/melcloud-api/compare/v41.2.1...v41.2.2
[41.2.1]: https://github.com/OlivierZal/melcloud-api/compare/v41.2.0...v41.2.1
[41.2.0]: https://github.com/OlivierZal/melcloud-api/compare/v41.1.0...v41.2.0
[41.1.0]: https://github.com/OlivierZal/melcloud-api/compare/v41.0.0...v41.1.0
[41.0.0]: https://github.com/OlivierZal/melcloud-api/compare/v39.0.0...v41.0.0
[39.0.0]: https://github.com/OlivierZal/melcloud-api/compare/v38.0.2...v39.0.0
[38.0.2]: https://github.com/OlivierZal/melcloud-api/compare/v38.0.1...v38.0.2
[38.0.1]: https://github.com/OlivierZal/melcloud-api/compare/v38.0.0...v38.0.1
[38.0.0]: https://github.com/OlivierZal/melcloud-api/compare/v37.2.1...v38.0.0
