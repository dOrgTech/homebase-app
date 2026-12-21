import { useMemo } from "react"
import { useTezos } from "services/beacon/hooks/useTezos"
import { useDAO } from "services/services/dao/hooks/useDAO"
import { useProposal } from "services/services/dao/hooks/useProposal"
import { ProposalStatus } from "services/services/dao/mappers/proposal/types"

export const useCanDropProposal = (daoId: string, proposalId: string) => {
  const { account } = useTezos()
  const { data: dao, cycleInfo } = useDAO(daoId)
  const { data: proposal } = useProposal(daoId, proposalId)

  return useMemo(() => {
    if (!proposal || !dao) {
      return false
    }

    const isProposer = proposal.proposer.toLowerCase() === account.toLowerCase()

    const hasExpired = cycleInfo && proposal.getStatus(cycleInfo.currentLevel).status === ProposalStatus.EXPIRED

    const isNotExecutedOrDropped =
      (cycleInfo && proposal.getStatus(cycleInfo.currentLevel).status === ProposalStatus.DROPPED) ||
      (cycleInfo && proposal.getStatus(cycleInfo.currentLevel).status === ProposalStatus.EXECUTED)

    // dao.data.proposalsToFlush.find(
    //   (id) => id.toLowerCase() === proposal.id.toLowerCase()
    // );

    // The guardian is left out on purpose: the contract only accepts a drop from the guardian when the
    // guardian is a contract, and a connected wallet never is.
    return !isNotExecutedOrDropped && (isProposer || hasExpired)
  }, [account, cycleInfo, dao, proposal])
}
