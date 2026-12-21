import BigNumber from "bignumber.js"
import { totalDeposited, treasuryHoldings } from "../treasuryHoldings"

const governanceToken = { contract: "KT1PcbTZKFNuzste7uNqdpMQX4rjLhEnvE72", token_id: 0 }
const holding = (contract: string, token_id: number, balance: number) => ({
  token: { contract, token_id },
  balance: new BigNumber(balance)
})
const deposit = (current: number, past: number, staked: number) => ({
  current_unstaked: new BigNumber(current),
  past_unstaked: new BigNumber(past),
  staked: new BigNumber(staked)
})

describe("totalDeposited", () => {
  it("adds free and staked deposits of every member", () => {
    const ledger = [deposit(0, 1, 1), deposit(0, 0, 1), deposit(0, 0, 1), deposit(0, 0, 1)]
    expect(totalDeposited(ledger)?.toNumber()).toBe(5)
  })

  it("is unknown until the ledger loads", () => {
    expect(totalDeposited(undefined)).toBeUndefined()
  })
})

describe("treasuryHoldings", () => {
  const other = holding("KT1XRPEPXbZK25r3Htzp2o1x7xdMMmfocKNW", 0, 350)

  it("leaves out the governance token when every unit held is a deposit", () => {
    const result = treasuryHoldings([holding(governanceToken.contract, 0, 5), other], governanceToken, new BigNumber(5))
    expect(result).toEqual([other])
  })

  it("lists only the governance tokens held beyond the deposits", () => {
    const result = treasuryHoldings([holding(governanceToken.contract, 0, 37.4)], governanceToken, new BigNumber(25.4))
    expect(result[0].balance.toNumber()).toBeCloseTo(12)
  })

  it("leaves out the governance token while deposits are unknown", () => {
    expect(treasuryHoldings([holding(governanceToken.contract, 0, 5), other], governanceToken, undefined)).toEqual([
      other
    ])
  })

  it("keeps other token ids of the same contract", () => {
    const sibling = holding(governanceToken.contract, 1, 7)
    expect(treasuryHoldings([sibling], governanceToken, new BigNumber(5))).toEqual([sibling])
  })
})
