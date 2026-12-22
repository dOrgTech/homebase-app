import React, { useContext, useEffect } from "react"
import { Box, Grid, IconButton, InputAdornment, Typography, styled } from "@mui/material"
import { Close } from "@mui/icons-material"
import { useHistory } from "react-router"
import { Field, FieldArray, Form, Formik, FormikErrors } from "formik"
import { validateAddress, validateContractAddress } from "@taquito/utils"
import { TitleBlock } from "modules/common/TitleBlock"
import { CreatorContext, ActionTypes } from "modules/creator/state"
import { GuardianCouncilSettings } from "modules/creator/state/types"
import { useTezos } from "services/beacon/hooks/useTezos"
import { MAX_COUNCIL_MEMBERS } from "services/contracts/baseDAO/guardianCouncil"
import {
  CustomFormikTextField,
  CustomInputContainer,
  DescriptionText,
  ErrorText,
  SecondContainer
} from "components/ui/DaoCreator"

const AddLink = styled(Typography)(({ theme }) => ({
  cursor: "pointer",
  color: theme.palette.secondary.main,
  marginTop: 8
}))

const isValidAddress = (address: string) => validateAddress(address) === 3 || validateContractAddress(address) === 3

export const validateCouncil = (values: GuardianCouncilSettings) => {
  const errors: FormikErrors<GuardianCouncilSettings> & { memberList?: string } = {}
  const members = values.members.map(m => m.trim())
  const memberErrors = members.map((m, i) => {
    if (!m) return "Required"
    if (!isValidAddress(m)) return "Invalid address"
    if (members.indexOf(m) !== i) return "Already in the list"
    return ""
  })
  if (memberErrors.some(Boolean)) {
    errors.members = memberErrors
  }
  if (members.length === 0) {
    errors.memberList = "Add at least one member"
  }
  if (members.length > MAX_COUNCIL_MEMBERS) {
    errors.memberList = `At most ${MAX_COUNCIL_MEMBERS} members`
  }
  if (!Number.isInteger(Number(values.approvals)) || values.approvals < 1 || values.approvals > members.length) {
    errors.approvals = `Between 1 and ${Math.max(members.length, 1)}`
  }
  if (!values.periodMinutes || values.periodMinutes < 1) {
    errors.periodMinutes = "At least 1 minute"
  }
  return errors
}

