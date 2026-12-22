import React, { useState } from "react"
import {
  Box,
  Checkbox,
  CircularProgress,
  FormControlLabel,
  Grid,
  IconButton,
  InputBase,
  Link,
  Typography,
  styled,
  useTheme
} from "@mui/material"
import { CheckCircle, Close, RadioButtonUnchecked } from "@mui/icons-material"
import { Link as RouterLink } from "react-router-dom"
import { useQueryClient } from "@tanstack/react-query"
import BigNumber from "bignumber.js"
import { TezosToolkit } from "@taquito/taquito"
import { useTezos } from "services/beacon/hooks/useTezos"
import { useDAO } from "services/services/dao/hooks/useDAO"
import { LambdaDAO } from "services/contracts/baseDAO/lambdaDAO"
import { CouncilSetupState, deployCouncilForDao } from "services/contracts/baseDAO/deployCouncil"
import { MAX_COUNCIL_MEMBERS } from "services/contracts/baseDAO/guardianCouncil"
import { validateCouncil } from "modules/creator/steps/GuardianCouncil"
import { SmallButton } from "modules/common/SmallButton"
import { humanDuration } from "modules/explorer/utils/humanDuration"

const Card = styled(Grid)(({ theme }) => ({
  background: theme.palette.primary.main,
  borderRadius: 8,
  padding: "24px 32px",
  gap: 20,
  [theme.breakpoints.down("sm")]: {
    padding: 20
  }
}))

const Title = styled(Typography)({
  fontSize: 20,
  fontWeight: 600
})

const Muted = styled(Typography)({
  fontWeight: 300,
  color: "#bfc5ca"
})

const Label = styled(Typography)({
  fontSize: 14,
  fontWeight: 300,
  color: "#bfc5ca",
  marginBottom: 8
})

const ErrorText = styled(Typography)(({ theme }) => ({
  fontSize: 14,
  color: theme.palette.error.main,
  marginTop: 6
}))

