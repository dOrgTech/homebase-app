import { useMemo, useRef } from "react"
import { keepPreviousData, useQuery } from "@tanstack/react-query"
import { tzktApiUrl } from "services/bakingBad"
import { useTezos } from "services/beacon/hooks/useTezos"
import { useDAO } from "services/services/dao/hooks/useDAO"
import {
  Approval,
  CouncilState,
  MULTISIG_CODE_HASH,
  isValidApproval,
  pendingActions,
  readCouncil
} from "services/contracts/multisig"
import {
  approvalsFromHash,
  fetchApprovals,
  loadLocalApprovals,
  mergeApprovals
} from "services/contracts/multisig/approvals"

const REFRESH_MS = 10_000
const INDEXER_LAG_MS = 2_000

// The DAO's guardian, when it is a guardian council. `checked` turns true once that is known, so callers can tell
// "no council" from "still looking".
export const useGuardianCouncil = (daoId: string) => {
  const { network, tezos } = useTezos()
  const { data: dao } = useDAO(daoId)
  const guardian = dao?.data.guardian
  const isContract = !!guardian && guardian.startsWith("KT1")
  const { data: isCouncil, isSuccess } = useQuery({
    queryKey: ["isCouncil", network, guardian],
    queryFn: async () => {
      const res = await fetch(`${tzktApiUrl(network)}/v1/contracts/${guardian}`)
      if (!res.ok) {
        throw new Error("Could not read the guardian contract")
      }
      return (await res.json()).codeHash === MULTISIG_CODE_HASH
    },
    enabled: isContract,
    staleTime: Infinity
  })
  const councilId = isContract && isCouncil ? guardian : undefined
  const { data: council } = useQuery({
    queryKey: ["council", network, councilId],
    queryFn: () => readCouncil(councilId as string, tezos),
    enabled: !!councilId,
    refetchInterval: REFRESH_MS
  })
  return { councilId, council, checked: !!dao && (!isContract || isSuccess) }
}

// Approvals waiting for more signatures or for someone to execute them, and earlier ones another action voided.
export const useCouncilApprovals = (council: CouncilState | undefined, hash: string) => {
  const { network, tezos } = useTezos()
  const verified = useRef(new Map<string, boolean>())
  const { data: chainId } = useQuery({
    queryKey: ["chainId", network],
    queryFn: () => tezos.rpc.getChainId(),
    enabled: !!council,
    staleTime: Infinity
  })
  const { data: shared, isError: sharingDown } = useQuery({
    queryKey: ["councilApprovals", network, council?.address],
    queryFn: () => fetchApprovals(network, council?.address as string),
    enabled: !!council,
    refetchInterval: REFRESH_MS,
    retry: false
  })
  const { data: local } = useQuery({
    queryKey: ["councilApprovalsLocal", network, council?.address],
    queryFn: async () => loadLocalApprovals(network, council?.address as string),
    enabled: !!council
  })

  return useMemo(() => {
    if (!council || !chainId) {
      return { chainId, sharingDown, pending: [], voided: [] as Approval[], fromLink: [] as Approval[] }
    }
    const isValid = (a: Approval) => {
      const id = `${council.address}:${council.keys.includes(a.key)}:${a.counter}:${a.signature}:${JSON.stringify(a.action)}`
      const known = verified.current.get(id)
      if (known !== undefined) {
        return known
      }
      const valid = isValidApproval(chainId, council, a)
      verified.current.set(id, valid)
      return valid
    }
    const fromLink = approvalsFromHash(hash).filter(isValid)
    const all = mergeApprovals(shared || [], local || [], fromLink).filter(isValid)
    return {
      chainId,
      sharingDown,
      pending: pendingActions(council, all),
      voided: all.filter(a => a.counter < council.counter),
      fromLink
    }
  }, [council, chainId, sharingDown, shared, local, hash])
}

export interface GuardianVeto {
  key: string
  timestamp: string
  hash: string
  guardian: string
}

// Every dropped proposal, and the ones a guardian contract dropped, newest first. When the sender is a wallet, it is the
// proposer withdrawing their own proposal, or anyone cleaning up an expired one.
// The explorer runs a little behind the chain, so with a council this also returns the council counter the explorer
// had reached: vetoes of later council actions are not in the list yet.
export const useGuardianVetoes = (daoId: string, council?: CouncilState) => {
  const { network } = useTezos()
  return useQuery({
    queryKey: ["guardianVetoes", network, daoId, council?.address, council?.counter],
    queryFn: async (): Promise<{ vetoes: GuardianVeto[]; dropped: string[]; indexedCounter?: number }> => {
      const read = async (path: string) => {
        const res = await fetch(`${tzktApiUrl(network)}/v1/${path}`)
        if (!res.ok) {
          throw new Error("Could not read the DAO's vetoes")
        }
        return res.json()
      }
      const indexedCounter = council
        ? Number((await read(`contracts/${council.address}/storage`)).stored_counter)
        : undefined
      const rows: { sender: { address: string }; parameter: { value: string }; timestamp: string; hash: string }[] =
        await read(
          `operations/transactions?target=${daoId}&entrypoint=drop_proposal&status=applied&sort.desc=id&limit=1000&select=sender,parameter,timestamp,hash`
        )
      const vetoes = rows
        .filter(r => r.sender.address.startsWith("KT1"))
        .map(r => ({ key: r.parameter.value, timestamp: r.timestamp, hash: r.hash, guardian: r.sender.address }))
      return { vetoes, dropped: rows.map(r => r.parameter.value), indexedCounter }
    },
    enabled: !!daoId && !network.startsWith("etherlink"),
    placeholderData: keepPreviousData,
    refetchInterval: query =>
      council && (query.state.data?.indexedCounter ?? 0) < council.counter ? INDEXER_LAG_MS : REFRESH_MS
  })
}
