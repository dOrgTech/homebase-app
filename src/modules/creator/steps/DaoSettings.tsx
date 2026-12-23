import React, { useContext, useEffect } from "react"
import {
  Grid,
  Typography,
  Box,
  useMediaQuery,
  useTheme,
  InputAdornment,
  Tooltip,
  FormControlLabel,
  Radio,
  RadioGroup
} from "@mui/material"
import { validateAddress, validateContractAddress } from "@taquito/utils"
import { NO_GUARDIAN_ADDRESS, guardianAddressError, isNoGuardian } from "services/contracts/baseDAO/guardian"

import { useHistory, withRouter } from "react-router"
import { useRouteMatch } from "react-router-dom"
import { Field, Form, Formik, FormikErrors, getIn } from "formik"
import { TitleBlock } from "modules/common/TitleBlock"
import { CreatorContext, ActionTypes, OrgSettings } from "modules/creator/state"
import { GuardianMode } from "modules/creator/state/types"
import { MetadataPendingError, useTokenMetadata } from "services/contracts/baseDAO/hooks/useTokenMetadata"
import { useTezos } from "services/beacon/hooks/useTezos"
import {
  InfoIconInput,
  DescriptionText,
  TextareaContainer,
  CustomInputContainer,
  CustomFormikTextField,
  ErrorText,
  MetadataContainer,
  CustomTextarea,
  SecondContainer,
  InfoIcon
} from "components/ui/DaoCreator"

// Set by the token creator's success page so the new token is filled in here.
export const NEW_TOKEN_KEY = "creator:newToken"

const GUARDIAN_OPTIONS: { mode: GuardianMode; title: string; description: string }[] = [
  {
    mode: "council",
    title: "Guardian council (recommended)",
    description:
      "A small group that can veto a proposal as soon as enough members approve. You choose the members next."
  },
  {
    mode: "contract",
    title: "Existing contract",
    description: "A multisig or another DAO you already have."
  },
  {
    mode: "none",
    title: "No guardian",
    description: "No one can veto proposals."
  }
]

