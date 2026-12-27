# The boundary with api-core: the record

The dated record behind `.claude/rules/core-boundary.md`. A rule says what holds
now; an entry here says what was measured, and what was refused, on its
day. When the two disagree, the rule is right and this file is history.

The API-client MECHANISMS live in `@olivierzal/api-core` (exact pin,
production dependency): the session lifecycle and the request pipeline
(`SessionAPI` — the session errors, `LoginCredentials` and the
`setting` decorator ride with it), the HTTP client and `HttpError`
(whole-snapshot redaction seated in the constructor), the redaction
engine, the observability shells and `LifecycleEmitter`, the resilience
primitives, `SyncManager`, the temporal entry point, the time units and
the `APIError` base — and, since 1.3.0, `ValidationError`, the
`syncDevices` decorator factory, the sign-in normalization
(`SessionAPI.toAuthFailure`) and the vitest-backed test helpers on the
core's `./testing` subpath. Those modules used to be heatzy-api's
byte-identical twins ("edit both or neither"); the 2026-08-21 leak —
the redaction fix took four days to cross to the twin — expired that
discipline, and the extraction replaced it. This repo keeps ONLY its
protocol layer: the sensitive-key VOCABULARY
(`src/observability/context.ts` builds the one bound `redaction`
engine; every seat — the `HttpClient` subclass, token-auth's direct
`HttpError`, and `BaseAPI`'s super() options, which carry it into the
core's own log lines and the `APICall*` shells the core constructs
itself — receives it), the wire types,
the schemas and the facades; the directory barrels (`errors/`,
`http/`, `resilience/`, `decorators/`, `types/`) forward the core's
names directly — the one-line re-export shims that once sat between
were folded in 57.2.1, and the three local `APIError` subclasses extend
the core's class through the package specifier, never through the
errors barrel (an eval-time cycle under `class extends`). A mechanism
change happens in api-core and arrives here as a release + exact-pin
bump PR; never re-implement one locally.
The moved mechanism test suites live in api-core too — this repo's
`observability.test.ts`/`http-client.test.ts`/`base-api.test.ts` are
thin vocabulary/wiring suites pinning what is OURS: the key set, the
fact that the one bound engine carries it into the core's call shells,
and the `BaseAPI` wiring listed below. Re-testing core behavior in them would let coverage be
satisfied by the wrong suite.

`src/api/base.ts` crossed that boundary in 55.1.0: `BaseAPI` is a thin
layer over the core's `SessionAPI`, keeping only this repo's verdicts —
the zod/Result boundary (`requestData`/`safeRequest`/`classifyError`;
zod is refused entry to the core), the
`ensureAuthenticated` and `isRateLimited` surfaces (kept off the shared
class by decision; `ensureAuthenticated` reads the core's
`protected isSessionServable()`, never a local mirror of the refusal
record — the record's writes stay the core's alone), the transport
RESOLUTION, and the `[Classic]`/`[Home]` labels (the core's `logLabel`
option). The witness of the move was
`tests/contracts/session-lifecycle.test.ts`, a clause table run against
BOTH real dialect legs (never a synthetic `BaseAPI` subclass: a suite
whose hooks are `vi.fn`s proves the template calls its own hooks, not
that ClassicAPI and HomeAPI still behave the same after the move). It
crossed 55.1.0 byte-identical — a clause reworded during the move
would have proved nothing — and heatzy-api mirrors the same table on
its own dialect.

