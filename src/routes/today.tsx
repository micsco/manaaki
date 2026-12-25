import { createFileRoute, redirect } from "@tanstack/react-router"

import { fetchCurrentUser } from "../api/auth"
import { TodayMeals } from "../components/TodayMeals"
import { loginStartHref } from "../utils/loginReturn"

export const Route = createFileRoute("/today")({
  head: () => ({ meta: [{ title: "Today · Manaaki" }] }),
  beforeLoad: async ({ location }) => {
    const { isAnonymous } = await fetchCurrentUser()
    if (isAnonymous) throw redirect({ href: loginStartHref(location.href) })
  },
  component: TodayMeals,
})