const DaoSettingsForm = withRouter(({ submitForm, values, setFieldValue, errors, touched, setFieldTouched }: any) => {
  const theme = useTheme()
  const isMobile = useMediaQuery(theme.breakpoints.down("xl"))

  const {
    data: tokenMetadata,
    isLoading: loading,
    error,
    failureReason
  } = useTokenMetadata(values?.governanceToken?.address, values?.governanceToken?.tokenId, { waitForMetadata: true })
  // A token made moments ago may not have its metadata indexed yet; say so while the lookup retries.
  const waitingForMetadata = loading && failureReason instanceof MetadataPendingError
  const metadataMissing = error instanceof MetadataPendingError

  // A token just made in the token creator is filled in for the DAO.
  useEffect(() => {
    const newToken = sessionStorage.getItem(NEW_TOKEN_KEY)
    if (newToken) {
      sessionStorage.removeItem(NEW_TOKEN_KEY)
      setFieldValue("governanceToken.address", newToken)
      setFieldValue("governanceToken.tokenId", "0")
    }
  }, [setFieldValue])

  useEffect(() => {
    if (tokenMetadata) {
      setFieldValue("governanceToken.tokenMetadata", tokenMetadata)
      setFieldValue("symbol", tokenMetadata.symbol)
    }

    if (error) {
      setFieldValue("governanceToken.tokenMetadata", undefined)
      setFieldValue("symbol", undefined)
    }
  }, [error, setFieldValue, tokenMetadata])

  const { dispatch } = useContext(CreatorContext)
  const match = useRouteMatch()
  const history = useHistory()

  useEffect(() => {
    if (values) {
      dispatch({
        type: ActionTypes.UPDATE_NAVIGATION_BAR,
        next: {
          handler: () => {
            submitForm(values)
          },
          text: "Continue"
        },
        back: {
          handler: () => history.push(`template`),
          text: "Back"
        }
      })
    }
  }, [dispatch, errors, history, match.path, match.url, submitForm, values])

  return (
    <>
      <SecondContainer container item direction="row" spacing={2} wrap="wrap">
        <Grid item xs={isMobile ? 12 : 12}>
          <Typography variant="subtitle1" color="textSecondary">
            {" "}
            DAO Name{" "}
          </Typography>
          <CustomInputContainer>
            <Field
              name="name"
              inputProps={{ maxLength: 18 }}
              type="text"
              placeholder="DAO Name"
              component={CustomFormikTextField}
            ></Field>
          </CustomInputContainer>
          {errors.name && touched.name ? <ErrorText>{errors.name}</ErrorText> : null}
        </Grid>
        <Grid item xs={isMobile ? 12 : 9}>
          <Typography variant="subtitle1" color="textSecondary">
            {" "}
            Token Address{" "}
          </Typography>
          <CustomInputContainer>
            <Field
              id="outlined-basic"
              placeholder="KT1...."
              name="governanceToken.address"
              component={CustomFormikTextField}
              onClick={() => setFieldTouched("governanceToken.address")}
              inputProps={{
                maxLength: 36
              }}
            />
          </CustomInputContainer>
          {waitingForMetadata ? (
            <Typography variant="body2" color="textSecondary" style={{ marginTop: 8 }}>
              Waiting for the token&apos;s metadata to be indexed...
            </Typography>
          ) : metadataMissing ? (
            <ErrorText>This token&apos;s metadata has no symbol</ErrorText>
          ) : errors.governanceToken?.address && touched.governanceToken?.address ? (
            <ErrorText>{errors.governanceToken?.address}</ErrorText>
          ) : null}
        </Grid>
        <Grid item xs={isMobile ? 12 : 3}>
          <Typography variant="subtitle1" color="textSecondary">
            {" "}
            Token ID{" "}
          </Typography>
          <CustomInputContainer>
            <Field
              id="outlined-basic"
              placeholder="0"
              name="governanceToken.tokenId"
              component={CustomFormikTextField}
              InputProps={{
                endAdornment: (
                  <InputAdornment position="start">
                    <Tooltip
                      placement="bottom"
                      title="Homebase will only track your governance token at a certain ID index, which is a parameter specified upon deploying the token contract. Fungible tokens usually have the ID of 0 (zero)."
                    >
                      <InfoIconInput />
                    </Tooltip>
                  </InputAdornment>
                )
              }}
            />
          </CustomInputContainer>
          {errors.governanceToken?.tokenId && touched.governanceToken?.tokenId ? (
            <ErrorText>{errors.governanceToken?.tokenId}</ErrorText>
          ) : null}
        </Grid>
        {tokenMetadata && !loading && (
          <MetadataContainer item xs={12}>
            <Typography variant="subtitle2" color="secondary">
              {tokenMetadata.name} ({tokenMetadata.symbol})
            </Typography>
          </MetadataContainer>
        )}
      </SecondContainer>
      <SecondContainer item container direction="row" alignItems="center">
        <Grid item xs={12}>
          <Typography variant="subtitle1" color="textSecondary">
            {" "}
            Guardian{" "}
          </Typography>
        </Grid>
        <Grid item xs={12}>
          <RadioGroup
            value={values.guardianMode || "council"}
            onChange={event => {
              const mode = event.target.value as GuardianMode
              setFieldValue("guardianMode", mode)
              setFieldValue("guardian", mode === "none" ? NO_GUARDIAN_ADDRESS : "")
            }}
          >
            {GUARDIAN_OPTIONS.map(option => (
              <FormControlLabel
                key={option.mode}
                value={option.mode}
                style={{ alignItems: "flex-start", marginBottom: 12 }}
                control={<Radio color="secondary" style={{ paddingTop: 4 }} />}
                label={
                  <Box>
                    <Typography variant="subtitle1" color="textSecondary" style={{ fontWeight: 400 }}>
                      {option.title}
                    </Typography>
                    <Typography variant="subtitle2" color="textSecondary" style={{ opacity: 0.7 }}>
                      {option.description}
                    </Typography>
                  </Box>
                }
              />
            ))}
          </RadioGroup>
        </Grid>
        {values.guardianMode === "contract" && (
          <Grid item xs={12}>
            <CustomInputContainer>
              <Field
                name="guardian"
                type="text"
                placeholder="KT1..."
                component={CustomFormikTextField}
                onClick={() => setFieldTouched("guardian")}
                inputProps={{
                  maxLength: 36
                }}
                InputProps={{
                  endAdornment: (
                    <InputAdornment position="start">
                      <Tooltip
                        placement="bottom"
                        title="A contract, such as a multisig or another DAO, that can drop any proposal. A wallet address cannot drop proposals, so it is not accepted."
                      >
                        <InfoIconInput color="secondary" />
                      </Tooltip>
                    </InputAdornment>
                  )
                }}
              ></Field>
            </CustomInputContainer>
            {errors.guardian && touched.guardian ? <ErrorText>{errors.guardian}</ErrorText> : null}
          </Grid>
        )}
      </SecondContainer>
      <SecondContainer container direction="row" alignItems="center">
        <Grid item xs={12}>
          <Typography variant="subtitle1" color="textSecondary">
            DAO Description
          </Typography>
        </Grid>
        <TextareaContainer item xs={12}>
          <Field name="description">
            {() => (
              <CustomTextarea
                maxLength={1500}
                aria-label="empty textarea"
                placeholder="Type a description"
                value={getIn(values, "description")}
                onChange={(newValue: any) => {
                  setFieldValue("description", newValue.target.value)
                }}
              />
            )}
          </Field>
          <Tooltip placement="bottom" title="Description info">
            <InfoIcon />
          </Tooltip>
        </TextareaContainer>
        {errors.description && touched.description ? <ErrorText>{errors.description}</ErrorText> : null}
      </SecondContainer>
    </>
  )
})

