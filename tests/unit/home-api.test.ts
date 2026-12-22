import { FAILURE_REMINDER_INTERVAL_MS } from '@olivierzal/api-core'
import {
  cast,
  createHttpError,
  createLogger,
  createMockHttpClient,
  createServerError,
  createSettingStore,
  createUnauthorizedError,
  defined,
  mockFetchResponse,
  mockHttpResponse,
  mockTemporalNowInstant,
} from '@olivierzal/api-core/testing'
import {
  type MockInstance,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'

import type { HomeAPI } from '../../src/api/home.ts'
import type { HomeAPIConfig, HomeAPISettings } from '../../src/api/index.ts'
import type {
  HomeEnergyData,
  HomeErrorLogEntry,
  HomeReportData,
} from '../../src/types/index.ts'
import { STALE_DISCONNECTION_HOURS } from '../../src/entities/types.ts'
import { EntityNotFoundError } from '../../src/errors/index.ts'
import {
  type HttpResponse,
  HttpClient,
  HttpError,
} from '../../src/http/index.ts'
import { Temporal } from '../../src/temporal.ts'
import { matchObject } from '../helpers.ts'
import {
  homeCognitoLoginPage,
  homeContextBuilding,
  homeContextData,
  homeEnergyReport,
  homeReportPoint,
  homeTokenResponse,
  stageHomeOidcDance,
  stageHomeTokenExchange,
  typedHomeAtwDeviceData,
} from '../home-fixtures.ts'

const MS_PER_SECOND = 1000
const MS_PER_MINUTE = 60 * MS_PER_SECOND
const MS_PER_HOUR = 60 * MS_PER_MINUTE

const BASE_URL = 'https://melcloudhome.com'
const COGNITO = 'https://live-melcloudhome.auth.eu-west-1.amazoncognito.com'
const AUTH_BASE = 'https://auth.melcloudhome.com'

const mockContext = homeContextData()

// Same devices, but owned (in `buildings`) rather than shared — so the
// registry tags them isOwner: true.
const mockOwnedContext = homeContextData({
  buildings: [homeContextBuilding],
  guestBuildings: [],
})

const mockEnergyData: HomeEnergyData = {
  deviceId: 'device-1',
  measureData: [
    {
      type: 'cumulativeEnergyConsumedSinceLastUpload',
      values: [
        { time: '2026-03-01 00:00:00.000000000', value: '1471.0' },
        { time: '2026-03-02 00:00:00.000000000', value: '2871.0' },
      ],
    },
  ],
}

const mockErrorLog: HomeErrorLogEntry[] = [
  {
    clearedTimestamp: null,
    errorCode: 'E001',
    errorReason: 'Sensor failure',
    timestamp: '2026-03-01T10:00:00Z',
  },
]

const mockReportData: HomeReportData[] = [
  {
    datasets: [
      {
        data: [
          homeReportPoint('2026-03-01T00:00:00', 20.5),
          homeReportPoint('2026-03-01T01:00:00', 21),
        ],
        id: 'room_temperature',
        label: 'Room ClassicTemperature',
      },
    ],
    reportPeriod: 'hourly',
  },
]

// `comfort-graph` returns reportPeriod as a number, unlike the string that
// internaltemperatures/trendsummary return — both must validate.
const mockNumericReportData: HomeReportData[] = [
  { datasets: [], reportPeriod: 0 },
]

const mockSignalData: HomeEnergyData = {
  deviceId: 'device-1',
  measureData: [
    {
      type: 'rssi',
      values: [
        { time: '2026-03-01 00:00:00.000000000', value: '-55' },
        { time: '2026-03-01 01:00:00.000000000', value: '-60' },
      ],
    },
  ],
}

const { client: mockHttpClient, requestSpy: mockRequest } =
  createMockHttpClient(HttpClient, BASE_URL)

// The OIDC token-auth module uses the global `fetch` directly for PAR,
// the redirect chain, and the token exchange. We stub `fetch` globally
// and stage every OIDC hop via `mockResolvedValueOnce` so each test
// phase controls exactly the responses it needs, in order.
const mockFetch = vi.fn<typeof fetch>()
vi.stubGlobal('fetch', mockFetch)

const setupLoginUntilTokenExchange = (): void => {
  stageHomeOidcDance(mockFetch)
}

// The full successful sequence: the dance above, then the token
// exchange. The final `GET /context` goes through the BFF HttpClient
// mock.
const setupSuccessfulLogin = (): void => {
  setupLoginUntilTokenExchange()
  stageHomeTokenExchange(mockFetch)
  mockRequest.mockResolvedValueOnce(mockHttpResponse(mockContext, {}, 200))
}

const persistedSessionStore = (): ReturnType<typeof createSettingStore> =>
  createSettingStore({
    accessToken: 'persisted-token',
    expiry: Temporal.Now.instant().add({ hours: 1 }).toString(),
    password: 'pass',
    refreshToken: 'persisted-refresh',
    username: 'user@test.com',
  })

const isTokenEndpointCall = ([url]: Parameters<typeof fetch>): boolean =>
  typeof url === 'string' && url.includes('/connect/token')

const httpUnauthorized = (url = '/context'): HttpError =>
  createUnauthorizedError(url)

// How the BFF answers an account that owns no MELCloud Home home: the
// token was accepted (a rejected one answers 401), the account simply
// has nothing to describe.
const httpNotFound = (url = '/context'): HttpError =>
  createHttpError({ message: 'Not Found', status: 404, url })

// A `/context` that names the user and whose building envelope the
// salvage schema refuses too: `timezone` is missing, and the envelope
// stays strict on purpose.
const unreadableContext = (): HttpResponse =>
  mockHttpResponse(
    {
      ...mockContext,
      guestBuildings: [
        {
          airToAirUnits: [],
          airToWaterUnits: [],
          id: 'building-1',
          name: 'Home',
        },
      ],
    },
    {},
    200,
  )

const NO_HOME_LOG =
  'This account has no MELCloud Home home: signed in, nothing to sync'

const countTokenCalls = (): number =>
  mockFetch.mock.calls.filter((call) => isTokenEndpointCall(call)).length

const countSignIns = (): number =>
  mockFetch.mock.calls.filter(
    ([url]) => typeof url === 'string' && url.includes('/connect/par'),
  ).length

// A held exchange at the token endpoint: the test answers it once the
// client is known to be waiting for it.
const holdTokenEndpoint = (): {
  readonly asked: Promise<null>
  readonly answer: (response: Response) => void
} => {
  const asked = Promise.withResolvers<null>()
  const held = Promise.withResolvers<Response>()
  mockFetch.mockImplementationOnce(async () => {
    asked.resolve(null)
    return held.promise
  })
  return { answer: held.resolve, asked: asked.promise }
}

// An answer whose body breaks off while it is read, as a connection
// cut mid-answer does.
const cutAnswer = (): Response =>
  new Response(
    new ReadableStream({
      start: (controller): void => {
        controller.error(new TypeError('terminated'))
      },
    }),
  )

// `fetch` against a server that never answers: nothing happens until
// the request's own signal gives up, and the request then fails with
// that signal's reason, as the real one does.
const neverAnswers: typeof fetch = async (_input, init) => {
  const signal = defined(init?.signal)
  await new Promise((resolve) => {
    signal.addEventListener('abort', resolve)
  })
  signal.throwIfAborted()
  return Response.error()
}

// A transport with a limit of its own. The sign-in and the renewal run
// beside the transport, on `fetch`, and hold to that limit all the same:
// `SHORT_TIMEOUT_MS` is one a test can wait out, `0` is none.
const SHORT_TIMEOUT_MS = 20
const createTransport = (
  timeout: number,
): { client: HttpClient; requestSpy: MockInstance<HttpClient['request']> } => {
  const client = new HttpClient({ baseURL: BASE_URL, timeout })
  return {
    client,
    requestSpy: vi
      .spyOn(client, 'request')
      .mockResolvedValue({ data: {}, headers: {}, status: 200 }),
  }
}

// The messages the client wrote to one logger level: the dialect label
// is the first argument, the message the second. The core's own entries
// (request and response data) are objects and fall out of the filter.
const loggedMessages = (sink: Console['log']): string[] =>
  vi
    .mocked(sink)
    .mock.calls.map((call: readonly unknown[]) => call[1])
    .filter((message) => typeof message === 'string')

// The connectivity lines, whichever level they were written at.
const unitLines = (logger: ReturnType<typeof createLogger>): string[] =>
  [...loggedMessages(logger.log), ...loggedMessages(logger.error)].filter(
    (message) =>
      message.startsWith('ATA unit ') || message.startsWith('ATW unit '),
  )

describe('melcloud home API', () => {
  let melCloudHomeApi: { create: typeof HomeAPI.create }

  beforeEach(async () => {
    mockRequest.mockReset()
    mockFetch.mockReset()

    // The spy would otherwise fall back to HttpClient.prototype.request
    // (real fetch). Default to an empty success response so tests that
    // don't queue a specific mock don't hit the network.
    mockRequest.mockResolvedValue({ data: {}, headers: {}, status: 200 })
    ;({ HomeAPI: melCloudHomeApi } = await import('../../src/api/home.ts'))
  })

  const createApi = async (
    config: HomeAPIConfig = {},
  ): ReturnType<typeof melCloudHomeApi.create> =>
    melCloudHomeApi.create({
      baseURL: BASE_URL,
      password: 'pass',
      transport: mockHttpClient,
      username: 'user@test.com',
      ...config,
    })

  const createFromPersistedStore = async (
    settingManager: ReturnType<typeof createSettingStore>['settingManager'],
  ): ReturnType<typeof melCloudHomeApi.create> =>
    melCloudHomeApi.create({
      baseURL: BASE_URL,
      settingManager,
      transport: mockHttpClient,
    })

  // A session restored from its store and named by its first read, then
  // one request answered `401`: what a renewal has to recover from.
  const openRenewableSession = async (
    config: HomeAPIConfig = {},
  ): Promise<{
    api: Awaited<ReturnType<typeof melCloudHomeApi.create>>
    settingManager: ReturnType<typeof createSettingStore>['settingManager']
    onAuthenticationLost: () => void
  }> => {
    const onAuthenticationLost = vi.fn<() => void>()
    const { settingManager } = createSettingStore({
      accessToken: 'persisted-token',
      expiry: Temporal.Now.instant().add({ hours: 1 }).toString(),
      refreshToken: 'persisted-refresh',
    })
    mockRequest.mockResolvedValueOnce(mockHttpResponse(mockContext, {}, 200))
    const api = await melCloudHomeApi.create({
      baseURL: BASE_URL,
      events: { onAuthenticationLost },
      settingManager,
      transport: mockHttpClient,
      ...config,
    })
    mockRequest.mockRejectedValueOnce(httpUnauthorized())
    return { api, onAuthenticationLost, settingManager }
  }

  describe('instance creation', () => {
    it('should authenticate and return user on success', async () => {
      setupSuccessfulLogin()
      const api = await createApi()

      expect(api.isAuthenticated()).toBe(true)
      expect(api.user).toStrictEqual({
        email: 'test@example.com',
        firstName: 'Test',
        lastName: 'User',
        sub: 'user-1',
      })
    })

    it('exposes the configured locale and timezone for chart rendering', async () => {
      setupSuccessfulLogin()
      const api = await createApi({ locale: 'fr-FR', timezone: 'Europe/Paris' })

      expect(api.locale).toBe('fr-FR')
      expect(api.timezone).toBe('Europe/Paris')
    })

    it('leaves locale and timezone undefined when unconfigured', async () => {
      setupSuccessfulLogin()
      const api = await createApi()

      expect(api.locale).toBeUndefined()
      expect(api.timezone).toBeUndefined()
    })

    it('should return unauthenticated when no credentials', async () => {
      const api = await melCloudHomeApi.create({
        baseURL: BASE_URL,
        transport: mockHttpClient,
      })

      expect(api.isAuthenticated()).toBe(false)
      expect(api.user).toBeNull()
    })
  })

  describe('authentication', () => {
    // Contract: a 401 from the BFF token exchange is wrapped into
    // AuthenticationError by `doAuthenticate` (the core's
    // `toAuthFailure`, over this instance's default `[401]`
    // vocabulary) so callers see a stable domain error instead of a
    // raw HttpError — mirroring the Classic
    // `LoginData: null → AuthenticationError` path. The helper's own
    // clauses are the core's; this pins the binding.
    it('should wrap 401 from token exchange into AuthenticationError', async () => {
      setupLoginUntilTokenExchange()
      mockFetch.mockRejectedValueOnce(httpUnauthorized('/connect/token'))
      const api = await melCloudHomeApi.create({
        baseURL: BASE_URL,
        transport: mockHttpClient,
      })

      const { AuthenticationError } = await import('../../src/errors/index.ts')

      await expect(
        api.authenticate({ password: 'bad', username: 'u@test.com' }),
      ).rejects.toThrow(AuthenticationError)
    })

    it('should keep the user state when a re-authentication attempt fails', async () => {
      setupSuccessfulLogin()
      const api = await createApi()

      expect(api.isAuthenticated()).toBe(true)

      mockFetch.mockRejectedValueOnce(new Error('network'))

      await expect(
        api.authenticate({ password: 'wrong', username: 'u@t.com' }),
      ).rejects.toThrow('network')

      // Nothing is persisted or cleared before the server verdict, so
      // a failed attempt leaves the live session and its context whole.
      expect(api.user).not.toBeNull()
      expect(api.isAuthenticated()).toBe(true)
    })

    it('should re-authenticate with new credentials', async () => {
      setupSuccessfulLogin()
      const api = await createApi()
      setupSuccessfulLogin()
      await api.authenticate({ password: 'new-pass', username: 'new@test.com' })

      expect(api.isAuthenticated()).toBe(true)
    })
  })

  // `resumeSession()` has generic coverage at the BaseAPI unit level;
  // these cases pin the HomeAPI-specific shape (OIDC round-trip +
  // `/context` + registry hydration) that the base mocks can't
  // exercise. Regression guard for two observable behaviours:
  // - a successful resume repopulates user/context AND registry;
  // - a rejected resume (fetch throws) returns false + logs, without
  //   leaving partial state behind.
  describe('resumeSession', () => {
    it('returns true and populates context + registry on success', async () => {
      setupSuccessfulLogin()
      const api = await createApi()
      setupSuccessfulLogin()

      const isResumed = await api.resumeSession()

      expect(isResumed).toBe(true)
      expect(api.isAuthenticated()).toBe(true)
      expect(api.user).not.toBeNull()
      expect(api.registry.getDevices().length).toBeGreaterThan(0)
    })

    // The Home half of the post-auth sync contract (the Classic suite
    // asks the same of its own wiring): a registry refusal after an
    // accepted credential surfaces instead of resolving over nothing.
    it('rejects the sign-in when the enforced post-auth sync fails', async () => {
      setupSuccessfulLogin()
      const api = await createApi()
      // A second full OIDC dance whose credential check passes; only
      // the `/context` refresh the sign-in enforces fails.
      setupLoginUntilTokenExchange()
      mockFetch.mockResolvedValueOnce(
        mockFetchResponse(homeTokenResponse, {}, 200),
      )
      mockRequest.mockRejectedValueOnce(new Error('registry'))

      await expect(
        api.authenticate({ password: 'pass', username: 'user' }),
      ).rejects.toThrow('registry')
    })

    // What a refused re-sign-in answers is a CROSS-DIALECT clause and
    // lives in `tests/contracts/session-lifecycle.test.ts`, which runs
    // it against this dialect's own leg. A copy here is how the same
    // verdict came to be recorded in three places and corrected in one.
  })

  describe('user retrieval', () => {
    // The Home mirror of Classic's "no context key header for login
    // path": an instance with no session at all dispatches bare.
    it('should send no bearer header before any session exists', async () => {
      const { settingManager } = createSettingStore({})
      const api = await createFromPersistedStore(settingManager)
      mockRequest.mockResolvedValueOnce(mockHttpResponse(mockContext, {}, 200))

      await api.getUser()

      expect(mockRequest).toHaveBeenCalledWith(
        expect.objectContaining({ headers: {}, url: '/context' }),
      )
    })

    it('should return the user on success', async () => {
      setupSuccessfulLogin()
      const api = await createApi()
      mockRequest.mockResolvedValueOnce(mockHttpResponse(mockContext, {}, 200))
      const user = await api.getUser()

      expect(user).toStrictEqual({
        email: 'test@example.com',
        firstName: 'Test',
        lastName: 'User',
        sub: 'user-1',
      })
    })

    // A transient refresh failure must not read as "logged out": the
    // reactive-401 path is the single owner of clearing the user, so
    // getUser returns the last known identity unchanged.
    it('should keep the last known user on a transient failure', async () => {
      setupSuccessfulLogin()
      const api = await createApi()
      mockRequest.mockRejectedValueOnce(new Error('network down'))
      const user = await api.getUser()

      expect(user).not.toBeNull()
      expect(api.isAuthenticated()).toBe(true)
    })

    it('should return null when a definitive 401 clears the session', async () => {
      setupSuccessfulLogin()
      const api = await createApi()
      // 401 → the token endpoint refuses the grant → reauthenticate
      // clears the user state, and the OIDC resume that follows fails
      // (fetch queue exhausted).
      mockRequest.mockRejectedValueOnce(httpUnauthorized())
      mockFetch.mockResolvedValueOnce(
        mockFetchResponse({ error: 'invalid_grant' }, {}, 400),
      )
      const user = await api.getUser()

      expect(user).toBeNull()
      expect(api.isAuthenticated()).toBe(false)
    })
  })

  describe('context retrieval', () => {
    it('should return merged buildings on success', async () => {
      setupSuccessfulLogin()
      const api = await createApi()
      mockRequest.mockResolvedValueOnce(mockHttpResponse(mockContext, {}, 200))
      const buildings = await api.fetch()

      expect(buildings).toStrictEqual([homeContextBuilding])
    })

    it('should sync device registry and expose context on list', async () => {
      setupSuccessfulLogin()
      const api = await createApi()
      mockRequest.mockResolvedValueOnce(mockHttpResponse(mockContext, {}, 200))
      await api.fetch()

      expect(api.registry.getById('device-1')).toBeDefined()
      expect(api.context?.language).toBe('fr')
    })

    it('empties the device registry and de-authenticates on logOut', async () => {
      setupSuccessfulLogin()
      const api = await createApi()
      mockRequest.mockResolvedValueOnce(mockHttpResponse(mockContext, {}, 200))
      await api.fetch()

      expect(api.registry.getById('device-1')).toBeDefined()
      expect(api.isAuthenticated()).toBe(true)
      expect(api.context).not.toBeNull()

      api.logOut()

      expect(api.registry.getDevices()).toHaveLength(0)
      expect(api.isAuthenticated()).toBe(false)
      // The previous account's buildings/devices must not linger.
      expect(api.context).toBeNull()
    })

    it('discards a sync cycle that was in flight when logOut ran', async () => {
      setupSuccessfulLogin()
      const api = await createApi()
      // The /context fetch resolves only after the user signed out; the
      // in-flight gate guarantees the request really started before the
      // sign-out runs.
      const contextGate: PromiseWithResolvers<HttpResponse> =
        Promise.withResolvers()
      const inFlightGate: PromiseWithResolvers<void> = Promise.withResolvers()
      mockRequest.mockImplementationOnce(async () => {
        inFlightGate.resolve()
        return contextGate.promise
      })
      const listPromise = api.fetch()
      await inFlightGate.promise
      api.logOut()
      contextGate.resolve(mockHttpResponse(mockContext, {}, 200))
      await listPromise

      // The completing cycle repopulated user/context/registry with the
      // pre-sign-out session; the epoch guard re-runs the wipe.
      expect(api.isAuthenticated()).toBe(false)
      expect(api.context).toBeNull()
      expect(api.registry.getDevices()).toHaveLength(0)
    })

    it('should return empty array on failure', async () => {
      setupSuccessfulLogin()
      const api = await createApi()
      mockRequest.mockRejectedValueOnce(new Error('network'))
      const buildings = await api.fetch()

      expect(buildings).toStrictEqual([])
    })
  })

  // A 404 on `/context` says "this account has no MELCloud Home home",
  // never "the session went stale": the token IS valid (a rejected one
  // answers 401). Escalating it to a full re-login looped forever in
  // the wild — 404 → reuse deemed failed → sign-in → Cognito login
  // page → AuthenticationError → 15-minute backoff → repeat — and
  // notified "session lost" to a user who has no Home account at all.
  describe('account without a MELCloud Home home', () => {
    it('answers an empty building list, empties the registry, and stays authenticated', async () => {
      setupSuccessfulLogin()
      const logger = createLogger()
      const api = await createApi({ logger })
      // Sync a real context first, so the emptying below is observable
      // rather than vacuous.
      mockRequest.mockResolvedValueOnce(mockHttpResponse(mockContext, {}, 200))
      await api.fetch()

      expect(api.registry.getById('device-1')).toBeDefined()

      mockRequest.mockRejectedValueOnce(httpNotFound())
      const buildings = await api.fetch()

      expect(buildings).toStrictEqual([])
      expect(api.registry.getDevices()).toHaveLength(0)
      expect(api.context).toBeNull()
      expect(api.isAuthenticated()).toBe(true)
      expect(logger.log).toHaveBeenCalledWith('[Home]', NO_HOME_LOG)
      // The expected 404's error entry stays silent under the core's
      // streaks; only the marker line above says anything.
      expect(logger.error).not.toHaveBeenCalled()
    })

    it('states the situation once, not on every poll', async () => {
      setupSuccessfulLogin()
      const logger = createLogger()
      const api = await createApi({ logger })
      mockRequest.mockRejectedValueOnce(httpNotFound())
      await api.fetch()
      mockRequest.mockRejectedValueOnce(httpNotFound())
      await api.fetch()
      const noHomeLines = vi
        .mocked(logger.log)
        .mock.calls.filter(([, line]) => line === NO_HOME_LOG)

      expect(noHomeLines).toHaveLength(1)
    })

    it('states it again after a home appears and goes away', async () => {
      setupSuccessfulLogin()
      const logger = createLogger()
      const api = await createApi({ logger })
      mockRequest.mockRejectedValueOnce(httpNotFound())
      await api.fetch()
      mockRequest.mockResolvedValueOnce(mockHttpResponse(mockContext, {}, 200))
      await api.fetch()
      mockRequest.mockRejectedValueOnce(httpNotFound())
      await api.fetch()
      const noHomeLines = vi
        .mocked(logger.log)
        .mock.calls.filter(([, line]) => line === NO_HOME_LOG)

      expect(noHomeLines).toHaveLength(2)
    })

    it('reuses the persisted session instead of attempting a full sign-in', async () => {
      const { settingManager } = persistedSessionStore()
      const onAuthenticationLost = vi.fn<() => void>()
      mockRequest.mockRejectedValueOnce(httpNotFound())

      const api = await melCloudHomeApi.create({
        baseURL: BASE_URL,
        events: { onAuthenticationLost },
        settingManager,
        transport: mockHttpClient,
      })

      expect(api.isAuthenticated()).toBe(true)
      expect(api.registry.getDevices()).toHaveLength(0)
      // No OIDC round-trip at all — the token endpoint above all.
      expect(mockFetch).not.toHaveBeenCalled()
      expect(onAuthenticationLost).not.toHaveBeenCalled()
    })

    it('syncs normally once /context answers again', async () => {
      const { settingManager } = persistedSessionStore()
      mockRequest.mockRejectedValueOnce(httpNotFound())
      const api = await createFromPersistedStore(settingManager)

      // The marker is up: authenticated on the strength of the 404
      // alone, with no identity behind it yet.
      expect(api.isAuthenticated()).toBe(true)
      expect(api.user).toBeNull()

      mockRequest.mockResolvedValueOnce(mockHttpResponse(mockContext, {}, 200))
      const buildings = await api.fetch()

      expect(buildings).toStrictEqual([homeContextBuilding])
      expect(api.registry.getById('device-1')).toBeDefined()
      expect(api.isAuthenticated()).toBe(true)
      expect(api.user).not.toBeNull()
    })

    it('leaves a 404 from any other endpoint classified as a failure', async () => {
      setupSuccessfulLogin()
      const logger = createLogger()
      const api = await createApi({ logger })
      mockRequest.mockResolvedValueOnce(mockHttpResponse(mockContext, {}, 200))
      await api.fetch()
      mockRequest.mockRejectedValueOnce(
        httpNotFound('/telemetry/telemetry/energy/device-1'),
      )
      const result = await api.getAtaEnergy('device-1', {
        from: '2026-08-01T00:00:00Z',
        interval: 'Day',
        to: '2026-08-02T00:00:00Z',
      })

      expect(result.ok).toBe(false)
      expect(api.isAuthenticated()).toBe(true)
      expect(api.context).not.toBeNull()
      expect(logger.log).not.toHaveBeenCalledWith('[Home]', NO_HOME_LOG)
      // Two lines, both owed: the pipeline's error entry, which the
      // override lets through for any endpoint but `/context`, and
      // `safeRequest`'s own line for the failed `Result`.
      expect(logger.error).toHaveBeenCalledTimes(2)
    })

    it('reads unauthenticated after logging out', async () => {
      const { settingManager } = persistedSessionStore()
      mockRequest.mockRejectedValueOnce(httpNotFound())
      const api = await createFromPersistedStore(settingManager)

      expect(api.isAuthenticated()).toBe(true)

      api.logOut()

      expect(api.isAuthenticated()).toBe(false)
      expect(api.registry.getDevices()).toHaveLength(0)
    })

    // The sibling behaviour must not have moved: only a 404 is a
    // no-home verdict, everything else stays a plain failure that
    // keeps the last good registry and says nothing about a home.
    it.each([
      ['a 500 HttpError', createServerError(500, '/context')],
      ['a network error', new Error('network down')],
    ])('leaves %s propagating untouched', async (_name, error: unknown) => {
      setupSuccessfulLogin()
      const logger = createLogger()
      const api = await createApi({ logger })
      mockRequest.mockResolvedValueOnce(mockHttpResponse(mockContext, {}, 200))
      await api.fetch()
      mockRequest.mockRejectedValueOnce(error)

      const buildings = await api.fetch()

      expect(buildings).toStrictEqual([])
      expect(api.registry.getById('device-1')).toBeDefined()
      expect(api.context).not.toBeNull()
      expect(logger.log).not.toHaveBeenCalledWith('[Home]', NO_HOME_LOG)
    })

    it('still drives the reactive re-auth path on a 401', async () => {
      setupSuccessfulLogin()
      const logger = createLogger()
      const api = await createApi({ logger })
      const tokenCallsBeforeRefresh = countTokenCalls()
      mockRequest.mockRejectedValueOnce(httpUnauthorized())
      // The reactive handler refreshes first — one extra token call.
      mockFetch.mockResolvedValueOnce(
        mockFetchResponse({
          ...homeTokenResponse,
          access_token: 'refreshed-after-401',
        }),
      )
      mockRequest.mockResolvedValueOnce(mockHttpResponse(mockContext, {}, 200))

      const buildings = await api.fetch()

      expect(buildings).toStrictEqual([homeContextBuilding])
      expect(countTokenCalls()).toBe(tokenCallsBeforeRefresh + 1)
      expect(logger.log).not.toHaveBeenCalledWith('[Home]', NO_HOME_LOG)
    })
  })

  describe('device ownership', () => {
    it('tags devices from guestBuildings as not owned', async () => {
      setupSuccessfulLogin()
      const api = await createApi()
      mockRequest.mockResolvedValueOnce(mockHttpResponse(mockContext, {}, 200))
      await api.fetch()

      expect(api.registry.getById('device-1')?.isOwner).toBe(false)
    })

    it('tags devices from owned buildings as owned', async () => {
      setupSuccessfulLogin()
      const api = await createApi()
      mockRequest.mockResolvedValueOnce(
        mockHttpResponse(mockOwnedContext, {}, 200),
      )
      await api.fetch()

      expect(api.registry.getById('device-1')?.isOwner).toBe(true)
    })

    it('keeps a device owned when it also appears in guestBuildings', async () => {
      setupSuccessfulLogin()
      const api = await createApi()
      mockRequest.mockResolvedValueOnce(
        mockHttpResponse(
          { ...mockContext, buildings: [homeContextBuilding] },
          {},
          200,
        ),
      )
      await api.fetch()

      expect(api.registry.getById('device-1')?.isOwner).toBe(true)
    })

    // The owned tag above used to come from the registry's last-write-wins
    // over TWO entries for the same id, so such a unit went through
    // `HomeDevice.sync` twice per cycle (#1804). The cycle now collapses
    // the guest-then-owned list before the registry sees it: one entry
    // per id, the owned one.
    it('hands the registry one entry per unit, the owned one, for a unit listed under both arrays', async () => {
      setupSuccessfulLogin()
      const api = await createApi()
      const syncDevices = vi.spyOn(api.registry, 'syncDevices')
      mockRequest.mockResolvedValueOnce(
        mockHttpResponse(
          { ...mockContext, buildings: [homeContextBuilding] },
          {},
          200,
        ),
      )
      await api.fetch()

      expect(syncDevices).toHaveBeenCalledTimes(1)
      expect(
        defined(syncDevices.mock.calls[0]?.[0]).map(({ device, isOwner }) => [
          device.id,
          isOwner,
        ]),
      ).toStrictEqual([
        ['device-1', true],
        ['device-2', true],
      ])
    })
  })

  describe('sync callback', () => {
    it('should call onSync after list()', async () => {
      setupSuccessfulLogin()
      const onSync = vi.fn<() => Promise<void>>()
      const api = await createApi({ events: { onSyncComplete: onSync } })

      // `authenticate` triggers list() internally — reset so the assertion
      // only covers the explicit list() below.
      onSync.mockClear()
      mockRequest.mockResolvedValueOnce(mockHttpResponse(mockContext, {}, 200))
      await api.fetch()

      expect(onSync).toHaveBeenCalledTimes(1)
    })

    it('should call onSync after updateValues() via list()', async () => {
      setupSuccessfulLogin()
      const onSync = vi.fn<() => Promise<void>>()
      const api = await createApi({ events: { onSyncComplete: onSync } })
      onSync.mockClear()
      mockRequest
        .mockResolvedValueOnce(mockHttpResponse('', {}, 200))
        .mockResolvedValueOnce(mockHttpResponse(mockContext, {}, 200))
      await api.updateValues('device-1', { power: true })

      expect(onSync).toHaveBeenCalledTimes(1)
    })

    // Announcing a completed sync over a registry that could not be
    // refreshed had consumers rewrite stale values as if they were
    // fresh. The swallow keeps the heartbeat alive; the notification
    // belongs to the refresh that actually landed.
    it('should stay silent when a sync cycle fails', async () => {
      setupSuccessfulLogin()
      const onSync = vi.fn<() => Promise<void>>()
      const api = await createApi({ events: { onSyncComplete: onSync } })
      onSync.mockClear()
      mockRequest.mockRejectedValueOnce(new Error('network'))

      await expect(api.fetch()).resolves.toStrictEqual([])

      expect(onSync).not.toHaveBeenCalled()
    })

    it('should populate the registry during authenticate', async () => {
      setupSuccessfulLogin()
      const api = await createApi()

      expect(
        api.registry.getDevices().map(({ id }: { id: string }) => id),
      ).toContain(homeContextBuilding.airToAirUnits[0]?.id)
    })
  })

  describe('device control', () => {
    it('should resolve and refresh via list() on successful updateValues', async () => {
      setupSuccessfulLogin()
      const api = await createApi()
      mockRequest
        .mockResolvedValueOnce(mockHttpResponse('', {}, 200))
        .mockResolvedValueOnce(mockHttpResponse(mockContext, {}, 200))
      await api.updateValues('device-1', { operationMode: 'Heat', power: true })

      expect(mockRequest).toHaveBeenCalledWith(
        expect.objectContaining({
          data: { operationMode: 'Heat', power: true },
          method: 'put',
          url: '/monitor/ataunit/device-1',
        }),
      )
    })

    it('should post a batch frost-protection write and refresh', async () => {
      setupSuccessfulLogin()
      const api = await createApi()
      mockRequest
        .mockResolvedValueOnce(mockHttpResponse('', {}, 200))
        .mockResolvedValueOnce(mockHttpResponse(mockContext, {}, 200))
      await api.updateFrostProtection({
        enabled: true,
        max: 12,
        min: 6,
        units: { ATA: ['device-1'] },
      })

      expect(mockRequest).toHaveBeenCalledWith(
        expect.objectContaining({
          data: {
            enabled: true,
            max: 12,
            min: 6,
            units: { ATA: ['device-1'] },
          },
          method: 'post',
          url: '/monitor/protection/frost',
        }),
      )
    })

    it('should post a batch overheat-protection write and refresh', async () => {
      setupSuccessfulLogin()
      const api = await createApi()
      mockRequest
        .mockResolvedValueOnce(mockHttpResponse('', {}, 200))
        .mockResolvedValueOnce(mockHttpResponse(mockContext, {}, 200))
      await api.updateOverheatProtection({
        enabled: true,
        max: 37,
        min: 35,
        units: { ATA: ['device-1'] },
      })

      expect(mockRequest).toHaveBeenCalledWith(
        expect.objectContaining({
          data: {
            enabled: true,
            max: 37,
            min: 35,
            units: { ATA: ['device-1'] },
          },
          method: 'post',
          url: '/monitor/protection/overheat',
        }),
      )
    })

    it('should post a batch holiday-mode write and refresh', async () => {
      setupSuccessfulLogin()
      const api = await createApi()
      mockRequest
        .mockResolvedValueOnce(mockHttpResponse('', {}, 200))
        .mockResolvedValueOnce(mockHttpResponse(mockContext, {}, 200))
      await api.updateHolidayMode({
        enabled: false,
        endDate: '2026-08-05T00:00:00',
        startDate: '2026-08-01T00:00:00',
        units: { ATW: ['device-2'] },
      })

      expect(mockRequest).toHaveBeenCalledWith(
        expect.objectContaining({
          data: {
            enabled: false,
            endDate: '2026-08-05T00:00:00',
            startDate: '2026-08-01T00:00:00',
            units: { ATW: ['device-2'] },
          },
          method: 'post',
          url: '/monitor/holidaymode',
        }),
      )
    })

    it('should propagate the updateValues failure', async () => {
      setupSuccessfulLogin()
      const api = await createApi()
      mockRequest.mockRejectedValueOnce(new Error('network'))

      await expect(
        api.updateValues('device-1', { power: false }),
      ).rejects.toThrow('network')
    })

    // Post-condition contract: on a failed PUT, the server state is
    // presumed unchanged so no re-sync is issued — a failed write must
    // not cost an extra registry fetch. Sync happens only on success
    // (see `resyncs the registry after a successful updateValues`).
    it('does not resync after a failed updateValues', async () => {
      setupSuccessfulLogin()
      const onSync = vi.fn<() => Promise<void>>()
      const api = await createApi({ events: { onSyncComplete: onSync } })
      onSync.mockClear()
      mockRequest.mockClear()
      mockRequest.mockRejectedValueOnce(new Error('network'))

      await expect(
        api.updateValues('device-1', { power: false }),
      ).rejects.toThrow('network')

      expect(mockRequest).toHaveBeenCalledTimes(1)
      expect(onSync).not.toHaveBeenCalled()
    })

    // Post-condition contract: on successful PUT, the registry is
    // refreshed so downstream readers see the server-side effect of
    // the write (the PUT response does not echo device fields).
    it('resyncs the registry after a successful updateValues', async () => {
      setupSuccessfulLogin()
      const onSync = vi.fn<() => Promise<void>>()
      const api = await createApi({ events: { onSyncComplete: onSync } })
      onSync.mockClear()
      mockRequest
        .mockResolvedValueOnce(mockHttpResponse('', {}, 200))
        .mockResolvedValueOnce(mockHttpResponse(mockContext, {}, 200))
      await api.updateValues('device-1', { power: false })

      expect(onSync).toHaveBeenCalledWith(expect.objectContaining({}))
    })

    it('swallows and logs sync failures during updateValues refresh', async () => {
      setupSuccessfulLogin()
      const logger = createLogger()
      const onSync = vi.fn<() => Promise<void>>()
      const api = await createApi({
        events: { onSyncComplete: onSync },
        logger,
      })
      onSync.mockRejectedValueOnce(new Error('sync exploded'))
      mockRequest
        .mockResolvedValueOnce(mockHttpResponse('', {}, 200))
        .mockResolvedValueOnce(mockHttpResponse(mockContext, {}, 200))
      await api.updateValues('device-1', { power: false })

      expect(logger.error).toHaveBeenCalledWith(
        '[Home]',
        'LifecycleEvents.onSyncComplete callback threw — ignoring',
        expect.any(Error),
      )
    })
  })

  describe('error log', () => {
    it('should fetch device error log', async () => {
      setupSuccessfulLogin()
      const api = await createApi()
      mockRequest.mockResolvedValueOnce(mockHttpResponse(mockErrorLog, {}, 200))
      const result = await api.getErrorLog('device-1')

      expect(result).toStrictEqual({ ok: true, value: mockErrorLog })
      expect(mockRequest).toHaveBeenLastCalledWith(
        expect.objectContaining({ url: '/monitor/ataunit/device-1/errorlog' }),
      )
    })

    it('should return a typed network failure on transport error', async () => {
      setupSuccessfulLogin()
      const api = await createApi()
      mockRequest.mockRejectedValueOnce(new Error('network'))
      const result = await api.getErrorLog('device-1')

      expect(result).toMatchObject({ error: { kind: 'network' }, ok: false })
    })
  })

  describe('temperature report', () => {
    it('should fetch temperature trend summary', async () => {
      setupSuccessfulLogin()
      const api = await createApi()
      mockRequest.mockResolvedValueOnce(
        mockHttpResponse(mockReportData, {}, 200),
      )
      const result = await api.getTemperatures('device-1', {
        from: '2026-03-01',
        period: 'Hourly',
        to: '2026-03-02',
      })

      expect(result).toStrictEqual({ ok: true, value: mockReportData })
      // Instants, the `Z` included: a zoneless bound is read on the
      // unit's own clock, and the newest hours are never asked for.
      expect(mockRequest).toHaveBeenLastCalledWith(
        expect.objectContaining({
          params: {
            from: '2026-03-01T00:00:00.0000000Z',
            period: 'Hourly',
            to: '2026-03-02T00:00:00.0000000Z',
            unitId: 'device-1',
          },
          url: '/report/v1/trendsummary',
        }),
      )
    })

    it('should return a typed network failure on transport error', async () => {
      setupSuccessfulLogin()
      const api = await createApi()
      mockRequest.mockRejectedValueOnce(new Error('network'))
      const result = await api.getTemperatures('device-1', {
        from: '2026-03-01',
        period: 'Daily',
        to: '2026-03-02',
      })

      expect(result).toMatchObject({ error: { kind: 'network' }, ok: false })
    })
  })

  describe('energy consumption', () => {
    it('should fetch energy data with cumulative measure', async () => {
      setupSuccessfulLogin()
      const api = await createApi()
      mockRequest.mockResolvedValueOnce(
        mockHttpResponse(mockEnergyData, {}, 200),
      )
      const result = await api.getAtaEnergy('device-1', {
        from: '2026-03-01',
        interval: 'Hour',
        to: '2026-03-02',
      })

      expect(result).toStrictEqual({ ok: true, value: mockEnergyData })
      expect(mockRequest).toHaveBeenLastCalledWith(
        expect.objectContaining({
          params: {
            from: '2026-03-01 00:00',
            interval: 'Hour',
            measure: 'cumulative_energy_consumed_since_last_upload',
            to: '2026-03-02 00:00',
          },
          url: '/telemetry/telemetry/energy/device-1',
        }),
      )
    })

    it('should return a typed network failure on transport error', async () => {
      setupSuccessfulLogin()
      const api = await createApi()
      mockRequest.mockRejectedValueOnce(new Error('network'))
      const result = await api.getAtaEnergy('device-1', {
        from: '2026-03-01',
        interval: 'Day',
        to: '2026-03-02',
      })

      expect(result).toMatchObject({ error: { kind: 'network' }, ok: false })
    })

    // The telemetry read names its type instead of routing on the
    // registry, so an id the registry does not hold goes to the wire.
    it('asks the wire for an id the registry does not hold', async () => {
      setupSuccessfulLogin()
      const api = await createApi()
      mockRequest.mockResolvedValueOnce(
        mockHttpResponse(mockEnergyData, {}, 200),
      )
      const result = await api.getAtaEnergy('ghost', {
        from: '2026-03-01',
        interval: 'Hour',
        to: '2026-03-02',
      })

      expect(result.ok).toBe(true)
      expect(mockRequest).toHaveBeenLastCalledWith(
        expect.objectContaining({ url: '/telemetry/telemetry/energy/ghost' }),
      )
    })
  })

  describe('signal strength', () => {
    it('should fetch RSSI signal data', async () => {
      setupSuccessfulLogin()
      const api = await createApi()
      mockRequest.mockResolvedValueOnce(
        mockHttpResponse(mockSignalData, {}, 200),
      )
      const result = await api.getSignal('device-1', {
        from: '2026-03-01',
        to: '2026-03-02',
      })

      expect(result).toStrictEqual({ ok: true, value: mockSignalData })
      expect(mockRequest).toHaveBeenLastCalledWith(
        expect.objectContaining({
          params: {
            from: '2026-03-01 00:00',
            measure: 'rssi',
            to: '2026-03-02 00:00',
          },
          url: '/telemetry/telemetry/actual/device-1',
        }),
      )
    })

    it('should return a typed network failure on transport error', async () => {
      setupSuccessfulLogin()
      const api = await createApi()
      mockRequest.mockRejectedValueOnce(new Error('network'))
      const result = await api.getSignal('device-1', {
        from: '2026-03-01',
        to: '2026-03-02',
      })

      expect(result).toMatchObject({ error: { kind: 'network' }, ok: false })
    })
  })

  describe('registry routing', () => {
    it('folds an unknown id into the not-found Result variant', async () => {
      setupSuccessfulLogin()
      const api = await createApi()

      await expect(api.getErrorLog('ghost')).resolves.toStrictEqual({
        error: { entityId: 'ghost', kind: 'not-found' },
        ok: false,
      })
    })

    it('folds an unknown id into not-found on the temperature report', async () => {
      setupSuccessfulLogin()
      const api = await createApi()

      await expect(
        api.getTemperatures('ghost', {
          from: '2026-05-01',
          period: 'Daily',
          to: '2026-05-02',
        }),
      ).resolves.toStrictEqual({
        error: { entityId: 'ghost', kind: 'not-found' },
        ok: false,
      })
    })

    it('throws EntityNotFoundError from a write to an unknown id', async () => {
      setupSuccessfulLogin()
      const api = await createApi()

      await expect(api.updateValues('ghost', { power: true })).rejects.toThrow(
        EntityNotFoundError,
      )
    })
  })

  describe('atw endpoints', () => {
    it('updateValues PUTs to /monitor/atwunit/{id}', async () => {
      setupSuccessfulLogin()
      const api = await createApi()
      api.registry.syncDevices([typedHomeAtwDeviceData({ id: 'atw-1' })])
      mockRequest
        .mockResolvedValueOnce(mockHttpResponse('', {}, 200))
        .mockResolvedValueOnce(mockHttpResponse(mockContext, {}, 200))
      await api.updateValues('atw-1', { power: false, setTemperatureZone1: 20 })

      expect(mockRequest).toHaveBeenCalledWith(
        expect.objectContaining({
          data: { power: false, setTemperatureZone1: 20 },
          method: 'put',
          url: '/monitor/atwunit/atw-1',
        }),
      )
    })

    it('updateValues propagates the PUT failure', async () => {
      setupSuccessfulLogin()
      const api = await createApi()
      api.registry.syncDevices([typedHomeAtwDeviceData({ id: 'atw-1' })])
      mockRequest.mockRejectedValueOnce(new Error('network'))

      await expect(api.updateValues('atw-1', { power: false })).rejects.toThrow(
        'network',
      )
    })

    it('updateValues maps zone modes to the camelCase wire form', async () => {
      setupSuccessfulLogin()
      const api = await createApi()
      api.registry.syncDevices([typedHomeAtwDeviceData({ id: 'atw-1' })])
      mockRequest
        .mockResolvedValueOnce(mockHttpResponse('', {}, 200))
        .mockResolvedValueOnce(mockHttpResponse(mockContext, {}, 200))
      await api.updateValues('atw-1', {
        operationModeZone1: 'curve',
        operationModeZone2: 'flow_cool',
        setTemperatureZone1: 21,
      })

      expect(mockRequest).toHaveBeenCalledWith(
        expect.objectContaining({
          data: {
            operationModeZone1: 'heatCurve',
            operationModeZone2: 'coolFlowTemperature',
            setTemperatureZone1: 21,
          },
          method: 'put',
          url: '/monitor/atwunit/atw-1',
        }),
      )
    })

    it('updateValues rejects an unknown zone mode from plain JS', async () => {
      setupSuccessfulLogin()
      const api = await createApi()
      api.registry.syncDevices([typedHomeAtwDeviceData({ id: 'atw-1' })])

      await expect(
        api.updateValues('atw-1', { operationModeZone1: cast('HeatCurve') }),
      ).rejects.toThrow('Unknown ATW zone mode: HeatCurve')
    })

    it('updateValues keeps a null zone mode as an explicit clear', async () => {
      setupSuccessfulLogin()
      const api = await createApi()
      api.registry.syncDevices([typedHomeAtwDeviceData({ id: 'atw-1' })])
      mockRequest
        .mockResolvedValueOnce(mockHttpResponse('', {}, 200))
        .mockResolvedValueOnce(mockHttpResponse(mockContext, {}, 200))
      await api.updateValues('atw-1', { operationModeZone2: null, power: true })

      expect(mockRequest).toHaveBeenCalledWith(
        expect.objectContaining({
          data: { operationModeZone2: null, power: true },
          method: 'put',
          url: '/monitor/atwunit/atw-1',
        }),
      )
    })

    // The combined-energy report reads a zoneless bound as the unit's
    // own wall clock: the `Z` is what pins the instant.
    it('getAtwEnergy hits /report/v1/combined-energy with Z-pinned .NET-format dates', async () => {
      setupSuccessfulLogin()
      const api = await createApi()
      const report = homeEnergyReport({
        interval_energy_consumed: [['2026-05-01T06:00:00', 0.5]],
        interval_energy_produced: [['2026-05-01T06:00:00', 2]],
        outside_temperature: [['2026-05-01T06:00:00', null]],
      })
      mockRequest.mockResolvedValueOnce(mockHttpResponse([report], {}, 200))
      const result = await api.getAtwEnergy('atw-1', {
        from: '2026-04-30T22:00:00Z',
        period: 'Daily',
        to: '2026-05-01T22:00:00Z',
      })

      expect(result).toStrictEqual({ ok: true, value: [report] })
      expect(mockRequest).toHaveBeenLastCalledWith(
        expect.objectContaining({
          params: {
            from: '2026-04-30T22:00:00.0000000Z',
            period: 'Daily',
            to: '2026-05-01T22:00:00.0000000Z',
            unitId: 'atw-1',
          },
          url: '/report/v1/combined-energy',
        }),
      )
    })

    it('getAtwEnergy answers a validation failure for a report without datasets', async () => {
      setupSuccessfulLogin()
      const api = await createApi()
      mockRequest.mockResolvedValueOnce(
        mockHttpResponse([{ reportPeriod: 'daily' }], {}, 200),
      )
      const result = await api.getAtwEnergy('atw-1', {
        from: '2026-04-30T22:00:00Z',
        period: 'Daily',
        to: '2026-05-01T22:00:00Z',
      })

      expect(result).toMatchObject({ error: { kind: 'validation' }, ok: false })
    })

    it('getErrorLog hits /monitor/atwunit/{id}/errorlog', async () => {
      setupSuccessfulLogin()
      const api = await createApi()
      api.registry.syncDevices([typedHomeAtwDeviceData({ id: 'atw-1' })])
      mockRequest.mockResolvedValueOnce(mockHttpResponse(mockErrorLog, {}, 200))
      await api.getErrorLog('atw-1')

      expect(mockRequest).toHaveBeenLastCalledWith(
        expect.objectContaining({ url: '/monitor/atwunit/atw-1/errorlog' }),
      )
    })

    it('getTemperatures hits /report/v1/comfort-graph with .NET-format instants', async () => {
      setupSuccessfulLogin()
      const api = await createApi()
      api.registry.syncDevices([typedHomeAtwDeviceData({ id: 'atw-1' })])
      mockRequest.mockResolvedValueOnce(
        mockHttpResponse(mockReportData, {}, 200),
      )
      await api.getTemperatures('atw-1', {
        from: '2026-05-01',
        period: 'Daily',
        to: '2026-05-02',
      })

      expect(mockRequest).toHaveBeenLastCalledWith(
        expect.objectContaining({
          params: {
            from: '2026-05-01T00:00:00.0000000Z',
            period: 'Daily',
            to: '2026-05-02T00:00:00.0000000Z',
            unitId: 'atw-1',
          },
          url: '/report/v1/comfort-graph',
        }),
      )
    })

    it('getAtwInternalTemperatures hits /report/v1/internaltemperatures', async () => {
      setupSuccessfulLogin()
      const api = await createApi()
      api.registry.syncDevices([typedHomeAtwDeviceData({ id: 'atw-1' })])
      mockRequest.mockResolvedValueOnce(
        mockHttpResponse(mockReportData, {}, 200),
      )
      await api.getAtwInternalTemperatures('atw-1', {
        from: '2026-05-01',
        period: 'Hourly',
        to: '2026-05-02',
      })

      expect(mockRequest).toHaveBeenLastCalledWith(
        expect.objectContaining({ url: '/report/v1/internaltemperatures' }),
      )
    })

    it('accepts a numeric reportPeriod from comfort-graph', async () => {
      setupSuccessfulLogin()
      const api = await createApi()
      api.registry.syncDevices([typedHomeAtwDeviceData({ id: 'atw-1' })])
      mockRequest.mockResolvedValueOnce(
        mockHttpResponse(mockNumericReportData, {}, 200),
      )
      const result = await api.getTemperatures('atw-1', {
        from: '2026-05-01',
        period: 'Daily',
        to: '2026-05-02',
      })

      expect(result).toStrictEqual({ ok: true, value: mockNumericReportData })
    })
  })

  describe('auto-sync', () => {
    it('should not throw on clearSync', async () => {
      setupSuccessfulLogin()
      const api = await createApi()

      expect(() => {
        api.clearSync()
      }).not.toThrow()
    })

    it('should not throw on setSyncInterval', async () => {
      setupSuccessfulLogin()
      const api = await createApi()

      expect(() => {
        api.setSyncInterval(5)
        api.clearSync()
      }).not.toThrow()
    })

    it('should not throw when disabling sync', async () => {
      setupSuccessfulLogin()
      const api = await createApi()

      expect(() => {
        api.setSyncInterval(false)
      }).not.toThrow()
    })

    it('should not throw on dispose', async () => {
      setupSuccessfulLogin()
      const api = await createApi()

      expect(() => {
        api[Symbol.dispose]()
      }).not.toThrow()
    })

    it('should auto-sync after list()', async () => {
      vi.useFakeTimers()
      try {
        setupSuccessfulLogin()
        const api = await createApi({ syncIntervalMinutes: 1 })

        mockRequest.mockResolvedValueOnce(
          mockHttpResponse(mockContext, {}, 200),
        )
        await api.fetch()

        // Advance past the 1-minute auto-sync interval
        mockRequest.mockResolvedValueOnce(
          mockHttpResponse(mockContext, {}, 200),
        )
        await vi.advanceTimersByTimeAsync(60_001)

        expect(mockRequest).toHaveBeenLastCalledWith(
          expect.objectContaining({ url: '/context' }),
        )
      } finally {
        vi.useRealTimers()
      }
    })
  })

  describe('session expiry', () => {
    it('should re-authenticate when session is expired', async () => {
      vi.useFakeTimers()
      mockTemporalNowInstant()
      try {
        setupSuccessfulLogin()

        // Disable auto-sync so the 3601s advance below does not fire
        // the background sync timer (which authenticate→list() plans).
        const api = await createApi({ syncIntervalMinutes: false })

        expect(api.isAuthenticated()).toBe(true)

        // Advance past the 3600s token expiry
        vi.advanceTimersByTime(3601 * MS_PER_SECOND)

        // #ensureSession detects expired token, tries refresh first.
        // Refresh token call succeeds via axios.post to token endpoint.
        mockFetch.mockResolvedValueOnce(
          mockFetchResponse({
            ...homeTokenResponse,
            access_token: 'refreshed-token',
          }),
        )
        // List → #fetchContext → GET /context
        mockRequest.mockResolvedValueOnce(
          mockHttpResponse(mockContext, {}, 200),
        )
        const buildings = await api.fetch()

        expect(buildings).toStrictEqual([homeContextBuilding])
      } finally {
        vi.useRealTimers()
      }
    })

    it('should not re-authenticate when session is still valid', async () => {
      setupSuccessfulLogin()
      const api = await createApi()
      const callCountAfterLogin = mockRequest.mock.calls.length
      mockRequest.mockResolvedValueOnce(mockHttpResponse(mockContext, {}, 200))
      await api.fetch()

      expect(mockRequest).toHaveBeenCalledTimes(callCountAfterLogin + 1)
    })

    it('should treat a malformed persisted expiry as expired and reauthenticate', async () => {
      const { settingManager } = createSettingStore({
        accessToken: 'old-token',
        expiry: 'not-a-valid-iso-date',
        password: 'pass',
        refreshToken: 'old-refresh',
        username: 'user@test.com',
      })

      // #hasPersistedSession() returns true (refreshToken is set).
      // getUser() -> #fetchContext() -> #request() -> #ensureSession()
      //   -> isSessionExpired('not-a-valid-iso-date') -> true
      //   -> try refresh (refreshToken is set) -> succeeds
      //   -> #fetchContext completes with new token
      // Refresh token succeeds
      mockFetch.mockResolvedValueOnce(
        mockFetchResponse({
          ...homeTokenResponse,
          access_token: 'refreshed-token',
        }),
      )
      // GET /context succeeds
      mockRequest.mockResolvedValueOnce(mockHttpResponse(mockContext, {}, 200))

      const api = await melCloudHomeApi.create({
        baseURL: BASE_URL,
        settingManager,
        transport: mockHttpClient,
      })

      expect(api.isAuthenticated()).toBe(true)
    })
  })

  describe('reactive auth retry on 401', () => {
    it('should retry the request once after a reactive re-auth on 401', async () => {
      setupSuccessfulLogin()
      const api = await createApi()

      // First attempt rejects with 401. The reactive handler tries
      // refresh first (refreshToken is set) — that succeeds. The
      // retry dispatch then succeeds with mockContext.
      mockRequest.mockRejectedValueOnce(httpUnauthorized())
      // Refresh succeeds
      mockFetch.mockResolvedValueOnce(
        mockFetchResponse({
          ...homeTokenResponse,
          access_token: 'refreshed-after-401',
        }),
      )
      // Retry dispatch
      mockRequest.mockResolvedValueOnce(mockHttpResponse(mockContext, {}, 200))
      const buildings = await api.fetch()

      expect(buildings).toStrictEqual([homeContextBuilding])
    })

    it('should fall back to full re-auth when refresh fails on 401', async () => {
      setupSuccessfulLogin()
      const api = await createApi()

      // 401 triggers reactive retry. Refresh token fails, so the handler
      // clears the session and attempts full re-authentication, which
      // succeeds. The retried dispatch then returns mockContext.
      mockRequest.mockRejectedValueOnce(httpUnauthorized())
      // Refresh fails
      mockFetch.mockRejectedValueOnce(new Error('refresh failed'))
      // Full re-auth succeeds
      setupSuccessfulLogin()
      // Retry dispatch after re-auth
      mockRequest.mockResolvedValueOnce(mockHttpResponse(mockContext, {}, 200))
      const buildings = await api.fetch()

      expect(buildings).toStrictEqual([homeContextBuilding])
    })

    // A renewal that fails says something of the grant only when the
    // token endpoint REFUSED it. A server error, a throttle, a transport
    // failure and the host's own abort say nothing: the session stays as
    // it was, for the next request to renew. Until 63.0.0 any failed
    // renewal after a 401 cleared the session, and with no credentials
    // behind it that was a session lost for good over a grant nobody
    // had refused.
    describe('a renewal that fails after a 401', () => {
      it.each([
        {
          what: 'a server error',
          stage: (): void => {
            mockFetch.mockResolvedValueOnce(mockFetchResponse({}, {}, 503))
          },
        },
        {
          what: 'a throttle',
          stage: (): void => {
            mockFetch.mockResolvedValueOnce(mockFetchResponse({}, {}, 429))
          },
        },
        {
          what: 'a transport failure',
          stage: (): void => {
            mockFetch.mockRejectedValueOnce(new TypeError('fetch failed'))
          },
        },
        {
          // The words of workerd for a connection refused or lost.
          what: 'a transport failure in other words',
          stage: (): void => {
            mockFetch.mockRejectedValueOnce(
              new Error('Network connection lost.'),
            )
          },
        },
        {
          what: 'an answer cut while it is read',
          stage: (): void => {
            mockFetch.mockResolvedValueOnce(cutAnswer())
          },
        },
        {
          what: 'a page that is no token response',
          stage: (): void => {
            mockFetch.mockResolvedValueOnce(
              new Response('<html>Service unavailable</html>'),
            )
          },
        },
        ...[403, 408, 501, 522].map((status) => ({
          what: `a ${String(status)} the token endpoint does not refuse with`,
          stage: (): void => {
            mockFetch.mockResolvedValueOnce(mockFetchResponse({}, {}, status))
          },
        })),
      ])(
        'should keep the session when the renewal meets $what',
        async ({ stage }) => {
          const { api, onAuthenticationLost, settingManager } =
            await openRenewableSession()
          stage()

          await expect(api.fetch()).resolves.toStrictEqual([])

          expect(api.isAuthenticated()).toBe(true)
          expect(settingManager.get('refreshToken')).toBe('persisted-refresh')
          expect(settingManager.get('accessToken')).toBe('persisted-token')
          expect(onAuthenticationLost).not.toHaveBeenCalled()
        },
      )

      it('should keep the session when the host gives up during the renewal', async () => {
        const controller = new AbortController()
        const { api, onAuthenticationLost, settingManager } =
          await openRenewableSession({ abortSignal: controller.signal })
        mockFetch.mockImplementationOnce(async () => {
          controller.abort(new Error('the host gave up'))
          await Promise.resolve()
          throw new Error('the host gave up')
        })

        await expect(api.fetch()).resolves.toStrictEqual([])

        expect(settingManager.get('refreshToken')).toBe('persisted-refresh')
        expect(settingManager.get('renewalBackoffUntil')).toBeNull()
        expect(onAuthenticationLost).not.toHaveBeenCalled()
      })

      // The host gave up: no request is to leave on its behalf, and a
      // sign-in made on a signal that has fired fails before it is sent,
      // booking a pause on sign-ins for a sign-in nobody made.
      it('should neither sign in nor pause sign-ins once the host has given up during the renewal', async () => {
        const controller = new AbortController()
        const { settingManager } = persistedSessionStore()
        mockRequest.mockResolvedValueOnce(
          mockHttpResponse(mockContext, {}, 200),
        )
        const api = await melCloudHomeApi.create({
          abortSignal: controller.signal,
          baseURL: BASE_URL,
          settingManager,
          transport: mockHttpClient,
        })
        mockRequest.mockRejectedValueOnce(httpUnauthorized())
        mockFetch.mockImplementationOnce(async () => {
          controller.abort(new Error('the host gave up'))
          await Promise.resolve()
          throw new Error('the host gave up')
        })

        await expect(api.fetch()).resolves.toStrictEqual([])

        expect({
          loginBackoffUntil: settingManager.get('loginBackoffUntil'),
          refreshToken: settingManager.get('refreshToken'),
          signIns: countSignIns(),
        }).toStrictEqual({
          loginBackoffUntil: null,
          refreshToken: 'persisted-refresh',
          signIns: 0,
        })
      })

      it('should neither sign in nor pause sign-ins once the host has given up during a renewal ahead of a request', async () => {
        const controller = new AbortController()
        const { settingManager } = createSettingStore({
          accessToken: 'expired-token',
          expiry: Temporal.Now.instant().subtract({ minutes: 1 }).toString(),
          password: 'pass',
          refreshToken: 'persisted-refresh',
          username: 'user@test.com',
        })
        mockFetch.mockImplementationOnce(async () => {
          controller.abort(new Error('the host gave up'))
          await Promise.resolve()
          throw new Error('the host gave up')
        })
        mockRequest.mockRejectedValue(new Error('the host gave up'))

        const api = await melCloudHomeApi.create({
          abortSignal: controller.signal,
          baseURL: BASE_URL,
          settingManager,
          transport: mockHttpClient,
        })

        expect({
          isAuthenticated: api.isAuthenticated(),
          loginBackoffUntil: settingManager.get('loginBackoffUntil'),
          signIns: countSignIns(),
        }).toStrictEqual({
          isAuthenticated: true,
          loginBackoffUntil: null,
          signIns: 0,
        })
      })

      // The token endpoint's own refusals (RFC 6749, section 5.2): a 400
      // for a grant it holds invalid, a 401 for a client it does not know.
      it.each([
        { error: 'invalid_grant', status: 400 },
        { error: 'invalid_client', status: 401 },
      ])(
        'should end the session when the renewal is refused with a $status',
        async ({ error, status }) => {
          const { api, onAuthenticationLost, settingManager } =
            await openRenewableSession()
          mockFetch.mockResolvedValueOnce(
            mockFetchResponse({ error }, {}, status),
          )

          await expect(api.fetch()).resolves.toStrictEqual([])

          expect(api.isAuthenticated()).toBe(false)
          expect(settingManager.get('refreshToken')).toBe('')
          expect(onAuthenticationLost).toHaveBeenCalledTimes(1)
        },
      )

      // A grant kept is renewed again, once the token endpoint has had
      // the time it asked for: a minute when it named none, as long as
      // it asked otherwise, two hours at most. Meanwhile no request asks
      // it again, whatever the requests that come.
      it.each([
        { answer: { status: 503 }, asked: 'nothing', pausedMs: MS_PER_MINUTE },
        {
          answer: { headers: { 'retry-after': '3600' }, status: 429 },
          asked: 'an hour',
          pausedMs: MS_PER_HOUR,
        },
        {
          answer: { headers: { 'retry-after': '86400' }, status: 429 },
          asked: 'a day',
          pausedMs: 2 * MS_PER_HOUR,
        },
        {
          answer: { headers: { 'retry-after': 'soon' }, status: 503 },
          asked: 'something unreadable',
          pausedMs: MS_PER_MINUTE,
        },
        {
          // No pause at all is not one to take at its word: the next
          // request would ask again.
          answer: { headers: { 'retry-after': '0' }, status: 503 },
          asked: 'no pause',
          pausedMs: MS_PER_MINUTE,
        },
        {
          // Delta-seconds are whole: a fraction is no pause Temporal holds.
          answer: { headers: { 'retry-after': '1.5' }, status: 503 },
          asked: 'a fraction of a second',
          pausedMs: MS_PER_MINUTE,
        },
      ])(
        'should leave the token endpoint alone for $pausedMs ms when it asked for $asked',
        async ({ answer: { headers = {}, status }, pausedMs }) => {
          vi.useFakeTimers()
          mockTemporalNowInstant()
          try {
            const { api, settingManager } = await openRenewableSession()
            // The access token outlives the pause: only the 401s renew.
            settingManager.set(
              'expiry',
              Temporal.Now.instant().add({ hours: 24 }).toString(),
            )
            mockFetch.mockResolvedValueOnce(
              mockFetchResponse({}, headers, status),
            )
            await api.fetch()
            vi.advanceTimersByTime(pausedMs - MS_PER_SECOND)
            mockRequest.mockRejectedValueOnce(httpUnauthorized())
            await api.fetch()

            expect(countTokenCalls()).toBe(1)

            vi.advanceTimersByTime(MS_PER_SECOND)
            mockRequest.mockRejectedValueOnce(httpUnauthorized())
            mockFetch.mockResolvedValueOnce(
              mockFetchResponse({
                ...homeTokenResponse,
                access_token: 'renewed-later',
              }),
            )
            mockRequest.mockResolvedValueOnce(
              mockHttpResponse(mockContext, {}, 200),
            )

            await expect(api.fetch()).resolves.toStrictEqual([
              homeContextBuilding,
            ])

            expect(settingManager.get('accessToken')).toBe('renewed-later')
            expect(countTokenCalls()).toBe(2)
            expect(settingManager.get('renewalBackoffUntil')).toBe('')
          } finally {
            vi.mocked(Temporal.Now.instant).mockRestore()
            vi.useRealTimers()
          }
        },
      )

      it('should say for how long it leaves the token endpoint alone', async () => {
        const logger = createLogger()
        const { api } = await openRenewableSession({ logger })
        mockFetch.mockResolvedValueOnce(
          mockFetchResponse({}, { 'retry-after': '90' }, 429),
        )

        await api.fetch()

        expect(logger.log).toHaveBeenCalledWith(
          '[Home]',
          'Token renewals paused for 1 minute, 30 seconds',
        )
      })

      // An access token past its expiry is renewed ahead of each request:
      // without the pause, every request asked again, then once more on
      // its 401.
      it('should ask the token endpoint once, not at every request, for a session past its expiry', async () => {
        const { settingManager } = createSettingStore({
          accessToken: 'expired-token',
          expiry: Temporal.Now.instant().subtract({ hours: 1 }).toString(),
          refreshToken: 'persisted-refresh',
        })
        mockFetch.mockResolvedValue(
          mockFetchResponse({}, { 'retry-after': '3600' }, 429),
        )
        mockRequest.mockRejectedValue(httpUnauthorized())
        const api = await melCloudHomeApi.create({
          baseURL: BASE_URL,
          settingManager,
          transport: mockHttpClient,
        })

        await api.fetch()
        await api.fetch()
        await api.fetch()

        expect(countTokenCalls()).toBe(1)
        expect(api.isAuthenticated()).toBe(true)
      })

      // A host whose client lives one request reads the pause from what
      // the previous client stored.
      it('should hold the pause for the next client over the same settings', async () => {
        const { api, settingManager } = await openRenewableSession()
        mockFetch.mockResolvedValueOnce(mockFetchResponse({}, {}, 503))
        await api.fetch()
        api[Symbol.dispose]()
        mockRequest.mockRejectedValueOnce(httpUnauthorized())

        const next = await melCloudHomeApi.create({
          baseURL: BASE_URL,
          settingManager,
          transport: mockHttpClient,
        })

        expect(countTokenCalls()).toBe(1)
        expect(next.isAuthenticated()).toBe(true)
      })

      it('should lift the pause with the session it belonged to', async () => {
        const { api, settingManager } = await openRenewableSession()
        mockFetch.mockResolvedValueOnce(mockFetchResponse({}, {}, 503))
        await api.fetch()

        expect(settingManager.get('renewalBackoffUntil')).not.toBeNull()

        api.logOut()

        expect(settingManager.get('renewalBackoffUntil')).toBe('')
      })

      // A sign-out ends the session the renewal was asked for: what the
      // token endpoint answers after it brings nothing back. The renewal
      // made ahead of a request is the one no guard of the core covers.
      it('should stay signed out when a renewal lands after the sign-out', async () => {
        const { settingManager } = createSettingStore({
          accessToken: 'persisted-token',
          expiry: Temporal.Now.instant().add({ hours: 1 }).toString(),
          refreshToken: 'persisted-refresh',
        })
        mockRequest.mockResolvedValueOnce(
          mockHttpResponse(mockContext, {}, 200),
        )
        const api = await melCloudHomeApi.create({
          baseURL: BASE_URL,
          settingManager,
          transport: mockHttpClient,
        })
        // The hour has passed: the access token is due for renewal.
        settingManager.set(
          'expiry',
          Temporal.Now.instant().subtract({ minutes: 1 }).toString(),
        )
        const { answer, asked } = holdTokenEndpoint()
        mockRequest.mockResolvedValueOnce(mockHttpResponse({}, {}, 200))
        const read = api.getAtaEnergy('device-1', {
          from: '2026-08-01T00:00:00Z',
          interval: 'Day',
          to: '2026-08-02T00:00:00Z',
        })
        await asked
        api.logOut()
        answer(
          mockFetchResponse({
            ...homeTokenResponse,
            access_token: 'renewed-too-late',
          }),
        )

        await read

        expect(api.isAuthenticated()).toBe(false)
        expect(settingManager.get('accessToken')).toBe('')
        expect(settingManager.get('refreshToken')).toBe('')
      })

      // A session that ended while its renewal was in flight (refused
      // elsewhere) is signed back in from the credentials still stored,
      // ahead of the request, as one that ended before it would be.
      it('should sign back in when the session ended while it was being renewed', async () => {
        const { settingManager } = persistedSessionStore()
        mockRequest.mockResolvedValueOnce(
          mockHttpResponse(mockContext, {}, 200),
        )
        const api = await melCloudHomeApi.create({
          baseURL: BASE_URL,
          settingManager,
          transport: mockHttpClient,
        })
        settingManager.set(
          'expiry',
          Temporal.Now.instant().subtract({ minutes: 1 }).toString(),
        )
        const { answer, asked } = holdTokenEndpoint()
        setupSuccessfulLogin()
        mockRequest.mockResolvedValueOnce(mockHttpResponse({}, {}, 200))
        const read = api.getAtaEnergy('device-1', {
          from: '2026-08-01T00:00:00Z',
          interval: 'Day',
          to: '2026-08-02T00:00:00Z',
        })
        await asked
        settingManager.set('accessToken', '')
        settingManager.set('refreshToken', '')
        answer(
          mockFetchResponse({
            ...homeTokenResponse,
            access_token: 'renewed-too-late',
          }),
        )
        await read

        expect(countSignIns()).toBe(1)
        expect(settingManager.get('accessToken')).not.toBe('renewed-too-late')
      })

      // The grant may change hands while the token endpoint answers (a
      // sign-in, another renewal): what it says of the grant left behind
      // neither replaces nor ends the session that replaced it.
      it.each([
        {
          outcome: 'renewed',
          answer: (): Response =>
            mockFetchResponse({
              ...homeTokenResponse,
              access_token: 'renewed-stale',
            }),
        },
        {
          outcome: 'refused',
          answer: (): Response =>
            mockFetchResponse({ error: 'invalid_grant' }, {}, 400),
        },
      ])(
        'should keep the session that replaced a grant $outcome meanwhile',
        async ({ answer: respond }) => {
          const { api, onAuthenticationLost, settingManager } =
            await openRenewableSession()
          const { answer, asked } = holdTokenEndpoint()
          const read = api.fetch()
          await asked
          settingManager.set('accessToken', 'replacing-token')
          settingManager.set('refreshToken', 'replacing-refresh')
          mockRequest.mockResolvedValueOnce(
            mockHttpResponse(mockContext, {}, 200),
          )
          answer(respond())

          await expect(read).resolves.toStrictEqual([homeContextBuilding])

          expect({
            accessToken: settingManager.get('accessToken'),
            refreshToken: settingManager.get('refreshToken'),
          }).toStrictEqual({
            accessToken: 'replacing-token',
            refreshToken: 'replacing-refresh',
          })
          expect(onAuthenticationLost).not.toHaveBeenCalled()
        },
      )
    })

    it('should not retry when the retry budget is already consumed', async () => {
      setupSuccessfulLogin()
      const api = await createApi()

      // First 401: retry budget consumed, refresh succeeds, retry succeeds.
      // Second 401 in the same retry window: no reauth, list() returns [].
      mockRequest.mockRejectedValueOnce(httpUnauthorized())
      // Refresh succeeds
      mockFetch.mockResolvedValueOnce(
        mockFetchResponse({
          ...homeTokenResponse,
          access_token: 'refreshed-after-401',
        }),
      )
      // Retry dispatch
      mockRequest.mockResolvedValueOnce(mockHttpResponse(mockContext, {}, 200))
      await api.fetch()

      mockRequest.mockRejectedValueOnce(httpUnauthorized())
      const second = await api.fetch()

      expect(second).toStrictEqual([])
    })

    it('should not trigger reactive retry during the OIDC flow', async () => {
      // PAR request fails with a 401. `resumeSession()` (called from
      // `initialize()`) catches and logs it; no session is established.
      // The refusal is a known failure, so the line names its cause
      // chain — the narrowed `AuthenticationError`, then the refused
      // `HttpError` — and carries no error object.
      const logger = createLogger()
      mockFetch.mockRejectedValueOnce(httpUnauthorized())
      const api = await melCloudHomeApi.create({
        baseURL: BASE_URL,
        logger,
        password: 'pass',
        transport: mockHttpClient,
        username: 'user@test.com',
      })

      expect(api.isAuthenticated()).toBe(false)
      expect(logger.error).toHaveBeenCalledWith(
        '[Home]',
        'Session resume failed: AuthenticationError: MELCloud rejected the credentials — caused by HttpError: Unauthorized',
      )
    })

    it('should surface the original 401 when reactive reauth fails', async () => {
      setupSuccessfulLogin()
      const api = await createApi()

      // 401 on list -> reactive retry -> resumeSession() itself fails
      // (PAR rejects). `resumeSession()` returns false, so `retryAuth`
      // returns null and the original 401 propagates until list()'s
      // own catch swallows it and resolves to [].
      mockRequest.mockRejectedValueOnce(httpUnauthorized())
      mockFetch.mockRejectedValueOnce(new Error('PAR failed'))
      const buildings = await api.fetch()

      expect(buildings).toStrictEqual([])
    })

    it('throws a descriptive error when the PAR endpoint returns a non-2xx status', async () => {
      mockFetch.mockResolvedValueOnce(
        mockFetchResponse({ error: 'denied' }, {}, 500),
      )
      const api = await melCloudHomeApi.create({
        baseURL: BASE_URL,
        transport: mockHttpClient,
      })

      await expect(
        api.authenticate({ password: 'pass', username: 'user@test.com' }),
      ).rejects.toThrow(/failed with status 500/v)
    })

    it('should not retry on non-401 errors', async () => {
      setupSuccessfulLogin()
      const api = await createApi()

      mockRequest.mockRejectedValueOnce(
        Object.assign(new Error('Server Error'), {
          config: { url: '/context' },
          isAxiosError: true,
          response: {
            config: { url: '/context' },
            data: undefined,
            headers: {},
            status: 500,
          },
        }),
      )
      const buildings = await api.fetch()

      expect(buildings).toStrictEqual([])
    })
  })

  describe('redirect handling', () => {
    it('should stop on too many redirects', async () => {
      // PAR succeeds
      mockFetch.mockResolvedValueOnce(
        mockFetchResponse({ request_uri: 'urn:test' }),
      )
      // 21 redirects to exhaust the limit
      Array.from({ length: 21 }, (_unused, index) =>
        mockFetch.mockResolvedValueOnce(
          mockFetchResponse(
            '',
            { location: `${AUTH_BASE}/redirect-${String(index)}` },
            302,
          ),
        ),
      )
      const logger = createLogger()
      const onAuthenticationLost = vi.fn<() => void>()
      const api = await createApi({ events: { onAuthenticationLost }, logger })

      expect(api.isAuthenticated()).toBe(false)
      // The loop ran before the credential POST, so nothing was refused:
      // the resume is retried a minute later and no loss is announced
      // (api-core 2.4.0).
      expect(logger.error).toHaveBeenCalledWith(
        '[Home]',
        'Session resume failed, retried every minute:',
        matchObject({
          message: cast(expect.stringContaining('Too many redirects')),
        }),
      )
      expect(onAuthenticationLost).not.toHaveBeenCalled()
    })

    it('should treat a 302 with no location header as an empty redirect', async () => {
      // PAR succeeds
      mockFetch.mockResolvedValueOnce(
        mockFetchResponse({ request_uri: 'urn:test' }),
      )
      // First redirect has a location, second 302 has no location header
      mockFetch
        .mockResolvedValueOnce(
          mockFetchResponse('', { location: `${AUTH_BASE}/step1` }, 302),
        )
        .mockResolvedValueOnce(mockFetchResponse('', {}, 302))

        // The empty location resolves relative to current URL, producing an
        // invalid redirect that eventually loops back to a page with no form.
        .mockResolvedValueOnce(
          mockFetchResponse('<html>no form here</html>', {}, 200),
        )
      const logger = createLogger()
      const api = await melCloudHomeApi.create({
        baseURL: BASE_URL,
        logger,
        password: 'pass',
        transport: mockHttpClient,
        username: 'user@test.com',
      })

      expect(api.isAuthenticated()).toBe(false)
    })

    it('should resolve relative redirect URLs', async () => {
      // PAR succeeds
      mockFetch.mockResolvedValueOnce(
        mockFetchResponse({ request_uri: 'urn:test' }),
      )
      mockFetch
        .mockResolvedValueOnce(
          mockFetchResponse(
            '',
            { location: `${AUTH_BASE}/auth-redirect` },
            302,
          ),
        )
        .mockResolvedValueOnce(
          mockFetchResponse('', { location: '/relative-path' }, 302),
        )
        .mockResolvedValueOnce(
          mockFetchResponse(
            '',
            { location: `${COGNITO}/login?client_id=test` },
            302,
          ),
        )
        .mockResolvedValueOnce(
          mockFetchResponse(
            homeCognitoLoginPage(`${COGNITO}/login?client_id=test`),
            {},
            200,
          ),
        )
        // Credential POST
        .mockResolvedValueOnce(
          mockFetchResponse(
            '',
            {
              location:
                'https://auth.melcloudhome.com/signin-oidc-meu?code=x&state=y',
            },
            302,
          ),
        )
        // Callback chain -> melcloudhome://
        .mockResolvedValueOnce(
          mockFetchResponse(
            '',
            { location: 'melcloudhome://?code=auth-code&state=y' },
            302,
          ),
        )
      // Token exchange
      mockFetch.mockResolvedValueOnce(mockFetchResponse(homeTokenResponse))
      // GET /context
      mockRequest.mockResolvedValueOnce(mockHttpResponse(mockContext, {}, 200))

      const api = await createApi()

      expect(api.isAuthenticated()).toBe(true)
      expect(mockFetch).toHaveBeenCalledWith(
        `${AUTH_BASE}/relative-path`,
        expect.anything(),
      )
    })

    it('should follow meta http-equiv refresh redirects', async () => {
      // PAR succeeds
      mockFetch.mockResolvedValueOnce(
        mockFetchResponse({ request_uri: 'urn:test' }),
      )
      mockFetch
        .mockResolvedValueOnce(
          mockFetchResponse(homeCognitoLoginPage(), {}, 200),
        )
        // Credential POST
        .mockResolvedValueOnce(
          mockFetchResponse(
            '',
            { location: 'https://auth.melcloudhome.com/callback?code=x' },
            302,
          ),
        )
        // IS callback → /Redirect page with meta refresh
        .mockResolvedValueOnce(
          mockFetchResponse(
            '',
            { location: '/Redirect?RedirectUri=%2Fconnect%2Fauthorize' },
            302,
          ),
        )
        .mockResolvedValueOnce(
          mockFetchResponse(
            '<meta http-equiv="refresh" content="0;url=/connect/authorize/callback?client_id=homemobile&amp;request_uri=urn:test">',
            {},
            200,
          ),
        )
        // Following the meta refresh URL → final redirect to melcloudhome://
        .mockResolvedValueOnce(
          mockFetchResponse(
            '',
            { location: 'melcloudhome://?code=auth-code&state=y' },
            302,
          ),
        )
      // Token exchange
      mockFetch.mockResolvedValueOnce(mockFetchResponse(homeTokenResponse))
      // GET /context
      mockRequest.mockResolvedValueOnce(mockHttpResponse(mockContext, {}, 200))

      const api = await createApi()

      expect(api.isAuthenticated()).toBe(true)
    })
  })

  describe('background session resume', () => {
    it('should resolve create() without awaiting the session restore', async () => {
      expect.assertions(1)

      // A login chain that never resolves: create() must not depend on it.
      mockFetch.mockReturnValue(
        new Promise<never>(() => {
          // Pending forever
        }),
      )
      const api = await melCloudHomeApi.create({
        baseURL: BASE_URL,
        logger: createLogger(),
        password: 'pass',
        shouldResumeSessionInBackground: true,
        transport: mockHttpClient,
        username: 'user@test.com',
      })

      expect(api.isAuthenticated()).toBe(false)
    })

    it('should complete the restore in the background', async () => {
      expect.assertions(1)

      setupSuccessfulLogin()
      const api = await melCloudHomeApi.create({
        baseURL: BASE_URL,
        logger: createLogger(),
        password: 'pass',
        shouldResumeSessionInBackground: true,
        transport: mockHttpClient,
        username: 'user@test.com',
      })

      await vi.waitFor(() => {
        if (!api.isAuthenticated()) {
          throw new Error('session restore still pending')
        }
      })

      expect(api.isAuthenticated()).toBe(true)
    })

    it('should log a background restore rejection without propagating', async () => {
      expect.assertions(1)

      setupSuccessfulLogin()
      const logger = createLogger()
      const api = await melCloudHomeApi.create({
        baseURL: BASE_URL,
        logger,
        password: 'pass',
        transport: mockHttpClient,
        username: 'user@test.com',
      })
      vi.spyOn(api, 'initialize').mockRejectedValue(new Error('boom'))

      await api.start(true)

      await vi.waitFor(() => {
        if (vi.mocked(logger.error).mock.calls.length === 0) {
          throw new Error('not logged yet')
        }
      })

      expect(logger.error).toHaveBeenCalledWith(
        '[Home]',
        'Background session resume failed:',
        expect.objectContaining({ message: 'boom' }),
      )
    })
  })

  describe('form parsing', () => {
    // PAR, the login page, then what follows the credential POST.
    const stageSubmission = (
      responses: readonly {
        readonly body: string
        readonly headers: Record<string, string>
        readonly status: number
      }[],
    ): void => {
      mockFetch
        .mockResolvedValueOnce(mockFetchResponse({ request_uri: 'urn:test' }))
        .mockResolvedValueOnce(
          mockFetchResponse(homeCognitoLoginPage(), {}, 200),
        )
      for (const { body, headers, status } of responses) {
        mockFetch.mockResolvedValueOnce(
          mockFetchResponse(body, headers, status),
        )
      }
    }

    // Same classification mechanism, different refusal shapes: each row
    // stages what follows the credential POST and pins the resulting
    // AuthenticationError message.
    it.each([
      {
        message:
          'MELCloud Home rejected the sign-in: Incorrect username or password.',
        scenario: 'a refused submission with the Cognito reason',
        submissionResponses: [
          // Credential POST: re-rendered login page, no redirect
          {
            body: '<p id="errorMessage" class="errorMessage">Incorrect username or password.</p>',
            headers: {},
            status: 200,
          },
        ],
      },
      {
        message:
          'No authorization code in callback (landed on melcloudhome://; error=access_denied; User is disabled)',
        scenario: 'a code-less callback with its landing details',
        submissionResponses: [
          // Credential POST → redirect to the callback
          {
            body: '',
            headers: {
              location:
                'https://auth.melcloudhome.com/signin-oidc-meu?state=xyz',
            },
            status: 302,
          },
          // Callback chain ends without a code but with the OIDC error
          {
            body: "<script>window.location='melcloudhome://?error=access_denied&amp;error_description=User is disabled'</script>",
            headers: {},
            status: 200,
          },
        ],
      },
      // The shape every refusal reported from the field has had (three
      // com.melcloud reports of November 2026): the submission goes BACK
      // to Cognito's own login page, which holds the reason.
      {
        message:
          'MELCloud Home rejected the sign-in: Incorrect username or password.',
        scenario: 'a submission sent back to the login page',
        submissionResponses: [
          {
            body: '',
            headers: { location: '/login?client_id=test&state=abc' },
            status: 302,
          },
          {
            body: `<p class="errorMessage-customizable">
              Incorrect username or password.
            </p>${homeCognitoLoginPage()}`,
            headers: {},
            status: 401,
          },
        ],
      },
      {
        message:
          'No authorization code in callback (landed on https://auth.melcloudhome.com/signin-oidc-meu; error=access_denied; User is disabled)',
        scenario: 'a refusal whose page fails with a 500',
        submissionResponses: [
          {
            body: '',
            headers: {
              location:
                'https://auth.melcloudhome.com/signin-oidc-meu?error=access_denied&error_description=User is disabled',
            },
            status: 302,
          },
          { body: '', headers: {}, status: 500 },
        ],
      },
      {
        message:
          'MELCloud Home rejected the sign-in: No account for ****** here.',
        scenario: 'a reason past an empty element, its address blanked',
        submissionResponses: [
          {
            body: `<div id="errorMessage" class="errorMessage-customizable"></div>
              <p class="errorMessage-customizable">
                No account for user@test.com
                here.
              </p>`,
            headers: {},
            status: 200,
          },
        ],
      },
      {
        message:
          'No authorization code in callback (landed on https://live-melcloudhome.auth.eu-west-1.amazoncognito.com/login)',
        scenario: 'a login page that gives no reason',
        submissionResponses: [
          {
            body: '',
            headers: { location: '/login?client_id=test&state=abc' },
            status: 302,
          },
          { body: homeCognitoLoginPage(), headers: {}, status: 401 },
        ],
      },
    ])(
      'should classify $scenario',
      async ({ message, submissionResponses }) => {
        stageSubmission(submissionResponses)
        const logger = createLogger()
        const api = await melCloudHomeApi.create({
          baseURL: BASE_URL,
          logger,
          password: 'pass',
          transport: mockHttpClient,
          username: 'user@test.com',
        })

        expect(api.isAuthenticated()).toBe(false)
        // A classified refusal is one line: label, class, message — no
        // error object, no stack.
        expect(logger.error).toHaveBeenCalledWith(
          '[Home]',
          `Session resume failed: AuthenticationError: ${message}`,
        )
      },
    )

    // Amazon Cognito locks a user out for up to about fifteen minutes
    // after five wrong passwords and words it apart: the pair may be the
    // right one, so nothing is parked and nobody is told to sign in again.
    it.each([
      {
        scenario: 'on the login page',
        submissionResponses: [
          {
            body: '',
            headers: { location: '/login?client_id=test&state=abc' },
            status: 302,
          },
          {
            body: '<p class="errorMessage-customizable">Password attempts exceeded</p>',
            headers: {},
            status: 401,
          },
        ],
      },
      {
        scenario: 'on a page whose status says less',
        submissionResponses: [
          {
            body: '<p class="errorMessage-customizable">Attempt limit exceeded, please try after some time.</p>',
            headers: {},
            status: 429,
          },
        ],
      },
      {
        scenario: 'in the callback',
        submissionResponses: [
          {
            body: '',
            headers: {
              location:
                'melcloudhome://?error=access_denied&error_description=Password attempts exceeded',
            },
            status: 302,
          },
        ],
      },
    ])(
      'should read a lockout worded $scenario as a throttle',
      async ({ submissionResponses }) => {
        stageSubmission(submissionResponses)
        const logger = createLogger()
        const onAuthenticationLost = vi.fn<() => void>()

        const api = await createApi({
          events: { onAuthenticationLost },
          logger,
        })

        expect(api.isAuthenticated()).toBe(false)
        expect(logger.error).toHaveBeenCalledWith(
          '[Home]',
          expect.stringMatching(
            /^Session resume failed: AuthenticationThrottledError: .*(?:Password attempts|Attempt limit) exceeded/v,
          ),
        )
        expect(logger.error).toHaveBeenCalledWith(
          '[Home]',
          'Automatic sign-ins paused for 15 minutes after a rejected login',
        )
        expect(onAuthenticationLost).not.toHaveBeenCalled()
      },
    )

    // A page the server cannot serve for now says nothing of the pair.
    // Read as a refusal, it told the user of a wrong password, parked the
    // stored pair and announced the session lost, over an outage.
    it.each([
      {
        page: 'https://live-melcloudhome.auth.eu-west-1.amazoncognito.com/login',
        scenario: 'the submission',
        submissionResponses: [
          { body: 'user@test.com', headers: {}, status: 503 },
        ],
      },
      {
        page: 'https://live-melcloudhome.auth.eu-west-1.amazoncognito.com/login',
        scenario: 'the submission, timed out',
        submissionResponses: [
          { body: 'user@test.com', headers: {}, status: 504 },
        ],
      },
      {
        page: 'https://auth.melcloudhome.com/ExternalLogin/Callback',
        scenario: 'the callback chain',
        submissionResponses: [
          {
            body: '',
            headers: {
              location:
                'https://auth.melcloudhome.com/signin-oidc-meu?code=abc&state=xyz',
            },
            status: 302,
          },
          {
            body: '',
            headers: { location: '/ExternalLogin/Callback' },
            status: 302,
          },
          { body: 'user@test.com', headers: {}, status: 502 },
        ],
      },
    ])(
      'should not read a temporary fault on $scenario as a refusal',
      async ({ page, submissionResponses }) => {
        stageSubmission(submissionResponses)
        const logger = createLogger()
        const onAuthenticationLost = vi.fn<() => void>()

        const api = await createApi({
          events: { onAuthenticationLost },
          logger,
        })

        expect(api.isAuthenticated()).toBe(false)
        // The page it stopped at, never the flow's own query nor a body
        // that may echo the address typed.
        expect(logger.error).toHaveBeenCalledWith(
          '[Home]',
          `Session resume failed, retried every minute: HttpError: Request to ${page} failed with status ${String(submissionResponses.at(-1)?.status)}`,
        )
        expect(onAuthenticationLost).not.toHaveBeenCalled()
      },
    )

    // The caller holds the error: a page of the sign-in may echo the
    // address typed into it, and the query is the flow's own state.
    it('should keep the page and the query out of a temporary fault', async () => {
      const api = await createApi({ password: '', username: '' })
      stageSubmission([{ body: 'user@test.com', headers: {}, status: 503 }])

      await expect(
        api.authenticate({ password: 'pass', username: 'user@test.com' }),
      ).rejects.toMatchObject({
        config: {
          url: 'https://live-melcloudhome.auth.eu-west-1.amazoncognito.com/login',
        },
        response: { data: '', status: 503 },
      })
    })

    it('should read a 429 on the submission as a throttle', async () => {
      const { AuthenticationThrottledError } =
        await import('../../src/errors/index.ts')
      const api = await createApi({ password: '', username: '' })
      stageSubmission([{ body: '', headers: {}, status: 429 }])

      await expect(
        api.authenticate({ password: 'pass', username: 'user@test.com' }),
      ).rejects.toThrow(AuthenticationThrottledError)
    })

    it('should throw when form action is missing', async () => {
      // PAR succeeds
      mockFetch.mockResolvedValueOnce(
        mockFetchResponse({ request_uri: 'urn:test' }),
      )
      // Redirect chain lands on a page with no form
      mockFetch.mockResolvedValueOnce(
        mockFetchResponse('<html>no form here</html>', {}, 200),
      )
      const logger = createLogger()
      const onAuthenticationLost = vi.fn<() => void>()
      const api = await createApi({ events: { onAuthenticationLost }, logger })

      expect(api.isAuthenticated()).toBe(false)
      // The page came before the credential POST — an outage page or a
      // changed login page, never a verdict on the pair: retried a minute
      // later, no loss announced.
      expect(logger.error).toHaveBeenCalledWith(
        '[Home]',
        'Session resume failed, retried every minute:',
        expect.any(Error),
      )
      expect(onAuthenticationLost).not.toHaveBeenCalled()
    })

    it('should prefix relative form action with Cognito authority', async () => {
      // PAR succeeds
      mockFetch.mockResolvedValueOnce(
        mockFetchResponse({ request_uri: 'urn:test' }),
      )
      // Directly to login page (no redirects before)
      mockFetch
        .mockResolvedValueOnce(
          mockFetchResponse(
            homeCognitoLoginPage('/login?client_id=test&amp;state=abc'),
            {},
            200,
          ),
        )
        // Credential POST
        .mockResolvedValueOnce(
          mockFetchResponse(
            '',
            {
              location:
                'https://auth.melcloudhome.com/signin-oidc-meu?code=x&state=y',
            },
            302,
          ),
        )
        // Callback -> melcloudhome://
        .mockResolvedValueOnce(
          mockFetchResponse(
            '',
            { location: 'melcloudhome://?code=auth-code&state=y' },
            302,
          ),
        )
      // Token exchange
      mockFetch.mockResolvedValueOnce(mockFetchResponse(homeTokenResponse))
      // GET /context
      mockRequest.mockResolvedValueOnce(mockHttpResponse(mockContext, {}, 200))

      await createApi()

      expect(mockFetch).toHaveBeenCalledWith(
        `${COGNITO}/login?client_id=test&state=abc`,
        expect.anything(),
      )
    })

    it('should handle hidden fields without name or value attributes', async () => {
      const htmlWithEdgeCases =
        '<form action="/login?id=test" method="POST">' +
        '<input type="hidden" name="_csrf" value="tok"/>' +
        '<input type="hidden" value="orphan"/>' +
        '<input type="hidden" name="noValue"/>' +
        '</form>'
      // PAR
      mockFetch.mockResolvedValueOnce(
        mockFetchResponse({ request_uri: 'urn:test' }),
      )
      mockFetch
        .mockResolvedValueOnce(mockFetchResponse(htmlWithEdgeCases, {}, 200))
        // Credential POST
        .mockResolvedValueOnce(
          mockFetchResponse(
            '',
            {
              location:
                'https://auth.melcloudhome.com/signin-oidc-meu?code=x&state=y',
            },
            302,
          ),
        )
        // Callback -> melcloudhome://
        .mockResolvedValueOnce(
          mockFetchResponse(
            '',
            { location: 'melcloudhome://?code=auth-code&state=y' },
            302,
          ),
        )
      // Token exchange
      mockFetch.mockResolvedValueOnce(mockFetchResponse(homeTokenResponse))
      // GET /context
      mockRequest.mockResolvedValueOnce(mockHttpResponse(mockContext, {}, 200))

      const api = await createApi()

      expect(api.isAuthenticated()).toBe(true)
    })

    it('should use absolute form action as-is', async () => {
      const absoluteAction = `${COGNITO}/login?client_id=test`
      // PAR
      mockFetch.mockResolvedValueOnce(
        mockFetchResponse({ request_uri: 'urn:test' }),
      )
      mockFetch
        .mockResolvedValueOnce(
          mockFetchResponse(homeCognitoLoginPage(absoluteAction), {}, 200),
        )
        // Credential POST
        .mockResolvedValueOnce(
          mockFetchResponse(
            '',
            {
              location:
                'https://auth.melcloudhome.com/signin-oidc-meu?code=x&state=y',
            },
            302,
          ),
        )
        // Callback -> melcloudhome://
        .mockResolvedValueOnce(
          mockFetchResponse(
            '',
            { location: 'melcloudhome://?code=auth-code&state=y' },
            302,
          ),
        )
      // Token exchange
      mockFetch.mockResolvedValueOnce(mockFetchResponse(homeTokenResponse))
      // GET /context
      mockRequest.mockResolvedValueOnce(mockHttpResponse(mockContext, {}, 200))

      await createApi()

      expect(mockFetch).toHaveBeenCalledWith(absoluteAction, expect.anything())
    })

    it('should handle missing location header from credential submission', async () => {
      // PAR
      mockFetch.mockResolvedValueOnce(
        mockFetchResponse({ request_uri: 'urn:test' }),
      )
      mockFetch
        .mockResolvedValueOnce(
          mockFetchResponse(homeCognitoLoginPage(), {}, 200),
        )
        // Credential POST -> no location header
        .mockResolvedValueOnce(mockFetchResponse('', {}, 302))

      const logger = createLogger()
      const api = await melCloudHomeApi.create({
        baseURL: BASE_URL,
        logger,
        password: 'pass',
        transport: mockHttpClient,
        username: 'user@test.com',
      })

      expect(api.isAuthenticated()).toBe(false)
      expect(logger.error).toHaveBeenCalledWith(
        '[Home]',
        'Session resume failed: AuthenticationError: Credential submission was not redirected',
      )
    })

    it('should handle callback URL without authorization code', async () => {
      // PAR
      mockFetch.mockResolvedValueOnce(
        mockFetchResponse({ request_uri: 'urn:test' }),
      )
      mockFetch
        .mockResolvedValueOnce(
          mockFetchResponse(homeCognitoLoginPage(), {}, 200),
        )
        // Credential POST -> callback without code param
        .mockResolvedValueOnce(
          mockFetchResponse('', { location: 'melcloudhome://?state=abc' }, 302),
        )

      const logger = createLogger()
      const api = await melCloudHomeApi.create({
        baseURL: BASE_URL,
        logger,
        password: 'pass',
        transport: mockHttpClient,
        username: 'user@test.com',
      })

      expect(api.isAuthenticated()).toBe(false)
      expect(logger.error).toHaveBeenCalledWith(
        '[Home]',
        'Session resume failed: AuthenticationError: No authorization code in callback (landed on melcloudhome://)',
      )
    })
  })

  describe('session persistence', () => {
    describe('valid persisted session', () => {
      it('reuses the session and hits /context exactly once', async () => {
        const { settingManager } = persistedSessionStore()
        mockRequest.mockResolvedValueOnce(
          mockHttpResponse(mockContext, {}, 200),
        )

        const api = await createFromPersistedStore(settingManager)

        expect(api.isAuthenticated()).toBe(true)
        expect(mockRequest).toHaveBeenCalledTimes(1)
        expect(mockRequest).toHaveBeenCalledWith(
          expect.objectContaining({ url: '/context' }),
        )
      })

      // Regression guard for the persisted-session branch of the
      // #1281-class of bug: before this fix, `create()` with a valid
      // persisted session returned an instance whose device registry
      // was still empty (only `context`/`user` were hydrated). Now
      // the reuse path goes through `list()`, which populates both
      // in a single /context request.
      it('populates the device registry on the persisted-session path', async () => {
        const { settingManager } = persistedSessionStore()
        mockRequest.mockResolvedValueOnce(
          mockHttpResponse(mockContext, {}, 200),
        )

        const api = await createFromPersistedStore(settingManager)

        expect(api.registry.getDevices().length).toBeGreaterThan(0)
      })
    })

    it('should fall back to OIDC when persisted session is rejected', async () => {
      const { settingManager } = persistedSessionStore()
      mockRequest.mockRejectedValueOnce(new Error('401 Unauthorized'))
      setupSuccessfulLogin()

      const api = await createFromPersistedStore(settingManager)

      expect(api.isAuthenticated()).toBe(true)
    })

    it('should wipe persisted state on a definitive 401 with no credentials', async () => {
      const futureExpiry = Temporal.Now.instant().add({ hours: 1 }).toString()
      const { setSpy, settingManager } = createSettingStore({
        accessToken: 'dead-token',
        expiry: futureExpiry,
        refreshToken: 'dead-refresh',
      })
      mockRequest.mockRejectedValueOnce(httpUnauthorized())
      mockFetch.mockResolvedValueOnce(
        mockFetchResponse({ error: 'invalid_grant' }, {}, 400),
      )

      const api = await createFromPersistedStore(settingManager)

      expect(api.isAuthenticated()).toBe(false)
      expect(setSpy).toHaveBeenCalledWith('accessToken', '')
      expect(setSpy).toHaveBeenCalledWith('refreshToken', '')
      expect(setSpy).toHaveBeenCalledWith('expiry', '')
    })

    // Regression guard for the boot-outage class of bug: inside
    // `list()` a transient failure (network not ready right after an
    // app restart) is indistinguishable from a token rejection, so the
    // reuse probe must never wipe the persisted session — clearing is
    // owned by the reactive-401 path. Before this fix the probe wiped
    // on any empty context, so a network blip at boot destroyed valid
    // tokens and the settings page demanded credentials again.
    it('keeps the persisted session when the reuse probe fails transiently', async () => {
      const futureExpiry = Temporal.Now.instant().add({ hours: 1 }).toString()
      const { setSpy, settingManager } = createSettingStore({
        accessToken: 'persisted-token',
        expiry: futureExpiry,
        refreshToken: 'persisted-refresh',
      })
      mockRequest.mockRejectedValueOnce(new Error('network down'))

      const api = await createFromPersistedStore(settingManager)

      // The session it kept is the one that stands: nobody refused it.
      expect(api.isAuthenticated()).toBe(true)
      expect(setSpy).not.toHaveBeenCalledWith('accessToken', '')
      expect(setSpy).not.toHaveBeenCalledWith('refreshToken', '')
      expect(setSpy).not.toHaveBeenCalledWith('expiry', '')
      expect(settingManager.get('accessToken')).toBe('persisted-token')
      expect(settingManager.get('refreshToken')).toBe('persisted-refresh')
    })

    it('recovers on the next sync after a transient boot failure', async () => {
      const futureExpiry = Temporal.Now.instant().add({ hours: 1 }).toString()
      const { settingManager } = createSettingStore({
        accessToken: 'persisted-token',
        expiry: futureExpiry,
        refreshToken: 'persisted-refresh',
      })
      mockRequest.mockRejectedValueOnce(new Error('network down'))
      const api = await createFromPersistedStore(settingManager)

      expect(api.user).toBeNull()
      expect(api.registry.getDevices()).toHaveLength(0)

      mockRequest.mockResolvedValueOnce(mockHttpResponse(mockContext, {}, 200))
      await api.fetch()

      expect(api.user).not.toBeNull()
      expect(api.registry.getDevices().length).toBeGreaterThan(0)
      // Recovery reused the preserved token — nothing was re-minted,
      // which pins that the boot failure left the session untouched.
      expect(settingManager.get('accessToken')).toBe('persisted-token')
    })

    // What `/context` answered for stands until an answer refuses it,
    // the clock included. An access token past its expiry with no
    // refresh token behind it is no session to probe at a start; on a
    // running client it is still the session MELCloud last accepted,
    // and what ends it is the `401` of the next request, announced.
    it.each([
      {
        what: 'named its user',
        stage: (): void => {
          mockRequest.mockResolvedValueOnce(
            mockHttpResponse(mockContext, {}, 200),
          )
        },
      },
      {
        what: 'answered that the account has no home',
        stage: (): void => {
          mockRequest.mockRejectedValueOnce(httpNotFound())
        },
      },
    ])(
      'stays signed in past the expiry of its access token, where /context $what',
      async ({ stage }) => {
        vi.useFakeTimers()
        mockTemporalNowInstant()
        try {
          const { settingManager } = createSettingStore({
            accessToken: 'persisted-token',
            expiry: Temporal.Now.instant().add({ hours: 1 }).toString(),
          })
          stage()
          const api = await createFromPersistedStore(settingManager)

          vi.advanceTimersByTime(3601 * MS_PER_SECOND)

          expect(api.isAuthenticated()).toBe(true)
        } finally {
          vi.mocked(Temporal.Now.instant).mockRestore()
          vi.useRealTimers()
        }
      },
    )

    it('should skip getUser when expiry is empty and no tokens', async () => {
      const { settingManager } = createSettingStore({
        password: 'pass',
        username: 'user@test.com',
      })
      setupSuccessfulLogin()

      const api = await melCloudHomeApi.create({
        baseURL: BASE_URL,
        settingManager,
        transport: mockHttpClient,
      })

      expect(api.isAuthenticated()).toBe(true)
      // First call must be PAR (axios.post), not GET /context
      expect(mockFetch.mock.calls[0]?.[0]).toContain('/connect/par')
    })

    it('should fall back to OIDC when expiry is in the past', async () => {
      const pastExpiry = Temporal.Now.instant()
        .subtract({ hours: 1 })
        .toString()
      const { settingManager } = createSettingStore({
        accessToken: 'expired-token',
        expiry: pastExpiry,
        password: 'pass',
        refreshToken: 'old-refresh',
        username: 'user@test.com',
      })

      // Refresh token attempt — #hasPersistedSession returns true
      // since refreshToken is set, getUser is tried.
      mockRequest.mockResolvedValueOnce(mockHttpResponse(mockContext, {}, 200))

      const api = await melCloudHomeApi.create({
        baseURL: BASE_URL,
        settingManager,
        transport: mockHttpClient,
      })

      expect(api.isAuthenticated()).toBe(true)
    })

    it('should persist tokens via settingManager after login', async () => {
      const { setSpy, settingManager } = createSettingStore()
      setupSuccessfulLogin()

      await melCloudHomeApi.create({
        baseURL: BASE_URL,
        password: 'pass',
        settingManager,
        transport: mockHttpClient,
        username: 'user@test.com',
      })

      const tokenCalls = setSpy.mock.calls.filter(
        ([key]) => key === 'accessToken',
      )
      const lastToken = tokenCalls.at(-1)?.[1] ?? ''

      expect(lastToken).not.toBe('')
      expect(lastToken).toBe('test-access-token')

      const refreshCalls = setSpy.mock.calls.filter(
        ([key]) => key === 'refreshToken',
      )
      const lastRefresh = refreshCalls.at(-1)?.[1] ?? ''

      expect(lastRefresh).toBe('test-refresh-token')
    })

    it('should clear persisted tokens at the start of authenticate()', async () => {
      // Flow: create() → initialize() → tryReuseSession() → list()
      // hydrates context with the old token (no OIDC needed). Then
      // explicitly calling authenticate(newCredentials) runs
      // doAuthenticate, whose first step is #clearPersistedSession()
      // wiping the old accessToken/refreshToken/expiry before the
      // new OIDC flow starts.
      const futureExpiry = Temporal.Now.instant().add({ hours: 1 }).toString()
      const { setSpy, settingManager } = createSettingStore({
        accessToken: 'old-token',
        expiry: futureExpiry,
        password: 'pass',
        refreshToken: 'old-refresh',
        username: 'user@test.com',
      })
      // `list()` succeeds with existing token — no OIDC needed for create
      mockRequest.mockResolvedValueOnce(mockHttpResponse(mockContext, {}, 200))
      const api = await melCloudHomeApi.create({
        baseURL: BASE_URL,
        settingManager,
        transport: mockHttpClient,
      })
      setSpy.mockClear()

      // Now explicitly authenticate → clears old tokens first
      setupSuccessfulLogin()
      await api.authenticate({ password: 'new-pass', username: 'new@test.com' })

      const tokenCalls = setSpy.mock.calls.filter(
        ([key]) => key === 'accessToken',
      )

      // First call sets '' (clear), subsequent call sets the new token
      expect(tokenCalls[0]?.[1]).toBe('')
      expect(tokenCalls.at(-1)?.[1]).toBe('test-access-token')
    })
  })

  describe('context drift resilience', () => {
    const validAtaUnit = {
      ...defined(homeContextBuilding.airToAirUnits[0]),
      givenDisplayName: 'Valid ATA unit',
      settings: [],
    }

    // The captured production regression: power-off schedule entries
    // carry `null` for every setting field and ATW schedules use a
    // zone/tank shape — both used to fail the strict /context schema,
    // which read as "unauthenticated" and re-opened the settings login
    // form despite valid credentials.
    it('accepts schedule entries in either device-type shape', async () => {
      const logger = createLogger()
      const { settingManager } = persistedSessionStore()
      mockRequest.mockResolvedValueOnce(
        mockHttpResponse(
          {
            ...mockContext,
            guestBuildings: [
              {
                ...homeContextBuilding,
                airToAirUnits: [
                  {
                    ...validAtaUnit,
                    schedule: [
                      {
                        days: ['saturday', 'sunday'],
                        enabled: true,
                        id: 'schedule-1',
                        operationMode: null,
                        power: false,
                        setFanSpeed: null,
                        setPoint: null,
                        time: '05:00:00',
                        vaneHorizontalDirection: null,
                        vaneVerticalDirection: null,
                      },
                    ],
                  },
                ],
                airToWaterUnits: [
                  {
                    ...homeContextBuilding.airToWaterUnits[0],
                    schedule: [
                      {
                        days: ['saturday'],
                        forcedHotWaterMode: null,
                        hotWaterActive: false,
                        id: 'schedule-2',
                        operationModeZone1: null,
                        operationModeZone2: null,
                        power: false,
                        setTankWaterTemperature: null,
                        setTemperatureZone1: null,
                        setTemperatureZone2: null,
                        time: '17:00:00',
                        zone1Active: false,
                        zone2Active: false,
                      },
                    ],
                  },
                ],
              },
            ],
          },
          {},
          200,
        ),
      )

      const api = await melCloudHomeApi.create({
        baseURL: BASE_URL,
        logger,
        settingManager,
        transport: mockHttpClient,
      })

      expect(api.isAuthenticated()).toBe(true)
      expect(api.registry.getDevices()).toHaveLength(2)
      expect(logger.error).not.toHaveBeenCalled()
    })

    it('keeps authentication and the valid units when one unit drifts', async () => {
      const logger = createLogger()
      const { settingManager } = persistedSessionStore()
      mockRequest.mockResolvedValueOnce(
        mockHttpResponse(
          {
            ...mockContext,
            guestBuildings: [
              {
                ...homeContextBuilding,
                airToAirUnits: [
                  validAtaUnit,
                  { ...validAtaUnit, id: 'device-3', rssi: 'weak' },
                ],
              },
            ],
          },
          {},
          200,
        ),
      )

      const api = await melCloudHomeApi.create({
        baseURL: BASE_URL,
        logger,
        settingManager,
        transport: mockHttpClient,
      })

      expect(api.isAuthenticated()).toBe(true)
      expect(logger.error).toHaveBeenCalledWith(
        '[Home]',
        'Home context drifted from the strict schema; salvaging device entries: dropped ATA unit device-3 (rssi)',
        expect.anything(),
      )
      expect(api.registry.getById('device-3')).toBeUndefined()
      expect(api.registry.getDevices()).toHaveLength(2)
    })

    // The report must say WHICH unit went stale: the line names the pruned
    // unit by type and id with the refused paths cut to its entry, never
    // its display name and never a received value.
    it('names the pruned ATW unit with its entry-relative paths while the ATA beside it stays', async () => {
      const logger = createLogger()
      const { settingManager } = persistedSessionStore()
      const atwUnit = defined(homeContextBuilding.airToWaterUnits[0])
      mockRequest.mockResolvedValueOnce(
        mockHttpResponse(
          {
            ...mockContext,
            guestBuildings: [
              {
                ...homeContextBuilding,
                airToWaterUnits: [
                  {
                    ...atwUnit,
                    capabilities: {
                      ...atwUnit.capabilities,
                      immersionHeaterCapacity: 'big',
                    },
                    macAddress: null,
                  },
                ],
              },
            ],
          },
          {},
          200,
        ),
      )

      const api = await melCloudHomeApi.create({
        baseURL: BASE_URL,
        logger,
        settingManager,
        transport: mockHttpClient,
      })

      expect(api.registry.getById('device-1')).toBeDefined()
      expect(api.registry.getById('device-2')).toBeUndefined()
      expect(logger.error).toHaveBeenCalledWith(
        '[Home]',
        'Home context drifted from the strict schema; salvaging device entries: dropped ATW unit device-2 (capabilities.immersionHeaterCapacity, macAddress)',
        expect.anything(),
      )
      expect(loggedMessages(logger.error).join('\n')).not.toContain(
        atwUnit.givenDisplayName,
      )
    })

    it('names a pruned unit whose id the wire did not spell as unknown', async () => {
      const logger = createLogger()
      const { settingManager } = persistedSessionStore()
      mockRequest.mockResolvedValueOnce(
        mockHttpResponse(
          {
            ...mockContext,
            guestBuildings: [
              {
                ...homeContextBuilding,
                airToAirUnits: [validAtaUnit, { ...validAtaUnit, id: 42 }],
              },
            ],
          },
          {},
          200,
        ),
      )

      await melCloudHomeApi.create({
        baseURL: BASE_URL,
        logger,
        settingManager,
        transport: mockHttpClient,
      })

      expect(logger.error).toHaveBeenCalledWith(
        '[Home]',
        'Home context drifted from the strict schema; salvaging device entries: dropped ATA unit unknown (id)',
        expect.anything(),
      )
    })

    it('names every pruned unit, one segment each, in payload order', async () => {
      const logger = createLogger()
      const { settingManager } = persistedSessionStore()
      mockRequest.mockResolvedValueOnce(
        mockHttpResponse(
          {
            ...mockContext,
            guestBuildings: [
              {
                ...homeContextBuilding,
                airToAirUnits: [
                  validAtaUnit,
                  { ...validAtaUnit, id: 'device-3', rssi: 'weak' },
                ],
                airToWaterUnits: [
                  {
                    ...defined(homeContextBuilding.airToWaterUnits[0]),
                    macAddress: null,
                  },
                ],
              },
            ],
          },
          {},
          200,
        ),
      )

      const api = await melCloudHomeApi.create({
        baseURL: BASE_URL,
        logger,
        settingManager,
        transport: mockHttpClient,
      })

      expect(api.registry.getDevices().map(({ id }) => id)).toStrictEqual([
        'device-1',
      ])
      expect(logger.error).toHaveBeenCalledWith(
        '[Home]',
        'Home context drifted from the strict schema; salvaging device entries: dropped ATA unit device-3 (rssi), ATW unit device-2 (macAddress)',
        expect.anything(),
      )
    })

    // 1,440 fetches a day at Home's one-minute default cadence: a drift
    // that lasts is one event, keyed on its refused paths, closed when
    // the strict parse holds again. The window rides `performance.now()`;
    // a jump past it stands in for the wait.
    const weakUnit = { id: 'device-3', rssi: 'weak' }
    const driftingContext = (): HttpResponse =>
      mockHttpResponse(
        {
          ...mockContext,
          guestBuildings: [
            {
              ...homeContextBuilding,
              airToAirUnits: [validAtaUnit, { ...validAtaUnit, ...weakUnit }],
            },
          ],
        },
        {},
        200,
      )

    it('reports a lasting drift once per streak and closes it when the strict parse holds again', async () => {
      const logger = createLogger()
      const { settingManager } = persistedSessionStore()
      mockRequest.mockResolvedValue(driftingContext())
      const api = await melCloudHomeApi.create({
        baseURL: BASE_URL,
        logger,
        settingManager,
        transport: mockHttpClient,
      })
      await api.fetch()
      await api.fetch()

      expect(logger.error).toHaveBeenCalledTimes(1)

      mockRequest.mockResolvedValue(mockHttpResponse(mockContext, {}, 200))
      await api.fetch()

      expect(logger.log).toHaveBeenCalledWith(
        '[Home]',
        'Home context matches the strict schema again after 3 drifting fetches',
      )
      expect(api.registry.getById('device-3')).toBeUndefined()
    })

    it('counts a single drifting fetch in the singular', async () => {
      const logger = createLogger()
      const { settingManager } = persistedSessionStore()
      mockRequest.mockResolvedValue(driftingContext())
      const api = await melCloudHomeApi.create({
        baseURL: BASE_URL,
        logger,
        settingManager,
        transport: mockHttpClient,
      })
      mockRequest.mockResolvedValue(mockHttpResponse(mockContext, {}, 200))
      await api.fetch()

      expect(logger.log).toHaveBeenCalledWith(
        '[Home]',
        'Home context matches the strict schema again after 1 drifting fetch',
      )
    })

    it('reminds of a lasting drift once its window elapses', async () => {
      const logger = createLogger()
      const { settingManager } = persistedSessionStore()
      mockRequest.mockResolvedValue(driftingContext())
      const api = await melCloudHomeApi.create({
        baseURL: BASE_URL,
        logger,
        settingManager,
        transport: mockHttpClient,
      })
      await api.fetch()
      const start = performance.now()
      const clock = vi
        .spyOn(performance, 'now')
        .mockReturnValue(start + FAILURE_REMINDER_INTERVAL_MS)
      await api.fetch()
      clock.mockRestore()

      expect(logger.error).toHaveBeenCalledTimes(2)
    })

    it('reports a drift again as soon as its refused paths change', async () => {
      const logger = createLogger()
      const { settingManager } = persistedSessionStore()
      mockRequest.mockResolvedValue(driftingContext())
      const api = await melCloudHomeApi.create({
        baseURL: BASE_URL,
        logger,
        settingManager,
        transport: mockHttpClient,
      })
      await api.fetch()
      // The same refusal at another index is another path — a listing
      // that reorders re-reports once, by design.
      mockRequest.mockResolvedValue(
        mockHttpResponse(
          {
            ...mockContext,
            guestBuildings: [
              {
                ...homeContextBuilding,
                airToAirUnits: [{ ...validAtaUnit, ...weakUnit }, validAtaUnit],
              },
            ],
          },
          {},
          200,
        ),
      )
      await api.fetch()

      expect(logger.error).toHaveBeenCalledTimes(2)
    })

    // A sign-out clears the streak with the registry: the next account's
    // first drift is reported in full, not swallowed by the old window.
    it('starts a new drift streak after a sign-out', async () => {
      setupSuccessfulLogin()
      const logger = createLogger()
      const api = await createApi({ logger })
      mockRequest.mockResolvedValue(driftingContext())
      await api.fetch()

      expect(logger.error).toHaveBeenCalledTimes(1)

      api.logOut()
      setupLoginUntilTokenExchange()
      stageHomeTokenExchange(mockFetch)
      await api.authenticate({ password: 'pass', username: 'user@test.com' })

      expect(logger.error).toHaveBeenCalledTimes(2)
    })

    it('keeps a unit on an unseen adapter family without logging drift', async () => {
      const logger = createLogger()
      const { settingManager } = persistedSessionStore()
      mockRequest.mockResolvedValueOnce(
        mockHttpResponse(
          {
            ...mockContext,
            guestBuildings: [
              {
                ...homeContextBuilding,
                airToAirUnits: [
                  { ...validAtaUnit, connectedInterfaceType: 'fifthGenWifi' },
                ],
              },
            ],
          },
          {},
          200,
        ),
      )

      const api = await melCloudHomeApi.create({
        baseURL: BASE_URL,
        logger,
        settingManager,
        transport: mockHttpClient,
      })

      expect(api.registry.getById(validAtaUnit.id)).toBeDefined()
      expect(logger.error).not.toHaveBeenCalled()
    })

    it('keeps the full registry when only metadata drifts', async () => {
      const logger = createLogger()
      const { settingManager } = persistedSessionStore()
      mockRequest.mockResolvedValueOnce(
        mockHttpResponse({ ...mockContext, language: 123 }, {}, 200),
      )

      const api = await melCloudHomeApi.create({
        baseURL: BASE_URL,
        logger,
        settingManager,
        transport: mockHttpClient,
      })

      expect(api.isAuthenticated()).toBe(true)
      expect(api.registry.getDevices()).toHaveLength(2)
      expect(api.context?.language).toBe('')
      // Nothing was pruned, so the line names nothing.
      expect(logger.error).toHaveBeenCalledWith(
        '[Home]',
        'Home context drifted from the strict schema; salvaging device entries:',
        expect.anything(),
      )
    })

    // Identity-only success: the user parses but even the salvage
    // schema fails. Authentication holds — that is the core invariant —
    // and so does the reuse: `/context` named the user, which is all
    // the probe asks. The session is the one a real sign-in leaves,
    // refresh token included (the kernel's twin clauses stage one
    // without): no sign-in hop leaves, the registry is empty, and the
    // session material stays untouched for the next sync to retry.
    it('stays authenticated over an empty registry when salvage fails, without a sign-in', async () => {
      const { setSpy, settingManager } = persistedSessionStore()
      mockRequest.mockResolvedValue(unreadableContext())

      const api = await createFromPersistedStore(settingManager)

      expect(api.isAuthenticated()).toBe(true)
      expect(api.context).toBeNull()
      expect(api.registry.getDevices()).toHaveLength(0)
      expect(mockFetch).not.toHaveBeenCalled()
      expect(setSpy).not.toHaveBeenCalledWith('accessToken', '')
    })

    // The same start with no credentials stored: a reuse deemed failed
    // has nothing to sign in with there, and reads as a session that
    // died.
    it('announces no loss when salvage fails over a session with no credentials behind it', async () => {
      const onAuthenticationLost = vi.fn<() => void>()
      const { settingManager } = createSettingStore({
        accessToken: 'persisted-token',
        expiry: Temporal.Now.instant().add({ hours: 1 }).toString(),
        refreshToken: 'persisted-refresh',
      })
      mockRequest.mockResolvedValue(unreadableContext())

      const api = await melCloudHomeApi.create({
        baseURL: BASE_URL,
        events: { onAuthenticationLost },
        settingManager,
        transport: mockHttpClient,
      })

      expect(api.isAuthenticated()).toBe(true)
      expect(onAuthenticationLost).not.toHaveBeenCalled()
    })

    it('names nobody when the identity slice is missing, over a session that stands', async () => {
      const futureExpiry = Temporal.Now.instant().add({ hours: 1 }).toString()
      const { setSpy, settingManager } = createSettingStore({
        accessToken: 'persisted-token',
        expiry: futureExpiry,
        refreshToken: 'persisted-refresh',
      })
      mockRequest.mockResolvedValueOnce(
        mockHttpResponse({ ...mockContext, id: undefined }, {}, 200),
      )

      const api = await createFromPersistedStore(settingManager)

      expect(api.user).toBeNull()
      expect(api.isAuthenticated()).toBe(true)
      // Not a 401 — the persisted session must survive for later syncs.
      expect(setSpy).not.toHaveBeenCalledWith('accessToken', '')
    })
  })

  // The three connectivity lines are EDGES of a unit's `isConnected`
  // streak, logged by the sync cycle and naming the unit by type and id
  // only. The clock is pinned so the streak start, the stale instant and
  // the durations are exact.
  describe('connectivity lines', () => {
    const start = Temporal.PlainDateTime.from('2026-10-02T10:00:00')
    const atwUnit = defined(homeContextBuilding.airToWaterUnits[0])
    let clock: MockInstance<typeof Temporal.Now.plainDateTimeISO>

    beforeEach(() => {
      clock = vi.spyOn(Temporal.Now, 'plainDateTimeISO').mockReturnValue(start)
    })

    afterEach(() => {
      clock.mockRestore()
    })

    // The ATW is the unit under test; the ATA beside it stays connected,
    // so any line about it would be a false positive.
    const contextReadingAtw = (isConnected: boolean): HttpResponse =>
      mockHttpResponse(
        homeContextData({
          guestBuildings: [
            {
              ...homeContextBuilding,
              airToWaterUnits: [{ ...atwUnit, isConnected }],
            },
          ],
        }),
        {},
        200,
      )

    // The same reading under BOTH arrays: MELCloud may list a unit the
    // account owns among the guest buildings too, and until 59.3.1 the
    // registry synced such a unit twice per cycle, so the closing line
    // counted passes rather than cycles (#1804).
    const contextListingAtwTwice = (isConnected: boolean): HttpResponse => {
      const building = {
        ...homeContextBuilding,
        airToWaterUnits: [{ ...atwUnit, isConnected }],
      }
      return mockHttpResponse(
        homeContextData({ buildings: [building], guestBuildings: [building] }),
        {},
        200,
      )
    }

    const createReadingAtw = async (
      logger: ReturnType<typeof createLogger>,
      isConnected: boolean,
      {
        store: { settingManager } = persistedSessionStore(),
        toContext = contextReadingAtw,
      }: {
        store?: ReturnType<typeof createSettingStore>
        toContext?: (isConnected: boolean) => HttpResponse
      } = {},
    ): ReturnType<typeof melCloudHomeApi.create> => {
      mockRequest.mockResolvedValueOnce(toContext(isConnected))
      return melCloudHomeApi.create({
        baseURL: BASE_URL,
        logger,
        settingManager,
        transport: mockHttpClient,
      })
    }

    const fetchReadingAtw = async (
      api: HomeAPI,
      isConnected: boolean,
      toContext = contextReadingAtw,
    ): Promise<void> => {
      mockRequest.mockResolvedValueOnce(toContext(isConnected))
      await api.fetch()
    }

    it('logs nothing for a unit that reads connected throughout', async () => {
      const logger = createLogger()
      const api = await createReadingAtw(logger, true)
      await fetchReadingAtw(api, true)

      expect(unitLines(logger)).toStrictEqual([])
    })

    it('opens a streak with one disconnected line, naming the unit by type and id only', async () => {
      const logger = createLogger()
      const api = await createReadingAtw(logger, false)
      await fetchReadingAtw(api, false)

      expect(logger.log).toHaveBeenCalledWith(
        '[Home]',
        'ATW unit device-2 reads disconnected (isConnected: false) since 2026-10-02T10:00:00Z; it reads unavailable after 1 h of continuous disconnection',
      )
      expect(unitLines(logger)).toHaveLength(1)
      expect(unitLines(logger).join('\n')).not.toContain(
        atwUnit.givenDisplayName,
      )
    })

    it('reports the stale threshold once, as an error dating the streak in UTC', async () => {
      const logger = createLogger()
      const api = await createReadingAtw(logger, false)
      clock.mockReturnValue(
        start.add({ hours: STALE_DISCONNECTION_HOURS, minutes: 1 }),
      )
      await fetchReadingAtw(api, false)
      await fetchReadingAtw(api, false)

      expect(logger.error).toHaveBeenCalledWith(
        '[Home]',
        'ATW unit device-2 has read disconnected for over 1 h, since 2026-10-02T10:00:00Z; it now reads unavailable',
      )
      expect(logger.error).toHaveBeenCalledTimes(1)
    })

    it.each([
      { after: { hours: 26, minutes: 12 }, label: '26 h 12 min' },
      { after: { minutes: 12 }, label: '12 min' },
      { after: { seconds: 30 }, label: 'under a minute' },
    ])(
      'closes the streak with the reconnected line after $label',
      async ({ after, label }) => {
        const logger = createLogger()
        const api = await createReadingAtw(logger, false)
        clock.mockReturnValue(start.add(after))
        await fetchReadingAtw(api, true)

        expect(logger.log).toHaveBeenCalledWith(
          '[Home]',
          `ATW unit device-2 reads connected again after ${label} (1 disconnected sync)`,
        )
      },
    )

    it('counts the disconnected syncs of the streak it closes', async () => {
      const logger = createLogger()
      const api = await createReadingAtw(logger, false)
      await fetchReadingAtw(api, false)
      clock.mockReturnValue(start.add({ hours: 1 }))
      await fetchReadingAtw(api, true)

      expect(logger.log).toHaveBeenCalledWith(
        '[Home]',
        'ATW unit device-2 reads connected again after 1 h 0 min (2 disconnected syncs)',
      )
    })

    // Two disconnected cycles are two syncs, not four: the unit is
    // listed under both arrays, and the count must read cycles. The
    // owned tag still wins the collapse, and no line doubles with it.
    it('counts each cycle once for a unit listed under both buildings and guestBuildings', async () => {
      const logger = createLogger()
      const api = await createReadingAtw(logger, false, {
        toContext: contextListingAtwTwice,
      })
      await fetchReadingAtw(api, false, contextListingAtwTwice)
      clock.mockReturnValue(start.add({ hours: 1 }))
      await fetchReadingAtw(api, true, contextListingAtwTwice)

      expect(logger.log).toHaveBeenCalledWith(
        '[Home]',
        'ATW unit device-2 reads connected again after 1 h 0 min (2 disconnected syncs)',
      )
      expect(unitLines(logger)).toHaveLength(2)
      expect(api.registry.getById('device-2')?.isOwner).toBe(true)
    })

    // The listing dates nothing, so the start of a streak is stored for
    // the client that comes next: a host restarts for reasons that have
    // nothing to do with the unit.
    describe('across clients', () => {
      const settingKey = 'disconnections' satisfies keyof HomeAPISettings
      const stored = JSON.stringify({ 'device-2': '2026-10-02T10:00:00Z' })

      const storedDisconnections = ({
        settingManager,
      }: ReturnType<typeof createSettingStore>): string =>
        settingManager.get(settingKey) ?? ''

      const writesOf = ({
        setSpy,
      }: ReturnType<typeof createSettingStore>): string[] =>
        setSpy.mock.calls
          .filter(([key]) => key === settingKey)
          .map(([, value]) => value)

      it('reports a streak past the window at the first sync, as an error dating its start', async () => {
        const store = persistedSessionStore()
        await createReadingAtw(createLogger(), false, { store })
        clock.mockReturnValue(
          start.add({ hours: STALE_DISCONNECTION_HOURS, minutes: 1 }),
        )
        const logger = createLogger()
        await createReadingAtw(logger, false, { store })

        expect(logger.error).toHaveBeenCalledWith(
          '[Home]',
          'ATW unit device-2 has read disconnected for over 1 h, since 2026-10-02T10:00:00Z; it now reads unavailable',
        )
        expect(unitLines(logger)).toHaveLength(1)
      })

      it('opens its log on a streak inside the window, dated from its start', async () => {
        const store = persistedSessionStore()
        await createReadingAtw(createLogger(), false, { store })
        clock.mockReturnValue(start.add({ minutes: 30 }))
        const logger = createLogger()
        await createReadingAtw(logger, false, { store })

        expect(unitLines(logger)).toStrictEqual([
          'ATW unit device-2 reads disconnected (isConnected: false) since 2026-10-02T10:00:00Z; it reads unavailable after 1 h of continuous disconnection',
        ])
        expect(storedDisconnections(store)).toBe(stored)
      })

      it('closes a streak that ended while no client was running', async () => {
        const store = persistedSessionStore()
        await createReadingAtw(createLogger(), false, { store })
        clock.mockReturnValue(start.add({ hours: 3 }))
        const logger = createLogger()
        await createReadingAtw(logger, true, { store })

        expect(unitLines(logger)).toStrictEqual([
          'ATW unit device-2 reads connected again after 3 h 0 min (0 disconnected syncs)',
        ])
        expect(storedDisconnections(store)).toBe('')
      })

      it('stores a start when the streak opens and drops it when it closes, never once per sync', async () => {
        const store = persistedSessionStore()
        const api = await createReadingAtw(createLogger(), true, { store })
        await fetchReadingAtw(api, true)

        expect(writesOf(store)).toStrictEqual([])

        await fetchReadingAtw(api, false)
        clock.mockReturnValue(start.add({ minutes: 1 }))
        await fetchReadingAtw(api, false)

        expect(writesOf(store)).toStrictEqual([stored])

        await fetchReadingAtw(api, true)
        await fetchReadingAtw(api, true)

        expect(writesOf(store)).toStrictEqual([stored, ''])
      })

      it('dates its own streaks all the same with no store to keep them', async () => {
        setupSuccessfulLogin()
        const logger = createLogger()
        const api = await createApi({ logger })
        await fetchReadingAtw(api, false)
        clock.mockReturnValue(start.add({ hours: 1 }))
        await fetchReadingAtw(api, true)

        expect(unitLines(logger)).toStrictEqual([
          'ATW unit device-2 reads disconnected (isConnected: false) since 2026-10-02T10:00:00Z; it reads unavailable after 1 h of continuous disconnection',
          'ATW unit device-2 reads connected again after 1 h 0 min (1 disconnected sync)',
        ])
      })

      it('drops the start of a unit that leaves the listing', async () => {
        const store = persistedSessionStore()
        const api = await createReadingAtw(createLogger(), false, { store })
        await fetchReadingAtw(api, false, () =>
          mockHttpResponse(homeContextData({ guestBuildings: [] }), {}, 200),
        )

        expect(storedDisconnections(store)).toBe('')
      })

      it('leaves no start behind a sign-out', async () => {
        const store = persistedSessionStore()
        const api = await createReadingAtw(createLogger(), false, { store })

        expect(storedDisconnections(store)).toBe(stored)

        api.logOut()

        expect(storedDisconnections(store)).toBe('')
      })

      it('leaves no start behind an account that has no home any more', async () => {
        const store = persistedSessionStore()
        const api = await createReadingAtw(createLogger(), false, { store })
        mockRequest.mockRejectedValueOnce(httpNotFound())
        await api.fetch()

        expect(storedDisconnections(store)).toBe('')
      })

      it.each([
        { label: 'no JSON', text: 'device-2' },
        { label: 'no object', text: '[]' },
        { label: 'no instant', text: '{"device-2":"yesterday"}' },
        { label: 'no text', text: '{"device-2":0}' },
      ])(
        'opens the streak at its own first sync over a stored value that is $label',
        async ({ text }) => {
          const store = persistedSessionStore()
          store.settingManager.set(settingKey, text)
          const api = await createReadingAtw(createLogger(), false, { store })

          expect(
            api.registry.getById('device-2')?.disconnectedSince,
          ).toStrictEqual(start)
          expect(storedDisconnections(store)).toBe(stored)
        },
      )
    })
  })

  describe('token refresh', () => {
    it('should refresh access token when expired instead of full re-auth', async () => {
      vi.useFakeTimers()
      mockTemporalNowInstant()
      try {
        setupSuccessfulLogin()
        const api = await createApi({ syncIntervalMinutes: false })

        // Advance past token expiry
        vi.advanceTimersByTime(3601 * MS_PER_SECOND)

        // Refresh token request succeeds
        mockFetch.mockResolvedValueOnce(
          mockFetchResponse({
            ...homeTokenResponse,
            access_token: 'refreshed-token',
          }),
        )
        mockRequest.mockResolvedValueOnce(
          mockHttpResponse(mockContext, {}, 200),
        )
        const buildings = await api.fetch()

        expect(buildings).toStrictEqual([homeContextBuilding])

        // Should have used refresh, not full OIDC (no other fetch calls for
        // redirects)
        expect(mockFetch).toHaveBeenLastCalledWith(
          expect.stringContaining('/connect/token'),
          expect.any(Object),
        )
      } finally {
        vi.mocked(Temporal.Now.instant).mockRestore()
        vi.useRealTimers()
      }
    })

    // Each request of the sign-in and of the renewal carries a signal of
    // its own, the caller's abort among what ends it.
    it('should end every sign-in and renewal request on the caller abort', async () => {
      vi.useFakeTimers()
      mockTemporalNowInstant()
      try {
        const controller = new AbortController()
        setupSuccessfulLogin()
        const api = await createApi({
          abortSignal: controller.signal,
          syncIntervalMinutes: false,
        })

        vi.advanceTimersByTime(3601 * MS_PER_SECOND)

        mockFetch.mockResolvedValueOnce(
          mockFetchResponse({
            ...homeTokenResponse,
            access_token: 'refreshed-token',
          }),
        )
        mockRequest.mockResolvedValueOnce(
          mockHttpResponse(mockContext, {}, 200),
        )
        await api.fetch()
        const signals = mockFetch.mock.calls.map(([, init]) =>
          defined(init?.signal),
        )

        expect(countTokenCalls()).toBe(2)
        expect(signals.some((signal) => signal.aborted)).toBe(false)

        controller.abort()

        expect(signals.every((signal) => signal.aborted)).toBe(true)
      } finally {
        vi.mocked(Temporal.Now.instant).mockRestore()
        vi.useRealTimers()
      }
    })

    const refreshFailed = new Error('refresh failed')

    // The refresh's failure line follows the core's rule (`logFailure`):
    // a failure it has a class for — the token endpoint refusing the
    // grant is an `HttpError` — is ONE line naming its cause chain, so a
    // report reads the status and not a stack; anything else keeps its
    // error object, whose stack is what locates a bug. Either way the
    // flow falls back to a full OIDC sign-in.
    it.each([
      {
        logged: [
          'Refresh token exchange failed: HttpError: Request to https://auth.melcloudhome.com/connect/token failed with status 400',
        ],
        what: 'a refused grant as one line naming its cause chain',
        stage: (): void => {
          mockFetch.mockResolvedValueOnce(
            mockFetchResponse({ error: 'invalid_grant' }, {}, 400),
          )
        },
      },
      {
        logged: ['Refresh token exchange failed:', refreshFailed],
        what: 'an unclassified failure with its error object',
        stage: (): void => {
          mockFetch.mockRejectedValueOnce(refreshFailed)
        },
      },
      // A failure that says nothing of the grant falls back the same
      // way: the session it leaves standing is about to expire.
      {
        logged: [
          'Refresh token exchange failed: HttpError: Request to https://auth.melcloudhome.com/connect/token failed with status 503',
        ],
        what: 'a server error as one line too',
        stage: (): void => {
          mockFetch.mockResolvedValueOnce(mockFetchResponse({}, {}, 503))
        },
      },
    ])(
      'should fall back to full OIDC when token refresh fails, logging $what',
      async ({ logged, stage }) => {
        vi.useFakeTimers()
        mockTemporalNowInstant()
        try {
          const logger = createLogger()
          setupSuccessfulLogin()
          const api = await createApi({ logger, syncIntervalMinutes: false })

          // Advance past token expiry
          vi.advanceTimersByTime(3601 * MS_PER_SECOND)

          stage()
          // Full re-auth succeeds
          setupSuccessfulLogin()
          mockRequest.mockResolvedValueOnce(
            mockHttpResponse(mockContext, {}, 200),
          )
          const buildings = await api.fetch()

          expect(buildings).toStrictEqual([homeContextBuilding])
          expect(logger.error).toHaveBeenCalledWith('[Home]', ...logged)
          // The first sign-in, the renewal that failed, the sign-in
          // that took its place.
          expect(countTokenCalls()).toBe(3)
        } finally {
          vi.mocked(Temporal.Now.instant).mockRestore()
          vi.useRealTimers()
        }
      },
    )

    // The renewal is one request beside the transport, held to the same
    // limit: one the server never answers falls back to the full
    // sign-in instead of holding the request that needed the token.
    it(
      'should give up on a renewal the server never answers, at the transport limit',
      { timeout: 1000 },
      async () => {
        const logger = createLogger()
        const { client, requestSpy } = createTransport(SHORT_TIMEOUT_MS)
        stageHomeOidcDance(mockFetch)
        stageHomeTokenExchange(mockFetch)
        requestSpy.mockResolvedValueOnce(mockHttpResponse(mockContext, {}, 200))
        const api = await createApi({
          logger,
          syncIntervalMinutes: false,
          transport: client,
        })
        requestSpy.mockRejectedValueOnce(httpUnauthorized())
        mockFetch.mockImplementationOnce(neverAnswers)
        stageHomeOidcDance(mockFetch)
        stageHomeTokenExchange(mockFetch)
        requestSpy
          .mockResolvedValueOnce(mockHttpResponse(mockContext, {}, 200))
          .mockResolvedValueOnce(mockHttpResponse(mockContext, {}, 200))

        await expect(api.fetch()).resolves.toStrictEqual([homeContextBuilding])
        expect(logger.error).toHaveBeenCalledWith(
          '[Home]',
          'Refresh token exchange failed: TimeoutError: The operation was aborted due to timeout',
        )
      },
    )

    it('should try token refresh on 401 before full re-auth', async () => {
      setupSuccessfulLogin()
      const api = await createApi({ syncIntervalMinutes: false })

      // API call fails with 401
      mockRequest.mockRejectedValueOnce(httpUnauthorized())
      // Refresh succeeds
      mockFetch.mockResolvedValueOnce(
        mockFetchResponse({
          ...homeTokenResponse,
          access_token: 'refreshed-after-401',
        }),
      )
      // Retry after refresh succeeds
      mockRequest.mockResolvedValueOnce(mockHttpResponse(mockContext, {}, 200))
      const buildings = await api.fetch()

      expect(buildings).toStrictEqual([homeContextBuilding])
    })
  })

  describe('token response without refresh_token', () => {
    it('should not overwrite refresh token when response omits it', async () => {
      vi.useFakeTimers()
      mockTemporalNowInstant()
      try {
        setupSuccessfulLogin()
        const api = await createApi({ syncIntervalMinutes: false })

        // Advance past token expiry
        vi.advanceTimersByTime(3601 * MS_PER_SECOND)

        // Refresh succeeds but response has no refresh_token
        mockFetch.mockResolvedValueOnce(
          mockFetchResponse({
            access_token: 'refreshed-no-rt',
            expires_in: 3600,
            scope: homeTokenResponse.scope,
            token_type: 'Bearer',
          }),
        )
        mockRequest.mockResolvedValueOnce(
          mockHttpResponse(mockContext, {}, 200),
        )
        const buildings = await api.fetch()

        expect(buildings).toStrictEqual([homeContextBuilding])
      } finally {
        vi.mocked(Temporal.Now.instant).mockRestore()
        vi.useRealTimers()
      }
    })
  })

  describe('par and token exchange failures', () => {
    it('should handle PAR failure gracefully', async () => {
      const logger = createLogger()
      const onAuthenticationLost = vi.fn<() => void>()
      mockFetch.mockRejectedValueOnce(new Error('PAR endpoint down'))
      const api = await createApi({ events: { onAuthenticationLost }, logger })

      expect(api.isAuthenticated()).toBe(false)
      // PAR carries the app's public client id, never the user's pair: a
      // transport fault, retried a minute later with no loss announced.
      expect(logger.error).toHaveBeenCalledWith(
        '[Home]',
        'Session resume failed, retried every minute:',
        expect.any(Error),
      )
      expect(onAuthenticationLost).not.toHaveBeenCalled()
    })

    // The sign-in drives `fetch` itself, beside the transport: a request
    // the server never answers ends at the transport's own limit, as a
    // transport fault, where it used to wait for as long as Node let it.
    it(
      'should give up on a sign-in request the server never answers, at the transport limit',
      { timeout: 1000 },
      async () => {
        const logger = createLogger()
        const onAuthenticationLost = vi.fn<() => void>()
        mockFetch.mockImplementationOnce(neverAnswers)
        const api = await createApi({
          events: { onAuthenticationLost },
          logger,
          transport: createTransport(SHORT_TIMEOUT_MS).client,
        })

        expect(api.isAuthenticated()).toBe(false)
        expect(mockFetch).toHaveBeenCalledTimes(1)
        expect(logger.error).toHaveBeenCalledWith(
          '[Home]',
          'Session resume failed, retried every minute: TimeoutError: The operation was aborted due to timeout',
        )
        expect(onAuthenticationLost).not.toHaveBeenCalled()
      },
    )

    it('should set no limit on the sign-in when the transport has none', async () => {
      const timeout = vi.spyOn(AbortSignal, 'timeout')
      const { client, requestSpy } = createTransport(0)
      stageHomeOidcDance(mockFetch)
      stageHomeTokenExchange(mockFetch)
      requestSpy.mockResolvedValueOnce(mockHttpResponse(mockContext, {}, 200))
      const api = await createApi({
        syncIntervalMinutes: false,
        transport: client,
      })

      expect(api.isAuthenticated()).toBe(true)
      expect(timeout).not.toHaveBeenCalled()
    })

    it('should handle token exchange failure gracefully', async () => {
      const logger = createLogger()
      const onAuthenticationLost = vi.fn<() => void>()
      // PAR succeeds
      mockFetch.mockResolvedValueOnce(
        mockFetchResponse({ request_uri: 'urn:test' }),
      )
      // Redirect chain to login page
      mockFetch
        .mockResolvedValueOnce(
          mockFetchResponse(homeCognitoLoginPage(), {}, 200),
        )
        // Credential POST
        .mockResolvedValueOnce(
          mockFetchResponse(
            '',
            { location: 'https://auth.melcloudhome.com/callback?code=x' },
            302,
          ),
        )
        // Callback -> melcloudhome://
        .mockResolvedValueOnce(
          mockFetchResponse(
            '',
            { location: 'melcloudhome://?code=auth-code&state=y' },
            302,
          ),
        )
      // Token exchange fails
      mockFetch.mockRejectedValueOnce(new Error('token exchange failed'))

      const api = await createApi({ events: { onAuthenticationLost }, logger })

      expect(api.isAuthenticated()).toBe(false)
      // Cognito granted a code, so the pair was ACCEPTED: the exchange's
      // transport fault is retried a minute later, no loss announced.
      expect(logger.error).toHaveBeenCalledWith(
        '[Home]',
        'Session resume failed, retried every minute:',
        expect.any(Error),
      )
      expect(onAuthenticationLost).not.toHaveBeenCalled()
    })
  })

  describe('cookie handling in auth flow', () => {
    it('should store and send Set-Cookie headers across redirect requests', async () => {
      // PAR
      mockFetch.mockResolvedValueOnce(
        mockFetchResponse({ request_uri: 'urn:test' }),
      )
      mockFetch
        .mockResolvedValueOnce(
          mockFetchResponse(
            '',
            {
              location: `${COGNITO}/login`,
              'set-cookie': ['session=abc; Path=/; Secure'],
            },
            302,
          ),
        )
        .mockResolvedValueOnce(
          mockFetchResponse(
            homeCognitoLoginPage(`${COGNITO}/login?id=test`),
            {},
            200,
          ),
        )
        // Credential POST
        .mockResolvedValueOnce(
          mockFetchResponse(
            '',
            {
              location:
                'https://auth.melcloudhome.com/signin-oidc-meu?code=x&state=y',
            },
            302,
          ),
        )
        // Callback -> melcloudhome://
        .mockResolvedValueOnce(
          mockFetchResponse(
            '',
            { location: 'melcloudhome://?code=auth-code&state=y' },
            302,
          ),
        )
      // Token exchange
      mockFetch.mockResolvedValueOnce(mockFetchResponse(homeTokenResponse))
      // GET /context
      mockRequest.mockResolvedValueOnce(mockHttpResponse(mockContext, {}, 200))

      const api = await createApi()

      expect(api.isAuthenticated()).toBe(true)
    })

    it('should ignore invalid Set-Cookie values', async () => {
      // PAR
      mockFetch.mockResolvedValueOnce(
        mockFetchResponse({ request_uri: 'urn:test' }),
      )
      mockFetch
        .mockResolvedValueOnce(
          mockFetchResponse(
            homeCognitoLoginPage(`${COGNITO}/login?id=test`),
            { 'set-cookie': [''] },
            200,
          ),
        )
        // Credential POST
        .mockResolvedValueOnce(
          mockFetchResponse(
            '',
            {
              location:
                'https://auth.melcloudhome.com/signin-oidc-meu?code=x&state=y',
            },
            302,
          ),
        )
        // Callback -> melcloudhome://
        .mockResolvedValueOnce(
          mockFetchResponse(
            '',
            { location: 'melcloudhome://?code=auth-code&state=y' },
            302,
          ),
        )
      // Token exchange
      mockFetch.mockResolvedValueOnce(mockFetchResponse(homeTokenResponse))
      // GET /context
      mockRequest.mockResolvedValueOnce(mockHttpResponse(mockContext, {}, 200))

      await expect(createApi()).resolves.toBeDefined()
    })
  })

  describe('logging', () => {
    it('should produce structured log output for both requests and responses', async () => {
      setupSuccessfulLogin()
      const logger = createLogger()
      await createApi({ logger })

      const {
        mock: { calls },
      } = vi.mocked(logger.log)

      // The API label rides as the first argument; the structured
      // payload follows.
      const messages = calls.map((call) => call.map(String).join(' '))

      expect(messages.length).toBeGreaterThan(0)
      expect(messages.some((message) => message.includes('API request'))).toBe(
        true,
      )
      expect(messages.some((message) => message.includes('API response'))).toBe(
        true,
      )
    })

    it('should log structured error data for HTTP errors', async () => {
      setupSuccessfulLogin()
      const logger = createLogger()
      const api = await createApi({ logger })
      const httpError = new HttpError('Request failed', {
        config: { url: '/context' },
        response: { data: {}, headers: {}, status: 500 },
      })
      mockRequest.mockRejectedValueOnce(httpError)
      await api.fetch()

      expect(logger.error).toHaveBeenCalledWith(
        '[Home]',
        expect.stringContaining('Request failed'),
      )
    })
  })

  it('classifies HTTP 429 from the token exchange as a login throttle', async () => {
    setupLoginUntilTokenExchange()
    // The token exchange answers a real 429 — fetchPostForm raises it
    // as an HttpError, the shape doAuthenticate classifies.
    mockFetch.mockResolvedValueOnce(mockFetchResponse('rate limited', {}, 429))
    const api = await melCloudHomeApi.create({
      baseURL: BASE_URL,
      transport: mockHttpClient,
    })
    const { AuthenticationThrottledError } =
      await import('../../src/errors/index.ts')

    await expect(
      api.authenticate({ password: 'locked', username: 'u@test.com' }),
    ).rejects.toThrow(AuthenticationThrottledError)
  })
})
