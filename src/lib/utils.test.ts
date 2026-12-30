import { describe, expect, it } from "vitest"
import { formatSnapshotDate } from "./utils"

describe("formatSnapshotDate", () => {
  it("formats a calendar date without shifting the day", () => {
    expect(formatSnapshotDate("2026-08-04")).toBe("Aug 4")
    expect(formatSnapshotDate("2025-01-01")).toBe("Jan 1")
  })

  it("includes the year when asked so tooltip dates stay unambiguous", () => {
    expect(formatSnapshotDate("2026-08-04", { includeYear: true })).toBe("Aug 4, 2026")
    expect(formatSnapshotDate("2025-08-04", { includeYear: true })).toBe("Aug 4, 2025")
  })

  it("returns the original string when the value is not YYYY-MM-DD", () => {
    expect(formatSnapshotDate("Aug 4")).toBe("Aug 4")
  })
})
