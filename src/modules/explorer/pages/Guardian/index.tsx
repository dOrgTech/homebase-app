import React, { useEffect, useState } from "react"
import {
  Box,
  CircularProgress,
  Grid,
  InputBase,
  LinearProgress,
  Link,
  Typography,
  styled,
  useMediaQuery,
  useTheme
} from "@mui/material"
import { Link as RouterLink } from "react-router-dom"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { validateAddress } from "@taquito/utils"
import { TezosToolkit } from "@taquito/taquito"
import { useDAOID } from "modules/explorer/pages/DAO/router"
import { useNotification } from "modules/common/hooks/useNotification"
import { useTezos } from "services/beacon/hooks/useTezos"
import { useDAO } from "services/services/dao/hooks/useDAO"
import { useProposals } from "services/services/dao/hooks/useProposals"
import { ProposalStatus } from "services/services/dao/mappers/proposal/types"
import { LambdaDAO } from "services/contracts/baseDAO/lambdaDAO"
import { BaseDAO } from "services/contracts/baseDAO"
import { toShortAddress } from "services/contracts/utils"
import { isContractAddress, isNoGuardian } from "services/contracts/baseDAO/guardian"
import { CopyButton } from "modules/common/CopyButton"
import { Blockie } from "modules/common/Blockie"
import { SmallButton } from "modules/common/SmallButton"
import { StatGrid } from "modules/explorer/components/DAOStatsRow"
import { Badge, StatusBadge } from "modules/explorer/components/StatusBadge"
import {
  approvalsNeeded,
  useCouncilLookup,
  useCouncilMembers,
  useCouncilVetoes
} from "services/services/dao/hooks/useGuardianCouncil"
import { useHasHandler } from "services/services/dao/hooks/useGuardianCandidate"
import { SEATS_HANDLER } from "services/contracts/baseDAO/guardianCouncil"
import { GuardianCandidate } from "modules/explorer/components/GuardianCandidate"
import { CouncilSetup, councilSetupKey } from "./CouncilSetup"

const SectionTitle = styled(Typography)({
  fontSize: 24,
  fontWeight: 600
})

const SectionSubtitle = styled(Typography)({
  fontSize: 16,
  fontWeight: 300,
  color: "#bfc5ca",
  marginTop: 4
})

const Card = styled(Grid)(({ theme }) => ({
  background: theme.palette.primary.main,
  borderRadius: 8,
  padding: "24px 32px",
  [theme.breakpoints.down("sm")]: {
    padding: "20px"
  }
}))

const AddressInput = styled(InputBase)(({ theme }) => ({
  "flex": "1 1 280px",
  "maxWidth": 480,
  "height": 44,
  "padding": "0 16px",
  "borderRadius": 8,
  "background": theme.palette.primary.dark,
  "color": theme.palette.text.primary,
  "fontSize": 16,
  "& input": {
    textAlign: "left"
  }
}))

// CopyButton carries its own top padding; this keeps it level with the text beside it.
const InlineCopy: React.FC<{ text: string }> = ({ text }) => (
  <span style={{ display: "inline-flex", marginTop: -5 }}>
    <CopyButton text={text} />
  </span>
)

const Muted = styled(Typography)({
  fontWeight: 300,
  color: "#bfc5ca"
})

const PillText = styled(Typography)({
  fontWeight: 500,
  fontSize: 15
})

// A status pill with its own label, in the colors of the matching proposal status.
const Pill: React.FC<{ status: string; label: string }> = ({ status, label }) => (
  <Badge status={status}>
    <PillText>{label}</PillText>
  </Badge>
)

const formatDuration = (seconds: number) => {
  const m = Math.floor(seconds / 60)
  if (m < 1) return "<1m"
  const d = Math.floor(m / 1440)
  const h = Math.floor((m % 1440) / 60)
  return [d ? `${d}d` : "", h ? `${h}h` : "", `${m % 60}m`].filter(Boolean).join(" ")
}

