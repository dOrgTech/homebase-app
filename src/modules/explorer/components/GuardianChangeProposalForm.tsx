import { Grid, styled, Typography, TextField, Checkbox, FormControlLabel } from "@mui/material"
import React, { useCallback, useEffect, useMemo } from "react"
import { useDAO } from "services/services/dao/hooks/useDAO"
import { SendButton } from "./ProposalFormSendButton"
import { Controller, FormProvider, useForm } from "react-hook-form"
import { useDAOID } from "../pages/DAO/router"
import { ProposalFormInput } from "./ProposalFormInput"
import { useProposeGuardianChange } from "../../../services/contracts/baseDAO/hooks/useProposeGuardianChange"
import { ResponsiveDialog } from "./ResponsiveDialog"
import * as yup from "yup"
import { yupResolver } from "@hookform/resolvers/yup"
import {
  NO_GUARDIAN_ADDRESS,
  guardianAddressError,
  isContractAddress,
  isNoGuardian
} from "services/contracts/baseDAO/guardian"

const ErrorText = styled(Typography)({
  fontSize: 14,
  color: "red"
})

type RecursivePartial<T> = {
  [P in keyof T]?: RecursivePartial<T[P]>
}

type Values = {
  newGuardianAddress: string
}

export type ProposalFormDefaultValues = RecursivePartial<Values>

interface Props {
  open: boolean
  handleClose: () => void
  defaultValues?: ProposalFormDefaultValues
  defaultTab?: number
}

const Content = styled(Grid)({})

const validationSchema = yup.object({
  newGuardianAddress: yup.string().test("is-valid-guardian", (value, context) => {
    const message = guardianAddressError(value)
    return message ? context.createError({ message }) : true
  })
})

export const GuardianChangeProposalForm: React.FC<Props> = ({ open, handleClose, defaultValues }) => {
  const daoId = useDAOID()
  const { data: dao } = useDAO(daoId)

  const methods = useForm<Values>({
    defaultValues: useMemo(
      () => ({
        newGuardianAddress: "",
        ...defaultValues
      }),
      [defaultValues]
    ),
    resolver: yupResolver(validationSchema)
  })

  const {
    formState: { errors }
  } = methods

  const newGuardianAddress = methods.watch("newGuardianAddress")

  useEffect(() => {
    methods.reset(defaultValues)
  }, [defaultValues, methods])

  const { mutate } = useProposeGuardianChange()

  const onSubmit = useCallback(
    (values: Values) => {
      if (dao) {
        mutate({ dao, newGuardianAddress: values.newGuardianAddress })
        handleClose()
      }
    },
    [dao, handleClose, mutate]
  )

  return (
    <FormProvider {...methods}>
      <ResponsiveDialog
        open={open}
        onClose={handleClose}
        aria-labelledby="alert-dialog-title"
        aria-describedby="alert-dialog-description"
        title={"Change Guardian"}
      >
        <Content container direction={"column"} style={{ gap: 18 }}>
          {dao && (
            <Grid item>
              <Typography color="textPrimary" style={{ marginBottom: "7px" }}>
                Current Guardian:{" "}
              </Typography>
              <Typography variant="subtitle2" color="secondary">
                {isNoGuardian(dao.data.guardian)
                  ? "None (no veto)"
                  : isContractAddress(dao.data.guardian)
                    ? dao.data.guardian
                    : `${dao.data.guardian} (a wallet, which cannot drop proposals)`}
              </Typography>
            </Grid>
          )}
          {/* <Grid item>
            <ProposalFormInput label={`Proposal Title`}>
              <Controller
                control={methods.control}
                name={`to_be_changed`}
                render={({ field }) => (
                  <TextField
                    {...field}
                    type="number"
                    placeholder="Change Guardian"
                    InputProps={{ disableUnderline: true }}
                  />
                )}
              />
            </ProposalFormInput>
          </Grid> */}
          <Grid item>
            {!isNoGuardian(newGuardianAddress) && (
              <ProposalFormInput label={"New Guardian Contract"}>
                <Controller
                  control={methods.control}
                  name={`newGuardianAddress`}
                  render={({ field }) => (
                    <TextField {...field} type="text" placeholder="KT1..." InputProps={{ disableUnderline: true }} />
                  )}
                />
              </ProposalFormInput>
            )}
            <FormControlLabel
              control={
                <Checkbox
                  color="secondary"
                  checked={isNoGuardian(newGuardianAddress)}
                  onChange={event =>
                    methods.setValue("newGuardianAddress", event.target.checked ? NO_GUARDIAN_ADDRESS : "", {
                      shouldValidate: true
                    })
                  }
                />
              }
              label={
                <Typography variant="body2" color="textPrimary">
                  No guardian: no one can veto proposals
                </Typography>
              }
            />
            <ErrorText>{errors.newGuardianAddress?.message}</ErrorText>
          </Grid>

          <Grid
            item
            container
            direction="row"
            style={{ marginTop: 8 }}
            alignItems="center"
            justifyContent="space-between"
          >
            <Grid item>
              <Typography align="left" variant="subtitle2" color="textPrimary" display={"inline"}>
                Proposal Fee:{" "}
              </Typography>
              <Typography
                align="left"
                variant="subtitle2"
                color="secondary"
                display={"inline"}
                style={{ fontWeight: 300 }}
              >
                {dao && dao.data.extra.frozen_extra_value.toString()} {dao ? dao.data.token.symbol : ""}
              </Typography>
            </Grid>
            <Grid item>
              <SendButton onClick={methods.handleSubmit(onSubmit as any)} disabled={!dao || !newGuardianAddress}>
                Submit
              </SendButton>
            </Grid>
          </Grid>
        </Content>
      </ResponsiveDialog>
    </FormProvider>
  )
}
