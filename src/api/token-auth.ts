import { createHash, randomBytes } from 'node:crypto'

import { logFailure, REDACTED } from '@olivierzal/api-core'
import { CookieJar } from 'tough-cookie'

import type { HomeTokenResponse } from '../types/index.ts'
import {
  AuthenticationError,
  AuthenticationThrottledError,
} from '../errors/index.ts'
import {
  type HttpResponse,
  HttpError,
  HttpStatus,
  isHttpError,
  readHeaders,
} from '../http/index.ts'
import { redaction } from '../observability/context.ts'
import { Temporal } from '../temporal.ts'
import {
  HomeParResponseSchema,
  HomeTokenResponseSchema,
  parseOrThrow,
} from '../validation/index.ts'
import type { Logger } from './types.ts'

const CLIENT_ID = 'homemobile'
const REDIRECT_URI = 'melcloudhome://'
const SCOPES = 'openid profile email offline_access IdentityServerApi'
const AUTH_BASIC = 'Basic aG9tZW1vYmlsZTo='
const AUTH_BASE_URL = 'https://auth.melcloudhome.com'
const COGNITO_AUTHORITY =
  'https://live-melcloudhome.auth.eu-west-1.amazoncognito.com'
const PAR_PATH = '/connect/par'
const TOKEN_PATH = '/connect/token'

// Amazon Cognito locks a user out after repeated wrong passwords, for 15
// minutes at the most, under these words (AWS developer guide, read
// 2026-12-22): the pair may be the right one.
const LOCKOUT = Temporal.Duration.from({ minutes: 15 })
const LOCKOUT_REASON = /attempts? (?:limit )?exceeded/iu

// Statuses that say by themselves that the server cannot answer for now.
const TEMPORARY_STATUSES = new Set<number>([
  HttpStatus.BadGateway,
  HttpStatus.GatewayTimeout,
  HttpStatus.ServiceUnavailable,
  HttpStatus.TooManyRequests,
])

const MAX_REDIRECTS = 20
const PKCE_RANDOM_BYTES = 32
const STATE_RANDOM_BYTES = 16
const REDIRECT_STATUS_MIN = 300
const REDIRECT_STATUS_MAX = 400

/**
 * Options for {@link authRequest}.
 */
interface AuthRequestOptions {
  jar: CookieJar
  limits: RequestLimits
  method: string
  url: string
  body?: string
  headers?: Record<string, string>
}

/**
 * Options for {@link authFollowRedirects}.
 */
interface FollowRedirectsOptions {
  jar: CookieJar
  limits: RequestLimits
  url: string
  remaining?: number
}

/**
 * Where a redirect chain stopped: a page, or the app's own scheme, which
 * is never asked for and has the status fetch gives to no answer, `0`.
 */
interface LandingPage {
  data: string
  status: number
  url: string
}

/**
 * Inputs for {@link fetchPostForm}.
 */
interface PostFormOptions {
  body: string
  headers: Record<string, string>
  limits: RequestLimits
  url: string
}

/**
 * Options for {@link submitCredentials}.
 */
interface SubmitCredentialsOptions {
  authorizeUrl: string
  credentials: { password: string; username: string }
  jar: CookieJar
  limits: RequestLimits
}

/**
 * What bounds each request of the flow. The flow drives `fetch` itself,
 * beside the transport, so it is handed the transport's own bounds.
 */
export interface RequestLimits {
  /**
   * The time one request may take, in milliseconds; `0` sets no limit.
   */
  readonly timeoutMs: number
  /**
   * The caller's abort, which ends the request in flight.
   */
  readonly abortSignal?: AbortSignal | undefined
}

// One signal per request, made as the request leaves: a timeout runs
// from the moment its signal is made.
const requestSignal = ({
  abortSignal,
  timeoutMs,
}: RequestLimits): AbortSignal =>
  AbortSignal.any([
    ...(abortSignal === undefined ? [] : [abortSignal]),
    ...(timeoutMs > 0 ? [AbortSignal.timeout(timeoutMs)] : []),
  ])

