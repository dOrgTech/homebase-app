import React, { useContext, useMemo } from "react"
import { Box, Grid, styled, Typography, Paper } from "@mui/material"
import { useDAO } from "services/services/dao/hooks/useDAO"
import { useProposals } from "services/services/dao/hooks/useProposals"
import BigNumber from "bignumber.js"
import { ProposalStatus } from "services/services/dao/mappers/proposal/types"
import { useDAOID } from "../pages/DAO/router"
import { usePolls } from "modules/lite/explorer/hooks/usePolls"
import dayjs from "dayjs"
import { useTimeLeftInCycle } from "../hooks/useTimeLeftInCycle"
import { useIsProposalButtonDisabled } from "services/contracts/baseDAO/hooks/useCycleInfo"
import numbro from "numbro"
import { EtherlinkContext } from "services/wagmi/context"

const Item = styled(Paper)(({ theme }) => ({
  backgroundColor: "#24282d",
  borderRadius: 8,
  color: theme.palette.text.primary,
  display: "flex",
  padding: "20px 24px",
  height: "100%",
  boxSizing: "border-box",
  flexDirection: "column",
  gap: 6
}))

const ItemTitle = styled(Typography)({
  fontSize: 14,
  fontWeight: 500
})

const ItemValue = styled(Typography)(({ theme }) => ({
  fontSize: 24,
  fontWeight: 300,
  overflowX: "auto",
  whiteSpace: "nowrap",
  cursor: "default",
  [theme.breakpoints.down("sm")]: {
    fontSize: 20
  }
}))

const formatConfig = {
  average: true,
  mantissa: 1,
  thousandSeparated: true,
  trimMantissa: true
}

const DAOStatsRowTezos = () => {
  const daoId = useDAOID()
  const { data, ledger, cycleInfo } = useDAO(daoId)
  const symbol = data && data.data.token.symbol.toUpperCase()
  const { data: activeProposals } = useProposals(daoId, ProposalStatus.ACTIVE)
  const { data: polls } = usePolls(data?.liteDAOData?._id)
  const activeLiteProposals = polls?.filter(p => Number(p.endTime) > dayjs().valueOf())
  const { data: executableProposals } = useProposals(daoId, ProposalStatus.EXECUTABLE)
  const { hours, minutes, days } = useTimeLeftInCycle()
  const shouldDisable = useIsProposalButtonDisabled(daoId)
  const tokenDecimals = data?.data.token.decimals || 0
  const tokenScaleFactor = new BigNumber(10).pow(tokenDecimals)

  const amountLocked = useMemo(() => {
    if (!ledger) {
      return new BigNumber(0)
    }

    return ledger.reduce((acc, current) => {
      const frozenBalance = new BigNumber(current.total_balance) || new BigNumber(0)
      return acc.plus(frozenBalance)
    }, new BigNumber(0))
  }, [ledger])

  const amountNotLocked = useMemo(() => {
    return data?.data.token.supply || new BigNumber(0)
  }, [data])

  const totalTokens = amountLocked.plus(amountNotLocked)

  const totalTokensWithoutDecimals = totalTokens.dividedBy(tokenScaleFactor)

  const activeCount = activeLiteProposals
    ? Number(activeProposals?.length) + Number(activeLiteProposals?.length)
    : Number(activeProposals?.length)

  const statItems: IStatItem[] = [
    { title: `Total ${symbol}`, value: numbro(totalTokensWithoutDecimals).format(formatConfig) },
    { title: `${symbol} Locked`, value: numbro(amountLocked).format(formatConfig) },
    { title: "Voting Addresses", value: data?.data.ledger.length || "-" },
    { title: "Active Proposals", value: activeCount },
    { title: "Current Cycle", value: cycleInfo?.currentCycle ?? "-" },
    { title: "Cycle Status", value: shouldDisable ? "Voting" : "Creating" },
    { title: "Time Left in Cycle", value: `${days}d ${hours}h ${minutes}m` },
    { title: "Executable Proposals", value: executableProposals?.length ?? "-" }
  ]

  return <StatGrid items={statItems} columns={4} />
}

export interface IStatItem {
  title: string
  value: number | string
}

export const StatGrid: React.FC<{ items: IStatItem[]; columns: 3 | 4 }> = ({ items, columns }) => (
  <Box sx={{ flexGrow: 1, width: "inherit" }}>
    <Grid container spacing={2}>
      {items.map(item => (
        <Grid item xs={6} md={12 / columns} key={item.title}>
          <Item>
            <ItemTitle color="textPrimary">{item.title}</ItemTitle>
            <ItemValue color="textPrimary">{item.value}</ItemValue>
          </Item>
        </Grid>
      ))}
    </Grid>
  </Box>
)

interface IEvmDaoStats {
  members: number
  active_proposals: number
  awaiting_executions?: number
}

export const DAOStatsRowEtherlink = () => {
  const daoId = useDAOID()
  const { data } = useDAO(daoId)
  const { daoSelected } = useContext(EtherlinkContext)
  const daoStats = data?.data?.etherlink?.stats as IEvmDaoStats | undefined

  const statItems: IStatItem[] = [
    {
      title: "Members",
      value: daoSelected?.members.length ?? 0
    },
    {
      title: "Active Proposals",
      value: daoStats?.active_proposals ?? 0
    },
    {
      title: "Awaiting Executions",
      value: daoStats?.awaiting_executions ?? "-"
    }
  ]

  return <StatGrid items={statItems} columns={3} />
}

export const DAOStatsRow: React.FC = () => {
  const daoId = useDAOID()
  const { data } = useDAO(daoId)
  const network = data?.data.network
  return network?.startsWith("etherlink") ? <DAOStatsRowEtherlink /> : <DAOStatsRowTezos />
}
