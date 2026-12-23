import React, { useContext, useEffect, useState } from "react"
import { Box, Grid, IconButton, InputAdornment, Typography, styled } from "@mui/material"
import { Close } from "@mui/icons-material"
import { useHistory } from "react-router"
import { Field, FieldArray, Form, Formik } from "formik"
import { TitleBlock } from "modules/common/TitleBlock"
import { CreatorContext, ActionTypes } from "modules/creator/state"
import { GuardianCouncilSettings } from "modules/creator/state/types"
import { useTezos } from "services/beacon/hooks/useTezos"
import {
  CouncilFormErrors,
  MAX_COUNCIL_MEMBERS,
  approvalsAdvice,
  councilFormErrors,
  memberKeys
} from "services/contracts/multisig"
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

const CouncilForm: React.FC<{
  values: GuardianCouncilSettings
  errors: CouncilFormErrors
  // Members whose public key could not be found, one entry per member
  keyErrors: string[]
  submitForm: () => void
}> = ({ values, errors, keyErrors, submitForm }) => {
  const { dispatch } = useContext(CreatorContext)
  const history = useHistory()

  useEffect(() => {
    dispatch({
      type: ActionTypes.UPDATE_NAVIGATION_BAR,
      next: { handler: () => submitForm(), text: "Continue" },
      back: { handler: () => history.push(`dao`), text: "Back" }
    })
  }, [dispatch, history, submitForm, values])

  const memberError = (index: number) => errors.members?.[index] || keyErrors[index]
  const advice = errors.approvals ? undefined : approvalsAdvice(Number(values.approvals), values.members.length)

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
                  {memberError(index) ? <ErrorText>{memberError(index)}</ErrorText> : null}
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
          {advice ? (
            <Typography variant="subtitle2" color="textSecondary" style={{ marginTop: 12, opacity: 0.7 }}>
              {advice}
            </Typography>
          ) : null}
        </Grid>
      </SecondContainer>
    </>
  )
}

export const GuardianCouncil: React.FC = () => {
  const { state, dispatch, updateCache } = useContext(CreatorContext)
  const history = useHistory()
  const { account, tezos } = useTezos()
  const [keyErrors, setKeyErrors] = useState<string[]>([])
  const council = state.data.guardianCouncil || { members: [], approvals: 2 }
  const initialValues: GuardianCouncilSettings = {
    approvals: council.approvals,
    members: council.members.length ? council.members : [account || ""]
  }

  const save = async (values: GuardianCouncilSettings) => {
    const cleaned = { members: values.members.map(m => m.trim()), approvals: Number(values.approvals) }
    const { errors } = await memberKeys(cleaned.members, tezos)
    setKeyErrors(errors || [])
    if (errors) {
      return
    }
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
            The council can veto any proposal of your DAO once enough members approve. It is a multisig, the standard
            Tezos one, and it manages its own members. Your DAO can replace the whole council by proposal.
          </DescriptionText>
        }
      />
      <Formik
        enableReinitialize
        validate={values => {
          setKeyErrors([])
          return councilFormErrors(values)
        }}
        onSubmit={save}
        initialValues={initialValues}
      >
        {({ submitForm, values, errors }) => (
          <Form style={{ width: "100%" }}>
            <CouncilForm
              submitForm={submitForm}
              values={values}
              errors={errors as CouncilFormErrors}
              keyErrors={keyErrors}
            />
          </Form>
        )}
      </Formik>
    </Box>
  )
}
