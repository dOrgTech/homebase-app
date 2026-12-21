import BigNumber from "bignumber.js"
import { getRelativeVotePercentage } from "../useVotesStats"

describe("getRelativeVotePercentage", () => {
  it("is 0 when nobody has voted", () => {
    expect(getRelativeVotePercentage(new BigNumber(0), new BigNumber(0)).toNumber()).toBe(0)
  })

  it("is 0 against a zero quorum", () => {
    expect(getRelativeVotePercentage(new BigNumber(5), new BigNumber(0)).toNumber()).toBe(0)
  })

  it("is the share of the total", () => {
    expect(getRelativeVotePercentage(new BigNumber(1), new BigNumber(4)).toNumber()).toBe(25)
  })

  it("is capped at 100", () => {
    expect(getRelativeVotePercentage(new BigNumber(300), new BigNumber(200)).toNumber()).toBe(100)
  })
})
