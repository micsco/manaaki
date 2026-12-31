// src/server/proxy.test.ts
import * as http from "node:http"

import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { installTestPostHog } from "../test/serverPostHog"
import { handleApiProxy } from "./proxy"
import { buildSessionSetCookie, readSession, unsealSession } from "./session"
import { withServerTiming } from "./timing"

// ---------------------------------------------------------------------------
// Minimal local upstream server
// ---------------------------------------------------------------------------

interface UpstreamRequest {
  method: string
  url: string
  headers: http.IncomingHttpHeaders
  body: string
}

interface UpstreamResponse {
  status?: number
  headers?: Record<string, string | string[]>
  body?: string | Buffer
}

let server: http.Server
let serverPort: number
let lastUpstreamRequest: UpstreamRequest | null = null
let upstreamRequests: UpstreamRequest[] = []
let nextUpstreamResponse: UpstreamResponse = { status: 200, body: "{}" }
let responseFactory: ((request: UpstreamRequest) => UpstreamResponse) | null = null

// Optional per-path override so refresh tests can serve different endpoints.
let perPathResponses: Map<string, UpstreamResponse> = new Map()

function setNextResponse(res: UpstreamResponse) {
  nextUpstreamResponse = res
}

function setPathResponse(path: string, res: UpstreamResponse) {
  perPathResponses.set(path, res)
}

function setResponseFactory(factory: (request: UpstreamRequest) => UpstreamResponse) {
  responseFactory = factory
}

function startServer(): Promise<void> {
  return new Promise(resolve => {
    server = http.createServer((req, res) => {
      let rawBody = ""
      req.on("data", chunk => {
        rawBody += chunk
      })
      req.on("end", () => {
        lastUpstreamRequest = {
          method: req.method ?? "GET",
          url: req.url ?? "/",
          headers: req.headers,
          body: rawBody,
        }
        upstreamRequests.push(lastUpstreamRequest)

        const matchedPath = req.url ? perPathResponses.get(req.url.split("?")[0]) : undefined
        const response =
          responseFactory?.(lastUpstreamRequest) ?? matchedPath ?? nextUpstreamResponse
        const status = response.status ?? 200
        const body = response.body ?? ""

        res.writeHead(status, response.headers ?? {})
        res.end(body)
      })
    })
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address() as { port: number }
      serverPort = addr.port
      resolve()
    })
  })
}

// ---------------------------------------------------------------------------
// Test setup
// ---------------------------------------------------------------------------

beforeEach(async () => {
  await startServer()
  process.env.MEALIE_INTERNAL_URL = `http://127.0.0.1:${serverPort}`
  process.env.MEALIE_READONLY_TOKEN = "ro-token"
  process.env.SESSION_SECRET = "unit-test-secret"
  lastUpstreamRequest = null
  upstreamRequests = []
  nextUpstreamResponse = { status: 200, body: "{}" }
  responseFactory = null
  perPathResponses = new Map()
})

afterEach(async () => {
  await new Promise<void>(resolve => server.close(() => resolve()))
})

it("reports upstream and refresh durations while preserving refreshed cookies", async () => {
  setPathResponse("/api/auth/refresh", { body: JSON.stringify({ access_token: farFutureJwt() }) })
  const cookie = buildSessionSetCookie(nearExpiryJwt(), true).split(";")[0]
  const result = await withServerTiming(async () => ({
    response: await handleApiProxy(
      new Request("https://app/api/recipes", { headers: { cookie, "x-forwarded-proto": "https" } })
    ),
  }))
  expect(result.response.headers.get("Server-Timing")).toMatch(
    /session_refresh;dur=[\d.]+, mealie;dur=[\d.]+, app;dur=[\d.]+/
  )
  expect(result.response.headers.get("Set-Cookie")).toBeTruthy()
  expect(await result.response.text()).toBe("{}")
})

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function farFutureJwt(): string {
  return jwtWithExpiry(4102444800)
}

function nearExpiryJwt(): string {
  return jwtWithExpiry(Math.floor(Date.now() / 1000) + 60)
}

function expiredJwt(): string {
  return jwtWithExpiry(Math.floor(Date.now() / 1000) - 60)
}