const toHttpError = (
  { method, url }: { url: string; method?: string },
  { data, headers, status }: HttpResponse,
): HttpError =>
  new HttpError(`Request to ${url} failed with status ${String(status)}`, {
    config: { method, url },
    // The MELCloud vocabulary must be seated explicitly on a direct
    // construction — the subclassed HttpClient seats it for its own
    // throws, but this flow drives fetch() itself.
    redaction,
    response: { data, headers, status },
  })

// Small POST-form helper for the OIDC flow. The two endpoints it
// targets (PAR, token exchange) always return JSON; parse
// unconditionally and throw on non-2xx. Each caller is responsible
// for narrowing the returned `unknown` (PAR via a local guard, token
// exchange via a Zod schema). Non-2xx throws HttpError — not a plain
// Error — so doAuthenticate's status classification (429 throttle,
// 401 normalization) sees real server refusals from these endpoints.
const fetchPostForm = async ({
  body,
  headers,
  limits,
  url,
}: PostFormOptions): Promise<HttpResponse> => {
  const response = await fetch(url, {
    body,
    headers,
    method: 'POST',
    signal: requestSignal(limits),
  })
  const responseHeaders = readHeaders(response.headers)
  const text = await response.text()
  if (!response.ok) {
    throw toHttpError(
      { method: 'POST', url },
      { data: text, headers: responseHeaders, status: response.status },
    )
  }
  return {
    data: JSON.parse(text) as unknown,
    headers: responseHeaders,
    status: response.status,
  }
}

/**
 * Store any `Set-Cookie` headers from an OIDC response into a CookieJar.
 * @param jar - The cookie jar to populate.
 * @param response - The response containing potential Set-Cookie headers.
 * @param response.headers - Headers whose `set-cookie` entries get persisted.
 * @param url - Request URL the cookies were received from; scopes them in the
 * jar.
 */
const storeCookies = async (
  jar: CookieJar,
  { headers }: HttpResponse,
  url: string,
): Promise<void> => {
  const cookies = headers['set-cookie']
  if (!Array.isArray(cookies)) {
    return
  }
  await Promise.allSettled(
    cookies.map(async (raw: string) => jar.setCookie(raw, url)),
  )
}

/**
 * Low-level request for the OIDC auth flow. Uses a transient
 * CookieJar (not the API instance) since the multi-domain redirect
 * chain (IS <-> Cognito) requires cross-domain cookie management, and
 * `redirect: 'manual'` so this module can inspect each 3xx response
 * explicitly and drive the flow step-by-step — non-2xx statuses
 * therefore do not throw.
 * @param options - Request target plus cookie-jar and limits plumbing.
 * @param options.body - Request body, when the step posts a form.
 * @param options.headers - Request headers beside the jar's cookies.
 * @param options.jar - CookieJar for cross-domain cookie management.
 * @param options.limits - What bounds the request.
 * @param options.method - HTTP method.
 * @param options.url - Target URL.
 * @returns The raw HTTP response as an {@link HttpResponse}.
 */
const authRequest = async ({
  body,
  headers = {},
  jar,
  limits,
  method,
  url,
}: AuthRequestOptions): Promise<HttpResponse<string>> => {
  const cookieHeader = await jar.getCookieString(url)
  const response = await fetch(url, {
    headers: {
      ...headers,
      ...(cookieHeader !== '' && { Cookie: cookieHeader }),
    },
    method: method.toUpperCase(),
    redirect: 'manual',
    signal: requestSignal(limits),
    ...(body !== undefined && { body }),
  })
  const result = {
    data: await response.text(),
    headers: readHeaders(response.headers),
    status: response.status,
  }
  await storeCookies(jar, result, url)
  return result
}

/**
 * Extract the `action` attribute from the first `<form>` element in an HTML
 * string.
 * @param html - Raw HTML string from the login page.
 * @returns The resolved form action URL, or `null` if not found.
 */
