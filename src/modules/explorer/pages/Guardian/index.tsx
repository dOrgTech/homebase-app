import React, { useEffect, useRef, useState } from "react"
import {
  Box,
  Checkbox,
  CircularProgress,
  Grid,
  LinearProgress,
  Link,
  Typography,
  styled,
  useMediaQuery,
  useTheme
} from "@mui/material"
import dayjs from "dayjs"
import { Link as RouterLink, useLocation } from "react-router-dom"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { SigningType } from "@ecadlabs/beacon-types"
import { TezosToolkit } from "@taquito/taquito"
import { useDAOID } from "modules/explorer/pages/DAO/router"
import { useNotification } from "modules/common/hooks/useNotification"
import { useTezos } from "services/beacon/hooks/useTezos"
import { useDAO } from "services/services/dao/hooks/useDAO"
import { useProposals } from "services/services/dao/hooks/useProposals"
import { Proposal, ProposalStatus } from "services/services/dao/mappers/proposal/types"
import { LambdaDAO } from "services/contracts/baseDAO/lambdaDAO"
import { confirmApplied, toShortAddress } from "services/contracts/utils"
import { isContractAddress, isNoGuardian } from "services/contracts/baseDAO/guardian"
import {
  Approval,
  CouncilAction,
  CouncilState,
  PendingAction,
  approvalPayload,
  councilFormErrors,
  councilProblems,
  executeAction,
  isValidApproval,
  keyAddress,
  memberKeys,
  readCouncil
} from "services/contracts/multisig"
import { approvalsLink, publishApproval, saveLocalApprovals } from "services/contracts/multisig/approvals"
import { CopyButton } from "modules/common/CopyButton"
import { Blockie } from "modules/common/Blockie"
import { SmallButton } from "modules/common/SmallButton"
import { StatGrid } from "modules/explorer/components/DAOStatsRow"
import { Badge, StatusBadge } from "modules/explorer/components/StatusBadge"
import {
  useCouncilApprovals,
  useGuardianCouncil,
  useGuardianVetoes
} from "services/services/dao/hooks/useGuardianCouncil"
import { GuardianCandidate } from "modules/explorer/components/GuardianCandidate"
import { CouncilSetup, TextButton, councilSetupKey } from "./CouncilSetup"
import { CouncilForm, Muted } from "./CouncilForm"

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

// CopyButton carries its own top padding; this keeps it level with the text beside it.
const InlineCopy: React.FC<{ text: string }> = ({ text }) => (
  <span style={{ display: "inline-flex", marginTop: -5 }}>
    <CopyButton text={text} />
  </span>
)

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

const LIVE = [ProposalStatus.PENDING, ProposalStatus.ACTIVE, ProposalStatus.PASSED, ProposalStatus.EXECUTABLE]
const CLOSED = [ProposalStatus.DROPPED, ProposalStatus.EXECUTED]

// Whether the contract could still execute a proposal. It checks the quorum when the proposal is executed, against the
// tokens deposited at that moment, so one that missed the quorum can pass later if others withdraw their deposits.
const canStillPass = (p: Proposal, level: number) => {
  const status = p.getStatus(level).status
  return (
    LIVE.includes(status) ||
    ([ProposalStatus.NO_QUORUM, ProposalStatus.REJECTED].includes(status) && p.upVotes.gt(p.downVotes))
  )
}

// DAO and council failures worth spelling out; any other message is shown as is.
const readableError = (message: string) => {
  if (/"?int"?:\s*"?103|^103$/.test(message)) {
    return "a proposal in this veto is already closed"
  }
  return message
}

