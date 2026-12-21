import BigNumber from "bignumber.js"

interface Holding {
  balance: BigNumber
  token: { contract: string; token_id: number | string }
}

interface DepositEntry {
  current_unstaked: BigNumber
  past_unstaked: BigNumber
  staked: BigNumber
}

// Everything members have deposited, whether free to withdraw or staked on proposals and votes.
export const totalDeposited = (ledger?: DepositEntry[]) =>
  ledger?.reduce(
    (total, entry) => total.plus(entry.current_unstaked).plus(entry.past_unstaked).plus(entry.staked),
    new BigNumber(0)
  )

// Members' deposits sit in the DAO's balance of its own governance token. They are not treasury:
// spending them would leave members unable to withdraw. The governance token is therefore listed
// only with what the DAO holds beyond the deposits, and left out while deposits are unknown.
export const treasuryHoldings = <T extends Holding>(
  holdings: T[],
  governanceToken: { contract: string; token_id: number | string },
  deposited?: BigNumber
): T[] =>
  holdings
    .map(holding => {
      const isGovernanceToken =
        holding.token.contract === governanceToken.contract &&
        String(holding.token.token_id) === String(governanceToken.token_id)
      if (!isGovernanceToken) {
        return holding
      }
      if (!deposited) {
        return undefined
      }
      return { ...holding, balance: BigNumber.max(holding.balance.minus(deposited), 0) }
    })
    .filter((holding): holding is T => holding !== undefined && holding.balance.isGreaterThan(0))