const extractFormAction = (html: string): string | null => {
  const match = /<form[^>]+action="(?<action>[^"]+)"/iu.exec(html)
  const encoded = match?.groups?.action
  if (encoded === undefined) {
    return null
  }
  const action = encoded.replaceAll('&amp;', '&')
  return action.startsWith('/') ? `${COGNITO_AUTHORITY}${action}` : action
}

/**
 * Extract all hidden form fields from an HTML string.
 * @param html - Raw HTML string containing hidden `<input>` fields.
 * @returns A record of name-value pairs for each hidden field.
 */
const extractHiddenFields = (html: string): Record<string, string> =>
  Object.fromEntries(
    html.matchAll(/<input[^>]+type="hidden"[^>]*>/giu).flatMap(([tag]) => {
      const name = /name="(?<name>[^"]+)"/u.exec(tag)?.groups?.name
      const value = /value="(?<value>[^"]*)"/u.exec(tag)?.groups?.value ?? ''
      return name === undefined ? [] : [[name, value] as const]
    }),
  )

/**
 * Extract a redirect URL from an HTML response body via the given
 * regex, which must capture the URL in a named group `url`. HTML
 * entity `&amp;` is unescaped so the returned URL is directly usable
 * as a fetch target.
 * @param html - The HTML string to search.
 * @param regex - A RegExp with a named capture group `url`.
 * @returns The redirect URL if matched, or `null`.
 */
const extractRedirectUrl = (html: string, regex: RegExp): string | null => {
  const url = regex.exec(html)?.groups?.url
  return url === undefined ? null : url.replaceAll('&amp;', '&')
}

/**
 * Extract a redirect URL from an HTML response body. Tries a
 * JavaScript `window.location = "…"` assignment first, then falls
 * back to a `<meta http-equiv="refresh">` tag.
 * @param html - The HTML string to search for a redirect.
 * @returns The redirect URL if found, or `null`.
 */