Byte-identity was the move's proof, not a standing constraint: the
move is complete, and the kernel is edited whenever a clause changes —
55.2.0 flipped the SyncManager label clause with the api-core 1.2.0
adoption (below). `src/api/base.ts` and `src/api/types.ts` stay on
their own merit, not to keep the kernel's imports resolvable: `base.ts`
holds the verdicts listed above, and `types.ts` holds this SDK's own
adapter and configuration interfaces (`BaseAPIAdapter`,
`BaseAPIConfig`, `BaseAPISettings`, `TransportConfig`) plus the
`SyncParams` instantiation of the core's lifecycle generics, and
re-exports seven core types (`Logger`, `SettingManager`, the request
lifecycle context and its four events) under this SDK's names —
neither file is a shim. The kernel also holds the seams the extraction was most
likely to blunt, which remain live constraints. The transport-resolution gate
must keep binding THIS repo's `HttpClient`: bound to the core class
instead, a bare core client would newly be ADOPTED rather than
re-wrapped, shipping a transport with no MELCloud redaction
vocabulary. The same leak class exists one seam over, at the core's
own serialization of the dispatch/error log lines and the
transient-retry URL: `BaseAPI`'s super() options must keep passing the
bound `redaction` engine, pinned by `base-api.test.ts`'s wiring
clauses, which fail on a key the base vocabulary does not know. And
`SyncManager` is a labelled seat like every other since api-core
1.2.0 (adopted with 55.2.0): the extraction crossed it on the RAW
host logger — a latent bug pinned AS IT WAS, its fix deferred "after
both adoptions land" — and once both adoptions landed (2026-09-04)
the deferral expired and the fix arrived exactly as prescribed, an
api-core release plus this repo's pin bump, never a local
re-implementation. A rejected auto-sync tick now names its dialect
(`[Classic]`/`[Home]` on `Auto-sync failed:`), and the kernel clause
that pinned the asymmetry flipped with the adoption and pins the
labelled line.

api-core 1.5.0 (adopted with 57.2.0) crosses no new twin — it is three
session-lifecycle fixes in the mechanism, behaviour only, so this repo's
adoption is the pin and nothing else. Two of them change what a Classic
consumer can observe and are worth knowing here. The login-backoff gate
now schedules ONE retry at the deadline it refuses on, because the gate
returned without a wire call and `planNext()` — the only arm of the
auto-sync timer — lives in the cycle epilogue: a boot inside the window
armed no heartbeat at all and stayed dormant for the life of the
process, over a throttle (`ErrorId` 6) that says nothing about the
credential pair. And `ensureSession`'s single flight now excludes the
refresh's OWN traffic: the enforced post-auth sync the refresh triggers
re-entered the gate and joined the promise waiting on it, which hung
every request on the client — reachable here because
`ClassicLoginDataSchema` types `Expiry` as `z.string()`, so the ASP.NET
`0001-01-01` sentinel passes validation and leaves the expiry predicate
reading `true` forever. The third, the sign-in epilogue gated on the
most recent sign-in rather than on the sign-out alone, is invisible to
this SDK's own code and matters to the apps: an account switch no
longer reverts, and a raced sign-out no longer deletes a newer
session's material.

api-core 1.6.0 (adopted with 57.2.1) closes two gaps an independent
re-verification found in that epilogue, again behaviour only: a pair
the server has definitively refused is PARKED until the next accepted
sign-in — 1.5.0 recorded the refusal and still deferred a retry, so a
dead stored pair was replayed every 15-minute window for the life of
the process — while a throttle (`ErrorId` 6, which says nothing about
the pair) keeps its retry; and only a sign-in that BEGAN after the
last sign-out claims the session, so a losing flight answered after a
sign-out clears its own material instead of leaving a session standing
behind it.

api-core 1.7.1 (adopted with 57.3.0) parks the auto-sync tick around
every non-GET request and for a 3-second settle window after it —
heatzy-api's return to a 5-second cadence made a refresh overlapping a
write the common case, and the fix is the core's because both SDKs
share the seat. Here the tick is only ever DELAYED, never advanced: a
Classic write still costs no extra `ListDevices`, the 5-minute cadence
stays, and the ATW/ATA writes that `@fetchDevices({ when: 'after' })`
already follow with a refresh are unchanged. 1.7.0's
`HttpClientConfig.describeFailure` is NOT seated here: MELCloud's
refusals (`ErrorId`, `LoginData: null`) are read at their own
boundaries into `AuthenticationError`/`AuthenticationThrottledError`,
and a non-2xx body says nothing the status line does not.