const validateForm = (values: OrgSettings) => {
  const errors: FormikErrors<OrgSettings> = {}

  if (!values.name) {
    errors.name = "Required"
  }

  if (!values.symbol) {
    errors.symbol = "Required"
  }

  if (!values.description) {
    errors.description = "Required"
  }

  if (values.guardianMode === "contract") {
    const guardianError = guardianAddressError(values.guardian)
    if (guardianError || isNoGuardian(values.guardian)) {
      errors.guardian = guardianError || "Enter a guardian contract"
    }
  }

  if (!values.governanceToken.address) {
    errors.governanceToken = {
      ...errors.governanceToken,
      address: "Required"
    }
  }

  if (values.governanceToken.address && validateContractAddress(values.governanceToken.address) !== 3) {
    errors.governanceToken = {
      ...errors.governanceToken,
      address: "Invalid address"
    }
  }

  if (!values.governanceToken.tokenId) {
    errors.governanceToken = {
      ...errors.governanceToken,
      tokenId: "Required"
    }
  }

  if (!values.governanceToken.tokenMetadata) {
    errors.governanceToken = {
      ...errors.governanceToken,
      address:
        validateAddress(values.governanceToken.address) === 3 &&
        validateContractAddress(values.governanceToken.address) !== 3
          ? "That is a wallet address. Enter the token's contract address (KT1...)"
          : "Could not find token"
    }
  }

  if (values.governanceToken.tokenMetadata?.standard === "fa1.2") {
    errors.governanceToken = {
      ...errors.governanceToken,
      address: "FA1.2 Tokens Not Supported"
    }
  }

  return errors
}

export const DaoSettings = (): JSX.Element => {
  const { state, dispatch, updateCache } = useContext(CreatorContext)
  const { orgSettings } = state.data
  const history = useHistory()
  const { account } = useTezos()

  const saveStepInfo = (values: OrgSettings, { setSubmitting }: { setSubmitting: (b: boolean) => void }) => {
    const guardianMode = values.guardianMode || "council"
    const newValues: OrgSettings = { ...values, guardianMode, administrator: account }
    const newState = {
      ...state.data,
      orgSettings: newValues
    }
    updateCache(newState)
    setSubmitting(true)
    dispatch({ type: ActionTypes.UPDATE_ORGANIZATION_SETTINGS, org: newValues })
    history.push(guardianMode === "council" ? `council` : `voting`)
  }

  return (
    <Box>
      <TitleBlock
        title="DAO Basics"
        description={
          <DescriptionText variant="subtitle1">
            These settings will define the name, symbol, and initial distribution of your token. You will need a
            pre-existing FA2 token to use as governance token. To deploy your own governance token, click Back twice.
          </DescriptionText>
        }
      ></TitleBlock>

      <Formik
        enableReinitialize={true}
        validateOnChange={true}
        validateOnBlur={true}
        validate={validateForm}
        onSubmit={saveStepInfo}
        initialValues={orgSettings}
      >
        {({ submitForm, isSubmitting, setFieldValue, values, errors, touched, setFieldTouched }) => {
          return (
            <Form style={{ width: "100%" }}>
              <DaoSettingsForm
                submitForm={submitForm}
                isSubmitting={isSubmitting}
                setFieldValue={setFieldValue}
                errors={errors}
                touched={touched}
                values={values}
                setFieldTouched={setFieldTouched}
              />
            </Form>
          )
        }}
      </Formik>
    </Box>
  )
}
