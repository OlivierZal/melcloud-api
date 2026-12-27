# Sign-in and session: the record

The dated record behind `.claude/rules/session.md`. A rule says what holds
now; an entry here says what was measured, and what was refused, on its
day. When the two disagree, the rule is right and this file is history.

## Refused sign-ins

- A refused Classic sign-in is a SHAPE, not a status:
  `/Login/ClientLogin3` reports rejected credentials in its BODY, as
  `{ LoginData: null }`, and `doAuthenticate` (`src/api/classic.ts`)
  branches on `loginData === null` — it never reads the status. The
  SDK is status-agnostic there, and that is the load-bearing fact: the
  only status property the code depends on is that the refusal arrives
  as a SUCCESS status at all, since `HttpClient` throws `HttpError` on
  any non-2xx before the shape is ever inspected. The EXACT code is
  UNVERIFIED. `CLAUDE.md` asserted `201` until 2026-08-30 and the test
  fixtures stage `200`; neither is evidence of the wire — the fixtures
  are our own staging, and no live probe of a refused sign-in is on
  record. Do not restate a number here without one; if a probe is ever
  run, record its date the way the Home entries below do. What must
  never be assumed is that auth failures surface as a 401 `HttpError`:
  the 401 wrapping in Home's `doAuthenticate` (the core's
  `toAuthFailure`, over this SDK's default `[401]` vocabulary) exists
  for the Home API's OIDC/token-expiry flows, and Classic's own
  throttle refusal (`ErrorId` 6) rides the same success-status body.
