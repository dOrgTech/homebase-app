import { useQuery } from "@tanstack/react-query"
import { tzktApiUrl } from "services/bakingBad"
import { useTezos } from "services/beacon/hooks/useTezos"
import { isContractAddress, isNoGuardian } from "services/contracts/baseDAO/guardian"
import { MULTISIG_CODE_HASH, councilProblems, keyAddress, readCouncil } from "services/contracts/multisig"

export interface GuardianCandidate {
  kind: "none" | "wallet" | "contract" | "council"
  // Set when kind is "council"
  council?: {
    members: string[]
    approvals: number
    // Why this council should not be trusted, empty when nothing is wrong
    problems: string[]
  }
}

// What a proposed guardian would be, read from the chain so that voters can check a council created minutes ago.
export const useGuardianCandidate = (daoId: string, address?: string) => {
  const { network, tezos } = useTezos()
  return useQuery({
    queryKey: ["guardianCandidate", network, daoId, address],
    queryFn: async (): Promise<GuardianCandidate> => {
      if (isNoGuardian(address)) {
        return { kind: "none" }
      }
      if (!address || !isContractAddress(address)) {
        return { kind: "wallet" }
      }
      const res = await fetch(`${tzktApiUrl(network)}/v1/contracts/${address}`)
      if (!res.ok) {
        throw new Error("Could not read the proposed guardian")
      }
      if ((await res.json()).codeHash !== MULTISIG_CODE_HASH) {
        return { kind: "contract" }
      }
      const council = await readCouncil(address, tezos)
      return {
        kind: "council",
        council: {
          members: council.keys.map(keyAddress),
          approvals: council.threshold,
          problems: councilProblems(council)
        }
      }
    },
    enabled: !!address && !!daoId,
    // The council can change its own members while the DAO is still voting on it.
    refetchInterval: 60_000
  })
}