const Header: React.FC<{ title: string; subtitle?: React.ReactNode; action?: React.ReactNode }> = ({
  title,
  subtitle,
  action
}) => (
  <Grid container justifyContent="space-between" alignItems="flex-end" style={{ gap: 16 }}>
    <Grid item>
      <SectionTitle color="textPrimary">{title}</SectionTitle>
      {subtitle ? <SectionSubtitle>{subtitle}</SectionSubtitle> : null}
    </Grid>
    {action ? <Grid item>{action}</Grid> : null}
  </Grid>
)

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

// BaseDAO failure codes worth spelling out; any other code is shown as is.
const CONTRACT_ERRORS: Record<string, string> = {
  "108": "an identical proposal already exists",
  "114": "not enough deposited tokens"
}

const readableError = (message: string) => {
  const code = message.trim()
  return CONTRACT_ERRORS[code] ? `${CONTRACT_ERRORS[code]} (${code})` : message
}

// Sends one transaction with progress and result notifications, then refreshes the DAO data.
const useSend = () => {
  const queryClient = useQueryClient()
  const openNotification = useNotification()
  const { tezos, account, connect } = useTezos()
  return useMutation({
    mutationFn: async ({
      label,
      send
    }: {
      id: string
      label: string
      send: (t: typeof tezos) => Promise<any>
    }): Promise<boolean> => {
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
        return true
      } catch (e) {
        closeSnackbar(key)
        openNotification({
          message: `${label} failed: ${readableError((e as Error).message)}`,
          variant: "error",
          autoHideDuration: 10000
        })
        return false
      }
    }
  })
}

// How long a confirmed action waits for the indexer before its button unlocks anyway.
const AWAIT_LIMIT_MS = 180_000

// An action button that shows a spinner and a short label while its transaction is out,
// and stays locked until the change shows up on the page.
const ActionButton: React.FC<{ busy?: string; disabled?: boolean; onClick: () => void }> = ({
  busy,
  disabled,
  onClick,
  children
}) => (
  <SmallButton
    variant="contained"
    disabled={disabled || !!busy}
    onClick={onClick}
    style={busy ? { textTransform: "none" } : undefined}
  >
    {busy ? (
      <>
        <CircularProgress size={14} color="inherit" style={{ marginRight: 8 }} />
        {busy}
      </>
    ) : (
      children
    )}
  </SmallButton>
)