const extractPageRedirect = (html: string): string | null =>
  extractRedirectUrl(html, /window\.location\s*=\s*['"](?<url>[^'"]+)/u) ??
  extractRedirectUrl(
    html,
    /<meta[^>]+http-equiv="refresh"[^>]+content="[^"]*url=(?<url>[^"]+)/iu,
  )

/**
 * Resolve a potentially relative URL against a base URL.
 * @param options - The resolution options.
 * @param options.base - The base URL for resolution.
 * @param options.location - The URL or relative path to resolve.
 * @returns The fully qualified URL.
 */
const resolveUrl = ({
  base,
  location,
}: {
  base: string
  location: string
}): string => {
  if (location.startsWith('http')) {
    return location
  }
  const url = new URL(location, base)
  return url.href
}

/**
 * Generate a PKCE challenge and verifier pair.
 * @returns An object containing the `challenge` and `verifier` strings.
 */
const generatePKCE = (): { challenge: string; verifier: string } => {
  const verifier = randomBytes(PKCE_RANDOM_BYTES).toString('base64url')
  const challenge = createHash('sha256').update(verifier).digest('base64url')
  return { challenge, verifier }
}

/**
 * Extract the redirect target from an HTTP or JS redirect response.
 * @param response - The raw HTTP response.
 * @param currentUrl - The URL that produced this response.
 * @returns The resolved redirect URL, or `null` if no redirect was detected.
 */
const extractRedirectTarget = (
  response: HttpResponse<string>,
  currentUrl: string,
): string | null => {
  if (
    response.status >= REDIRECT_STATUS_MIN &&
    response.status < REDIRECT_STATUS_MAX
  ) {
    const location = String(response.headers.location ?? '')
    return resolveUrl({ base: currentUrl, location })
  }
  const jsRedirect = extractPageRedirect(response.data)
  return jsRedirect === null
    ? null
    : resolveUrl({ base: currentUrl, location: jsRedirect })
}

/**
 * Follow HTTP 302 redirects and IS JavaScript redirects until a
 * non-redirect page is reached or the URL matches the app's custom
 * scheme (`melcloudhome://`).
 * @param options - The redirect-following options.
 * @param options.jar - CookieJar for cross-domain cookie management.
 * @param options.limits - What bounds each request of the chain.
 * @param options.remaining - Number of remaining redirects allowed.
 * @param options.url - Current URL to follow.
 * @returns The final response data, status and URL.
 * @throws An `Error` when the redirect chain exceeds the maximum hop count.
 */
const authFollowRedirects = async ({
  jar,
  limits,
  remaining = MAX_REDIRECTS,
  url,
}: FollowRedirectsOptions): Promise<LandingPage> => {
  if (remaining <= 0) {
    throw new Error(`Too many redirects (max ${String(MAX_REDIRECTS)})`)
  }
  if (url.startsWith(REDIRECT_URI)) {
    return { data: '', status: 0, url }
  }
  const response = await authRequest({ jar, limits, method: 'get', url })
  const redirectTarget = extractRedirectTarget(response, url)
  if (redirectTarget !== null) {
    return authFollowRedirects({
      jar,
      limits,
      remaining: remaining - 1,
      url: redirectTarget,
    })
  }
  return { data: response.data, status: response.status, url }
}

/**
 * Push Authorization Request — returns the opaque `request_uri`.
 * @param options - PKCE challenge plus limits plumbing for the PAR call.
 * @param options.challenge - The PKCE code challenge.
 * @param options.limits - What bounds the request.
 * @returns The opaque PAR request URI.
 */
const par = async ({
  challenge,
  limits,
}: {
  challenge: string
  limits: RequestLimits
}): Promise<string> => {
  const parameters = new URLSearchParams({
    client_id: CLIENT_ID,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    redirect_uri: REDIRECT_URI,
    response_type: 'code',
    scope: SCOPES,
    state: randomBytes(STATE_RANDOM_BYTES).toString('base64url'),
  })
  const { data } = await fetchPostForm({
    body: parameters.toString(),
    headers: {
      Authorization: AUTH_BASIC,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    limits,
    url: `${AUTH_BASE_URL}${PAR_PATH}`,
  })
  return parseOrThrow(HomeParResponseSchema, data, 'OIDC PAR endpoint')
    .request_uri
}

// The Cognito hosted UI writes why it refused a submission in an
// `errorMessage` element of its login page. An address in it is blanked:
// the sentence goes to the log.
const readRefusalReason = (html: string): string => {
  const match =
    /(?:id|class)="errorMessage[^"]*"[^>]*>\s*(?<message>[^\s<][^<]*)</u.exec(
      html,
    )
  const words = match?.groups?.message?.trim().split(/\s+/u) ?? []
  return words.map((word) => (word.includes('@') ? REDACTED : word)).join(' ')
}

// What a submission that yields no authorization code came to: a refusal,
// worded by the page it stopped at when that says why, and by `message`
// otherwise. A page the server could not serve for now is none, and
// neither is a lockout: both leave the pair unjudged.
const toSignInFailure = (
  { data, status, url }: LandingPage,
  message: string,
): AuthenticationError | HttpError => {
  const reason = readRefusalReason(data)
  if (reason === '' && TEMPORARY_STATUSES.has(status)) {
    // The address without its query, which is the flow's state, and no
    // body: the page may echo the address typed into it.
    const { origin, pathname } = new URL(url)
    return toHttpError(
      { url: `${origin}${pathname}` },
      { data: '', headers: {}, status },
    )
  }
  const refusal =
    reason === '' ? message : `MELCloud Home rejected the sign-in: ${reason}`
  return LOCKOUT_REASON.test(refusal)
    ? new AuthenticationThrottledError(refusal, { retryAfter: LOCKOUT })
    : new AuthenticationError(refusal)
}

/**
 * Navigate to the Cognito login page and submit credentials.
 * @param options - The credential submission options.
 * @param options.authorizeUrl - The OIDC authorize URL to start from.
 * @param options.credentials - The user's login credentials.
 * @param options.jar - CookieJar for the auth flow.
 * @param options.limits - What bounds each request of the step.
 * @returns The callback location URL after credential submission.
 * @throws An {@link AuthenticationError} when the credentials are rejected.
 */
const submitCredentials = async ({
  authorizeUrl,
  credentials,
  jar,
  limits,
}: SubmitCredentialsOptions): Promise<string> => {
  const { data: html } = await authFollowRedirects({
    jar,
    limits,
    url: authorizeUrl,
  })
  const action = extractFormAction(html)
  if (action === null) {
    throw new Error('Could not find login form action')
  }
  const form = new URLSearchParams({
    ...extractHiddenFields(html),
    cognitoAsfData: '',
    password: credentials.password,
    username: credentials.username,
  })
  const submitResponse = await authRequest({
    body: form.toString(),
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    jar,
    limits,
    method: 'post',
    url: action,
  })
  const callbackLocation = String(submitResponse.headers.location ?? '')
  if (callbackLocation === '') {
    // A re-rendered login page instead of a redirect is Cognito refusing
    // the credentials: classified so the login backoff engages instead of
    // hammering doomed sign-ins on every sync.
    throw toSignInFailure(
      { data: submitResponse.data, status: submitResponse.status, url: action },
      'Credential submission was not redirected',
    )
  }
  return resolveUrl({ base: action, location: callbackLocation })
}

/**
 * Follow the callback chain and extract the authorization code.
 * @param callbackUrl - Cognito-issued URL that starts the redirect hops.
 * @param jar - Carries the session cookies across the redirect hops.
 * @param limits - What bounds each request of the chain.
 * @returns The one-time `code` query value from the final IdentityServer
 * redirect.
 * @throws An {@link AuthenticationError} when the callback carries no
 * authorization code.
 */
const extractAuthorizationCode = async (
  callbackUrl: string,
  jar: CookieJar,
  limits: RequestLimits,
): Promise<string> => {
  const landing = await authFollowRedirects({ jar, limits, url: callbackUrl })
  const { host, pathname, protocol, searchParams } = new URL(landing.url)
  const code = searchParams.get('code')
  if (code === null) {
    // The IdP concluded the flow without granting a code — a refusal, not
    // a transport failure. A refused pair is sent BACK to the login page,
    // which holds the reason; elsewhere the landing spot and the OIDC
    // error params carry it (query values other than these never leak).
    const oidcError = searchParams.get('error')
    const description = searchParams.get('error_description')
    const details = [
      `landed on ${protocol}//${host}${pathname}`,
      ...(oidcError === null ? [] : [`error=${oidcError}`]),
      ...(description === null ? [] : [description]),
    ].join('; ')
    throw toSignInFailure(
      landing,
      `No authorization code in callback (${details})`,
    )
  }
  return code
}

/**
 * POST to the IdentityServer token endpoint and validate the response.
 * @param options - Form parameters plus limits plumbing for the token call.
 * @param options.limits - What bounds the request.
 * @param options.params - URL-encoded form parameters for the token request.
 * @returns The token response, validated by the Zod schema.
 */
const tokenRequest = async ({
  limits,
  params,
}: {
  limits: RequestLimits
  params: Record<string, string>
}): Promise<HomeTokenResponse> => {
  const form = new URLSearchParams(params)
  const { data: tokens } = await fetchPostForm({
    body: form.toString(),
    headers: {
      Authorization: AUTH_BASIC,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    limits,
    url: `${AUTH_BASE_URL}${TOKEN_PATH}`,
  })
  return parseOrThrow(HomeTokenResponseSchema, tokens, 'OIDC token endpoint')
}

/**
 * Full headless OIDC login: PAR → Cognito → token exchange.
 * @param options - Credentials plus limits plumbing for the full login flow.
 * @param options.credentials - The user's login credentials.
 * @param options.credentials.password - The user's password.
 * @param options.credentials.username - The user's username.
 * @param options.limits - What bounds each request of the flow.
 * @returns The token response containing access and refresh tokens.
 */
export const performTokenAuth = async ({
  credentials,
  limits,
}: {
  credentials: { password: string; username: string }
  limits: RequestLimits
}): Promise<HomeTokenResponse> => {
  const { challenge, verifier } = generatePKCE()
  const jar = new CookieJar()

  const requestUri = await par({ challenge, limits })
  const authorizeUrl = `${AUTH_BASE_URL}/connect/authorize?client_id=${CLIENT_ID}&request_uri=${encodeURIComponent(requestUri)}`

  const callbackUrl = await submitCredentials({
    authorizeUrl,
    credentials,
    jar,
    limits,
  })
  const code = await extractAuthorizationCode(callbackUrl, jar, limits)

  return tokenRequest({
    limits,
    params: {
      client_id: CLIENT_ID,
      code,
      code_verifier: verifier,
      grant_type: 'authorization_code',
      redirect_uri: REDIRECT_URI,
    },
  })
}

/**
 * What a renewal of the access token came to: the new tokens, a grant
 * the endpoint refused, or a failure that says nothing of the grant,
 * with the pause the endpoint asked for when it named one.
 */
export type TokenRenewal =
  | { readonly kind: 'refused' }
  | { readonly kind: 'renewed'; readonly tokens: HomeTokenResponse }
  | {
      readonly kind: 'undecided'
      readonly retryAfter: Temporal.Duration | null
    }

// The token endpoint's own refusals (RFC 6749, section 5.2): a 400 for a
// grant it holds invalid, expired or revoked, a 401 for a client it does
// not know. Nothing else answers for the grant: a server error, a
// throttle, a page an intermediary put in its place, an answer cut short
// or unreadable, a transport failure whatever the runtime calls it, the
// caller's own abort. Telling a failure by its wording read Node's alone
// (`fetch failed`): workerd's `Network connection lost.` ended sessions
// nobody had refused.
const REFUSAL_STATUSES: ReadonlySet<number> = new Set([
  HttpStatus.BadRequest,
  HttpStatus.Unauthorized,
])

const isRenewalRefused = (error: unknown): boolean =>
  isHttpError(error) && REFUSAL_STATUSES.has(error.response.status)

// The pause the endpoint asked for, in RFC 9110's delta-seconds, the form
// a throttle or an unavailable server sends. Another form reads as none.
const toRetryAfter = (error: unknown): Temporal.Duration | null => {
  if (!isHttpError(error)) {
    return null
  }
  const value = error.response.headers['retry-after']
  const seconds = typeof value === 'string' ? Number(value) : Number.NaN
  return Number.isSafeInteger(seconds) && seconds > 0
    ? Temporal.Duration.from({ seconds })
    : null
}

/**
 * Exchange a refresh token for a fresh access token. It never throws:
 * the caller reads what the exchange came to, and a failure is logged
 * so its mode stays observable: a failure the core has a class for (a
 * refused or expired grant is a 4xx `HttpError`, a network blip a
 * `fetch failed`) as ONE line naming its cause chain, anything else
 * with its error object, whose stack is what locates a bug.
 * @param options - Refresh token plus logging and limits plumbing.
 * @param options.refreshToken - The user's refresh token.
 * @param options.limits - What bounds the request.
 * @param options.logger - Sink the failure line is written to.
 * @returns The new tokens, or which of the two failures it met: a
 * grant the endpoint refused is spent, one it gave no verdict on is
 * still the caller's to renew, once the pause the endpoint asked for
 * has run.
 */
export const refreshAccessToken = async ({
  limits,
  logger,
  refreshToken,
}: {
  limits: RequestLimits
  logger: Logger
  refreshToken: string
}): Promise<TokenRenewal> => {
  const request = {
    limits,
    params: {
      client_id: CLIENT_ID,
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
    },
  }
  try {
    return { kind: 'renewed', tokens: await tokenRequest(request) }
  } catch (error) {
    logFailure(logger, 'Refresh token exchange failed:', error)
    return isRenewalRefused(error)
      ? { kind: 'refused' }
      : { kind: 'undecided', retryAfter: toRetryAfter(error) }
  }
}
