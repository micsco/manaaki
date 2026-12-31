import { createHash, randomBytes, timingSafeEqual } from "node:crypto"

import { parseCookie, serializeCookie } from "./cookies"
import { mealieInternalUrl, mealieReadTimeoutMs, publicOriginOverride } from "./env"
import { reportLoginFailure } from "./loginFailures"
import { mealieFetch } from "./mealieUpstream"
import { isSecureRequest, sealJson, unsealJson } from "./session"
import { buildSilentAttemptMarkerCookie, readKnownDevice, safeReturnPath } from "./silentLogin"

const ATTEMPT_MAX_AGE_SECONDS = 600
const LOGIN_ERROR_PATH = "/login?error=oauth"
const OIDC_PURPOSE = "oidc"
const STATE_PATTERN = /^[A-Za-z0-9_-]{16,64}$/

export type LoginAttempt = {
  state: string
  nonce: string
  codeVerifier: string
  redirectUri: string
  returnTo: string
  silent: boolean
}

type ProviderConfig = {
  authorization_endpoint: string
  client_id: string
  scope: string
}

function attemptCookieName(secure: boolean, state: string): string {
  return `${secure ? "__Host-" : ""}manaaki_oidc_${state}`
}

export function loginAttemptState(request: Request): string | null {
  const state = new URL(request.url).searchParams.get("state")
  return state && STATE_PATTERN.test(state) ? state : null
}

function attemptCookieOptions(secure: boolean, maxAge: number) {
  return { maxAge, httpOnly: true, secure, sameSite: "lax" as const, path: "/" }
}

async function fetchProviderConfig(signal?: AbortSignal): Promise<ProviderConfig> {
  const res = await mealieFetch(`${mealieInternalUrl()}/api/auth/oauth/native/config`, { signal })
  if (!res.ok) {
    await res.body?.cancel()
    throw new Error(`OIDC provider config unavailable: ${res.status}`)
  }
  return (await res.json()) as ProviderConfig
}

function publicOrigin(request: Request): string {
  const configured = publicOriginOverride()
  if (configured) return configured
  const host = request.headers.get("host")
  if (!host) throw new Error("Missing Host header")
  return `${isSecureRequest(request) ? "https" : "http"}://${host}`
}

function codeChallenge(verifier: string): string {
  return createHash("sha256").update(verifier).digest("base64url")
}

function equalStates(a: string, b: string): boolean {
  const left = Buffer.from(a)
  const right = Buffer.from(b)
  return left.length === right.length && timingSafeEqual(left, right)
}

export async function beginNativeLogin(request: Request): Promise<Response> {
  const config = await fetchProviderConfig(request.signal)
  const params = new URL(request.url).searchParams
  const silent = params.get("silent") === "1"
  const attempt: LoginAttempt = {
    state: randomBytes(16).toString("base64url"),
    nonce: randomBytes(16).toString("base64url"),
    codeVerifier: randomBytes(32).toString("base64url"),
    redirectUri: `${publicOrigin(request)}/login`,
    returnTo: safeReturnPath(params.get("returnTo")),
    silent,
  }

  const authorize = new URL(config.authorization_endpoint)
  authorize.searchParams.set("response_type", "code")
  authorize.searchParams.set("client_id", config.client_id)
  authorize.searchParams.set("redirect_uri", attempt.redirectUri)
  authorize.searchParams.set("scope", config.scope)
  authorize.searchParams.set("state", attempt.state)
  authorize.searchParams.set("nonce", attempt.nonce)
  authorize.searchParams.set("code_challenge", codeChallenge(attempt.codeVerifier))
  authorize.searchParams.set("code_challenge_method", "S256")
  if (silent) {
    authorize.searchParams.set("prompt", "none")
    const known = readKnownDevice(request)
    if (known) authorize.searchParams.set("login_hint", known.email)
  }

  const secure = isSecureRequest(request)
  const headers = new Headers({ Location: authorize.toString(), "Cache-Control": "no-store" })
  headers.append(
    "Set-Cookie",
    serializeCookie(
      attemptCookieName(secure, attempt.state),
      sealJson(attempt, OIDC_PURPOSE),
      attemptCookieOptions(secure, ATTEMPT_MAX_AGE_SECONDS)
    )
  )
  if (silent) headers.append("Set-Cookie", buildSilentAttemptMarkerCookie(secure))
  return new Response(null, { status: 302, headers })
}

export function readLoginAttempt(request: Request): LoginAttempt | null {
  const state = loginAttemptState(request)
  if (!state) return null
  const sealed = parseCookie(
    request.headers.get("cookie"),
    attemptCookieName(isSecureRequest(request), state)
  )
  if (!sealed) return null
  const parsed = unsealJson(sealed, OIDC_PURPOSE) as Partial<LoginAttempt> | null
  if (
    !parsed ||
    typeof parsed.state !== "string" ||
    typeof parsed.nonce !== "string" ||
    typeof parsed.codeVerifier !== "string" ||
    typeof parsed.redirectUri !== "string"
  ) {
    return null
  }
  return {
    state: parsed.state,
    nonce: parsed.nonce,
    codeVerifier: parsed.codeVerifier,
    redirectUri: parsed.redirectUri,
    returnTo: safeReturnPath(typeof parsed.returnTo === "string" ? parsed.returnTo : null),
    silent: parsed.silent === true,
  }
}

export function buildClearLoginAttemptCookie(secure: boolean, state: string): string {
  return serializeCookie(attemptCookieName(secure, state), "", attemptCookieOptions(secure, 0))
}

export async function handleOAuthStart(request: Request): Promise<Response> {
  try {
    return await beginNativeLogin(request)
  } catch (error) {
    reportLoginFailure("start", error)
    const params = new URL(request.url).searchParams
    const silent = params.get("silent") === "1"
    const headers = new Headers({ "Cache-Control": "no-store" })
    if (silent) {
      headers.set("Location", safeReturnPath(params.get("returnTo")))
      headers.append("Set-Cookie", buildSilentAttemptMarkerCookie(isSecureRequest(request)))
    } else {
      headers.set("Location", LOGIN_ERROR_PATH)
    }
    return new Response(null, { status: 302, headers })
  }
}

export async function completeNativeLogin(request: Request): Promise<string> {
  const url = new URL(request.url)
  const code = url.searchParams.get("code")
  const state = url.searchParams.get("state")
  if (!code || !state) throw new Error("Missing code/state")

  const attempt = readLoginAttempt(request)
  if (!attempt) throw new Error("No login attempt in progress")
  if (!equalStates(attempt.state, state)) throw new Error("OIDC state mismatch")

  const res = await mealieFetch(`${mealieInternalUrl()}/api/auth/oauth/native/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      code,
      code_verifier: attempt.codeVerifier,
      redirect_uri: attempt.redirectUri,
      nonce: attempt.nonce,
    }),
    signal: request.signal,
    timeoutMs: mealieReadTimeoutMs(),
  })
  if (!res.ok) {
    await res.body?.cancel()
    throw new Error(`OIDC token exchange failed: ${res.status}`)
  }
  const body = (await res.json()) as { access_token?: unknown }
  if (typeof body.access_token !== "string")
    throw new Error("OIDC token exchange returned no access_token")
  return body.access_token
}
