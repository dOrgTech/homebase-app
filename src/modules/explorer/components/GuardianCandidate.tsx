import React from "react"
import { CircularProgress, Grid, Typography, styled, useTheme } from "@mui/material"
import { CheckCircleOutline, ErrorOutline } from "@mui/icons-material"
import { ProposalStatus } from "services/services/dao/mappers/proposal/types"
import { useGuardianCandidate } from "services/services/dao/hooks/useGuardianCandidate"
import { Badge } from "modules/explorer/components/StatusBadge"
import { UserBadge } from "modules/explorer/components/UserBadge"
import { approvalsAdvice } from "services/contracts/multisig"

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

const PillText = styled(Typography)({
  fontWeight: 500,
  fontSize: 15
})

const Pill: React.FC<{ status: string; label: string }> = ({ status, label }) => (
  <Badge status={status}>
    <PillText>{label}</PillText>
  </Badge>
)

const Row: React.FC<{ pill: React.ReactNode; text: React.ReactNode }> = ({ pill, text }) => (
  <Grid container alignItems="center" style={{ gap: 16 }}>
    {pill}
    <Muted>{text}</Muted>
  </Grid>
)

const Check: React.FC<{ ok?: boolean; label: string }> = ({ ok, label }) => {
  const theme = useTheme()
  return (
    <Grid container alignItems="center" wrap="nowrap" style={{ gap: 10 }}>
      {ok ? (
        <CheckCircleOutline style={{ color: theme.palette.secondary.main }} fontSize="small" />
      ) : (
        <ErrorOutline style={{ color: theme.palette.error.main }} fontSize="small" />
      )}
      <Typography color="textPrimary" variant="body2">
        {label}
      </Typography>
    </Grid>
  )
}

// Shown on a Change Guardian proposal: what the proposed guardian is and, for a guardian council, who its members are
// and whether it is set up safely. The contract itself accepts unsafe setups, such as one member listed three times.
export const GuardianCandidate: React.FC<{ daoId: string; address: string }> = ({ daoId, address }) => {
  const { data, isLoading, isError } = useGuardianCandidate(daoId, address)
  const council = data?.council
  const advice = council ? approvalsAdvice(council.approvals, council.members.length) : undefined

  return (
    <Card container direction="column">
      <Title color="textPrimary">About the new guardian</Title>
      {isLoading ? (
        <CircularProgress color="secondary" size={24} />
      ) : isError || !data ? (
        <Muted>Could not read the proposed guardian from the chain. Check it before voting.</Muted>
      ) : data.kind === "none" ? (
        <Row
          pill={<Pill status={ProposalStatus.NO_QUORUM} label="No guardian" />}
          text="No one will be able to veto this DAO's proposals."
        />
      ) : data.kind === "wallet" ? (
        <Row
          pill={<Pill status={ProposalStatus.REJECTED} label="Wallet" />}
          text="A wallet cannot veto: the DAO contract only accepts a veto from a contract."
        />
      ) : data.kind === "contract" ? (
        <Row
          pill={<Pill status={ProposalStatus.ACTIVE} label="Contract" />}
          text="Not a guardian council. It will be able to veto any proposal of this DAO: check what it does and who controls it before voting."
        />
      ) : council ? (
        <>
          <Row
            pill={
              council.problems.length ? (
                <Pill status={ProposalStatus.REJECTED} label="Unsafe council" />
              ) : (
                <Pill status={ProposalStatus.ACTIVE} label="Guardian council" />
              )
            }
            text={`Any ${council.approvals} of ${council.members.length} members can veto a proposal of this DAO.${
              advice ? ` ${advice}` : ""
            }`}
          />
          <Grid container direction="column" style={{ gap: 10 }}>
            <Check ok label="It runs the standard Tezos multisig contract" />
            {council.problems.length ? (
              council.problems.map(problem => <Check key={problem} label={problem} />)
            ) : (
              <Check ok label="Every member is listed once, and the approvals needed are within the member count" />
            )}
          </Grid>
          <Grid container direction="column">
            <Label>Members</Label>
            <Grid container direction="column" style={{ gap: 10 }}>
              {council.members.map((m, i) => (
                <UserBadge key={`${m}-${i}`} address={m} size={28} />
              ))}
            </Grid>
          </Grid>
          <Muted variant="body2">
            Make sure you know who these members are. The council can change its own members, so check the list again
            before the proposal is executed.
          </Muted>
        </>
      ) : null}
    </Card>
  )
}