api-core 2.3.0 (adopted with 60.3.0) crosses one small twin:
`logFailure(logger, label, error)`, with `isKnownFailure` and
`failureCauseChain` beside it. The core's two lines (`Failed to fetch
devices:`, `Session resume failed:`) ride it with the pin; this repo's
three seats call it directly — `safeRequest` (`src/api/base.ts`, whose
60.2.0 `describeCauses` copy went with it), `refreshAccessToken`
(`src/api/token-auth.ts`, whose `logger` is the core's `Logger`,
required: its one caller always hands it) and the after-write refresh
of `fetchDevices`. A known failure is one line, label then chain, with
no error object; anything else is `(label, error)`, so a bug keeps its
stack; a `RegistrySyncError` is judged by what it wraps. The kernel pins
the one-line form per leg through the driver's `refusedSignInChain` —
Classic's refusal rides the body (`LoginData: null`) and is one link,
Home's is a narrowed 401 and names its `HttpError` cause — and the
object form stays pinned where a plain `Error` is staged (home-api's
redirect-limit, missing-form, PAR and token-exchange clauses, under the
transient label since 2.4.0). Both
shapes are pinned at each of the three seats. Since 60.4.0 the errors
barrel forwards the three helpers to the apps under the core's names,
the way it forwards `AuthenticationError` and `RegistrySyncError`, so a
host's own failure line takes the same form through this SDK's pin
(`errors.test.ts` pins each as the core's own binding, read from the
package root); the rest of 2.3.0's surface — `failureReason`, the streak
class, the reminder interval — stays the core's and this SDK's. 60.4.0
pins 2.3.1, whose only change is the three helpers' JSDoc (`@category
Errors`, and `failureCauseChain` names `failureReason` in code font, no
longer as a `{@link}` this package cannot resolve — the docs gotcha
under `npm run docs`).

api-core 2.4.0 (adopted with 60.6.0) is behaviour only. A failed
AUTOMATIC resume that is not an `AuthenticationError` — a transport
blip, a 5xx, and on Home every OIDC flow fault that is not a refusal (a
redirect loop, a missing login form, a PAR or token-exchange failure) —
is retried a minute later (`loginBackoffUntil` armed for 60 s,
automatic sign-ins waiting for that retry, one `Session resume failed,
retried every minute:` line per streak) instead of arming nothing and
letting the next cycle announce a loss and disarm for good; an explicit
`authenticate()` failing at transport still arms nothing.
`onAuthenticationLost` fires only for a DEFINITIVE loss — the stored
credential refused, announced the moment the refusal is recorded (still
once per episode), or a persisted session dead with no credential
behind it. A cycle that ends unauthenticated over credentials nobody
refused announces nothing and stays armed: the scheduled retry owns the
recovery, or the heartbeat does when nothing was attempted — reachable
on Home only, whose refresh predicate lets a cycle with no recorded
expiry out without a sign-in, while every unauthenticated Classic cycle
signs in first. Cognito's own refusals stay definitive because
token-auth throws `AuthenticationError` for them (a re-rendered login
page, a chain that lands without a code). The kernel pins the three
branches; the additive surface (`isAuthFailure`,
`dispatch(…, { authenticated: false })`) is not seated here.

api-core 2.5.0 (adopted with 62.3.0) adds one option to the redaction
engine and changes nothing for an SDK that does not pass it:
`notPersonalUnder`, the enclosing keys under which a personal-data key
names something else and keeps its value. This repo passes
`{ settings: ['name'] }` (the personal-data entry under Domain gotchas
has the measure and the reasons). The mechanism stays the core's: the
walk carries the nearest enclosing key, the flat seats (headers, query
pairs, form-encoded pairs) know none and keep the personal reading, and
an exemption that names a credential or an undeclared key throws when
the engine is built — at this module's load, so in every suite.

`classifyError` keeps the thrown error on EVERY failure it describes
(`cause`), the `rate-limited` one included since 62.2.0. The descriptor
is for a caller that reads a `Result`; a caller that must throw again
needs the error itself. One does: below a building, a first Classic
frost-protection or holiday-mode write reads where the settings live
(`#getFrostProtectionLocation`, `#getHolidayModeLocation`; a building
knows from the listing's `FPDefined`/`HMDefined`), and
`throwLocationError` rethrows the failed read's `cause`. The gate's
refusal carried none, so that write threw `Error('Could not resolve
location: rate-limited')` where every other write throws
`RateLimitError` (reproduced on an area in
`tests/integration/api-lifecycle.test.ts`). `not-found` stays the one
kind with no `cause`: nothing was thrown.