const CouncilForm: React.FC<{
  values: GuardianCouncilSettings
  errors: FormikErrors<GuardianCouncilSettings> & { memberList?: string }
  submitForm: () => void
}> = ({ values, errors, submitForm }) => {
  const { dispatch } = useContext(CreatorContext)
  const history = useHistory()

  useEffect(() => {
    dispatch({
      type: ActionTypes.UPDATE_NAVIGATION_BAR,
      next: { handler: () => submitForm(), text: "Continue" },
      back: { handler: () => history.push(`dao`), text: "Back" }
    })
  }, [dispatch, history, submitForm, values])

  const period = Number(values.periodMinutes) || 0
  const memberErrors = (errors.members as string[] | undefined) || []

  return (
    <>
      <SecondContainer container direction="row">
        <Grid item xs={12}>
          <Typography variant="subtitle1" color="textSecondary">
            Members
          </Typography>
        </Grid>
        <FieldArray name="members">
          {({ push, remove }) => (
            <Grid item xs={12}>
              {values.members.map((_, index) => (
                <Box key={index} style={{ marginBottom: 12 }}>
                  <CustomInputContainer>
                    <Field
                      name={`members.${index}`}
                      type="text"
                      placeholder="tz1..."
                      component={CustomFormikTextField}
                      inputProps={{ maxLength: 36 }}
                      InputProps={{
                        endAdornment: (
                          <InputAdornment position="end">
                            <IconButton size="small" onClick={() => remove(index)} aria-label="Remove member">
                              <Close fontSize="small" color="secondary" />
                            </IconButton>
                          </InputAdornment>
                        )
                      }}
                    />
                  </CustomInputContainer>
                  {memberErrors[index] ? <ErrorText>{memberErrors[index]}</ErrorText> : null}
                </Box>
              ))}
              {values.members.length < MAX_COUNCIL_MEMBERS && (
                <AddLink variant="subtitle2" onClick={() => push("")}>
                  + Add member
                </AddLink>
              )}
              {errors.memberList ? <ErrorText>{errors.memberList}</ErrorText> : null}
            </Grid>
          )}
        </FieldArray>
      </SecondContainer>

      <SecondContainer container direction="row">
        <Grid item xs={12}>
          <Typography variant="subtitle1" color="textSecondary">
            Approvals needed for a veto
          </Typography>
        </Grid>
        <Grid item xs={12}>
          <CustomInputContainer>
            <Field
              name="approvals"
              type="number"
              component={CustomFormikTextField}
              inputProps={{ min: 1, max: values.members.length }}
              InputProps={{
                endAdornment: (
                  <InputAdornment position="end">
                    <Typography variant="subtitle2" color="textSecondary">
                      of {values.members.length}
                    </Typography>
                  </InputAdornment>
                )
              }}
            />
          </CustomInputContainer>
          {errors.approvals ? <ErrorText>{errors.approvals}</ErrorText> : null}
        </Grid>
      </SecondContainer>

      <SecondContainer container direction="row">
        <Grid item xs={12}>
          <Typography variant="subtitle1" color="textSecondary">
            Council period
          </Typography>
        </Grid>
        <Grid item xs={12}>
          <CustomInputContainer>
            <Field
              name="periodMinutes"
              type="number"
              component={CustomFormikTextField}
              inputProps={{ min: 1 }}
              InputProps={{
                endAdornment: (
                  <InputAdornment position="end">
                    <Typography variant="subtitle2" color="textSecondary">
                      minutes
                    </Typography>
                  </InputAdornment>
                )
              }}
            />
          </CustomInputContainer>
          {errors.periodMinutes ? <ErrorText>{errors.periodMinutes}</ErrorText> : null}
          {period > 0 && (
            <Typography variant="subtitle2" color="textSecondary" style={{ marginTop: 12, opacity: 0.7 }}>
              A veto takes {2 * period} to {4 * period} minutes, depending on when it starts. Members must keep their
              seat deposited to vote.
            </Typography>
          )}
        </Grid>
      </SecondContainer>
    </>
  )
}

export const GuardianCouncil: React.FC = () => {
  const { state, dispatch, updateCache } = useContext(CreatorContext)
  const history = useHistory()
  const { account } = useTezos()
  const council = state.data.guardianCouncil || { members: [], approvals: 2, periodMinutes: 5 }
  const initialValues: GuardianCouncilSettings = {
    ...council,
    members: council.members.length ? council.members : [account || ""]
  }

  const save = (values: GuardianCouncilSettings) => {
    const cleaned = { ...values, members: values.members.map(m => m.trim()), approvals: Number(values.approvals) }
    updateCache({ ...state.data, guardianCouncil: cleaned })
    dispatch({ type: ActionTypes.UPDATE_GUARDIAN_COUNCIL, council: cleaned })
    history.push(`voting`)
  }

  return (
    <Box>
      <TitleBlock
        title="Guardian council"
        description={
          <DescriptionText variant="subtitle1">
            The council can veto any proposal of your DAO. Each member gets one council seat. Your DAO controls the
            council: it can add members by proposal.
          </DescriptionText>
        }
      />
      <Formik enableReinitialize validate={validateCouncil} onSubmit={save} initialValues={initialValues}>
        {({ submitForm, values, errors }) => (
          <Form style={{ width: "100%" }}>
            <CouncilForm submitForm={submitForm} values={values} errors={errors} />
          </Form>
        )}
      </Formik>
    </Box>
  )
}