function jwtWithExpiry(exp: number): string {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url")
  return `${b64({ alg: "HS256" })}.${b64({ sub: "u1", exp })}.sig`
}

function jwtIssuedHoursAgo(issuedHoursAgo: number, lifetimeHours: number): string {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url")
  const iat = Math.floor(Date.now() / 1000) - issuedHoursAgo * 3600
  const exp = iat + lifetimeHours * 3600
  return `${b64({ alg: "HS256" })}.${b64({ sub: "u1", iat, exp })}.sig`
}

function refreshedSessionToken(res: Response): string | null {
  const setCookieHeader = res.headers.get("set-cookie")
  if (!setCookieHeader) return null
  const cookieValue = setCookieHeader.split(";")[0].split("=").slice(1).join("=")
  return unsealSession(cookieValue)
}

function authedRequest(path: string, jwt: string, authenticatedAt?: number): Request {
  return new Request(`https://app${path}`, {
    headers: {
      host: "manaaki.micsco.nz",
      "x-forwarded-proto": "https",
      cookie: sessionCookieHeader(jwt, authenticatedAt),
    },
  })
}

function sessionCookieHeader(jwt: string, authenticatedAt?: number): string {
  const setCookie = buildSessionSetCookie(jwt, true, authenticatedAt)
  const value = setCookie.split(";")[0].split("=").slice(1).join("=")
  return `__Host-manaaki_session=${value}`
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("handleApiProxy — upstream Host", () => {
  it("addresses Mealie by its own internal host rather than impersonating manaaki's", async () => {
    setNextResponse({ status: 200, body: "[]" })
    const res = await handleApiProxy(
      new Request("https://app/api/recipes", {
        headers: {
          host: "manaaki.micsco.nz",
          "x-forwarded-proto": "https",
        },
      })
    )
    expect(res.status).toBe(200)
    expect(lastUpstreamRequest).not.toBeNull()
    expect(lastUpstreamRequest?.headers.host).toBe(`127.0.0.1:${serverPort}`)
    expect(lastUpstreamRequest?.headers.authorization).toBe("Bearer ro-token")
  })
})

describe("handleApiProxy — tracing", () => {
  it("keeps PostHog's and the app's telemetry headers away from Mealie", async () => {
    setNextResponse({ status: 200, body: "[]" })
    await handleApiProxy(
      new Request("https://app/api/recipes", {
        headers: {
          "x-posthog-distinct-id": "person-1",
          "x-posthog-session-id": "session-1",
          "x-posthog-window-id": "window-1",
          "x-manaaki-build": "abc1234",
          accept: "application/json",
        },
      })
    )
    expect(lastUpstreamRequest?.headers).not.toHaveProperty("x-posthog-distinct-id")
    expect(lastUpstreamRequest?.headers).not.toHaveProperty("x-posthog-session-id")
    expect(lastUpstreamRequest?.headers).not.toHaveProperty("x-posthog-window-id")
    expect(lastUpstreamRequest?.headers).not.toHaveProperty("x-manaaki-build")
    expect(lastUpstreamRequest?.headers.accept).toBe("application/json")
  })

  it("records the Mealie call as a span named by route", async () => {
    const posthog = installTestPostHog()
    try {
      setNextResponse({ status: 404, body: "{}" })
      await handleApiProxy(new Request("https://app/api/recipes/chicken-fajitas"))
      const span = posthog.span("mealie")
      expect(span?.attributes).toMatchObject({
        "mealie.request.method": "GET",
        "mealie.route": "/api/recipes/{slug}",
        "mealie.response.status_code": 404,
      })
      expect(span?.status).toBeUndefined()
      expect(posthog.span("mealie.slot_wait")).toBeUndefined()
    } finally {
      await posthog.uninstall()
    }
  })

  it("marks a Mealie server error on its span", async () => {
    const posthog = installTestPostHog()
    try {
      setNextResponse({ status: 503, body: "{}" })
      await handleApiProxy(new Request("https://app/api/recipes"))
      expect(posthog.span("mealie")?.status?.code).toBe("error")
    } finally {
      await posthog.uninstall()
    }
  })
})

describe("handleApiProxy — anonymous", () => {
  it("forwards allowed GET /api/recipes with the read-only token", async () => {
    setNextResponse({ status: 200, body: "[]" })
    const res = await handleApiProxy(
      new Request("https://app/api/recipes", {
        headers: { host: "manaaki.micsco.nz", "x-forwarded-proto": "https" },
      })
    )
    expect(res.status).toBe(200)
    expect(lastUpstreamRequest?.headers.authorization).toBe("Bearer ro-token")
    expect(lastUpstreamRequest?.url).toBe("/api/recipes")
  })

  it("blocks meal plans for anonymous with 403 — no upstream request made", async () => {
    const res = await handleApiProxy(
      new Request("https://app/api/households/mealplans", {
        headers: { host: "manaaki.micsco.nz" },
      })
    )
    expect(res.status).toBe(403)
    expect(lastUpstreamRequest).toBeNull()
  })

  it("blocks non-GET (POST /api/recipes) for anonymous with 403 — no upstream request", async () => {
    const res = await handleApiProxy(
      new Request("https://app/api/recipes", {
        method: "POST",
        headers: { host: "manaaki.micsco.nz" },
      })
    )
    expect(res.status).toBe(403)
    expect(lastUpstreamRequest).toBeNull()
  })

  it("rejects traversal and malformed paths without calling Mealie", async () => {
    const doubleEncoded = await handleApiProxy(
      new Request("https://app/api/recipes/%252e%252e/households/mealplans", {
        headers: { host: "manaaki.micsco.nz" },
      })
    )
    expect(doubleEncoded.status).toBe(400)
    expect(lastUpstreamRequest).toBeNull()

    const repeatedSlash = await handleApiProxy(
      new Request("https://app/api/recipes//timeline/events", {
        headers: { host: "manaaki.micsco.nz" },
      })
    )
    expect(repeatedSlash.status).toBe(400)
    expect(lastUpstreamRequest).toBeNull()

    const encodedSlash = await handleApiProxy(
      new Request("https://app/api/recipes/..%2fhouseholds/mealplans", {
        headers: { host: "manaaki.micsco.nz" },
      })
    )
    expect(encodedSlash.status).toBe(400)
    expect(lastUpstreamRequest).toBeNull()
  })
})

describe("handleApiProxy — authed", () => {
  it("forwards with the user token, strips client Authorization, cookie, and forwarding headers, sets Cache-Control", async () => {
    const jwt = farFutureJwt()
    setNextResponse({
      status: 200,
      headers: { "set-cookie": "mealie_session=leaked; Path=/" },
      body: "{}",
    })
    const res = await handleApiProxy(
      new Request("https://app/api/households/mealplans", {
        headers: {
          host: "manaaki.micsco.nz",
          "x-forwarded-proto": "https",
          "x-forwarded-for": "1.2.3.4",
          "x-forwarded-host": "evil.example",
          "x-real-ip": "1.2.3.4",
          forwarded: "for=1.2.3.4",
          cookie: sessionCookieHeader(jwt),
          authorization: "Bearer attacker",
        },
      })
    )
    expect(res.status).toBe(200)
    expect(lastUpstreamRequest?.headers.authorization).toBe(`Bearer ${jwt}`)
    expect(lastUpstreamRequest?.headers.cookie).toBeUndefined()
    expect(lastUpstreamRequest?.headers["x-forwarded-for"]).toBeUndefined()
    expect(lastUpstreamRequest?.headers["x-forwarded-host"]).toBeUndefined()
    expect(lastUpstreamRequest?.headers["x-real-ip"]).toBeUndefined()
    expect(lastUpstreamRequest?.headers.forwarded).toBeUndefined()
    expect(lastUpstreamRequest?.headers.host).toBe(`127.0.0.1:${serverPort}`)
    expect(res.headers.get("Cache-Control")).toBe("private, no-store")
    expect(res.headers.get("set-cookie")).toBeNull()
  })

  it("blocks admin and unused Mealie endpoints for signed-in users with 403", async () => {
    const jwt = farFutureJwt()
    for (const [method, path] of [
      ["GET", "/api/admin/users"],
      ["POST", "/api/users/api-tokens"],
      ["DELETE", "/api/recipes/banana-bread"],
    ]) {
      const res = await handleApiProxy(
        new Request(`https://app${path}`, {
          method,
          headers: {
            host: "manaaki.micsco.nz",
            "x-forwarded-proto": "https",
            cookie: sessionCookieHeader(jwt),
          },
        })
      )
      expect(res.status).toBe(403)
      expect(lastUpstreamRequest).toBeNull()
    }
  })
})

describe("handleApiProxy — invalid session recovery", () => {
  const fifteenDaysAgo = () => Math.floor(Date.now() / 1000) - 15 * 24 * 3600

  it("treats a session past its absolute lifetime as invalid on a private request", async () => {
    const res = await handleApiProxy(
      authedRequest("/api/households/mealplans", jwtIssuedHoursAgo(1, 48), fifteenDaysAgo())
    )

    expect(res.status).toBe(401)
    expect(res.headers.get("set-cookie")).toContain("Max-Age=0")
    expect(upstreamRequests).toEqual([])
  })

  it("serves a public request anonymously once the session is past its lifetime", async () => {
    const res = await handleApiProxy(
      authedRequest("/api/recipes", jwtIssuedHoursAgo(1, 48), fifteenDaysAgo())
    )

    expect(res.status).toBe(200)
    expect(res.headers.get("set-cookie")).toContain("Max-Age=0")
    expect(lastUpstreamRequest?.headers.authorization).toBe("Bearer ro-token")
  })

  it("falls back to the read-only token for an expired public session", async () => {
    setPathResponse("/api/auth/refresh", { status: 401 })
    setNextResponse({ status: 200, body: "[]" })

    const response = await handleApiProxy(
      new Request("https://app/api/recipes", {
        headers: {
          host: "manaaki.micsco.nz",
          "x-forwarded-proto": "https",
          cookie: sessionCookieHeader(expiredJwt()),
        },
      })
    )

    expect(response.status).toBe(200)
    expect(lastUpstreamRequest?.headers.authorization).toBe("Bearer ro-token")
    expect(response.headers.get("set-cookie")).toContain("Max-Age=0")
  })

  it("rejects a private request when refresh reports an invalid session", async () => {
    setPathResponse("/api/auth/refresh", { status: 401 })

    const response = await handleApiProxy(
      new Request("https://app/api/households/mealplans", {
        headers: {
          host: "manaaki.micsco.nz",
          "x-forwarded-proto": "https",
          cookie: sessionCookieHeader(nearExpiryJwt()),
        },
      })
    )

    expect(response.status).toBe(401)
    expect(response.headers.get("set-cookie")).toContain("Max-Age=0")
  })

  it("retries a public request with the read-only token after an upstream 401", async () => {
    setResponseFactory(request =>
      request.headers.authorization === "Bearer ro-token"
        ? { status: 200, body: "[]" }
        : { status: 401 }
    )

    const response = await handleApiProxy(
      new Request("https://app/api/recipes", {
        headers: {
          host: "manaaki.micsco.nz",
          "x-forwarded-proto": "https",
          cookie: sessionCookieHeader(farFutureJwt()),
        },
      })
    )

    expect(response.status).toBe(200)
    expect(lastUpstreamRequest?.headers.authorization).toBe("Bearer ro-token")
    expect(response.headers.get("set-cookie")).toContain("Max-Age=0")
  })

  it("clears the session when a private request receives an upstream 401", async () => {
    setNextResponse({ status: 401 })

    const response = await handleApiProxy(
      new Request("https://app/api/households/mealplans", {
        headers: {
          host: "manaaki.micsco.nz",
          "x-forwarded-proto": "https",
          cookie: sessionCookieHeader(farFutureJwt()),
        },
      })
    )

    expect(response.status).toBe(401)
    expect(response.headers.get("set-cookie")).toContain("Max-Age=0")
  })

  it("keeps using a valid token after a transient refresh failure", async () => {
    const jwt = nearExpiryJwt()
    setPathResponse("/api/auth/refresh", { status: 503 })
    setNextResponse({ status: 200, body: "{}" })

    const response = await handleApiProxy(
      new Request("https://app/api/households/mealplans", {
        headers: {
          host: "manaaki.micsco.nz",
          "x-forwarded-proto": "https",
          cookie: sessionCookieHeader(jwt),
        },
      })
    )

    expect(response.status).toBe(200)
    expect(lastUpstreamRequest?.headers.authorization).toBe(`Bearer ${jwt}`)
    expect(response.headers.get("set-cookie")).toBeNull()
  })
})

describe("handleApiProxy — redirect passthrough", () => {
  it("passes upstream 302 through to the browser without following it", async () => {
    const googleUrl = "https://accounts.google.com/o/oauth2/v2/auth?x=1"
    setNextResponse({
      status: 302,
      headers: { Location: googleUrl },
      body: "",
    })
    const res = await handleApiProxy(authedRequest("/api/households/mealplans", farFutureJwt()))
    expect(res.status).toBe(302)
    expect(res.headers.get("Location")).toBe(googleUrl)
  })
})

describe("handleApiProxy — refresh near-expiry token", () => {
  it("refreshes a near-expiry token and sets a fresh session cookie", async () => {
    const nearExpireJwt = nearExpiryJwt()

    // /api/auth/refresh → returns new access_token
    setPathResponse("/api/auth/refresh", {
      status: 200,
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ access_token: "refreshed-jwt" }),
    })
    // The actual forwarded request → 200
    nextUpstreamResponse = { status: 200, body: "{}" }

    const res = await handleApiProxy(
      new Request("https://app/api/households/mealplans", {
        headers: {
          host: "manaaki.micsco.nz",
          "x-forwarded-proto": "https",
          cookie: sessionCookieHeader(nearExpireJwt),
        },
      })
    )
    expect(res.status).toBe(200)

    // Fresh session cookie must be set
    const setCookieHeader = res.headers.get("set-cookie")
    expect(setCookieHeader).toBeTruthy()
    expect(setCookieHeader).toContain("__Host-manaaki_session")

    // Unsealed value must be the refreshed JWT
    const cookieValue = (setCookieHeader ?? "").split(";")[0].split("=").slice(1).join("=")
    const unsealed = unsealSession(cookieValue)
    expect(unsealed).toBe("refreshed-jwt")

    // The forwarded real request carried the refreshed token
    expect(lastUpstreamRequest?.headers.authorization).toBe("Bearer refreshed-jwt")
  })

  it("calls /api/auth/refresh with POST (Mealie 3.25 removed the GET form)", async () => {
    setPathResponse("/api/auth/refresh", {
      status: 200,
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ access_token: "refreshed-jwt" }),
    })

    await handleApiProxy(authedRequest("/api/households/mealplans", nearExpiryJwt()))

    const refreshCall = upstreamRequests.find(r => r.url === "/api/auth/refresh")
    expect(refreshCall?.method).toBe("POST")
  })
})

