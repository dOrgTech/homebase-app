import React, { useState } from "react"
import { Box, CircularProgress, Grid, Typography, styled, useTheme } from "@mui/material"
import { CheckCircle, RadioButtonUnchecked } from "@mui/icons-material"
import { useQueryClient } from "@tanstack/react-query"
import BigNumber from "bignumber.js"
import { TezosToolkit } from "@taquito/taquito"
import { useTezos } from "services/beacon/hooks/useTezos"
import { useDAO } from "services/services/dao/hooks/useDAO"
import { LambdaDAO } from "services/contracts/baseDAO/lambdaDAO"
import { councilFormErrors, memberKeys } from "services/contracts/multisig"
import { deployCouncil } from "services/contracts/multisig/deploy"
import { confirmApplied } from "services/contracts/utils"
import { SmallButton } from "modules/common/SmallButton"
import { humanDuration } from "modules/explorer/utils/humanDuration"
import { CouncilForm, ErrorText, Muted } from "./CouncilForm"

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

// A text button in the page font.
export const TextButton = styled("button")(({ theme }) => ({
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

interface Saved {
  members: string[]
  approvals: number
  councilAddress?: string
  filedAt?: number
}

export const councilSetupKey = (network: string, daoId: string) => `guardianCouncilSetup:${network}:${daoId}`

const load = (key: string): Saved | undefined => {
  try {
    const raw = localStorage.getItem(key)
    const saved = raw ? JSON.parse(raw) : undefined
    return Array.isArray(saved?.members) ? (saved as Saved) : undefined
  } catch {
    return undefined
  }
}

// How long a filed proposal waits for the indexer before the page stops saying "filed".
const FILED_GRACE_MS = 10 * 60 * 1000

// Sets up a guardian council for a DAO that has none, from the DAO's Guardian tab: one signature creates the council,
// a second files the Change Guardian proposal. The new council's address is kept in local storage, so an interrupted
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
  const [values, setValues] = useState({ members: saved?.members || [account || ""], approvals: saved?.approvals || 2 })
  const [keyErrors, setKeyErrors] = useState<string[]>([])
  const [running, setRunning] = useState(false)
  const [error, setError] = useState("")

  const persist = (next: Saved | undefined) => {
    setSaved(next)
    if (next) {
      localStorage.setItem(key, JSON.stringify(next))
    } else {
      localStorage.removeItem(key)
    }
  }

  const councilAddress = saved?.councilAddress
  const filed = hasOpenAdoption || (!!saved?.filedAt && Date.now() - saved.filedAt < FILED_GRACE_MS)
  const errors = councilFormErrors(values)
  const valid = Object.keys(errors).length === 0

  const symbol = dao.data.token.symbol
  const stake = new BigNumber(dao.data.extra.frozen_extra_value || 0)
  const mine = ledger?.find(l => l.holder.address === account)
  const available = mine ? new BigNumber(mine.available_balance) : new BigNumber(0)
  const waitSeconds = cycleInfo ? cycleInfo.blocksLeft * cycleInfo.timeEstimateForNextBlock : 0

  const proposeBlocker = !account
    ? "Connect your wallet to file the proposal."
    : available.lt(stake)
      ? `Filing needs ${stake.toFormat()} ${symbol} deposited in this DAO; you have ${available.toFormat()} available.`
      : cycleInfo?.type !== "proposing"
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

  const run = async () => {
    setError("")
    setKeyErrors([])
    setRunning(true)
    try {
      const t = await toolkit()
      let current: Saved = saved?.councilAddress ? saved : { ...values, approvals: Number(values.approvals) }
      if (!current.councilAddress) {
        const { errors: missing } = await memberKeys(current.members, t)
        if (missing) {
          setKeyErrors(missing)
          return
        }
        current = { ...current, councilAddress: await deployCouncil(current, t) }
        persist(current)
      }
      // Carry on to the proposal in the same flow when it can be filed now.
      if (!proposeBlocker) {
        await confirmApplied(await dao.proposeGuardianChange(current.councilAddress as string, t))
        persist({ ...current, filedAt: Date.now() })
        queryClient.invalidateQueries()
      }
    } catch (e) {
      setError((e as Error).message || "Something went wrong")
    } finally {
      setRunning(false)
    }
  }

  if (!open) {
    return (
      <Card container direction="column">
        <Title color="textPrimary">Guardian council</Title>
        <Muted>
          A council of members who can veto proposals together: any M of N members. It is a multisig, the standard Tezos
          one. The council becomes the guardian only if this DAO passes a Change Guardian proposal.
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
    { label: "Create the guardian council", done: !!councilAddress },
    { label: "File the proposal to make the council the guardian", done: filed }
  ]
  const activeIndex = steps.findIndex(s => !s.done)

  return (
    <Card container direction="column">
      <Title color="textPrimary">Set up a guardian council</Title>

      {councilAddress ? (
        <Muted>
          Council {councilAddress}: any {values.approvals} of {values.members.length} members can veto.
        </Muted>
      ) : (
        <CouncilForm
          values={values}
          errors={errors}
          keyErrors={keyErrors}
          disabled={running}
          onChange={next => {
            setValues(next)
            setKeyErrors([])
          }}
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
            <Typography color="textPrimary" variant="body2">
              {s.label}
            </Typography>
          </Grid>
        ))}
      </Grid>

      {filed ? (
        <Muted>
          Filed. Members of {dao.data.name} vote on it in the next voting period. Once it passes and is executed, the
          council becomes the guardian. The proposal page shows voters who the council&apos;s members are.
        </Muted>
      ) : (
        <>
          {proposeBlocker ? (
            <Muted variant="body2">
              {councilAddress ? "" : "You can create the council now and file the proposal later. "}
              {proposeBlocker}
            </Muted>
          ) : null}
          <Grid container alignItems="center" style={{ gap: 16 }}>
            <SmallButton
              variant="contained"
              color="secondary"
              disabled={running || (councilAddress ? !!proposeBlocker : !valid)}
              onClick={run}
            >
              {running ? "Working..." : councilAddress ? "File Proposal" : "Create Council"}
            </SmallButton>
            {!running ? (
              <TextButton
                onClick={() => {
                  persist(undefined)
                  setOpen(false)
                }}
              >
                {councilAddress ? "Start over" : "Cancel"}
              </TextButton>
            ) : null}
          </Grid>
        </>
      )}
      {error ? <ErrorText>{error}</ErrorText> : null}
    </Card>
  )
}
