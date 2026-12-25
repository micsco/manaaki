import { Buffer } from "node:buffer"
import { readFile } from "node:fs/promises"
import { createServer } from "node:http"
import { extname, resolve, sep } from "node:path"
import process from "node:process"
import { gzipSync } from "node:zlib"

const root = resolve("dist/client")
const id = "00000000-0000-4000-8000-000000000001"
const recipe = {
  id,
  slug: "pasta-carbonara",
  name: "Pasta Carbonara",
  description: "A fixture recipe",
  image: "1",
  recipeServings: 4,
  recipeIngredient: [
    {
      referenceId: "one",
      display: "200g spaghetti",
      quantity: 200,
      food: { id: "food", name: "spaghetti" },
      unit: { id: "unit", name: "g" },
    },
  ],
  recipeInstructions: [{ id: "step", text: "Cook for 10 minutes." }],
  recipeCategory: [],
  tags: [],
  notes: [],
}
let checked = false
let disconnected = false
let release = 0

createServer(async (request, response) => {
  const url = new URL(request.url, "http://localhost:4174")
  if (url.pathname === "/__network") {
    disconnected = url.searchParams.get("offline") === "true"
    response.end("ok")
    return
  }
  if (url.pathname === "/__release") {
    release++
    response.end("ok")
    return
  }
  if (disconnected) {
    request.socket.destroy()
    return
  }
  response.setHeader("Cache-Control", "no-store")
  if (process.env.PERFORMANCE_TEST === "1" && url.pathname.startsWith("/ingest/")) {
    response.setHeader(
      "Content-Type",
      url.pathname.endsWith(".js") ? "text/javascript" : "application/json"
    )
    response.end(url.pathname.endsWith(".js") ? "" : "{}")
    return
  }
  if (url.pathname.startsWith("/api/media/")) {
    response.setHeader("Content-Type", "image/png")
    response.end(await readFile(resolve(root, "manaaki-192.png")))
    return
  }
  if (url.pathname.startsWith("/api/")) {
    response.setHeader("Content-Type", "application/json")
    let data = { items: [], total_pages: 1 }
    if (url.pathname === "/api/auth/me")
      data = {
        user: { id: "fixture-user", fullName: "Fixture Cook", groupSlug: "fixture" },
        isAnonymous: false,
      }
    if (url.pathname === "/api/recipes") data = { items: [recipe], total_pages: 1 }
    if (url.pathname.startsWith("/api/recipes/")) data = recipe
    if (url.pathname === "/api/recipes/create/url" && request.method === "POST") {
      recipe.recipeIngredient = [
        {
          quantity: 0,
          note: "200g spaghetti",
          display: "200g spaghetti",
          referenceId: "fixture-ingredient",
        },
      ]
      data = recipe.slug
    }
    if (url.pathname === "/api/parser/ingredients" && request.method === "POST")
      data = [
        {
          input: "200g spaghetti",
          confidence: { average: 0.6 },
          ingredient: {
            quantity: 200,
            food: { id: "food", name: "spaghetti" },
            unit: { id: "unit", name: "g" },
            display: "200g spaghetti",
          },
        },
      ]
    if (url.pathname === "/api/foods") data = { items: [{ id: "food", name: "spaghetti" }] }
    if (url.pathname === "/api/units") data = { items: [{ id: "unit", name: "g" }] }
    if (url.pathname === `/api/recipes/${id}` && request.method === "PATCH") {
      let body = ""
      for await (const chunk of request) body += chunk
      Object.assign(recipe, JSON.parse(body))
      data = recipe
    }
    if (url.pathname === "/api/households/mealplans")
      data = {
        items: [
          {
            id: 1,
            date: url.searchParams.get("start_date"),
            entryType: "dinner",
            recipeId: id,
            recipe,
          },
        ],
      }
    if (url.pathname === "/api/households/shopping/lists")
      data = { items: [{ id: "list", name: "Shopping" }] }
    if (url.pathname === "/api/households/shopping/items/item")
      data = { id: "item", shoppingListId: "list", display: "Spaghetti", checked }
    if (url.pathname === "/api/households/shopping/items/item" && request.method === "PUT") {
      let body = ""
      for await (const chunk of request) body += chunk
      checked = JSON.parse(body).checked
      data = {
        updatedItems: [{ id: "item", shoppingListId: "list", display: "Spaghetti", checked }],
      }
    }
    if (url.pathname === "/api/households/shopping/lists/list")
      data = {
        id: "list",
        name: "Shopping",
        listItems: [{ id: "item", shoppingListId: "list", display: "Spaghetti", checked }],
        recipeReferences: [],
      }
    response.end(JSON.stringify(data))
    return
  }
  const path = resolve(root, `.${url.pathname}`)
  if (path !== root && !path.startsWith(root + sep)) {
    response.writeHead(400).end()
    return
  }
  try {
    const file = extname(path) ? path : resolve(root, "offline-shell.html")
    const built = await readFile(file)
    const content =
      url.pathname === "/sw.js" && release > 0
        ? Buffer.concat([built, Buffer.from(`\nself.manaakiTestRelease = ${release}\n`)])
        : built
    response.setHeader(
      "Content-Type",
      {
        ".html": "text/html",
        ".js": "text/javascript",
        ".css": "text/css",
        ".png": "image/png",
        ".svg": "image/svg+xml",
        ".webmanifest": "application/manifest+json",
        ".woff2": "font/woff2",
      }[extname(file)] ?? "application/json"
    )
    if (process.env.PERFORMANCE_TEST === "1") {
      if (url.pathname.startsWith("/assets/"))
        response.setHeader("Cache-Control", "public, max-age=31536000, immutable")
      if (
        /\.(html|js|css|svg)$/.test(file) &&
        request.headers["accept-encoding"]?.includes("gzip")
      ) {
        response.setHeader("Content-Encoding", "gzip")
        response.setHeader("Vary", "Accept-Encoding")
        response.end(gzipSync(content))
        return
      }
    }
    response.end(content)
  } catch {
    response.writeHead(404).end()
  }
}).listen(4174, "127.0.0.1")