describe("handleApiProxy — sliding refresh policy", () => {
  beforeEach(() => {
    setPathResponse("/api/auth/refresh", {
      status: 200,
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ access_token: "refreshed-jwt" }),
    })
  })

  it("refreshes a token past half its lifetime even with hours left", async () => {
    const res = await handleApiProxy(
      authedRequest("/api/households/mealplans", jwtIssuedHoursAgo(30, 48))
    )

    expect(res.status).toBe(200)
    expect(refreshedSessionToken(res)).toBe("refreshed-jwt")
    expect(lastUpstreamRequest?.headers.authorization).toBe("Bearer refreshed-jwt")
  })

  it("shares one refresh between requests that arrive together", async () => {
    const jwt = jwtIssuedHoursAgo(30, 48)
    const responses = await Promise.all(
      ["/api/households/mealplans", "/api/recipes", "/api/foods"].map(path =>
        handleApiProxy(authedRequest(path, jwt))
      )
    )

    expect(responses.map(res => res.status)).toEqual([200, 200, 200])
    expect(responses.map(refreshedSessionToken)).toEqual([
      "refreshed-jwt",
      "refreshed-jwt",
      "refreshed-jwt",
    ])
    expect(upstreamRequests.filter(r => r.url === "/api/auth/refresh")).toHaveLength(1)
  })

  it("keeps the original sign-in time so refreshing never extends the session", async () => {
    const thirteenDaysAgo = Math.floor(Date.now() / 1000) - 13 * 24 * 3600
    const res = await handleApiProxy(
      authedRequest("/api/households/mealplans", jwtIssuedHoursAgo(30, 48), thirteenDaysAgo)
    )

    const refreshed = (res.headers.get("set-cookie") ?? "").split(";")[0]
    const session = readSession(
      new Request("https://app/", { headers: { cookie: refreshed, "x-forwarded-proto": "https" } })
    )
    expect(session).toMatchObject({ token: "refreshed-jwt", authenticatedAt: thirteenDaysAgo })
  })

  it("leaves a token alone before half its lifetime has elapsed", async () => {
    const jwt = jwtIssuedHoursAgo(10, 48)
    const res = await handleApiProxy(authedRequest("/api/households/mealplans", jwt))

    expect(res.status).toBe(200)
    expect(res.headers.get("set-cookie")).toBeNull()
    expect(upstreamRequests.map(r => r.url)).toEqual(["/api/households/mealplans"])
    expect(lastUpstreamRequest?.headers.authorization).toBe(`Bearer ${jwt}`)
  })

  it("falls back to the final-hour window for tokens without an iat claim", async () => {
    const jwt = jwtWithExpiry(Math.floor(Date.now() / 1000) + 2 * 3600)
    const res = await handleApiProxy(authedRequest("/api/households/mealplans", jwt))

    expect(res.status).toBe(200)
    expect(res.headers.get("set-cookie")).toBeNull()
    expect(upstreamRequests.map(r => r.url)).toEqual(["/api/households/mealplans"])
  })
})

