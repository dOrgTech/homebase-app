import React, { useContext } from "react"
import { Grid, useMediaQuery, useTheme, Typography } from "components/ui"
import ProgressBar from "react-customizable-progressbar"
import dayjs from "dayjs"
import { etherlinkStyled as _est } from "components/ui"
import { formatVotingWeight } from "services/contracts/utils"
const { ContainerVoteDetail: Container, HistoryItem, HistoryValue, ProgressText } = _est
import { ContainerTitle } from "components/ui/Containers"
import { EtherlinkContext } from "services/wagmi/context"
import { Badge, StatusBadge } from "modules/explorer/components/StatusBadge"

export const ProposalHistory = ({
  votesQuorumPercentage,
  statusHistory,
  inFavor,
  against,
  totalSupply,
  decimals
}: {
  votesQuorumPercentage: number
  statusHistory: { status: string; timestamp: dayjs.Dayjs; timestamp_human: string }[]
  inFavor?: string
  against?: string
  totalSupply?: string
  decimals?: number
}) => {
  const theme = useTheme()
  const isMobileSmall = useMediaQuery(theme.breakpoints.down("md"))
  const { daoSelected } = useContext(EtherlinkContext)

  const safePct = Number.isFinite(votesQuorumPercentage) ? Math.max(0, Math.min(100, votesQuorumPercentage)) : 0
  const quorumThreshold = daoSelected?.quorum || 0
  const isQuorumMet = safePct >= quorumThreshold

  // Calculate turnout
  const totalVotes = BigInt(inFavor || "0") + BigInt(against || "0")
  const totalSupplyBigInt = BigInt(totalSupply || "0")
  const turnoutPercentage = totalSupplyBigInt > 0n ? (Number(totalVotes) / Number(totalSupplyBigInt)) * 100 : 0
  const formattedTotalVotes = decimals !== undefined ? formatVotingWeight(totalVotes, decimals) : "0"

  return (
    <Grid item container direction="row" spacing={4} style={{ marginTop: 32, marginBottom: 12 }}>
      {/* Quorum card */}
      <Grid item xs={isMobileSmall ? 12 : 4} container>
        <Container item xs style={{ padding: 20, display: "flex", flexDirection: "column" }}>
          <Grid container justifyContent="space-between" alignItems="center" style={{ gap: 12 }}>
            <ContainerTitle color="textPrimary">Quorum</ContainerTitle>
            <Badge status={isQuorumMet ? "Succeeded" : "NoQuorum"}>
              <Typography style={{ fontWeight: 500, fontSize: 15 }}>{isQuorumMet ? "Met" : "Not met"}</Typography>
            </Badge>
          </Grid>
          {inFavor !== undefined && against !== undefined && totalSupply !== undefined && decimals !== undefined && (
            <Typography variant="body2" color="textPrimary" style={{ marginTop: 12 }}>
              Turnout: <strong>{formattedTotalVotes}</strong> ({turnoutPercentage.toFixed(2)}%)
            </Typography>
          )}
          {/* The ring fills the space left under the title, centred, instead of overflowing to the bottom edge. */}
          <Grid container justifyContent="center" alignItems="center" style={{ flex: 1, paddingTop: 24 }}>
            <ProgressBar
              progress={safePct}
              radius={70}
              strokeWidth={7}
              strokeColor="#81FEB7"
              trackStrokeWidth={4}
              trackStrokeColor={theme.palette.primary.light}
            >
              <div className="indicator">
                <ProgressText textcolor="#81FEB7">{`${safePct.toFixed(2)}%`}</ProgressText>
              </div>
            </ProgressBar>
          </Grid>
        </Container>
      </Grid>

      {/* History card */}
      <Grid item xs={isMobileSmall ? 12 : 8} container>
        <Grid container>
          <Container item md={12} xs={12} style={{ padding: 20 }}>
            {statusHistory
              ?.filter(item => item.status !== "queue_to_execute")
              .map((item, index) => (
                <HistoryItem
                  item
                  container
                  direction="row"
                  key={index}
                  justifyContent="space-between"
                  alignItems="center"
                  wrap="nowrap"
                  xs={12}
                  style={{ gap: 8, paddingLeft: 16, paddingRight: 16 }}
                >
                  <Grid item>
                    <StatusBadge status={item.status as any} />
                  </Grid>
                  <Grid item>
                    <HistoryValue align="right" color="textPrimary" variant="subtitle2">
                      {item.timestamp_human}
                    </HistoryValue>
                  </Grid>
                </HistoryItem>
              ))}
          </Container>
        </Grid>
      </Grid>
    </Grid>
  )
}
