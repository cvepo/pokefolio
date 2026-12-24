import { afterEach, describe, expect, it, vi } from "vitest"
import { buildDashboardUrl } from "./use-dashboard"

describe("buildDashboardUrl", () => {
  it("builds the app-absolute dashboard path used by the BFF", () => {
    expect(buildDashboardUrl(undefined, "1M")).toBe("/api/dashboard?timeframe=1M")
    expect(buildDashboardUrl("portfolio-1", "7D")).toBe(
      "/api/dashboard?portfolioId=portfolio-1&timeframe=7D"
    )
  })
})

describe("dashboard fetch uses the /pokefolio base path", () => {
  afterEach(() => {
    delete process.env.NEXT_PUBLIC_BASE_PATH
    vi.restoreAllMocks()
    vi.resetModules()
  })

  it("prefixes /api/dashboard so the browser does not hit the personal site root", async () => {
    process.env.NEXT_PUBLIC_BASE_PATH = "/pokefolio"
    vi.resetModules()
    const { apiFetch } = await import("@/lib/base-path")
    const { buildDashboardUrl: buildUrl } = await import("./use-dashboard")
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}"))

    await apiFetch(buildUrl(undefined, "1M"))

    expect(spy).toHaveBeenCalledWith("/pokefolio/api/dashboard?timeframe=1M", undefined)
  })
})
