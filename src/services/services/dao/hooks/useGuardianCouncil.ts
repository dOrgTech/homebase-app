import { useMemo } from "react"
import { useQuery } from "@tanstack/react-query"
import BigNumber from "bignumber.js"
import { encodeAddress } from "@taquito/utils"
import { tzktApiUrl } from "services/bakingBad"
import { useTezos } from "services/beacon/hooks/useTezos"
import { getDAO } from "services/services/dao/services"
import { useDAO } from "services/services/dao/hooks/useDAO"
import { useProposals } from "services/services/dao/hooks/useProposals"
import { LambdaProposal, Proposal } from "services/services/dao/mappers/proposal/types"
import { COUNCIL_SEAT_UNITS, VETO_HANDLER } from "services/contracts/baseDAO/guardianCouncil"

// The guardian of a DAO is a council when it is itself an indexed DAO.
// `checked` turns true once that is known, so callers can tell "no council" from "still looking".
export const useCouncilLookup = (daoId: string) => {
  const { data: dao } = useDAO(daoId)
  const guardian = dao?.data.guardian
  const isContract = !!guardian && guardian.startsWith("KT1")
  const { data, isSuccess } = useQuery({
    queryKey: ["councilOf", daoId, guardian],
    queryFn: async () => ((await getDAO(guardian as string)).daos.length > 0 ? (guardian as string) : null),
    enabled: isContract
  })
  return { councilId: data ?? undefined, checked: !!dao && (!isContract || isSuccess) }
}

export const useCouncilAddress = (daoId: string) => useCouncilLookup(daoId).councilId

export interface CouncilMember {
  address: string
  deposited: BigNumber
  inWallet: BigNumber
  available: BigNumber
}

// Members are everyone holding a seat, in their wallet or deposited in the council.
export const useCouncilMembers = (councilId?: string) => {
  const { network } = useTezos()
  const { data: council, ledger } = useDAO(councilId || "")
  const token = council?.data.token
  const { data: holders } = useQuery({
    queryKey: ["councilSeats", token?.contract],
    queryFn: async () => {
      const res = await fetch(
        `${tzktApiUrl(network)}/v1/tokens/balances?token.contract=${token?.contract}&token.tokenId=${token?.token_id}&balance.gt=0&limit=200&select=account.address,balance`
      )
      return (await res.json()) as { "account.address": string; "balance": string }[]
    },
    enabled: !!token,
    refetchInterval: 30000
  })

  return useMemo(() => {
    if (!council || !holders) {
      return undefined
    }
    const members = new Map<string, CouncilMember>()
    const get = (address: string) =>
      members.get(address) ||
      members
        .set(address, { address, deposited: new BigNumber(0), inWallet: new BigNumber(0), available: new BigNumber(0) })
        .get(address)!
    holders
      .filter(h => h["account.address"] !== council.data.address)
      .forEach(h => {
        get(h["account.address"]).inWallet = new BigNumber(h.balance).div(COUNCIL_SEAT_UNITS)
      })
    ledger?.forEach(entry => {
      const m = get(entry.holder.address)
      m.deposited = entry.total_balance.plus(entry.staked)
      m.available = entry.available_balance
    })
    return Array.from(members.values()).filter(m => m.deposited.plus(m.inWallet).gt(0))
  }, [council, holders, ledger])
}

const addressOf = (node: { string?: string; bytes?: string }) =>
  node.string ?? (node.bytes ? encodeAddress(node.bytes) : "")

// The main-DAO proposal a council proposal vetoes, if it is a veto.
export const vetoTarget = (proposal: Proposal): { dao: string; key: string } | undefined => {
  if (!(proposal instanceof LambdaProposal)) {
    return undefined
  }
  try {
    const handler = proposal.metadata.lambdaHandler
    if (handler?.handler_name !== VETO_HANDLER) {
      return undefined
    }
    const [dao, key] = handler.unpacked_argument.args
    return { dao: addressOf(dao), key: key.bytes }
  } catch {
    return undefined
  }
}

export const useCouncilVetoes = (councilId?: string) => {
  const { data: proposals } = useProposals(councilId || "")
  return useMemo(
    () =>
      (proposals || [])
        .map(p => ({ proposal: p, target: vetoTarget(p) }))
        .filter((v): v is { proposal: Proposal; target: { dao: string; key: string } } => !!v.target),
    [proposals]
  )
}

// Seats needed to veto: the fewest members whose votes reach the quorum, measured against the seats deposited now
// (the contract compares votes with the deposited total). The proposer votes with one unit less.
export const approvalsNeeded = (quorumPpm: number, depositedSeats: number) => {
  for (let m = 1; m <= depositedSeats; m++) {
    if (Math.floor(((m * COUNCIL_SEAT_UNITS - 1) * 1_000_000) / (depositedSeats * COUNCIL_SEAT_UNITS)) >= quorumPpm) {
      return m
    }
  }
  return depositedSeats
}
