import React, { useState } from "react"
import { Box, Button, Grid, Link, TextField, Typography, styled } from "@mui/material"
import { Link as RouterLink } from "react-router-dom"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { validateAddress } from "@taquito/utils"
import { useDAOID } from "modules/explorer/pages/DAO/router"
import { ProposalFormInput } from "modules/explorer/components/ProposalFormInput"
import { useNotification } from "modules/common/hooks/useNotification"
import { useTezos } from "services/beacon/hooks/useTezos"
import { useDAO } from "services/services/dao/hooks/useDAO"
import { useProposals } from "services/services/dao/hooks/useProposals"
import { ProposalStatus } from "services/services/dao/mappers/proposal/types"
import { LambdaDAO } from "services/contracts/baseDAO/lambdaDAO"
import { BaseDAO } from "services/contracts/baseDAO"
import { toShortAddress } from "services/contracts/utils"
import {
  approvalsNeeded,
  useCouncilAddress,
  useCouncilMembers,
  useCouncilVetoes
} from "services/services/dao/hooks/useGuardianCouncil"

const Section = styled(Box)(({ theme }) => ({
  background: theme.palette.primary.main,
  borderRadius: 8,
  padding: "24px 32px",
  marginBottom: 24
}))

const Row = styled(Grid)({
  padding: "10px 0",
  borderBottom: "0.3px solid #575757",
  alignItems: "center"
})

const VETOABLE = [ProposalStatus.PENDING, ProposalStatus.ACTIVE, ProposalStatus.PASSED, ProposalStatus.EXECUTABLE]

const statusLabel: Partial<Record<ProposalStatus, string>> = {
  [ProposalStatus.PENDING]: "Waiting for the voting period",
  [ProposalStatus.ACTIVE]: "Council is voting",
  [ProposalStatus.EXECUTABLE]: "Approved, ready to execute",
  [ProposalStatus.PASSED]: "Approved",
  [ProposalStatus.EXECUTED]: "Vetoed",
  [ProposalStatus.REJECTED]: "Not approved",
  [ProposalStatus.NO_QUORUM]: "Not enough approvals",
  [ProposalStatus.DROPPED]: "Withdrawn",
  [ProposalStatus.EXPIRED]: "Expired"
}

// Sends one transaction with progress and result notifications, then refreshes the DAO data.
const useSend = () => {
  const queryClient = useQueryClient()
  const openNotification = useNotification()
  const { tezos, account, connect } = useTezos()
  return useMutation({
    mutationFn: async ({ label, send }: { label: string; send: (t: typeof tezos) => Promise<any> }) => {
      const { key, closeSnackbar } = openNotification({ message: `${label}...`, persist: true, variant: "info" })
      try {
        let toolkit = tezos
        if (!account) {
          const connected = await connect()
          if (typeof connected === "string") throw new Error("Wallet not connected")
          toolkit = connected
        }
        const op = await send(toolkit)
        await op.confirmation(1)
        closeSnackbar(key)
        openNotification({ message: `${label}: confirmed`, variant: "success", autoHideDuration: 8000 })
        queryClient.resetQueries()
      } catch (e) {
        closeSnackbar(key)
        openNotification({
          message: `${label} failed: ${(e as Error).message}`,
          variant: "error",
          autoHideDuration: 10000
        })
      }
    }
  })
}

