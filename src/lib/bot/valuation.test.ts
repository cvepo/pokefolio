import { describe, expect, it } from "vitest"
import { computeTradeValuation } from "./valuation"

describe("computeTradeValuation", () => {
  it("prices a trade at a percentage of current market", () => {
    const result = computeTradeValuation({ mode: "market_percent", percent: 80 }, 2, 100)
    expect(result).toMatchObject({
      mode: "market_percent",
      unitPrice: 80,
      marketPercent: 80,
      marketPrice: 100,
    })
  })

  it("supports 85% and 100% market valuations", () => {
    expect(computeTradeValuation({ mode: "market_percent", percent: 85 }, 1, 200)).toMatchObject({
      unitPrice: 170,
    })
    expect(computeTradeValuation({ mode: "market_percent", percent: 100 }, 1, 200)).toMatchObject({
      unitPrice: 200,
    })
  })

  it("uses an explicit agreed unit value", () => {
    expect(
      computeTradeValuation({ mode: "agreed_value", value: 95.5, basis: "unit" }, 2, 120)
    ).toMatchObject({
      mode: "agreed_value",
      unitPrice: 95.5,
      agreedValue: 95.5,
      agreedBasis: "unit",
    })
  })

  it("spreads an agreed total across quantity", () => {
    expect(
      computeTradeValuation({ mode: "agreed_value", value: 150, basis: "total" }, 3, null)
    ).toMatchObject({
      unitPrice: 50,
      agreedBasis: "total",
    })
  })

  it("stores market at trade time on agreed-value legs", () => {
    expect(
      computeTradeValuation({ mode: "agreed_value", value: 95.5, basis: "unit" }, 2, 120)
    ).toMatchObject({
      unitPrice: 95.5,
      marketPrice: 120,
    })
  })

  it("refuses a market-percent valuation when no market price exists", () => {
    expect(computeTradeValuation({ mode: "market_percent", percent: 80 }, 1, null)).toEqual({
      error: "No current market price is available for this product",
    })
  })
})
