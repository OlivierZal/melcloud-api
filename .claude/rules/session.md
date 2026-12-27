---
paths:
  - 'src/api/**'
  - 'tests/contracts/session-lifecycle.test.ts'
  - 'tests/integration/api-lifecycle.test.ts'
  - 'tests/unit/{base-api,classic-api,home-api}.test.ts'
---

# Sign-in and session

The mechanism is api-core's `SessionAPI`; what stands here is the two
dialects. The record is `.claude/decisions/session.md`.

## Refused sign-ins

- MELCloud Classic refuses in the body of a success status, as
  `{ LoginData: null }`, with `ErrorId` 6 for its throttle.
  `doAuthenticate` reads that shape and never the status, whose exact code
  was never measured.
- MELCloud Home refuses by landing back on Cognito's login page, and the
  reason stands on that page. `readRefusalReason` reads it there and in an
  answer given in place.
- `toSignInFailure` gives the verdict on Home. A page the server cannot
  serve for now (429, 502, 503, 504) is no refusal, nor is a lockout. A
  500, a 403 or a maintenance page still read as one, on purpose: a retry
  a minute would post the password sixty times an hour.

## What ends a session

- A session stands until the server refuses it. On Home,
  `isAuthenticated()` promises neither an identity nor a registry: `user`
  and `context` may still be `null`.
- A `404` from Home's `/context` is an account with no home: signed in,
  and empty. Read as a stale session, it once looped a user's app for
  hours.
- `reuseSucceeded()` answers on the session, never on the registry. A
  listing that could not be read is the next sync's to heal, and no reason
  to sign in again.
- A renewal ends a session on the token endpoint's own refusal alone, a
  `400` or a `401`. Any other failure is undecided: the grant is kept, and
  the endpoint left alone for the pause it asked for, a minute when it
  named none and two hours at most. That pause is stored. Never tell a
  failure by its wording, which changes with the runtime.
- An exchange whose grant changed hands meanwhile stores nothing and ends
  nothing.
- On a `401`, Home clears its session once the renewal is refused. Classic
  never clears: its `401` may name one endpoint and not the session.

## The two registry hooks

- `syncRegistry()` is best-effort and serves the boot probe, which
  `create()` awaits: propagating, a network blip would reject it.
- `enforceRegistrySync()` propagates and closes an accepted sign-in:
  best-effort, a failed listing would read as an account with no device.
- `ensureAuthenticated()` answers on the recorded verdict when a session
  stands, and otherwise runs `resumeSession()`. It syncs nothing itself.

## The Home sign-in flow

- It drives `fetch` itself, for its cookies and its redirects, so nothing
  of the transport reaches it unless `RequestLimits` hands it over. Make
  one signal per request, as the request leaves: a single one would be a
  budget for the whole flow.

## The contract kernel

- `session-lifecycle.test.ts` runs one table of clauses against both real
  clients, never against a synthetic subclass, and `heatzy-api` mirrors
  it. A clause changes only when the behaviour is meant to.
- Every key a client stores is named by the published settings type, on
  which a host types its own store.
