import React from "react"
import { Box, Grid, IconButton, InputBase, Typography, styled, useTheme } from "@mui/material"
import { Close } from "@mui/icons-material"
import { CouncilFormErrors, MAX_COUNCIL_MEMBERS, approvalsAdvice } from "services/contracts/multisig"

export const Muted = styled(Typography)({
  fontWeight: 300,
  color: "#bfc5ca"
})

const Label = styled(Typography)({
  fontSize: 14,
  fontWeight: 300,
  color: "#bfc5ca",
  marginBottom: 8
})

export const ErrorText = styled(Typography)(({ theme }) => ({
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

const AddLink = styled(Typography)(({ theme }) => ({
  cursor: "pointer",
  color: theme.palette.secondary.main,
  marginTop: 8,
  width: "fit-content"
}))

export interface CouncilValues {
  members: string[]
  approvals: number
}

// Members and approvals needed, for a new council and for a change to an existing one.
export const CouncilForm: React.FC<{
  values: CouncilValues
  errors: CouncilFormErrors
  // Members whose public key could not be found, one entry per member
  keyErrors?: string[]
  disabled?: boolean
  onChange: (values: CouncilValues) => void
}> = ({ values, errors, keyErrors, disabled, onChange }) => {
  const theme = useTheme()
  const { members, approvals } = values
  const setMembers = (next: string[]) => onChange({ members: next, approvals })
  const advice = errors.approvals ? undefined : approvalsAdvice(approvals, members.length)

  return (
    <>
      <Grid container direction="column">
        <Label>Members</Label>
        {members.map((m, i) => {
          const error = errors.members?.[i] || keyErrors?.[i]
          return (
            <Box key={i} style={{ marginBottom: 10 }}>
              <Grid container alignItems="center" wrap="nowrap" style={{ gap: 8, maxWidth: 560 }}>
                <Input
                  fullWidth
                  value={m}
                  disabled={disabled}
                  placeholder="tz1..."
                  inputProps={{ "aria-label": `Member ${i + 1}` }}
                  onChange={e => setMembers(members.map((x, j) => (j === i ? e.target.value.trim() : x)))}
                />
                {!disabled && members.length > 1 ? (
                  <IconButton
                    size="small"
                    aria-label="Remove member"
                    onClick={() => setMembers(members.filter((_, j) => j !== i))}
                  >
                    <Close fontSize="small" style={{ color: theme.palette.text.secondary }} />
                  </IconButton>
                ) : null}
              </Grid>
              {error ? <ErrorText>{error}</ErrorText> : null}
            </Box>
          )
        })}
        {!disabled && members.length < MAX_COUNCIL_MEMBERS ? (
          <AddLink variant="body2" onClick={() => setMembers([...members, ""])}>
            + Add member
          </AddLink>
        ) : null}
        {errors.memberList ? <ErrorText>{errors.memberList}</ErrorText> : null}
      </Grid>

      <Box>
        <Label>Approvals needed</Label>
        <Grid container alignItems="center" wrap="nowrap" style={{ gap: 12 }}>
          <Input
            type="number"
            value={approvals}
            disabled={disabled}
            style={{ width: 100 }}
            inputProps={{ "aria-label": "Approvals needed", "min": 1, "max": members.length }}
            onChange={e => onChange({ members, approvals: Number(e.target.value) })}
          />
          <Muted>of {members.length}</Muted>
        </Grid>
        {errors.approvals ? <ErrorText>{errors.approvals}</ErrorText> : null}
        {advice ? (
          <Muted variant="body2" style={{ marginTop: 8 }}>
            {advice}
          </Muted>
        ) : null}
      </Box>
    </>
  )
}