export const Guardian: React.FC = () => {
  const daoId = useDAOID()
  const { account, network } = useTezos()
  const theme = useTheme()
  const isPhone = useMediaQuery(theme.breakpoints.down("sm"))
  const { data: dao, cycleInfo: daoCycle } = useDAO(daoId)
  const { councilId, checked } = useCouncilLookup(daoId)
  const { data: councilData, cycleInfo } = useDAO(councilId || "")
  const council = councilData as LambdaDAO | undefined
  const members = useCouncilMembers(councilId)
  const vetoes = useCouncilVetoes(councilId)
  const { data: mainProposals } = useProposals(daoId)
  const { data: hasSeatsHandler } = useHasHandler(councilId ? daoId : "", SEATS_HANDLER)
  const queryClient = useQueryClient()
  const { mutate, isPending, variables } = useSend()
  const [newMember, setNewMember] = useState("")
  // Actions confirmed on chain that the indexer has not shown yet: id -> when, and the proposal count then.
  const [awaiting, setAwaiting] = useState<Record<string, { since: number; proposals: number }>>({})
  const [tick, setTick] = useState(0)
  const inFlight = isPending ? variables?.id : undefined

  const send = (id: string, label: string, run: (t: TezosToolkit) => Promise<any>, onConfirmed?: () => void) =>
    mutate(
      { id, label, send: run },
      {
        onSuccess: ok => {
          if (ok) {
            onConfirmed?.()
            setAwaiting(a => ({ ...a, [id]: { since: Date.now(), proposals: mainProposals?.length ?? 0 } }))
          }
        }
      }
    )

  const busy = (id: string, working: string) =>
    inFlight === id ? working : awaiting[id] ? "Confirmed, refreshing..." : undefined

  // While something is awaited, refresh every few seconds and release each action once the page shows it.
  // Once the DAO has a council, a setup saved in this browser is done.
  useEffect(() => {
    if (councilId) {
      localStorage.removeItem(councilSetupKey(network, daoId))
    }
  }, [councilId, network, daoId])

  const awaitingCount = Object.keys(awaiting).length
  useEffect(() => {
    if (!awaitingCount) return
    const timer = setInterval(() => {
      queryClient.invalidateQueries()
      setTick(t => t + 1)
    }, 5000)
    return () => clearInterval(timer)
  }, [awaitingCount, queryClient])

  useEffect(() => {
    const ids = Object.keys(awaiting)
    if (!ids.length) return
    const lvl = cycleInfo?.currentLevel
    const shown = (id: string) => {
      if (id === "execute")
        return lvl !== undefined && !vetoes.some(v => v.proposal.getStatus(lvl).status === ProposalStatus.EXECUTABLE)
      if (id.startsWith("veto:")) return vetoes.some(v => v.target.dao === daoId && v.target.key === id.slice(5))
      if (id.startsWith("approve:"))
        return vetoes.some(v => v.proposal.id === id.slice(8) && v.proposal.voters.some(x => x.address === account))
      if (id === "deposit") return !!members && !members.some(m => m.address === account && m.inWallet.gt(0))
      if (id === "member" || id === "seats-handler") return (mainProposals?.length ?? 0) > awaiting[id].proposals
      return true
    }
    const finished = ids.filter(id => shown(id) || Date.now() - awaiting[id].since > AWAIT_LIMIT_MS)
    if (finished.length) {
      setAwaiting(a => Object.fromEntries(Object.entries(a).filter(([id]) => !finished.includes(id))))
    }
  }, [awaiting, tick, vetoes, members, mainProposals, cycleInfo, account, daoId])

  const loading = (
    <Grid container justifyContent="center" alignItems="center" style={{ minHeight: 200 }}>
      <CircularProgress color="secondary" />
    </Grid>
  )

  if (!dao || !checked) {
    return loading
  }

  const isLive = (p: { getStatus: (level: number) => { status: ProposalStatus } }) =>
    !!daoCycle && VETOABLE.includes(p.getStatus(daoCycle.currentLevel).status)
  const liveGuardianChanges = (mainProposals || []).filter(p => p.metadata.update_guardian && isLive(p))
  const liveSeatsHandler = (mainProposals || []).find(
    p =>
      (p as any).metadata.lambdaType === "add_handler" &&
      (p as any).metadata.lambdaHandler?.name === SEATS_HANDLER &&
      isLive(p)
  )

  if (!councilId) {
    const guardian = dao.data.guardian
    const kind = isNoGuardian(guardian) ? "none" : isContractAddress(guardian) ? "contract" : "wallet"
    return (
      <Grid container direction="column" style={{ gap: 24 }}>
        <Header title="Guardian" subtitle="The guardian can veto proposals before they are executed." />
        <Card container direction="column" style={{ gap: 16 }}>
          {kind === "none" ? (
            <Grid container alignItems="center" style={{ gap: 16 }}>
              <Pill status={ProposalStatus.NO_QUORUM} label="No guardian" />
              <Muted>No one can veto this DAO&apos;s proposals.</Muted>
            </Grid>
          ) : (
            <>
              <Grid container alignItems="center" wrap="nowrap" style={{ gap: 12 }}>
                <Blockie address={guardian} size={32} />
                <Typography color="textPrimary" style={{ wordBreak: "break-all" }}>
                  {isPhone ? toShortAddress(guardian) : guardian}
                </Typography>
                <InlineCopy text={guardian} />
              </Grid>
              <Grid container alignItems="center" style={{ gap: 16 }}>
                {kind === "contract" ? (
                  <>
                    <Pill status={ProposalStatus.ACTIVE} label="Contract" />
                    <Muted>Can veto this DAO&apos;s proposals.</Muted>
                  </>
                ) : (
                  <>
                    <Pill status={ProposalStatus.REJECTED} label="Wallet" />
                    <Muted>Cannot veto: the DAO contract only accepts a veto from a contract.</Muted>
                  </>
                )}
              </Grid>
            </>
          )}
          <Muted variant="body2">A Change Guardian proposal can replace the guardian.</Muted>
        </Card>
        {liveGuardianChanges.map(p => (
          <Grid container direction="column" key={p.id} style={{ gap: 12 }}>
            <Grid container alignItems="center" style={{ gap: 16 }}>
              <Link
                component={RouterLink}
                to={`/explorer/dao/${daoId}/proposal/${p.id}`}
                color="textPrimary"
                variant="body1"
                underline="hover"
                style={{ fontWeight: 600 }}
              >
                Open proposal to change the guardian
              </Link>
              {daoCycle ? <StatusBadge status={p.getStatus(daoCycle.currentLevel).status} /> : null}
            </Grid>
            <GuardianCandidate daoId={daoId} address={p.metadata.update_guardian} />
          </Grid>
        ))}
        {dao.data.type === "lambda" ? (
          <CouncilSetup dao={dao as LambdaDAO} hasOpenAdoption={liveGuardianChanges.length > 0} />
        ) : null}
      </Grid>
    )
  }

  if (!council || !members || !cycleInfo) {
    return loading
  }

  const seats = members.length
  const me = members.find(m => m.address === account)
  const canVote = !!me && me.available.gt(0)
  const depositedCount = members.filter(m => m.deposited.gt(0)).length
  // The council's quorum is fixed (min = max), in millionths of the deposited seats.
  const approvals = approvalsNeeded(Number(council.data.min_quorum_threshold), depositedCount || seats)
  const councilProposing = cycleInfo.type === "proposing"
  const level = cycleInfo.currentLevel
  const periodSeconds = Number(council.data.period) * cycleInfo.timeEstimateForNextBlock
  const liveProposals = (mainProposals || []).filter(
    p => daoCycle && VETOABLE.includes(p.getStatus(daoCycle.currentLevel).status)
  )
  const vetoFor = (key: string) => vetoes.find(v => v.target.dao === daoId && v.target.key === key)
  const executable = vetoes.filter(v => v.proposal.getStatus(level).status === ProposalStatus.EXECUTABLE)
  const expired = vetoes.filter(v => v.proposal.getStatus(level).status === ProposalStatus.EXPIRED)
  const proposalLink = (key: string, label: string) => (
    <Link
      component={RouterLink}
      to={`/explorer/dao/${daoId}/proposal/${key}`}
      color="textPrimary"
      variant="body1"
      underline="hover"
      style={{ fontWeight: 600 }}
    >
      {label}
    </Link>
  )

  return (
    <Grid container direction="column" style={{ gap: 24 }}>
      <Header
        title="Guardian council"
        subtitle={`Can veto any proposal of ${dao.data.name}. A veto takes about ${formatDuration(
          2 * periodSeconds
        )} to ${formatDuration(4 * periodSeconds)}.`}
      />
      <StatGrid
        columns={4}
        items={[
          { title: "Seats Deposited", value: `${depositedCount} of ${seats}` },
          { title: "Approvals to Veto", value: `${approvals} of ${depositedCount || seats}` },
          { title: "Council Cycle", value: councilProposing ? "Proposing" : "Voting" },
          {
            title: "Time Left in Cycle",
            value: formatDuration(cycleInfo.blocksLeft * cycleInfo.timeEstimateForNextBlock)
          }
        ]}
      />
      {me && me.inWallet.gt(0) ? (
        <Card container justifyContent="space-between" alignItems="center" style={{ gap: 16 }}>
          <Typography color="textPrimary">You hold a council seat. Deposit it to vote on vetoes.</Typography>
          <ActionButton
            busy={busy("deposit", "Depositing...")}
            disabled={isPending}
            onClick={() =>
              send("deposit", "Depositing your council seat", t => (council as BaseDAO).freeze(me.inWallet, t))
            }
          >
            Deposit My Seat
          </ActionButton>
        </Card>
      ) : null}

      <Box style={{ marginTop: 16 }}>
        <Header
          title="Open Proposals"
          subtitle={
            canVote && !councilProposing
              ? "Vetoes can be proposed in the council's next proposing period."
              : `Proposals of ${dao.data.name} the council can still veto.`
          }
        />
      </Box>
      {liveProposals.length === 0 ? (
        <Card container>
          <Muted>No open proposals in {dao.data.name}.</Muted>
        </Card>
      ) : (
        liveProposals.map(p => {
          const veto = vetoFor(p.id)
          const vetoStatus = veto?.proposal.getStatus(level).status
          return (
            <Card container key={p.id} justifyContent="space-between" alignItems="center" style={{ gap: 16 }}>
              <Grid item>
                {proposalLink(p.id, `Proposal ${toShortAddress(p.id)}`)}
                <Grid container alignItems="center" style={{ gap: 16, marginTop: 12 }}>
                  {daoCycle ? <StatusBadge status={p.getStatus(daoCycle.currentLevel).status} /> : null}
                  <Muted>by {toShortAddress(p.proposer)}</Muted>
                </Grid>
              </Grid>
              <Grid item>
                {veto && vetoStatus ? (
                  <Pill status={vetoStatus} label={`Veto: ${statusLabel[vetoStatus] || vetoStatus}`} />
                ) : canVote ? (
                  <ActionButton
                    busy={busy(`veto:${p.id}`, "Proposing...")}
                    disabled={isPending || !councilProposing}
                    onClick={() => send(`veto:${p.id}`, "Proposing a veto", t => council.proposeVeto(daoId, p.id, t))}
                  >
                    Propose Veto
                  </ActionButton>
                ) : null}
              </Grid>
            </Card>
          )
        })
      )}

      <Box style={{ marginTop: 16 }}>
        <Header
          title="Vetoes"
          subtitle="Each veto is a council proposal; it takes effect once approved and executed."
          action={
            executable.length > 0 || awaiting.execute || inFlight === "execute" ? (
              <ActionButton
                busy={busy("execute", "Executing...")}
                disabled={isPending}
                onClick={() =>
                  send("execute", "Executing the veto", t =>
                    council.flush(
                      executable.length,
                      expired.map(v => v.proposal.id),
                      t
                    )
                  )
                }
              >
                Execute Approved Vetoes
              </ActionButton>
            ) : null
          }
        />
      </Box>
      {vetoes.length === 0 ? (
        <Card container>
          <Muted>No vetoes yet.</Muted>
        </Card>
      ) : (
        vetoes.map(({ proposal, target }) => {
          const status = proposal.getStatus(level).status
          const voted = proposal.voters.some(v => v.address === account)
          const approved = proposal.voters.filter(v => v.support).length
          return (
            <Card container key={proposal.id} justifyContent="space-between" alignItems="center" style={{ gap: 16 }}>
              <Grid item>
                {proposalLink(target.key, `Veto of proposal ${toShortAddress(target.key)}`)}
                <Grid container alignItems="center" style={{ gap: 16, marginTop: 12 }}>
                  <Pill status={status} label={statusLabel[status] || status} />
                  <Box style={{ minWidth: 140 }}>
                    <Muted variant="body2">
                      {approved} of {approvals} approvals
                    </Muted>
                    <LinearProgress
                      variant="determinate"
                      color="secondary"
                      value={Math.min(100, (approved / Math.max(approvals, 1)) * 100)}
                      style={{ marginTop: 6, height: 4, borderRadius: 2 }}
                    />
                  </Box>
                </Grid>
              </Grid>
              <Grid item>
                {status === ProposalStatus.ACTIVE && canVote && me && !voted ? (
                  <ActionButton
                    busy={busy(`approve:${proposal.id}`, "Approving...")}
                    disabled={isPending}
                    onClick={() =>
                      send(`approve:${proposal.id}`, "Approving the veto", t =>
                        council.vote({ proposalKey: proposal.id, amount: me.available, support: true, tezos: t })
                      )
                    }
                  >
                    Approve
                  </ActionButton>
                ) : null}
              </Grid>
            </Card>
          )
        })
      )}

      <Box style={{ marginTop: 16 }}>
        <Header
          title="Members"
          subtitle={`One seat each. A member votes once their seat is deposited; ${dao.data.name} adds members by proposal.`}
        />
      </Box>
      <Card container direction="column">
        {members.map((m, i) => (
          <Grid
            container
            key={m.address}
            justifyContent="space-between"
            alignItems="center"
            wrap="nowrap"
            style={{ gap: 12, padding: "14px 0", borderTop: i ? "1px solid #3d4248" : "none" }}
          >
            <Grid container alignItems="center" wrap="nowrap" style={{ gap: 12, width: "auto", minWidth: 0 }}>
              <Blockie address={m.address} size={28} />
              <Typography color="textPrimary" style={{ wordBreak: "break-all" }}>
                {isPhone ? toShortAddress(m.address) : m.address}
              </Typography>
              <InlineCopy text={m.address} />
            </Grid>
            {m.deposited.gt(0) ? (
              <Pill status={ProposalStatus.EXECUTED} label="Deposited" />
            ) : (
              <Pill status={ProposalStatus.NO_QUORUM} label="Not deposited" />
            )}
          </Grid>
        ))}
        <Typography color="textPrimary" style={{ marginTop: 20, marginBottom: 8, fontWeight: 500 }}>
          Propose a new member
        </Typography>
        {hasSeatsHandler === false ? (
          <Grid container alignItems="center" justifyContent="space-between" style={{ gap: 12 }}>
            <Muted>
              {liveSeatsHandler ? (
                <>
                  A proposal to let {dao.data.name} give out council seats is open:{" "}
                  {proposalLink(liveSeatsHandler.id, `proposal ${toShortAddress(liveSeatsHandler.id)}`)}
                </>
              ) : (
                `${dao.data.name} was created before guardian councils, so it cannot give out council seats yet. One proposal adds that ability.`
              )}
            </Muted>
            {!liveSeatsHandler ? (
              <ActionButton
                busy={busy("seats-handler", "Proposing...")}
                disabled={isPending || daoCycle?.type !== "proposing"}
                onClick={() =>
                  send("seats-handler", "Proposing to enable member proposals", t =>
                    (dao as LambdaDAO).proposeSeatsHandler(t)
                  )
                }
              >
                Enable Member Proposals
              </ActionButton>
            ) : null}
          </Grid>
        ) : (
          <Grid container alignItems="center" style={{ gap: 12 }}>
            <AddressInput
              value={newMember}
              onChange={e => setNewMember(e.target.value.trim())}
              placeholder="tz1..."
              inputProps={{ "aria-label": "New member address" }}
            />
            <ActionButton
              busy={busy("member", "Proposing...")}
              disabled={isPending || validateAddress(newMember) !== 3 || daoCycle?.type !== "proposing"}
              onClick={() =>
                send(
                  "member",
                  "Proposing a new council member",
                  t => (dao as LambdaDAO).proposeCouncilSeats(council.data.token.contract, [newMember], t),
                  () => setNewMember("")
                )
              }
            >
              Propose Member
            </ActionButton>
          </Grid>
        )}
      </Card>
    </Grid>
  )
}
