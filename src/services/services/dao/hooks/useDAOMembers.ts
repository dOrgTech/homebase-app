import { useEffect, useMemo } from "react"
import { useInfiniteQuery, useQuery } from "@tanstack/react-query"
import BigNumber from "bignumber.js"
import { tzktApiUrl } from "services/bakingBad"
import { useTezos } from "services/beacon/hooks/useTezos"
import { useDAO } from "./useDAO"

// Token holders come from TzKT a page at a time, largest balance first.
export const HOLDERS_PER_REQUEST = 500
const ADDRESSES_PER_LOOKUP = 50

export interface DAOMember {
  address: string
  inWallet: BigNumber
  availableStaked: BigNumber
  totalStaked: BigNumber
  votes: BigNumber
  proposalsVoted: number
}

type TzktBalance = { "account.address": string; "balance": string }

const getJson = async <T>(url: string): Promise<T> => {
  const res = await fetch(url)
  if (!res.ok) {
    throw new Error(`TzKT ${res.status}`)
  }
  return res.json()
}

/**
 * Members of a DAO: everyone with governance tokens deposited in the DAO, then everyone else holding the token.
 * Depositors are all known from the indexer; other holders load page by page until `needed` members are available,
 * or all of them when `all` is set (used by the address search).
 */
export const useDAOMembers = (daoId: string, { needed, all }: { needed: number; all: boolean }) => {
  const { network } = useTezos()
  const { data: dao, ledger } = useDAO(daoId)
  const token = dao?.data.token
  const daoAddress = dao?.data.address
  const base = tzktApiUrl(network)
  const heldToken = token ? `token.contract=${token.contract}&token.tokenId=${token.token_id}&balance.gt=0` : ""
  // The DAO contract holds every deposit, so it is not a member.
  const tokenFilter = `${heldToken}&account.ne=${daoAddress}`
  const scale = useMemo(() => new BigNumber(10).pow(token?.decimals || 0), [token?.decimals])

  const ledgerByAddress = useMemo(() => new Map((ledger || []).map(l => [l.holder.address, l])), [ledger])

  const depositors = useMemo(
    () =>
      (ledger || [])
        .filter(l => l.total_balance.plus(l.staked).gt(0))
        .sort(
          (a, b) =>
            b.available_balance.minus(a.available_balance).toNumber() ||
            b.total_balance.minus(a.total_balance).toNumber()
        )
        .map(l => l.holder.address),
    [ledger]
  )

  // Wallet balances of the depositors, looked up by address.
  const { data: depositorWallets } = useQuery({
    queryKey: ["daoDepositorWallets", network, token?.contract, token?.token_id, depositors],
    queryFn: async () => {
      const wallets = new Map<string, BigNumber>()
      for (let i = 0; i < depositors.length; i += ADDRESSES_PER_LOOKUP) {
        const chunk = depositors.slice(i, i + ADDRESSES_PER_LOOKUP)
        const rows = await getJson<TzktBalance[]>(
          `${base}/v1/tokens/balances?${heldToken}&account.in=${chunk.join(",")}&limit=${chunk.length}&select=account.address,balance`
        )
        rows.forEach(r => wallets.set(r["account.address"], new BigNumber(r.balance).div(scale)))
      }
      return wallets
    },
    enabled: !!token && !!ledger
  })

  const { data: holderCount } = useQuery({
    queryKey: ["daoHolderCount", network, token?.contract, token?.token_id, daoAddress],
    queryFn: () => getJson<number>(`${base}/v1/tokens/balances/count?${tokenFilter}`),
    enabled: !!token
  })

  const holders = useInfiniteQuery({
    queryKey: ["daoHolders", network, token?.contract, token?.token_id, daoAddress],
    queryFn: ({ pageParam }) =>
      getJson<TzktBalance[]>(
        `${base}/v1/tokens/balances?${tokenFilter}&sort.desc=balance&offset=${pageParam}&limit=${HOLDERS_PER_REQUEST}&select=account.address,balance`
      ),
    initialPageParam: 0,
    getNextPageParam: (last, pages) =>
      last.length < HOLDERS_PER_REQUEST ? undefined : pages.length * HOLDERS_PER_REQUEST,
    enabled: !!token
  })

  const members = useMemo(() => {
    if (!ledger || !depositorWallets || !holders.data) {
      return undefined
    }
    const fromLedger = (address: string, inWallet: BigNumber): DAOMember => {
      const entry = ledgerByAddress.get(address)
      return {
        address,
        inWallet,
        availableStaked: entry?.available_balance ?? new BigNumber(0),
        totalStaked: entry?.total_balance ?? new BigNumber(0),
        votes: entry?.holder.votes_cast ?? new BigNumber(0),
        proposalsVoted: entry?.holder.proposals_voted ?? 0
      }
    }
    const seen = new Set(depositors)
    const rest: DAOMember[] = []
    holders.data.pages.flat().forEach(h => {
      const address = h["account.address"]
      if (!seen.has(address)) {
        seen.add(address)
        rest.push(fromLedger(address, new BigNumber(h.balance).div(scale)))
      }
    })
    return [...depositors.map(a => fromLedger(a, depositorWallets.get(a) ?? new BigNumber(0))), ...rest]
  }, [ledger, ledgerByAddress, depositors, depositorWallets, holders.data, scale])

  // Every holder not counted among the depositors, plus the depositors.
  const total =
    holderCount !== undefined && depositorWallets ? depositors.length + holderCount - depositorWallets.size : undefined

  const { hasNextPage, isFetchingNextPage, fetchNextPage } = holders
  const loaded = members?.length ?? 0
  useEffect(() => {
    if (members && hasNextPage && !isFetchingNextPage && (all || loaded < needed)) {
      fetchNextPage()
    }
  }, [members, loaded, needed, all, hasNextPage, isFetchingNextPage, fetchNextPage])

  return {
    members,
    total,
    complete: !!holders.data && !hasNextPage,
    error: holders.error
  }
}