export const Guardian: React.FC = () => {
  const daoId = useDAOID()
  const { account } = useTezos()
  const { data: dao, cycleInfo: daoCycle } = useDAO(daoId)
  const councilId = useCouncilAddress(daoId)
  const { data: councilData, cycleInfo } = useDAO(councilId || "")
  const council = councilData as LambdaDAO | undefined
  const members = useCouncilMembers(councilId)
  const vetoes = useCouncilVetoes(councilId)
  const { data: mainProposals } = useProposals(daoId)
  const { mutate: send, isPending } = useSend()
  const [newMember, setNewMember] = useState("")

  if (!dao) {
    return null
  }
  if (!councilId) {
    return (
      <Section>
        <Typography color="textPrimary">This DAO has no guardian council.</Typography>
      </Section>
    )
  }
  if (!council || !members || !cycleInfo) {
    return (
      <Section>
        <Typography color="textSecondary">Loading the guardian council...</Typography>
      </Section>
    )
  }

  const seats = members.length
  const me = members.find(m => m.address === account)
  const depositedCount = members.filter(m => m.deposited.gt(0)).length
  // The council's quorum is fixed (min = max), in millionths of the deposited seats.
  const approvals = approvalsNeeded(Number(council.data.min_quorum_threshold), depositedCount || seats)
  const councilProposing = cycleInfo.type === "proposing"
  const level = cycleInfo.currentLevel
  const periodMinutes = Math.round((Number(council.data.period) * cycleInfo.timeEstimateForNextBlock) / 60)
  const liveProposals = (mainProposals || []).filter(
    p => daoCycle && VETOABLE.includes(p.getStatus(daoCycle.currentLevel).status)
  )
  const vetoFor = (key: string) => vetoes.find(v => v.target.dao === daoId && v.target.key === key)
  const executable = vetoes.filter(v => v.proposal.getStatus(level).status === ProposalStatus.EXECUTABLE)
  const expired = vetoes.filter(v => v.proposal.getStatus(level).status === ProposalStatus.EXPIRED)

  return (
    <Box>
      <Section>
        <Typography variant="h4" color="textPrimary" style={{ marginBottom: 8 }}>
          Guardian council
        </Typography>
        <Typography color="textSecondary">
          The council can veto any proposal of {dao.data.name}. A veto needs {approvals} of {depositedCount || seats}{" "}
          deposited members and takes about {2 * periodMinutes} to {4 * periodMinutes} minutes. The council is in its{" "}
          {councilProposing ? "proposing" : "voting"} period ({cycleInfo.blocksLeft} blocks left).
        </Typography>
        <Typography color="textSecondary" style={{ marginTop: 8 }}>
          {depositedCount} of {seats} members have deposited their seat. Only deposited seats can vote.
        </Typography>
        {me && me.inWallet.gt(0) && (
          <Button
            variant="contained"
            color="secondary"
            style={{ marginTop: 16 }}
            disabled={isPending}
            onClick={() =>
              send({ label: "Depositing your council seat", send: t => (council as BaseDAO).freeze(me.inWallet, t) })
            }
          >
            Deposit my seat
          </Button>
        )}
      </Section>

      <Section>
        <Typography variant="h4" color="textPrimary">
          Proposals that can be vetoed
        </Typography>
        {liveProposals.length === 0 && (
          <Typography color="textSecondary" style={{ marginTop: 8 }}>
            No open proposals in {dao.data.name}.
          </Typography>
        )}
        {liveProposals.map(p => {
          const veto = vetoFor(p.id)
          return (
            <Row container key={p.id}>
              <Grid item xs={6}>
                <Link component={RouterLink} to={`/explorer/dao/${daoId}/proposal/${p.id}`} color="textPrimary">
                  Proposal {toShortAddress(p.id)}
                </Link>
                <Typography variant="body2" color="textSecondary">
                  by {toShortAddress(p.proposer)}
                </Typography>
              </Grid>
              <Grid item xs={6} style={{ textAlign: "right" }}>
                {veto ? (
                  <Typography variant="body2" color="secondary">
                    Veto: {statusLabel[veto.proposal.getStatus(level).status]}
                  </Typography>
                ) : (
                  <Button
                    variant="contained"
                    color="secondary"
                    disabled={isPending || !me?.available.gt(0) || !councilProposing}
                    onClick={() => send({ label: "Proposing a veto", send: t => council.proposeVeto(daoId, p.id, t) })}
                  >
                    Propose veto
                  </Button>
                )}
              </Grid>
            </Row>
          )
        })}
        {me && !councilProposing && (
          <Typography variant="body2" color="textSecondary" style={{ marginTop: 8 }}>
            Vetoes can be proposed in the council&apos;s next proposing period.
          </Typography>
        )}
      </Section>

      <Section>
        <Typography variant="h4" color="textPrimary">
          Vetoes
        </Typography>
        {vetoes.length === 0 && (
          <Typography color="textSecondary" style={{ marginTop: 8 }}>
            No vetoes yet.
          </Typography>
        )}
        {vetoes.map(({ proposal, target }) => {
          const status = proposal.getStatus(level).status
          const voted = proposal.voters.some(v => v.address === account)
          return (
            <Row container key={proposal.id}>
              <Grid item xs={6}>
                <Link component={RouterLink} to={`/explorer/dao/${daoId}/proposal/${target.key}`} color="textPrimary">
                  Veto of proposal {toShortAddress(target.key)}
                </Link>
                <Typography variant="body2" color="textSecondary">
                  {statusLabel[status]} · {proposal.voters.filter(v => v.support).length} of {approvals} approvals
                </Typography>
              </Grid>
              <Grid item xs={6} style={{ textAlign: "right" }}>
                {status === ProposalStatus.ACTIVE && me?.available.gt(0) && !voted && (
                  <Button
                    variant="contained"
                    color="secondary"
                    disabled={isPending}
                    onClick={() =>
                      send({
                        label: "Approving the veto",
                        send: t =>
                          council.vote({ proposalKey: proposal.id, amount: me.available, support: true, tezos: t })
                      })
                    }
                  >
                    Approve
                  </Button>
                )}
              </Grid>
            </Row>
          )
        })}
        {executable.length > 0 && (
          <Button
            variant="contained"
            color="secondary"
            style={{ marginTop: 16 }}
            disabled={isPending}
            onClick={() =>
              send({
                label: "Executing the veto",
                send: t =>
                  council.flush(
                    executable.length,
                    expired.map(v => v.proposal.id),
                    t
                  )
              })
            }
          >
            Execute approved vetoes
          </Button>
        )}
      </Section>

      <Section>
        <Typography variant="h4" color="textPrimary">
          Members
        </Typography>
        {members.map(m => (
          <Row container key={m.address}>
            <Grid item xs={8}>
              <Typography color="textPrimary">{m.address}</Typography>
            </Grid>
            <Grid item xs={4} style={{ textAlign: "right" }}>
              <Typography variant="body2" color={m.deposited.gt(0) ? "secondary" : "textSecondary"}>
                {m.deposited.gt(0) ? "Seat deposited" : "Not deposited"}
              </Typography>
            </Grid>
          </Row>
        ))}
        <Typography color="textSecondary" style={{ marginTop: 16 }}>
          {dao.data.name} adds members by proposal.
        </Typography>
        <Grid container style={{ marginTop: 8, gap: 12 }} alignItems="flex-end">
          <Box style={{ minWidth: 420 }}>
            <ProposalFormInput label="New member" containerStyle={{ background: "#24282d", borderRadius: 8 }}>
              <TextField
                value={newMember}
                onChange={e => setNewMember(e.target.value.trim())}
                placeholder="tz1..."
                InputProps={{ disableUnderline: true }}
              />
            </ProposalFormInput>
          </Box>
          <Button
            variant="contained"
            color="secondary"
            disabled={isPending || validateAddress(newMember) !== 3 || daoCycle?.type !== "proposing"}
            onClick={() =>
              send({
                label: "Proposing a new council member",
                send: t => (dao as LambdaDAO).proposeCouncilSeats(council.data.token.contract, [newMember], t)
              })
            }
          >
            Propose new member
          </Button>
        </Grid>
      </Section>
    </Box>
  )
}
