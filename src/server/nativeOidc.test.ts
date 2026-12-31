import { createHash } from "node:crypto"
import * as http from "node:http"

import { afterEach, beforeEach, describe, expect, it } from "vitest"

import {
  beginNativeLogin,
  buildClearLoginAttemptCookie,
  completeNativeLogin,
  handleOAuthStart,
  readLoginAttempt,
} from "./nativeOidc"
import { buildKnownDeviceSetCookie, silentLoginRedirect } from "./silentLogin"

interface UpstreamRequest {
  method: string
  url: string
  body: string
}

let server: http.Server
let upstreamRequests: UpstreamRequest[] = []
let configStatus = 200
let tokenResponse: { status: number; body: string } = {
  status: 200,
  body: JSON.stringify({ access_token: "mealie-jwt", token_type: "bearer", expires_in: 172800 }),
}

const providerConfig = {
  authorization_endpoint: "https://accounts.google.com/o/oauth2/v2/auth",
  client_id: "google-client-id",
  scope: "openid email profile",
}

function startServer(): Promise<void> {
  return new Promise(resolve => {
    server = http.createServer((req, res) => {
      let rawBody = ""
      req.on("data", chunk => {
        rawBody += chunk
      })
      req.on("end", () => {
        upstreamRequests.push({ method: req.method ?? "GET", url: req.url ?? "/", body: rawBody })
        if (req.url === "/api/auth/oauth/native/config") {
          res.writeHead(configStatus, { "content-type": "application/json" })
          res.end(
            configStatus === 200
              ? JSON.stringify(providerConfig)
              : JSON.stringify({ detail: "Unavailable" })
          )
          return
        }
        if (req.url === "/api/auth/oauth/native/token") {
          res.writeHead(tokenResponse.status, { "content-type": "application/json" })
          res.end(tokenResponse.body)
          return
        }
        res.writeHead(404)
        res.end()
      })
    })
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as { port: number }
      process.env.MEALIE_INTERNAL_URL = `http://127.0.0.1:${port}`
      resolve()
    })
  })
}

beforeEach(async () => {
  process.env.SESSION_SECRET = "unit-test-secret"
  upstreamRequests = []
  configStatus = 200
  tokenResponse = {
    status: 200,
    body: JSON.stringify({ access_token: "mealie-jwt", token_type: "bearer", expires_in: 172800 }),
  }
  await startServer()
})

afterEach(async () => {
  delete process.env.PUBLIC_ORIGIN
  await new Promise<void>(resolve => server.close(() => resolve()))
})

function startRequest(query = "", cookie?: string): Request {
  return new Request(`https://app/api/auth/oauth${query}`, {
    headers: {
      host: "manaaki.micsco.nz",
      "x-forwarded-proto": "https",
      ...(cookie ? { cookie } : {}),
    },
  })
}

function attemptFrom(res: Response) {
  const state = new URL(res.headers.get("location") ?? "").searchParams.get("state")
  return readLoginAttempt(
    new Request(`https://app/x?state=${state}`, {
      headers: {
        "x-forwarded-proto": "https",
        cookie: (res.headers.getSetCookie().find(c => c.includes("manaaki_oidc_")) ?? "").split(
          ";"
        )[0],
      },
    })
  )
}

function cookieHeaderFrom(setCookie: string): string {
  return setCookie.split(";")[0]
}

async function startLogin(): Promise<{ location: URL; cookie: string }> {
  const res = await beginNativeLogin(startRequest())
  const setCookie = res.headers.get("set-cookie") ?? ""
  return {
    location: new URL(res.headers.get("location") ?? ""),
    cookie: cookieHeaderFrom(setCookie),
  }
}

function completeRequest(query: string, cookie?: string): Request {
  return new Request(`https://app/api/auth/complete?${query}`, {
    headers: {
      host: "manaaki.micsco.nz",
      "x-forwarded-proto": "https",
      ...(cookie ? { cookie } : {}),
    },
  })
}

function sha256Base64Url(value: string): string {
  return createHash("sha256").update(value).digest("base64url")
}