api-core 2.4.3 (adopted with 62.2.0) is behaviour only, and Home's
alone. `HomeAPI.reauthenticate` clears the session the server refused
before it tries to sign back in; with no credentials stored that
session is gone for good, and the clearing left the cycle's epilogue
reading a client that had never signed in, so `onAuthenticationLost`
never fired and the refresh stopped in silence. The core now announces
it from the reactive recovery itself: the kernel's "Home-only: a
refused session with no credentials behind it" clause, red against
2.4.2. `ClassicAPI` is untouched, by its own design: it does not clear
on a `401` (one can name an endpoint rather than the session), so with
no credentials it stays signed in over a context key the listing
refuses, and the cycle that ends there announces nothing (measured on
the Classic leg, 2026-11-23). Announcing there needs a verdict on which
`401` means a dead session, a rule the wire has not been measured for.

api-core 1.3.0 (adopted with 56.0.0) crossed three more twins and one
test seat, every one additive on the core's side:

- `ValidationError` is the core's, forwarded like `RegistrySyncError`
  (by `src/errors/index.ts`, since 57.2.1 without a per-file shim). The
  class imports nothing from zod, so
  the zod coupling that keeps `parseOrThrow` here — the constructor of
  every `ValidationError` this SDK throws — never applied to it. Local
  class-level clauses moved out with it; the core pins them.
- `syncDevices` is the core's decorator factory, forwarded by
  `src/decorators/index.ts`, generic over this SDK's
  `SyncParams`; the four call sites (`@syncDevices()`,
  `@syncDevices({ type })`) are unchanged. One delta inside the SDK: a
  bare `@syncDevices()` forwards `undefined` where the local copy
  forwarded `{ type: undefined }` — a clause asserting the latter is
  the adoption's to reword, never a reason to wrap the core's.
- The sign-in normalization is the core's protected
  `toAuthFailure(error, message)`, which narrows an `HttpError` whose
  status is in the `authFailureStatuses` vocabulary this instance was
  built with (the default `[401]`; the auth-retry rung already owned
  it) into `AuthenticationError` with the original as `cause`, `null`
  otherwise. `normalizeUnauthorized` is gone; Home's `doAuthenticate`
  binds in TWO statements — `const authError = this.toAuthFailure(…)`,
  then `if (authError !== null) throw authError`, then a bare
  `throw error` — never `throw this.toAuthFailure(…) ?? error`: the
  family's `only-throw-error` admits a catch variable rethrown bare
  and refuses the `??` expression (typed `unknown`), and no disable is
  added for it (probed under this repo's own overlay, 2026-09-07: one
  error on the one-liner, clean on the two-statement form).
  `base-api.test.ts` lost its table (the core pins the helper;
  `home-api.test.ts` pins the binding).
- `tests/helpers.ts` keeps only what is OURS — `okValue`,
  `matchObject` (the `Result` type and the vitest matcher shape this
  suite asserts on). Everything the three SDK suites carried as a
  hand-maintained twin comes from `@olivierzal/api-core/testing`:
  `cast`, `defined`, `mock`, `mockHttpResponse` (the `HttpResponse`
  envelope the transport spy answers with — 1.13.0; the local
  `mockResponse` twin and `classic-api.test.ts`'s `wrap` third copy
  went with 59.7.0),
  `createLogger`, `createSettingStore`,
  `createMockHttpClient(HttpClient, baseURL)` — THIS repo's transport
  class first, so the spy-wrapped client is the redaction-seating one
  the resolver accepts —, `mockFetchResponse` (nulls the body on 204,
  205 and 304), the `HttpError` factories and the `Temporal` clock
  spies (`mockTemporalNowInstant`/`mockTemporalNowZoned`, the Node 26
  native-Temporal fake-timer trap — exactly the fix that had to reach
  every copy). The subpath imports `vitest` from this repo's
  devDependencies and declares none: keep `vitest` a devDependency
  here (a missing one fails loudly at the import, in a dev context,
  never on the device), and never re-export the subpath. The suite
  blocks that re-ran the core's own clauses against re-exported
  symbols went with the helpers: `errors.test.ts` and
  `type-helpers.test.ts` keep only clauses naming SDK classes or
  pinning the wiring (an SDK error extends the core's base and passes
  the family guard; a re-exported class IS the core's — a local twin
  would break `instanceof` across the seam), `decorators.test.ts`
  keeps the stacking order and the `{ type }` vocabulary riding
  through `syncDevices`, not the decorator's own clauses.