describe("handleApiProxy — content-encoding passthrough", () => {
  it("retains content-encoding: gzip from upstream (node:http does not decompress)", async () => {
    // Simulate a gzip-encoded response; body bytes can be arbitrary for this test.
    const fakeGzipBody = Buffer.from([0x1f, 0x8b, 0x08, 0x00])
    setNextResponse({
      status: 200,
      headers: {
        "content-type": "application/json",
        "content-encoding": "gzip",
        "content-length": String(fakeGzipBody.length),
      },
      body: fakeGzipBody,
    })
    const res = await handleApiProxy(
      new Request("https://app/api/recipes", {
        headers: { host: "manaaki.micsco.nz", "x-forwarded-proto": "https" },
      })
    )
    expect(res.status).toBe(200)
    // content-encoding MUST be preserved — we stream raw bytes, not decoded body
    expect(res.headers.get("content-encoding")).toBe("gzip")
    // content-length MUST also be preserved
    expect(res.headers.get("content-length")).toBe(String(fakeGzipBody.length))
  })
})

describe("handleApiProxy — hop-by-hop headers", () => {
  it("strips hop-by-hop and Connection-nominated headers in both directions", async () => {
    setNextResponse({
      status: 200,
      headers: {
        "proxy-authenticate": "Basic realm=internal",
        te: "trailers",
        trailer: "x-checksum",
        connection: "x-upstream-hop, keep-alive",
        "x-upstream-hop": "secret",
        "x-keep": "yes",
      },
      body: "{}",
    })
    const res = await handleApiProxy(
      new Request("https://app/api/recipes", {
        headers: {
          host: "manaaki.micsco.nz",
          "x-forwarded-proto": "https",
          connection: "x-hop-secret, upgrade",
          "x-hop-secret": "do-not-forward",
          "transfer-encoding": "chunked",
          expect: "100-continue",
          "keep-alive": "timeout=5",
          upgrade: "websocket",
          te: "trailers",
          trailer: "x-checksum",
          "proxy-connection": "keep-alive",
          "proxy-authorization": "Basic abc",
          "x-client-keep": "forwarded",
        },
      })
    )
    expect(res.status).toBe(200)
    expect(lastUpstreamRequest?.headers.connection ?? "").not.toMatch(/x-hop-secret|upgrade/i)
    for (const header of [
      "x-hop-secret",
      "transfer-encoding",
      "expect",
      "keep-alive",
      "upgrade",
      "te",
      "trailer",
      "proxy-connection",
      "proxy-authorization",
    ]) {
      expect(lastUpstreamRequest?.headers).not.toHaveProperty(header)
    }
    expect(lastUpstreamRequest?.headers["x-client-keep"]).toBe("forwarded")
    for (const header of ["proxy-authenticate", "te", "trailer", "connection", "x-upstream-hop"]) {
      expect(res.headers.get(header)).toBeNull()
    }
    expect(res.headers.get("x-keep")).toBe("yes")
  })
})
