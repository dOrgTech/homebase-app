import { useQuery } from "@tanstack/react-query"
import BigNumber from "bignumber.js"
import { tzktApiUrl } from "services/bakingBad"
import { getNetworkStats } from "services/bakingBad/stats"
import { useTezos } from "services/beacon/hooks/useTezos"
import { BURN_ADDRESS } from "services/contracts/baseDAO/addresses"
import { isContractAddress, isNoGuardian } from "services/contracts/baseDAO/guardian"
import { COUNCIL_TOKEN_CODE_HASH, DAO_CODE_HASH, VETO_HANDLER } from "services/contracts/baseDAO/guardianCouncil"
import { approvalsNeeded } from "./useGuardianCouncil"

export interface CandidateCheck {
  ok: boolean
  label: string
}

export interface CandidateSeat {
  address: string
  seats: BigNumber
}

export interface CouncilCandidate {
  members: CandidateSeat[]
  totalSeats: BigNumber
  approvals: number
  periodSeconds: number
  checks: CandidateCheck[]
}

export interface GuardianCandidate {
  kind: "none" | "wallet" | "contract" | "council"
  // Set when kind is "council"
  council?: CouncilCandidate
}

const getJson = async (url: string) => {
  const res = await fetch(url)
  if (res.status === 204) {
    return undefined
  }
  if (!res.ok) {
    throw new Error(`${res.status} ${url}`)
  }
  return res.json()
}

// What a proposed guardian would be, read from the chain rather than the indexer, so that voters can check a council
// that was deployed minutes ago. A council here is a DAO of the Homebase contract with the veto handler built in.
const inspect = async (
  api: string,
  daoId: string,
  address: string,
  blockSeconds: number
): Promise<GuardianCandidate> => {
  if (isNoGuardian(address)) {
    return { kind: "none" }
  }
  if (!isContractAddress(address)) {
    return { kind: "wallet" }
  }
  const storage = await getJson(`${api}/v1/contracts/${address}/storage`)
  const tokenAddress: string | undefined = storage?.governance_token?.address
  if (!tokenAddress || !storage?.extra || !storage?.config) {
    return { kind: "contract" }
  }
  const veto = await getJson(`${api}/v1/contracts/${address}/bigmaps/extra.lambdas/keys/${VETO_HANDLER}`)
  if (!veto?.active || !veto?.value?.is_active) {
    return { kind: "contract" }
  }

  const tokenId = storage.governance_token.token_id ?? "0"
  const [councilContract, tokenContract, tokenStorage, tokenInfo, balances, deposits] = await Promise.all([
    getJson(`${api}/v1/contracts/${address}`),
    getJson(`${api}/v1/contracts/${tokenAddress}`),
    getJson(`${api}/v1/contracts/${tokenAddress}/storage`),
    getJson(`${api}/v1/tokens?contract=${tokenAddress}&tokenId=${tokenId}&select=metadata`),
    getJson(
      `${api}/v1/tokens/balances?token.contract=${tokenAddress}&token.tokenId=${tokenId}&balance.gt=0&limit=1000&select=account.address,balance`
    ),
    getJson(`${api}/v1/contracts/${address}/bigmaps/freeze_history/keys?active=true&limit=1000&select=key,value`)
  ])
  const decimals = Number(tokenInfo?.[0]?.decimals ?? tokenInfo?.[0]?.metadata?.decimals ?? 0)
  const unit = new BigNumber(10).pow(decimals)

  // Seats are counted wherever they are: in a wallet, or deposited in the council (held by the council contract).
  const seats = new Map<string, BigNumber>()
  const add = (holder: string, amount: BigNumber.Value) =>
    seats.set(holder, (seats.get(holder) || new BigNumber(0)).plus(new BigNumber(amount).div(unit)))
  ;(balances || [])
    .filter((b: any) => b["account.address"] !== address)
    .forEach((b: any) => add(b["account.address"], b.balance))
  ;(deposits || []).forEach((d: any) =>
    add(d.key, new BigNumber(d.value.current_unstaked).plus(d.value.past_unstaked).plus(d.value.staked).toFixed())
  )
  const members = Array.from(seats.entries())
    .filter(([, n]) => n.gt(0))
    .map(([holder, n]) => ({ address: holder, seats: n }))
    .sort((a, b) => b.seats.comparedTo(a.seats) || a.address.localeCompare(b.address))
  const totalSeats = members.reduce((sum, m) => sum.plus(m.seats), new BigNumber(0))
  const approvals = approvalsNeeded(Number(storage.config.min_quorum_threshold), totalSeats.integerValue().toNumber())

  const extraSeats = members.filter(m => !m.seats.eq(1))
  const pending: string = storage.pending_owner
  const checks: CandidateCheck[] = [
    {
      ok: councilContract?.codeHash === DAO_CODE_HASH,
      label: "The council runs the standard Homebase DAO contract"
    },
    {
      ok:
        tokenContract?.codeHash === COUNCIL_TOKEN_CODE_HASH &&
        tokenStorage?.admin?.admin === daoId &&
        tokenStorage?.assets?.minter === daoId,
      label: "Seats are a standard Homebase token, and only this DAO can give out new ones"
    },
    {
      ok: storage.admin === address && (pending === address || pending === BURN_ADDRESS),
      label: "The council is its own admin, and no one can take that role"
    },
    {
      ok: isNoGuardian(storage.guardian),
      label: "No one can veto the council's own decisions"
    },
    {
      ok: extraSeats.length === 0,
      label:
        extraSeats.length === 0
          ? "Every member holds exactly one seat"
          : `Not one seat each: ${extraSeats.map(m => `${m.address.slice(0, 8)}... holds ${m.seats.toFormat()}`).join(", ")}`
    }
  ]

  return {
    kind: "council",
    council: {
      members,
      totalSeats,
      approvals,
      periodSeconds: Number(storage.config.period) * blockSeconds,
      checks
    }
  }
}

export const useGuardianCandidate = (daoId: string, address?: string) => {
  const { network } = useTezos()
  return useQuery({
    queryKey: ["guardianCandidate", network, daoId, address],
    queryFn: async () => {
      const blockSeconds = Number((await getNetworkStats(network)).constants.timeBetweenBlocks)
      return inspect(tzktApiUrl(network), daoId, address as string, blockSeconds)
    },
    enabled: !!address && !!daoId,
    refetchInterval: 60000
  })
}

// Whether a DAO has an active handler of this name. DAOs created before guardian councils lack the seats handler.
export const useHasHandler = (daoId: string, name: string) => {
  const { network } = useTezos()
  return useQuery({
    queryKey: ["daoHandler", network, daoId, name],
    queryFn: async () => {
      const entry = await getJson(`${tzktApiUrl(network)}/v1/contracts/${daoId}/bigmaps/extra.lambdas/keys/${name}`)
      return !!entry?.active && !!entry?.value?.is_active
    },
    enabled: !!daoId,
    refetchInterval: 30000
  })
}
