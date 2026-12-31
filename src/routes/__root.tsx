import { type QueryClient, QueryClientProvider } from "@tanstack/react-query"
import {
  createRootRouteWithContext,
  HeadContent,
  Outlet,
  Scripts,
  useRouter,
} from "@tanstack/react-router"
import { NuqsAdapter } from "nuqs/adapters/tanstack-router"
import { useEffect, type ReactNode } from "react"

import { AppShell } from "../components/AppShell"
import { AppToasts } from "../components/AppToasts"
import { BuildInfo } from "../components/BuildInfo"
import { KitchenTimerHUD } from "../components/KitchenTimerHUD"
import { ShakeToRandomRecipe } from "../components/ShakeToRandomRecipe"
import { AnalyticsProvider, AnalyticsPageViews, usePostHog } from "../contexts/AnalyticsContext"
import { CookModeProvider } from "../contexts/CookModeContext"
import { MotionPermissionProvider } from "../contexts/MotionPermissionContext"
import { NavigationProvider } from "../contexts/NavigationContext"
import { TimerProvider } from "../contexts/TimerContext"
import { useAutoUpdate } from "../hooks/useAutoUpdate"
import { pruneExpiredDrafts } from "../hooks/usePersistentDraft"
import { queryClient } from "../lib/queryClient"
import manaakiLogoUrl from "../manaaki.svg?url"
import { quietRequestsBeforeUpdate } from "../pwa/appUpdate"
import { registerOfflineSupport } from "../pwa/client"
import { trackInstallation } from "../pwa/install"
import { quietQueries } from "../pwa/quietQueries"
import { warmVisiblePage } from "../pwa/warmPage"

import "@fontsource-variable/inter/wght.css"
import "@fontsource-variable/playfair-display/wght.css"
import "../styles/globals.css"

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      { name: "theme-color", content: "#030712" },
      { name: "mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-status-bar-style", content: "black-translucent" },
      { name: "apple-mobile-web-app-title", content: "Manaaki" },
      { title: "Manaaki" },
    ],
    links: [
      {
        rel: "icon",
        href: manaakiLogoUrl,
        type: "image/svg+xml",
      },
      {
        rel: "apple-touch-icon",
        href: "/apple-touch-icon.png",
      },
      {
        rel: "manifest",
        href: "/manifest.webmanifest",
      },
    ],
  }),
  component: RootComponent,
  notFoundComponent: NotFound,
})

function AutoUpdate() {
  useAutoUpdate(useRouter(), usePostHog())
  useEffect(() => quietRequestsBeforeUpdate(() => quietQueries(queryClient)), [])
  return null
}

function RootComponent() {
  const router = useRouter()
  useEffect(() => trackInstallation(), [])
  useEffect(() => pruneExpiredDrafts(), [])
  useEffect(() => {
    if (!import.meta.env.PROD) return
    const refreshShopping = () => {
      void queryClient.invalidateQueries({ queryKey: ["shopping"] })
    }
    const refreshRecipe = () => {
      void router.invalidate()
      void queryClient.invalidateQueries({ queryKey: ["recipe"] })
    }
    window.addEventListener("shopping-synced", refreshShopping)
    window.addEventListener("recipe-updated", refreshRecipe)
    let cancelled = false
    let cleanup: (() => void) | undefined
    void registerOfflineSupport(() => warmVisiblePage(queryClient))
      .then(dispose => {
        if (cancelled) dispose()
        else cleanup = dispose
      })
      .catch(() => {})
    return () => {
      window.removeEventListener("shopping-synced", refreshShopping)
      window.removeEventListener("recipe-updated", refreshRecipe)
      cancelled = true
      cleanup?.()
    }
  }, [router])

  return (
    <RootDocument>
      <QueryClientProvider client={queryClient}>
        <AnalyticsProvider>
          <AnalyticsPageViews />
          <AutoUpdate />
          <MotionPermissionProvider>
            <NuqsAdapter>
              <CookModeProvider>
                <TimerProvider>
                  <NavigationProvider>
                    <AppShell>
                      <Outlet />
                    </AppShell>
                  </NavigationProvider>
                  <KitchenTimerHUD />
                </TimerProvider>
              </CookModeProvider>
            </NuqsAdapter>
            <ShakeToRandomRecipe />
          </MotionPermissionProvider>
        </AnalyticsProvider>
      </QueryClientProvider>
    </RootDocument>
  )
}

function NotFound() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-gray-950">
      <div className="text-center">
        <h1 className="mb-4 text-4xl font-bold text-gray-100">404</h1>
        <p className="text-lg text-gray-400">Page not found.</p>
      </div>
    </div>
  )
}

function RootDocument({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body suppressHydrationWarning>
        <div className="root">{children}</div>
        <BuildInfo />
        <AppToasts />
        <Scripts />
      </body>
    </html>
  )
}