- A refused Home sign-in is a LANDING: Cognito redirects the submission
  BACK to its own login page, and the reason stands on that page. Three
  com.melcloud reports of November 2026 (the 1st, the 4th and the 6th)
  end so, `landed on https://live-melcloudhome.auth.…/login`. Until
  64.0.0 the reason was read only in a submission answered in place, the
  one shape the fixtures staged, so every refusal ended on
  `No authorization code in callback` and nobody could say why, neither
  the user nor a report (com.melcloud #1820, two of them). Both shapes go
  through `readRefusalReason` now. The class it reads is the one Cognito
  documents for its hosted UI (`errorMessage-customizable`); the page a
  live refusal renders was NEVER captured, so a page without it keeps the
  former message. No sign-in was made to find out, and none is to be: a
  wrong password on somebody's account counts against that account.
  `toSignInFailure` is where a verdict is given, and the one place this
  changed: two landings are no refusal. A page the server says it cannot
  serve for now (`429`, `502`, `503`, `504`) used to park the stored pair
  and announce a loss over an outage. A lockout, which past five wrong
  passwords Cognito doubles from a second to about 15 minutes, under the
  words `Password attempts exceeded` (AWS guide, read 2026-12-22), may
  hide the right pair, hence `AuthenticationThrottledError`. A `500`, a
  `403` or a maintenance page answered `200` still reads as a refusal, on
  purpose: a retry a minute would post the password sixty times an hour
  at a door that may be shut for good. Some twenty staged failures were
  replayed against 63.3.0 before release (2026-12-22). One case beyond
  those meant moved, and is left: a refused pair whose login page itself
  answers one of the four is tried again every minute until that page can
  be read.

## The session and its registry

- A `404` from Home's `/context` is not a failure: it is how the BFF
  answers an account that has no MELCloud Home home. The token was
  accepted (a rejected one answers `401`), so the session is valid and
  simply has nothing to describe — `isAuthenticated()` reads `true`,
  the registry stays empty, and no sign-in is attempted. Reading it as
  a stale session is what looped a real user's app for hours: reuse
  deemed failed → full sign-in → rejected at Cognito → 15-minute
  backoff → repeat (observed 2026-08-21).
- A reuse is judged on what the SERVER said of the session, never on
  the registry (62.4.1). The boot-time probe (`tryReuseSession`) lists
  the account once and asks `reuseSucceeded()` whether a sign-in is
  still owed. Classic has always answered on the credential: a context
  key is held. Home answered on the registry too (`context !== null`),
  which the July 2026 hoisting of the probe carried over from what
  Home's own probe did before it. A `/context` whose identity read and
  whose buildings did not (even the salvage parse refused them) was
  therefore a reuse deemed failed, and `initialize()` went on to a
  full sign-in over tokens the BFF had just accepted. That sign-in
  bought ONE thing, a second read of the listing (the one every
  sign-in enforces), which the next sync gives without it; against a
  payload that stays unreadable it bought nothing. What it cost, the
  first two seen red on the Home leg of the kernel before the fix, the
  third in an independent reading's matrix of thirty-three starts,
  re-run the same day:
  - one sign-in at EVERY start while the payload lasts, two when the
    stored tokens were refused as well: once for a Homey app, at every
    request for a host whose client lives one request, which is how
    the MELCloud connector for Claude (`melcloud-mcp`) met it, on an
    upstream that throttles sign-ins;
  - with no credentials stored, `onAuthenticationLost` over a session
    that was alive (a probe deemed failed with nothing to sign in with
    reads as a definitive loss), taken back by
    `onAuthenticationRestored` at the next sync;
  - where the stored password had changed, that sign-in was REFUSED: a
    loss announced and a fifteen-minute pause over a session that was
    alive, two hours where MELCloud throttled it.

  It is the no-home loop above by another door, a reuse deemed failed
  over a session the server accepted. From 62.4.1 Home answers
  `isAuthenticated()` there. A registry the probe could not read is
  the next sync's to heal, and the cycle's own line says so in the
  log. One thing went with the sign-in: a listing unreadable ONCE and
  readable right after was read again before `create()` returned. It
  now waits for the next sync, and a host whose client lives one
  request has none: that request is answered with no unit, the next
  one is served.
  NOT measured: that the real BFF answers a fresh session the payload
  it answers the stored one. It is the account's listing either way,
  and the stand-ins say so by construction; if it ever depended on the
  token, a client would stay on an empty registry until a sign-out and
  a sign-in.

- A Home session nobody refused STANDS, before the BFF has named its
  user (63.0.0, the owner's word of 2026-12-21). 62.4.1 left one family
  open, measured that day: a probe that ended WITHOUT a verdict left a
  fresh Home client with no user, so its reuse was deemed failed, where
  Classic stays signed in on its key and spends no sign-in. A
  `/context` answering `503` through every retry, a `429`, a `200`
  whose identity cannot be read: one sign-in at each such start, the
  client still unauthenticated after it. A start aborted during the
  probe: the core's one-minute sign-in pause stored for a sign-in never
  made. And with no credentials stored, each of these announced a loss
  and left the periodic sync disarmed, over tokens nobody had refused.
  `HomeAPI.isAuthenticated()` now reads three things: the user
  `/context` named, the `404` of an account with no home, and a session
  the client HOLDS (`hasPersistedSession()`: an access token that has
  not expired, or a refresh token). It is the reading `ClassicAPI` has
  always given on its context key and heatzy-api on its token: a
  session stands until an answer refuses it. The probe's verdict
  (`reuseSucceeded()`), the cycle's epilogue and
  `ensureAuthenticated()` all read it, so a probe without a verdict is
  a reuse: no sign-in, nothing announced, the periodic sync armed, the
  registry the next sync's to fill. Measured on the matrix the
  independent reading of 62.4.1 left (thirty-three starts, each with
  and without credentials), replayed on the final code (2026-12-21):
  52 are what they were and 14 change, on which sign-ins go from 4 to
  none and losses announced from 7 to none, and no pause is stored for
  a sign-in never made.
  What it costs. `isAuthenticated()` is `true` before any answer, so it
  promises neither an identity nor a registry: `user` and `context`
  stay `null` until `/context` names the user, as they already did for
  good on an account with no home, and a host that needs the units
  reads the registry or waits for `onSyncComplete` (melcloud-mcp counts
  an account as served only once its listing has answered). And the
  ladder of `ensureAuthenticated()` lost its middle rung, the probe of
  a session held but not yet named: no dialect can be in that state any
  more, so the rung could only run over a refused credential, where it
  spent a listing and changed nothing.
  What ENDS a session is a refusal, and the renewal tells one from a
  failure. A `401` on a request sends `HomeAPI.reauthenticate` to the
  token endpoint first, and until 63.0.0 ANY failure there cleared the
  session before the sign-in that followed: seen red on a `503`, a
  `429`, a transport failure and the host's own abort, each of which
  left a host with no credentials at hand signed out for good, a loss
  announced, over a grant nobody had refused. `refreshAccessToken`
  answers what the exchange came to (`TokenRenewal`: `renewed`,
  `refused`, or `undecided` with the pause the endpoint asked for). A
  refusal is the token endpoint's own (RFC 6749, section 5.2): a `400`
  for a grant it holds invalid, a `401` for a client it does not know.
  EVERYTHING ELSE is `undecided`: a 5xx or a 52x, a `408`, a `429`, a
  `403` an intermediary answered in its place, a `200` that is no token
  response, an answer cut while it is read, a transport failure whatever
  the runtime calls it, the caller's abort. The first draft of 63.0.0
  drew the line the other way round, keeping the failures the core
  classifies as transient and reading anything else as a refusal: the
  independent review (2026-12-21) measured on workerd that a refused
  connection and an answer cut mid-body throw
  `Network connection lost.`, which no `fetch failed` matcher knows, so
  the connector signed in over sessions nobody had refused. A failure
  told by its wording is one runtime's. The session is cleared on
  `refused` alone, or when there was no refresh token and the `401`
  stands by itself.
  A grant kept needs a pause, or it is asked for at every request: an
  access token past its expiry is renewed ahead of each request
  (`needsSessionRefresh`, which the core's one-a-second guard on the
  `401` path does not cover), then once more on that request's `401`.
  The same review measured it: six token requests for four requests in
  one second, sixty in thirty minutes of a client inside its own
  two-hour sign-in pause, where 62.4.1, which cleared the grant, sent
  two and none. An `undecided` renewal now leaves the token endpoint
  alone for the pause it asked for (`Retry-After` in delta-seconds), two
  hours at most, a minute when it named none, zero or a fraction: the
  core's own figures for a throttled and a failed sign-in. The pause is
  `renewalBackoffUntil`, persisted with the session, so that a host
  whose client lives one request honours it too; a renewal that succeeds
  lifts it, and so does whatever clears the session. The host's own
  abort pauses nothing: it says nothing of the endpoint. Measured on the
  review's own reproduction: one token request for that burst, none in
  the half-hour that follows.
  The sign-in that follows a failed renewal is unchanged:
  `resumeSession()` still runs, so a host with credentials signs in as
  before (a renewal the server never answers still falls back to it,
  62.2.0's clause), and one without keeps its grant for a request after
  the pause. Two exceptions, both from the review. No sign-in follows
  once the host has given up: begun on a signal that has fired, it
  failed before it was sent and booked a minute's pause on sign-ins for
  a sign-in nobody made. And an exchange whose grant changed hands while
  the endpoint answered (a sign-out ended it, a sign-in or another
  renewal replaced it) stores nothing and ends nothing, the session held
  being what the caller reads: a renewal that landed after a sign-out
  signed the client back in. NOT done, weighed: skipping that sign-in
  after an `undecided` renewal. It would spare a sign-in while the token
  endpoint is down, and it would leave a grant that endpoint answers
  `500` for, for good, with nothing ever signing in over it.
- Two registry-sync hooks, and swapping them re-opens a shipped bug in
  either direction (54.0.0). `syncRegistry()` is the BEST-EFFORT hook:
  it logs and swallows, and only the non-destructive caller has it —
  the `tryReuseSession` probe (the middle rung of
  `ensureAuthenticated` was the other, until 63.0.0). It must stay
  best-effort there because
  `initialize()` has no try/catch and both `create()` factories await
  it, so a propagating hook would turn a boot-time network blip into a
  REJECTED `create()`, over a persisted session that was merely
  unexercised. `enforceRegistrySync()` is the PROPAGATING hook and has
  exactly one caller: the enforced post-auth sync in `authenticate()`'s
  epilogue (`#finishLogin`). It must propagate because the enforced
  sync used to run through `fetch()`, whose catch-all logs and returns
  an empty list — so a registry failure resolved as a SUCCESSFUL
  sign-in over an empty registry, which consumers read as "this account
  has no devices". What `authenticate()` surfaces is the propagation
  WRAPPED: `RegistrySyncError`, the sync's own failure on `cause`, so
  consumers classify "signed in, stale list" BY TYPE instead of
  re-deriving it from `isAuthenticated()` (false positive: a transport
  blip during an account switch over a pre-existing live session). A
  refused credential never wears that type — it stays
  `AuthenticationError`; both halves are kernel-pinned on both legs.
  `resumeSession()` still never throws: it catches
  whatever the enforced sync propagated, so a registry failure never
  reaches a lifecycle caller. What it then REPORTS is the SIGN-IN
  ROUND-TRIP's verdict, not a re-reading of the session — an accepted
  sign-in whose enforced sync then failed is a resume (answering `false`
  there had `initialize()` emit a spurious `onAuthenticationLost` over
  credentials that had just worked), while a REFUSED sign-in is not,
  even when a live session predates the attempt and `isAuthenticated()`
  still reads `true`. Do not restate that as "judge by the session":
  54.0.0 collapsed the two shapes onto one `isAuthenticated()` reading
  and `CLAUDE.md` repeated the shorthand, which is exactly how a refused
  Classic sign-in came to be reported as a resume — handing the
  reactive-401 path the context key the server had just refused. Both
  sides of the hook split are kernel-pinned in
  `tests/contracts/session-lifecycle.test.ts`.
- `resumeSession()` judges by the SIGN-IN ROUND-TRIP, never by the
  session — because two different failures both leave a live session
  standing, and only the round-trip separates them. An ACCEPTED
  sign-in whose enforced post-auth sync then threw IS a resume: the
  session was established, and answering `false` there had
  `initialize()` emit a spurious `onAuthenticationLost` over
  credentials that had just worked (the shape 54.0.0 was cut for). A
  REFUSED sign-in over a session that predates the attempt is not:
  nothing was refreshed, so a `true` hands the caller the credential
  the server has just rejected. 54.0.0 claimed BOTH shapes for the one
  `isAuthenticated()` reading and shipped the second wrong. They are
  distinguishable right there, with no heuristic: a counter bumped the
  instant `doAuthenticate` resolves, compared across the call. What a
  refusal must NOT do is clear — the verdict changes, the stored
  session does not.
- A refused stored credential is a RECORDED verdict, not a wiped
  session. Three sound verdicts used to compose into "a permanently
  dead Classic session is unreportable": Classic never wipes on a
  refusal, the refusal changes only the verdict, and every
  loss-surfacing path keyed on `isAuthenticated()` — which the
  surviving context key answers `true` forever, so after a server-side
  password change `onAuthenticationLost` could never fire.
  `#reportResumeFailure` therefore records a DEFINITIVE refusal
  (`#isCredentialRefused`; never a throttle — the pair may be valid,
  and prompting a re-log keeps the lockout alive — and never a
  transport blip, which api-core 2.4.0 retries a minute later
  instead), the next ACCEPTED sign-in lifts it, and the
  sync-cycle epilogue + `ensureAuthenticated` consult
  `isAuthenticated() && !refused` (the core's `isSessionServable()`,
  protected exactly so this repo's `ensureAuthenticated` reads the
  record instead of mirroring it — the record's writes stay the
  core's) so the loss surfaces once per episode — announced the moment
  the refusal is recorded since api-core 2.4.0 — while the stored key
  deliberately stays. In-memory like the episode marker: a
  restart re-witnesses the refusal on its first gated sign-in, the
  persisted backoff keeping that sign-in honest. Kernel-pinned on both
  legs, throttle and transport negatives included.
- `resumeSession()` is single-flight (`#resumePromise`, the
  `ensureSession` memo one lifecycle layer up): concurrent paths — a
  background `initialize()`, the first request's `ensureSession`, a
  reactive 401 — share one sign-in round-trip, and every caller's
  verdict describes the shared attempt (N concurrent calls, one
  `doAuthenticate`, kernel-pinned). One deliberate asymmetry: a caller
  joining AFTER the shared sign-in was accepted, while the enforced
  registry sync still runs, reads the already-determined verdict
  WITHOUT awaiting the shared promise — the one real caller in that
  window is the reactive-401 path the enforced sync itself triggered
  (`reauthenticate` → `resumeSession`), and awaiting there would wait
  on its own caller. Do not "simplify" that branch into an await.
- The reactive-401 recovery is per-dialect, and Classic's asymmetry is
  deliberate. Home's `reauthenticate()` clears the persisted session
  once the renewal is refused, or at once when it holds no refresh
  token, because a BFF `401` IS its access token being refused (a
  renewal that fails without a refusal clears nothing since 63.0.0,
  the session bullet above). Classic's does not, because a Classic `401` does not name the
  session: the zone-level `GetSettings` refusal (`settings.md`) answers `401`
  while the very same context key keeps serving `/User/ListDevices`,
  so clearing there would destroy a working session over one
  endpoint's authorization verdict. That leaves a rejected-but-live
  context key standing while the re-sign-in runs — which is exactly
  why the `resumeSession` verdict cannot be read off the session:
  while it was, `AuthRetryPolicy` spent its one guarded replay
  re-sending the key MELCloud had just refused, against an upstream
  that throttles. Both halves are kernel-pinned on both legs.
- `ensureAuthenticated()` has two rungs and issues no registry sync of
  its own (63.0.0, the session bullet above): a session that stands
  answers at once, on the RECORDED verdict (`isSessionServable()`), and
  `resumeSession()` runs where none does. Its middle rung, a
  `syncRegistry()` probe of a session held but not yet named, went with
  the state it existed for. The hook's best-effort contract keeps one
  caller that depends on it, the `tryReuseSession` probe, and it is
  PINNED rather than merely documented: both shipped dialects reach it
  through `runBestEffortSyncCycle`, and the kernel's
  non-destructive-probe clause fails on BOTH legs the moment that
  swallow is removed.

## The Home sign-in flow's own requests

The Home OIDC flow (`src/api/token-auth.ts`) drives `fetch` itself,
beside the transport: the multi-domain redirect chain needs its own
cookie jar and `redirect: 'manual'`. So nothing of the transport reaches
it unless it is handed over, and until 62.2.0 the timeout was not: a
sign-in or a renewal the server never answered ended on the caller's
`abortSignal` alone. `BaseAPI` now keeps the resolved transport's limit
(`timeoutMs`, the prebuilt client's `timeout` or the `{ timeoutMs }`
arm), and `HomeAPI` hands it to the flow with its abort as one
`RequestLimits`; the flow makes ONE signal per request, as the request
leaves (`requestSignal`: a timeout runs from the moment its signal is
made, so a signal made once for the whole flow would be a budget for
the ten-odd requests of a sign-in, not the per-request limit the
transport documents). A request past the limit rejects with the
`TimeoutError` the core classifies as a transport fault, hence the
transient paths above. `AbortSignal.timeout` does not run on vitest's
fake timers: the suite waits out a real 20 ms limit.
