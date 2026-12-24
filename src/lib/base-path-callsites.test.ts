import { readdirSync, readFileSync, statSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

const ROOT = path.resolve(__dirname, "..")

function walk(dir: string): string[] {
  const entries = readdirSync(dir)
  const files: string[] = []
  for (const entry of entries) {
    const full = path.join(dir, entry)
    if (statSync(full).isDirectory()) files.push(...walk(full))
    else if (/\.(ts|tsx)$/.test(entry) && !entry.endsWith(".test.ts") && !entry.endsWith(".test.tsx")) {
      files.push(full)
    }
  }
  return files
}

/**
 * Client modules must not call `fetch("/api/...")` directly. Under
 * www.enzohiu.com/pokefolio that request leaves the app and 404s on the
 * personal site. Use `apiFetch` instead.
 */
describe("client API calls stay under the base path", () => {
  it("does not use bare fetch('/api/...') in browser modules", () => {
    const files = [
      ...walk(path.join(ROOT, "app")),
      ...walk(path.join(ROOT, "components")),
      path.join(ROOT, "lib/dashboard/use-dashboard.ts"),
      path.join(ROOT, "lib/use-sync-status.ts"),
      path.join(ROOT, "lib/use-active-portfolio.ts"),
    ]

    const offenders: string[] = []
    for (const file of files) {
      const source = readFileSync(file, "utf8")
      if (!source.includes('"use client"') && !file.endsWith("use-dashboard.ts") && !file.endsWith("use-sync-status.ts") && !file.endsWith("use-active-portfolio.ts")) {
        continue
      }
      if (/\bfetch\(\s*[`'"]\/api\//.test(source)) {
        offenders.push(path.relative(ROOT, file))
      }
    }

    expect(offenders).toEqual([])
  })
})