const Input = styled(InputBase)(({ theme }) => ({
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

// A text button in the page font.
const TextButton = styled("button")(({ theme }) => ({
  "fontFamily": theme.typography.fontFamily,
  "fontSize": 16,
  "background": "none",
  "border": "none",
  "padding": 0,
  "cursor": "pointer",
  "color": theme.palette.text.secondary,
  "&:hover": {
    textDecoration: "underline"
  }
}))

const AddLink = styled(Typography)(({ theme }) => ({
  cursor: "pointer",
  color: theme.palette.secondary.main,
  marginTop: 8,
  width: "fit-content"
}))

interface Saved {
  members: string[]
  approvals: number
  periodMinutes: number
  withSeats: boolean
  chain: CouncilSetupState
  filedAt?: number
}

export const councilSetupKey = (network: string, daoId: string) => `guardianCouncilSetup:${network}:${daoId}`

const load = (key: string): Saved | undefined => {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as Saved) : undefined
  } catch {
    return undefined
  }
}

// How long a filed proposal waits for the indexer before the page stops saying "filed".
const FILED_GRACE_MS = 10 * 60 * 1000

// Sets up a guardian council for a DAO that has none, from the DAO's Guardian tab: three signatures create the council,
// a fourth files the Change Guardian proposal. What is already on chain is kept in local storage, so an interrupted
// setup resumes where it stopped.
export const CouncilSetup: React.FC<{ dao: LambdaDAO; hasOpenAdoption: boolean }> = ({ dao, hasOpenAdoption }) => {
  const theme = useTheme()
  const queryClient = useQueryClient()
  const { tezos, network, account, connect } = useTezos()
  const daoId = dao.data.address
  const { cycleInfo, ledger } = useDAO(daoId)
  const key = councilSetupKey(network, daoId)
  const [saved, setSaved] = useState<Saved | undefined>(() => load(key))
  const [open, setOpen] = useState(!!saved)
  const [members, setMembers] = useState<string[]>(saved?.members || [account || ""])
  const [approvals, setApprovals] = useState<number>(saved?.approvals || 2)
  const [periodMinutes, setPeriodMinutes] = useState<number>(saved?.periodMinutes || 5)
  const [withSeats, setWithSeats] = useState<boolean>(saved?.withSeats ?? true)
  const [running, setRunning] = useState(false)
  const [activeText, setActiveText] = useState("")
  const [error, setError] = useState("")

  const persist = (next: Saved | undefined) => {
    setSaved(next)
    if (next) {
      localStorage.setItem(key, JSON.stringify(next))
    } else {
      localStorage.removeItem(key)
    }
  }

  const chain = saved?.chain || {}
  const started = !!chain.tokenAddress
  const deployed = !!chain.ownershipDone && !!chain.councilAddress
  const filedRecently = !!saved?.filedAt && Date.now() - saved.filedAt < FILED_GRACE_MS
  const errors = validateCouncil({ members, approvals, periodMinutes }) as Record<string, any>
  const valid = Object.keys(errors).length === 0

  const symbol = dao.data.token.symbol
  const proposals = withSeats ? 2 : 1
  const stake = new BigNumber(dao.data.extra.frozen_extra_value || 0)
  const stakeNeeded = stake.times(proposals)
  const mine = ledger?.find(l => l.holder.address === account)
  const available = mine ? new BigNumber(mine.available_balance) : new BigNumber(0)
  const proposing = cycleInfo?.type === "proposing"
  const waitSeconds = cycleInfo ? cycleInfo.blocksLeft * cycleInfo.timeEstimateForNextBlock : 0
  const blockSeconds = cycleInfo?.timeEstimateForNextBlock || 0
  const executeSeconds = Number(dao.data.proposal_flush_level) * blockSeconds
  const tooSlow = blockSeconds > 0 && 4 * periodMinutes * 60 >= executeSeconds

  const proposeBlocker = !account
    ? "Connect your wallet to file the proposal."
    : available.lt(stakeNeeded)
      ? `Filing needs ${stakeNeeded.toFormat()} ${symbol} deposited in this DAO; you have ${available.toFormat()} available.`
      : !proposing
        ? `Proposals can be filed in ${humanDuration(waitSeconds)}, when this DAO's next proposal period starts.`
        : ""

  const toolkit = async (): Promise<TezosToolkit> => {
    if (account) {
      return tezos
    }
    const connected = await connect()
    if (typeof connected === "string") {
      throw new Error("Wallet not connected")
    }
    return connected
  }

  const file = async (current: Saved) => {
    const t = await toolkit()
    setActiveText(withSeats ? "Filing the two proposals" : "Filing the proposal")
    const op = await dao.proposeCouncilAdoption(current.chain.councilAddress as string, current.withSeats, t)
    await op.confirmation(1)
    persist({ ...current, filedAt: Date.now() })
    queryClient.invalidateQueries()
  }

  const run = async () => {
    setError("")
    setRunning(true)
    // Until the first contract exists the form is still editable, so its current values win over a saved draft.
    let current: Saved =
      started && saved
        ? saved
        : {
            members: members.map(m => m.trim()),
            approvals: Number(approvals),
            periodMinutes: Number(periodMinutes),
            withSeats,
            chain: {}
          }
    current = { ...current, withSeats }
    persist(current)
    try {
      const t = await toolkit()
      if (!current.chain.ownershipDone) {
        const result = await deployCouncilForDao({
          tezos: t,
          network,
          dao: { address: daoId, name: dao.data.name, symbol },
          council: { members: current.members, approvals: current.approvals, periodMinutes: current.periodMinutes },
          state: current.chain,
          save: chain => {
            current = { ...current, chain }
            persist(current)
          },
          progress: (_, text) => setActiveText(text)
        })
        current = { ...current, chain: result }
        persist(current)
      }
      // Carry on to the proposal in the same flow when it can be filed now.
      if (!proposeBlocker) {
        await file(current)
      }
    } catch (e) {
      setError((e as Error).message || "Something went wrong")
    } finally {
      setRunning(false)
      setActiveText("")
    }
  }

  if (!open) {
    return (
      <Card container direction="column">
        <Title color="textPrimary">Guardian council</Title>
        <Muted>
          A council of members who can veto proposals together: any M of N members. It works like a multisig made of a
          second DAO. This DAO stays in control: the council becomes the guardian only if a Change Guardian proposal
          passes, and only this DAO can give out new seats.
        </Muted>
        <Box>
          <SmallButton variant="contained" color="secondary" onClick={() => setOpen(true)}>
            Set Up a Council
          </SmallButton>
        </Box>
      </Card>
    )
  }

  const steps = [
    { label: "Create the council token: one seat per member, controlled by this DAO", done: started },
    { label: "Create the guardian council", done: !!chain.councilAddress },
    { label: "Hand the council its own admin role", done: deployed },
    {
      label: withSeats
        ? "File two proposals: make the council the guardian, and let this DAO add members later"
        : "File the proposal to make the council the guardian",
      done: filedRecently || hasOpenAdoption
    }
  ]
  const activeIndex = steps.findIndex(s => !s.done)
  const remaining = 3 - steps.slice(0, 3).filter(s => s.done).length
  const memberErrors: string[] = (errors.members as string[]) || []

  return (
    <Card container direction="column">
      <Title color="textPrimary">Set up a guardian council</Title>

      {started ? (
        <Muted>
          {members.length} {members.length === 1 ? "member" : "members"}; any {approvals} can veto. Council period:{" "}
          {humanDuration(periodMinutes * 60)}.
        </Muted>
      ) : (
        <>
          <Grid container direction="column">
            <Label>Members</Label>
            {members.map((m, i) => (
              <Box key={i} style={{ marginBottom: 10 }}>
                <Grid container alignItems="center" wrap="nowrap" style={{ gap: 8, maxWidth: 560 }}>
                  <Input
                    fullWidth
                    value={m}
                    disabled={started || running}
                    placeholder="tz1..."
                    inputProps={{ "aria-label": `Member ${i + 1}`, "maxLength": 36 }}
                    onChange={e => setMembers(members.map((x, j) => (j === i ? e.target.value.trim() : x)))}
                  />
                  {!started && members.length > 1 ? (
                    <IconButton
                      size="small"
                      aria-label="Remove member"
                      onClick={() => setMembers(members.filter((_, j) => j !== i))}
                    >
                      <Close fontSize="small" style={{ color: theme.palette.text.secondary }} />
                    </IconButton>
                  ) : null}
                </Grid>
                {memberErrors[i] ? <ErrorText>{memberErrors[i]}</ErrorText> : null}
              </Box>
            ))}
            {!started && members.length < MAX_COUNCIL_MEMBERS ? (
              <AddLink variant="body2" onClick={() => setMembers([...members, ""])}>
                + Add member
              </AddLink>
            ) : null}
            {errors.memberList ? <ErrorText>{errors.memberList}</ErrorText> : null}
          </Grid>

          <Grid container style={{ gap: 32 }}>
            <Box>
              <Label>Approvals needed for a veto</Label>
              <Grid container alignItems="center" wrap="nowrap" style={{ gap: 12 }}>
                <Input
                  type="number"
                  value={approvals}
                  disabled={started || running}
                  style={{ width: 100 }}
                  inputProps={{ "aria-label": "Approvals needed", "min": 1, "max": members.length }}
                  onChange={e => setApprovals(Number(e.target.value))}
                />
                <Muted>of {members.length}</Muted>
              </Grid>
              {errors.approvals ? <ErrorText>{errors.approvals}</ErrorText> : null}
            </Box>
            <Box>
              <Label>Council period</Label>
              <Grid container alignItems="center" wrap="nowrap" style={{ gap: 12 }}>
                <Input
                  type="number"
                  value={periodMinutes}
                  disabled={started || running}
                  style={{ width: 100 }}
                  inputProps={{ "aria-label": "Council period in minutes", "min": 1 }}
                  onChange={e => setPeriodMinutes(Number(e.target.value))}
                />
                <Muted>minutes</Muted>
              </Grid>
              {errors.periodMinutes ? <ErrorText>{errors.periodMinutes}</ErrorText> : null}
            </Box>
          </Grid>
          {periodMinutes > 0 ? (
            <Muted variant="body2">
              A veto takes {humanDuration(2 * periodMinutes * 60)} to {humanDuration(4 * periodMinutes * 60)}.
              {tooSlow
                ? ` That is too slow for this DAO: its proposals can be executed ${humanDuration(
                    executeSeconds
                  )} after they are made. Choose a shorter period.`
                : ""}
            </Muted>
          ) : null}
        </>
      )}

      {steps[3].done ? null : (
        <FormControlLabel
          disabled={!!saved?.filedAt || running}
          control={<Checkbox color="secondary" checked={withSeats} onChange={e => setWithSeats(e.target.checked)} />}
          label={
            <Typography color="textPrimary" variant="body2">
              Also let this DAO add council members later (a second proposal in the same signature)
            </Typography>
          }
        />
      )}

      <Grid container direction="column" style={{ gap: 12 }}>
        {steps.map((s, i) => (
          <Grid key={s.label} container alignItems="center" wrap="nowrap" style={{ gap: 12 }}>
            {s.done ? (
              <CheckCircle fontSize="small" style={{ color: theme.palette.secondary.main }} />
            ) : running && i === activeIndex ? (
              <CircularProgress size={18} color="secondary" />
            ) : (
              <RadioButtonUnchecked fontSize="small" style={{ color: "#bfc5ca" }} />
            )}
            <Box>
              <Typography color="textPrimary" variant="body2">
                {s.label}
              </Typography>
              {running && i === activeIndex && activeText ? <Muted variant="body2">{activeText}...</Muted> : null}
            </Box>
          </Grid>
        ))}
      </Grid>

      {chain.councilAddress ? (
        <Muted variant="body2">
          Council:{" "}
          <Link
            component={RouterLink}
            to={`/explorer/dao/${chain.councilAddress}/overview`}
            color="secondary"
            underline="hover"
          >
            {chain.councilAddress}
          </Link>
        </Muted>
      ) : null}

      {steps[3].done ? (
        <Muted>
          Filed. Members of {dao.data.name} vote on it in the next voting period. Once it passes and is executed, the
          council becomes the guardian. The proposal page shows voters who holds the seats.
        </Muted>
      ) : (
        <>
          {deployed && proposeBlocker ? <Muted>{proposeBlocker}</Muted> : null}
          {!deployed ? (
            <Muted variant="body2">
              {started ? "Resume" : "Start"} to sign {remaining} {remaining === 1 ? "transaction" : "transactions"} that
              create the council
              {proposeBlocker ? ". You can file the proposal once this is done" : ", then one that files the proposal"}.
              {proposeBlocker && account ? ` ${proposeBlocker}` : ""}
            </Muted>
          ) : null}
          <Grid container alignItems="center" style={{ gap: 16 }}>
            <SmallButton
              variant="contained"
              color="secondary"
              disabled={running || (!started && (!valid || tooSlow)) || (deployed && !!proposeBlocker)}
              onClick={run}
            >
              {running ? "Working..." : deployed ? "File Proposal" : started ? "Resume" : "Create Council"}
            </SmallButton>
            {!running && !started ? <TextButton onClick={() => setOpen(false)}>Cancel</TextButton> : null}
            {!running && started ? (
              <TextButton
                onClick={() => {
                  persist(undefined)
                  setOpen(false)
                }}
              >
                Start over
              </TextButton>
            ) : null}
          </Grid>
        </>
      )}
      {error ? <ErrorText>{error}</ErrorText> : null}
    </Card>
  )
}