describe("beginNativeLogin", () => {
  it("redirects to the provider with PKCE, state, nonce and manaaki's own /login return address", async () => {
    const res = await beginNativeLogin(startRequest())

    expect(res.status).toBe(302)
    const location = new URL(res.headers.get("location") ?? "")
    expect(location.origin + location.pathname).toBe(providerConfig.authorization_endpoint)
    expect(location.searchParams.get("client_id")).toBe("google-client-id")
    expect(location.searchParams.get("response_type")).toBe("code")
    expect(location.searchParams.get("scope")).toBe("openid email profile")
    expect(location.searchParams.get("redirect_uri")).toBe("https://manaaki.micsco.nz/login")
    expect(location.searchParams.get("code_challenge_method")).toBe("S256")

    const attempt = readLoginAttempt(
      new Request(`https://app/x?state=${location.searchParams.get("state")}`, {
        headers: {
          "x-forwarded-proto": "https",
          cookie: cookieHeaderFrom(res.headers.get("set-cookie") ?? ""),
        },
      })
    )
    expect(attempt).not.toBeNull()
    expect(location.searchParams.get("state")).toBe(attempt?.state)
    expect(location.searchParams.get("nonce")).toBe(attempt?.nonce)
    expect(location.searchParams.get("code_challenge")).toBe(
      sha256Base64Url(attempt?.codeVerifier ?? "")
    )
  })

  it("stores the login attempt in a short-lived, HttpOnly, host-only cookie", async () => {
    const res = await beginNativeLogin(startRequest())
    const setCookie = res.headers.get("set-cookie") ?? ""

    const state = new URL(res.headers.get("location") ?? "").searchParams.get("state")
    expect(setCookie.startsWith(`__Host-manaaki_oidc_${state}=`)).toBe(true)
    expect(setCookie).toContain("HttpOnly")
    expect(setCookie).toContain("Secure")
    expect(setCookie).toContain("SameSite=Lax")
    expect(setCookie).toContain("Max-Age=600")
    expect(setCookie).not.toContain(res.headers.get("location") ?? "unreachable")
  })

  it("defaults to an interactive login that returns to /recipes", async () => {
    const res = await beginNativeLogin(startRequest())
    const location = new URL(res.headers.get("location") ?? "")
    expect(location.searchParams.has("prompt")).toBe(false)
    expect(location.searchParams.has("login_hint")).toBe(false)
    expect(attemptFrom(res)).toMatchObject({ returnTo: "/recipes", silent: false })
    expect(res.headers.getSetCookie().some(c => c.includes("manaaki_silent="))).toBe(false)
  })

  it("remembers a same-origin returnTo and discards foreign ones", async () => {
    const same = await beginNativeLogin(startRequest("?returnTo=%2Fplan%3Fweek%3D2"))
    expect(attemptFrom(same)?.returnTo).toBe("/plan?week=2")
    const foreign = await beginNativeLogin(startRequest("?returnTo=https%3A%2F%2Fevil.example"))
    expect(attemptFrom(foreign)?.returnTo).toBe("/recipes")
    const disguised = await beginNativeLogin(startRequest("?returnTo=%2F%09%2Fevil.example"))
    expect(attemptFrom(disguised)?.returnTo).toBe("/recipes")
  })

  it("runs a silent attempt with prompt=none, the known email as login_hint, and a loop-guard marker", async () => {
    const known = buildKnownDeviceSetCookie("mike@example.com", true).split(";")[0]
    const res = await beginNativeLogin(startRequest("?silent=1&returnTo=%2Fplan", known))

    const location = new URL(res.headers.get("location") ?? "")
    expect(location.searchParams.get("prompt")).toBe("none")
    expect(location.searchParams.get("login_hint")).toBe("mike@example.com")
    expect(attemptFrom(res)).toMatchObject({ returnTo: "/plan", silent: true })
    const marker = res.headers.getSetCookie().find(c => c.startsWith("__Host-manaaki_silent="))
    expect(marker).toContain("Max-Age=600")
  })

  it("generates a fresh state and verifier for every attempt", async () => {
    const first = await startLogin()
    const second = await startLogin()
    expect(first.location.searchParams.get("state")).not.toBe(
      second.location.searchParams.get("state")
    )
    expect(first.cookie).not.toBe(second.cookie)
  })

  it("prefers PUBLIC_ORIGIN over the Host header when configured", async () => {
    process.env.PUBLIC_ORIGIN = "https://manaaki.micsco.nz"
    const res = await beginNativeLogin(
      new Request("https://app/api/auth/oauth", {
        headers: { host: "spoofed.example", "x-forwarded-proto": "http" },
      })
    )
    const location = new URL(res.headers.get("location") ?? "")
    expect(location.searchParams.get("redirect_uri")).toBe("https://manaaki.micsco.nz/login")
  })
})

