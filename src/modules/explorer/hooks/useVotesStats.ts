import { BigNumber } from "bignumber.js"
import { useMemo } from "react"

interface Props {
  quorumThreshold: BigNumber
  upVotes: BigNumber
  downVotes: BigNumber
}

export const useVotesStats = ({ quorumThreshold, upVotes, downVotes }: Props) => {
  return useMemo(() => {
    const support = upVotes.isGreaterThanOrEqualTo(downVotes)

    const votesSum = upVotes.plus(downVotes)
    const votes = support ? upVotes : downVotes
    const downVotesQuorumPercentage = getRelativeVotePercentage(downVotes, quorumThreshold)
    const upVotesQuorumPercentage = getRelativeVotePercentage(upVotes, quorumThreshold)
    const votesQuorumPercentage = getRelativeVotePercentage(votes, quorumThreshold)
    const downVotesSumPercentage = getRelativeVotePercentage(downVotes, votesSum)
    const upVotesSumPercentage = getRelativeVotePercentage(upVotes, votesSum)
    const votesSumPercentage = getRelativeVotePercentage(votes, votesSum)

    return {
      support,
      votesSum,
      votes,
      downVotesQuorumPercentage,
      upVotesQuorumPercentage,
      votesQuorumPercentage,
      downVotesSumPercentage,
      upVotesSumPercentage,
      votesSumPercentage
    }
  }, [quorumThreshold, upVotes, downVotes])
}

// A BigNumber zero is truthy, so the old check let 0 / 0 through: NaN, which a progress bar draws as full.
export const getRelativeVotePercentage = (votes: BigNumber, quorumOrSum: BigNumber) => {
  if (!quorumOrSum || !quorumOrSum.isFinite() || quorumOrSum.isZero()) {
    return new BigNumber(0)
  }
  const result = votes.multipliedBy(100).div(quorumOrSum)
  if (result.isNaN()) {
    return new BigNumber(0)
  }
  return result.isGreaterThan(100) ? new BigNumber(100) : result
}