const PAST_VETOES_SHOWN = 10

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

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`

export const Guardian: React.FC = () => {
  const daoId = useDAOID()
  const { account, network, tezos, wallet, connect } = useTezos()
  const { hash, pathname } = useLocation()
  const theme = useTheme()
  const isPhone = useMediaQuery(theme.breakpoints.down("sm"))
  const queryClient = useQueryClient()
  const openNotification = useNotification()
  const { data: dao, cycleInfo } = useDAO(daoId)
  const { data: proposals } = useProposals(daoId)
  const { councilId, council, checked } = useGuardianCouncil(daoId)
  const { data: guardianVetoes } = useGuardianVetoes(daoId, council)
  const vetoes = guardianVetoes?.vetoes
  const dropped = guardianVetoes?.dropped || []
  const { chainId, pending, voided, fromLink, sharingDown } = useCouncilApprovals(council, hash)
  const [selected, setSelected] = useState<string[]>([])
  const [editing, setEditing] = useState<{ members: string[]; approvals: number } | undefined>()
  const [keyErrors, setKeyErrors] = useState<string[]>([])
  const level = cycleInfo?.currentLevel

  // Runs one signature or transaction with progress and result notifications, then refreshes the page's data.
  const { mutate, isPending, variables } = useMutation({
    mutationFn: async ({
      label,
      run
    }: {
      id: string
      label: string
      run: (t: TezosToolkit) => Promise<{ message: string; variant?: "success" | "warning" }>
    }) => {
      const { key, closeSnackbar } = openNotification({ message: `${label}...`, persist: true, variant: "info" })
      try {
        const { message, variant = "success" } = await run(tezos)
        openNotification({ message, variant, autoHideDuration: 10000 })
        return true
      } catch (e) {
        openNotification({
          message: `${label} failed: ${readableError((e as Error).message)}`,
          variant: "error",
          autoHideDuration: 10000
        })
        return false
      } finally {
        closeSnackbar(key)
        await queryClient.invalidateQueries()
      }
    }
  })
  const busy = (id: string, working: string) => (isPending && variables?.id === id ? working : undefined)

  // Once the DAO has a council, a setup saved in this browser is done.
  useEffect(() => {
    if (councilId) {
      localStorage.removeItem(councilSetupKey(network, daoId))
    }
  }, [councilId, network, daoId])

  // Approvals that arrived in a link are kept, and passed on to the other members.
  const keptLink = useRef("")
  useEffect(() => {
    if (!council || !fromLink.length || keptLink.current === hash) return
    keptLink.current = hash
    saveLocalApprovals(network, council, fromLink)
    Promise.all(
      fromLink.filter(a => a.counter === council.counter).map(a => publishApproval(network, council.address, a))
    ).catch(e => console.warn("Could not share the approvals from the link", e))
  }, [council, fromLink, hash, network])

  const loading = (
    <Grid container justifyContent="center" alignItems="center" style={{ minHeight: 200 }}>
      <CircularProgress color="secondary" />
    </Grid>
  )

  if (!dao || !checked) {
    return loading
  }

  const openProposals = (proposals || []).filter(
    p => level !== undefined && canStillPass(p, level) && !dropped.includes(p.id)
  )
  const openGuardianChanges = openProposals.filter(p => p.metadata.update_guardian)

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
        {openGuardianChanges.map(p => (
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
              {cycleInfo ? <StatusBadge status={p.getStatus(cycleInfo.currentLevel).status} /> : null}
            </Grid>
            <GuardianCandidate daoId={daoId} address={p.metadata.update_guardian} />
          </Grid>
        ))}
        {dao.data.type === "lambda" ? (
          <CouncilSetup dao={dao as LambdaDAO} hasOpenAdoption={openGuardianChanges.length > 0} />
        ) : null}
      </Grid>
    )
  }

  if (!council || !chainId) {
    return loading
  }

  const members = council.keys.map(key => ({ key, address: keyAddress(key) }))
  const me = members.find(m => m.address === account)
  const problems = councilProblems(council)
  const { threshold } = council

  const isClosed = (key: string) => {
    const p = proposals?.find(x => x.id === key)
    return dropped.includes(key) || (!!p && level !== undefined && CLOSED.includes(p.getStatus(level).status))
  }
  const closedTargets = (action: CouncilAction) =>
    action.type === "veto" && action.dao === daoId ? action.proposals.filter(isClosed) : []
  // A veto whose proposals are all closed has nothing left to do.
  const waiting = pending.filter(
    p => p.action.type !== "veto" || closedTargets(p.action).length < p.action.proposals.length
  )
  const picked = selected.filter(key => openProposals.some(p => p.id === key))

  const connected = async (): Promise<TezosToolkit> => {
    if (account) {
      return tezos
    }
    const result = await connect()
    if (typeof result === "string") {
      throw new Error("wallet not connected")
    }
    return result
  }

  // The chain decides the counter, so it is read again right before signing or executing.
  const freshCouncil = async (t: TezosToolkit): Promise<CouncilState> => {
    const current = await readCouncil(council.address, t)
    if (current.counter !== council.counter) {
      throw new Error("the council has just completed another action. Check the page and try again")
    }
    return current
  }

  const approve = async (action: CouncilAction, t: TezosToolkit) => {
    const current = await freshCouncil(t)
    if (!me) {
      throw new Error("this wallet is not a member of the council")
    }
    const payload = approvalPayload(chainId, council.address, current.counter, action)
    // Without a browser wallet (local sandbox) the toolkit signs directly.
    const signature = wallet
      ? (
          await wallet.client.requestSignPayload({
            signingType: SigningType.MICHELINE,
            payload,
            sourceAddress: account
          })
        ).signature
      : (await t.signer.sign(payload)).prefixSig
    const approval: Approval = { counter: current.counter, action, key: me.key, signature }
    if (!isValidApproval(chainId, current, approval)) {
      throw new Error("the wallet returned a signature the council contract would not accept")
    }
    saveLocalApprovals(network, current, [approval])
    try {
      await publishApproval(network, council.address, approval)
      return { message: "Approval added. The other members can see it now." }
    } catch (e) {
      console.warn(e)
      return {
        message: "Approval saved in this browser only. Use Copy Link to send it to the other members.",
        variant: "warning" as const
      }
    }
  }

  const execute = async (p: PendingAction, t: TezosToolkit) => {
    const toolkit = await connected()
    await confirmApplied(await executeAction(await freshCouncil(t), p, toolkit))
    return { message: p.action.type === "veto" ? "Veto executed." : "The council's members have changed." }
  }

  const proposeMembers = async (t: TezosToolkit) => {
    if (!editing) {
      throw new Error("nothing to change")
    }
    // Current members keep their key; only new ones are looked up.
    const known = editing.members.map(m => members.find(x => x.address === m)?.key || m)
    const { keys, errors } = await memberKeys(known, t)
    if (!keys) {
      setKeyErrors(errors)
      throw new Error("some members' public keys are missing")
    }
    const result = await approve({ type: "members", threshold: Number(editing.approvals), keys }, t)
    setEditing(undefined)
    return result
  }

  const describe = (action: CouncilAction): React.ReactNode => {
    if (action.type === "veto") {
      return (
        <Grid container style={{ columnGap: 12, rowGap: 4 }}>
          <Typography color="textPrimary" style={{ fontWeight: 600 }}>
            Veto of
          </Typography>
          {action.proposals.map(key => (
            <Link
              key={key}
              component={RouterLink}
              to={`/explorer/dao/${action.dao}/proposal/${key}`}
              color="textPrimary"
              variant="body1"
              underline="always"
              style={isClosed(key) ? { textDecoration: "line-through" } : undefined}
            >
              {toShortAddress(key)}
            </Link>
          ))}
          {action.dao !== daoId ? <Muted>in another DAO, {toShortAddress(action.dao)}</Muted> : null}
        </Grid>
      )
    }
    const added = action.keys.filter(k => !council.keys.includes(k)).map(keyAddress)
    const removed = council.keys.filter(k => !action.keys.includes(k)).map(keyAddress)
    return (
      <Box>
        <Typography color="textPrimary" style={{ fontWeight: 600 }}>
          Change the council to any {action.threshold} of {plural(action.keys.length, "member")}
        </Typography>
        {added.map(a => (
          <Muted key={a} variant="body2" style={{ wordBreak: "break-all" }}>
            Adds {a}
          </Muted>
        ))}
        {removed.map(a => (
          <Muted key={a} variant="body2" style={{ wordBreak: "break-all" }}>
            Removes {a}
          </Muted>
        ))}
        {councilProblems(action).map(problem => (
          <Typography key={problem} color="error" variant="body2">
            {problem}
          </Typography>
        ))}
      </Box>
    )
  }

  const editErrors = editing ? councilFormErrors(editing) : {}
  const unchanged =
    !!editing &&
    Number(editing.approvals) === threshold &&
    [...editing.members].sort().join() ===
      members
        .map(m => m.address)
        .sort()
        .join()

  return (
    <Grid container direction="column" style={{ gap: 24 }}>
      <Header
        title="Guardian council"
        subtitle={`Any ${threshold} of ${plural(members.length, "member")} can veto a proposal of ${dao.data.name}.`}
      />
      {problems.length ? (
        <Card container direction="column" style={{ gap: 8 }}>
          {problems.map(problem => (
            <Typography key={problem} color="error">
              {problem}.
            </Typography>
          ))}
        </Card>
      ) : null}
      <StatGrid
        columns={4}
        items={[
          { title: "Members", value: members.length },
          { title: "Approvals to Veto", value: `${threshold} of ${members.length}` },
          { title: "Waiting for Approvals", value: waiting.length },
          { title: "Past Vetoes", value: vetoes?.length ?? 0 }
        ]}
      />

      {sharingDown ? (
        <Card container>
          <Muted>
            Approvals cannot be shared automatically right now. Members can still approve: use Copy Link after approving
            and send the link to the next member.
          </Muted>
        </Card>
      ) : null}

      {waiting.length ? (
        <>
          <Box style={{ marginTop: 16 }}>
            <Header
              title="Waiting for Approvals"
              subtitle="Approving is free. Once enough members approve, anyone can execute."
            />
          </Box>
          {waiting.map(p => {
            const closed = closedTargets(p.action)
            const signed = !!me && p.signatures.has(me.key)
            const link = approvalsLink(`${window.location.origin}${pathname}`, council.counter, p)
            return (
              <Card container key={p.id} justifyContent="space-between" alignItems="center" style={{ gap: 16 }}>
                <Grid item style={{ flex: "1 1 320px", minWidth: 0 }}>
                  {describe(p.action)}
                  <Box style={{ maxWidth: 240, marginTop: 12 }}>
                    <Muted variant="body2">
                      {p.signatures.size} of {plural(threshold, "approval")}
                    </Muted>
                    <LinearProgress
                      variant="determinate"
                      color="secondary"
                      value={Math.min(100, (p.signatures.size / Math.max(threshold, 1)) * 100)}
                      style={{ marginTop: 6, height: 4, borderRadius: 2 }}
                    />
                  </Box>
                  <Muted variant="body2" style={{ marginTop: 8 }}>
                    Approved by{" "}
                    {Array.from(p.signatures.keys())
                      .map(k => (k === me?.key ? "you" : toShortAddress(keyAddress(k))))
                      .join(", ")}
                  </Muted>
                  {closed.length ? (
                    <Muted variant="body2" style={{ marginTop: 8 }}>
                      {plural(closed.length, "proposal")} in this veto already closed, so it can no longer be executed.
                      To veto the rest, select them again below.
                    </Muted>
                  ) : null}
                </Grid>
                <Grid item>
                  <Grid container alignItems="center" style={{ gap: 16 }}>
                    <TextButton
                      onClick={() => {
                        navigator.clipboard.writeText(link)
                        openNotification({
                          message: "Link copied. It carries the approvals given so far.",
                          variant: "success",
                          autoHideDuration: 5000
                        })
                      }}
                    >
                      Copy Link
                    </TextButton>
                    {me && !signed && !closed.length ? (
                      <ActionButton
                        busy={busy(`approve:${p.id}`, "Approving...")}
                        disabled={isPending}
                        onClick={() =>
                          mutate({ id: `approve:${p.id}`, label: "Approving", run: t => approve(p.action, t) })
                        }
                      >
                        Approve
                      </ActionButton>
                    ) : null}
                    {p.ready && !closed.length ? (
                      <ActionButton
                        busy={busy(`execute:${p.id}`, "Executing...")}
                        disabled={isPending}
                        onClick={() => mutate({ id: `execute:${p.id}`, label: "Executing", run: t => execute(p, t) })}
                      >
                        {p.action.type === "veto" ? "Execute Veto" : "Execute Change"}
                      </ActionButton>
                    ) : null}
                  </Grid>
                </Grid>
              </Card>
            )
          })}
          {waiting.length > 1 ? (
            <Muted variant="body2">
              Executing one of these cancels the approvals of the others, and members approve those again. To veto
              several proposals in one go, select them together below.
            </Muted>
          ) : null}
        </>
      ) : null}

      <Box style={{ marginTop: 16 }}>
        <Header
          title="Open Proposals"
          subtitle={
            me
              ? "Select the proposals to veto. Your wallet will show contract code: check that it contains the proposal's ID."
              : `Proposals of ${dao.data.name} the council can still veto.`
          }
          action={
            me && openProposals.length ? (
              <ActionButton
                busy={busy("veto", "Approving...")}
                disabled={isPending || !picked.length}
                onClick={() =>
                  mutate(
                    {
                      id: "veto",
                      label: "Approving the veto",
                      run: t => approve({ type: "veto", dao: daoId, proposals: picked }, t)
                    },
                    { onSuccess: ok => ok && setSelected([]) }
                  )
                }
              >
                {picked.length > 1 ? `Veto ${picked.length} Proposals` : "Veto"}
              </ActionButton>
            ) : null
          }
        />
      </Box>
      {openProposals.length === 0 ? (
        <Card container>
          <Muted>No open proposals in {dao.data.name}.</Muted>
        </Card>
      ) : (
        openProposals.map(p => {
          const status = p.getStatus(level as number).status
          const inVetoes = waiting.filter(w => w.action.type === "veto" && w.action.proposals.includes(p.id))
          const cancelled =
            !inVetoes.length &&
            guardianVetoes?.indexedCounter === council.counter &&
            voided.some(a => a.action.type === "veto" && a.action.proposals.includes(p.id))
          return (
            <Card container key={p.id} alignItems="center" wrap="nowrap" style={{ gap: 16 }}>
              {me ? (
                <Checkbox
                  color="secondary"
                  checked={picked.includes(p.id)}
                  disabled={isPending}
                  inputProps={{ "aria-label": `Select proposal ${toShortAddress(p.id)}` }}
                  onChange={e => setSelected(e.target.checked ? [...picked, p.id] : picked.filter(key => key !== p.id))}
                />
              ) : null}
              <Box style={{ minWidth: 0, flex: 1 }}>
                {proposalLink(p.id, `Proposal ${toShortAddress(p.id)}`)}
                <Grid container alignItems="center" style={{ gap: 16, marginTop: 12 }}>
                  <StatusBadge status={status} />
                  <Muted>by {toShortAddress(p.proposer)}</Muted>
                  {inVetoes.length ? <Pill status={ProposalStatus.ACTIVE} label="Veto waiting for approvals" /> : null}
                </Grid>
                {!LIVE.includes(status) ? (
                  <Muted variant="body2" style={{ marginTop: 8 }}>
                    It can still pass: the quorum is checked again when someone executes it, against the tokens
                    deposited then.
                  </Muted>
                ) : null}
                {cancelled ? (
                  <Muted variant="body2" style={{ marginTop: 8 }}>
                    Earlier approvals to veto this were cancelled by another council action. Veto it again.
                  </Muted>
                ) : null}
              </Box>
            </Card>
          )
        })
      )}

      {vetoes?.length ? (
        <>
          <Box style={{ marginTop: 16 }}>
            <Header title="Past Vetoes" />
          </Box>
          <Card container direction="column" style={{ gap: 14 }}>
            {vetoes.slice(0, PAST_VETOES_SHOWN).map(v => (
              <Grid container key={`${v.hash}-${v.key}`} justifyContent="space-between" style={{ gap: 12 }}>
                {proposalLink(v.key, `Proposal ${toShortAddress(v.key)}`)}
                <Muted>{dayjs(v.timestamp).format("LLL")}</Muted>
              </Grid>
            ))}
            {vetoes.length > PAST_VETOES_SHOWN ? (
              <Muted variant="body2">and {vetoes.length - PAST_VETOES_SHOWN} earlier</Muted>
            ) : null}
          </Card>
        </>
      ) : null}

      <Box style={{ marginTop: 16 }}>
        <Header
          title="Members"
          subtitle={`The council manages its own members. ${dao.data.name} can replace the whole council with a Change Guardian proposal.`}
          action={
            me && !editing ? (
              <ActionButton
                onClick={() => {
                  setKeyErrors([])
                  setEditing({ members: members.map(m => m.address), approvals: threshold })
                }}
              >
                Change Members
              </ActionButton>
            ) : null
          }
        />
      </Box>
      <Card container direction="column">
        {editing ? (
          <Grid container direction="column" style={{ gap: 20 }}>
            <CouncilForm
              values={editing}
              errors={editErrors}
              keyErrors={keyErrors}
              disabled={isPending}
              onChange={next => {
                setEditing(next)
                setKeyErrors([])
              }}
            />
            <Muted variant="body2">
              {plural(threshold, "current member")} must approve the change. Executing it cancels every other approval
              that is waiting.
            </Muted>
            <Grid container alignItems="center" style={{ gap: 16 }}>
              <ActionButton
                busy={busy("members", "Approving...")}
                disabled={isPending || unchanged || Object.keys(editErrors).length > 0}
                onClick={() => mutate({ id: "members", label: "Approving the change", run: proposeMembers })}
              >
                Propose Change
              </ActionButton>
              {!isPending ? <TextButton onClick={() => setEditing(undefined)}>Cancel</TextButton> : null}
            </Grid>
          </Grid>
        ) : (
          members.map((m, i) => (
            <Grid
              container
              key={`${m.key}-${i}`}
              alignItems="center"
              wrap="nowrap"
              style={{ gap: 12, padding: "14px 0", borderTop: i ? "1px solid #3d4248" : "none" }}
            >
              <Blockie address={m.address} size={28} />
              <Typography color="textPrimary" style={{ wordBreak: "break-all" }}>
                {isPhone ? toShortAddress(m.address) : m.address}
              </Typography>
              <InlineCopy text={m.address} />
              {m.address === account ? <Muted>You</Muted> : null}
            </Grid>
          ))
        )}
      </Card>
    </Grid>
  )
}