describe("completeNativeLogin", () => {
  it("exchanges the code through Mealie's native token endpoint with the stored verifier", async () => {
    const { location, cookie } = await startLogin()
    const state = location.searchParams.get("state") ?? ""
    const attempt = readLoginAttempt(
      new Request(`https://app/x?state=${state}`, {
        headers: { "x-forwarded-proto": "https", cookie },
      })
    )

    const token = await completeNativeLogin(
      completeRequest(`code=auth-code&state=${state}`, cookie)
    )

    expect(token).toBe("mealie-jwt")
    const exchange = upstreamRequests.find(r => r.url === "/api/auth/oauth/native/token")
    expect(exchange?.method).toBe("POST")
    expect(JSON.parse(exchange?.body ?? "{}")).toEqual({
      code: "auth-code",
      code_verifier: attempt?.codeVerifier,
      redirect_uri: "https://manaaki.micsco.nz/login",
      nonce: attempt?.nonce,
    })
  })

  it("rejects a state that does not match the stored attempt without contacting Mealie", async () => {
    const { cookie } = await startLogin()
    const forged = "forged-state-0123456789"
    const relabelled = cookie.replace(
      /^__Host-manaaki_oidc_[^=]+=/,
      `__Host-manaaki_oidc_${forged}=`
    )
    upstreamRequests = []

    await expect(
      completeNativeLogin(completeRequest(`code=auth-code&state=${forged}`, relabelled))
    ).rejects.toThrow(/state mismatch/i)
    expect(upstreamRequests).toEqual([])
  })

  it("finds no attempt for a state it never started", async () => {
    const { cookie } = await startLogin()
    upstreamRequests = []

    await expect(
      completeNativeLogin(completeRequest("code=auth-code&state=forged-state-0123456789", cookie))
    ).rejects.toThrow(/no login attempt/i)
    expect(upstreamRequests).toEqual([])
  })

  it("keeps two sign-ins started together independent", async () => {
    const first = await startLogin()
    const second = await startLogin()
    const bothCookies = `${first.cookie}; ${second.cookie}`
    const firstState = first.location.searchParams.get("state") ?? ""
    expect(first.cookie.split("=")[0]).not.toBe(second.cookie.split("=")[0])

    await expect(
      completeNativeLogin(completeRequest(`code=auth-code&state=${firstState}`, bothCookies))
    ).resolves.toBe("mealie-jwt")
  })

  it("rejects when no login attempt cookie is present", async () => {
    await expect(
      completeNativeLogin(completeRequest("code=auth-code&state=whatever"))
    ).rejects.toThrow()
    expect(upstreamRequests).toEqual([])
  })

  it("rejects when Mealie refuses the exchange", async () => {
    const { location, cookie } = await startLogin()
    tokenResponse = { status: 401, body: JSON.stringify({ detail: "Unauthorized" }) }

    await expect(
      completeNativeLogin(
        completeRequest(`code=auth-code&state=${location.searchParams.get("state")}`, cookie)
      )
    ).rejects.toThrow(/401/)
  })
})

describe("buildClearLoginAttemptCookie", () => {
  it("expires the attempt cookie under the same name and flags", () => {
    const cleared = buildClearLoginAttemptCookie(true, "state-0123456789abcdef")
    expect(cleared).toMatch(/^__Host-manaaki_oidc_state-0123456789abcdef=;/)
    expect(cleared).toContain("Max-Age=0")
    expect(cleared).toContain("Secure")
  })
})

describe("handleOAuthStart", () => {
  it("returns a silent start to its safe returnTo with a cooldown marker when Mealie config fails", async () => {
    configStatus = 503
    const known = buildKnownDeviceSetCookie("mike@example.com", true).split(";")[0]

    const res = await handleOAuthStart(startRequest("?silent=1&returnTo=%2Fplan%3Fweek%3D2", known))

    expect(res.status).toBe(302)
    expect(res.headers.get("location")).toBe("/plan?week=2")
    expect(res.headers.get("cache-control")).toBe("no-store")
    const marker = res.headers
      .getSetCookie()
      .find(cookie => cookie.startsWith("__Host-manaaki_silent=1"))
    expect(marker).toContain("Max-Age=600")
    expect(
      silentLoginRedirect(
        new Request("https://app/plan?week=2", {
          headers: {
            host: "manaaki.micsco.nz",
            "x-forwarded-proto": "https",
            accept: "text/html",
            cookie: `${known}; ${cookieHeaderFrom(marker ?? "")}`,
          },
        })
      )
    ).toBeNull()
  })

  it("falls back to /recipes for an unsafe returnTo on silent start failure", async () => {
    configStatus = 503

    const res = await handleOAuthStart(
      startRequest("?silent=1&returnTo=https%3A%2F%2Fevil.example")
    )

    expect(res.status).toBe(302)
    expect(res.headers.get("location")).toBe("/recipes")
    expect(res.headers.get("cache-control")).toBe("no-store")
    expect(res.headers.getSetCookie().some(cookie => cookie.includes("manaaki_silent=1"))).toBe(
      true
    )
  })

  it("redirects an interactive start to /login?error=oauth without a silent marker when config fails", async () => {
    configStatus = 503

    const res = await handleOAuthStart(startRequest())

    expect(res.status).toBe(302)
    expect(res.headers.get("location")).toBe("/login?error=oauth")
    expect(res.headers.get("cache-control")).toBe("no-store")
    expect(res.headers.getSetCookie().some(cookie => cookie.includes("manaaki_silent="))).toBe(
      false
    )
  })
})
