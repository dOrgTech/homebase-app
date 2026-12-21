import React, { useContext, useEffect, useMemo, useState } from "react"
import { Button, Grid, Box, styled, Typography } from "@mui/material"
import { useHistory } from "react-router-dom"

import Rocket from "assets/img/rocket.svg"
import { useOriginate } from "services/contracts/baseDAO/hooks/useOriginate"
import { getTokensInfo, CreatorContext, ActionTypes, MigrationParams } from "modules/creator/state"
import { MetadataCarrierParameters } from "services/contracts/metadataCarrier/types"
import { DeploymentLoader } from "../components/DeploymentLoader"
import { useCreatorRouteValidation } from "modules/creator/components/ProtectedRoute"
import { useTezos } from "services/beacon/hooks/useTezos"
import { ConnectWalletButton } from "modules/common/ConnectWalletButton"

const RocketImg = styled("img")({
  marginBottom: 46,
  height: 245,
  marginTop: 40
})

const CustomButton = styled(Button)({
  marginTop: 20
})

const CustomText = styled(Typography)({
  fontWeight: "bold",
  marginLeft: 12,
  marginRight: 12
})

const StyledContainer = styled(Box)({
  minHeight: 500,
  minWidth: 650,
  display: "grid",
  ["@media (max-width:1167px)"]: {
    minWidth: "auto"
  }
})

export const Review: React.FC = () => {
  const { account, connect } = useTezos()
  const validDAOData = useCreatorRouteValidation()
  const { state, dispatch } = useContext(CreatorContext)
  const info: MigrationParams = state.data
  const { frozenToken, unfrozenToken } = getTokensInfo(info)

  const metadataCarrierParams: MetadataCarrierParameters = useMemo(
    () => ({
      keyName: "metadataKey",
      metadata: {
        frozenToken,
        unfrozenToken,
        description: info.orgSettings.description,
        authors: [info.orgSettings.administrator],
        template: state.data.template
      }
    }),
    [frozenToken, info.orgSettings.administrator, info.orgSettings.description, state.data.template, unfrozenToken]
  )

  const {
    mutation: { mutate, data, error },
    states,
    activeState
  } = useOriginate(state.data.template)
  const history = useHistory()
  // The creator's state is cleared once the DAO exists, so keep the name for the heading.
  const [daoName] = useState(info.orgSettings.name)
  const finished = !!data?.address && activeState === states.length

  // Deployment starts as soon as this step opens, so it only runs when the summary step sent the user here.
  const confirmed = (history.location.state as { deploy?: boolean } | undefined)?.deploy

  // TODO: Fix infinite calling here
  useEffect(() => {
    ;(async () => {
      if (!confirmed) {
        history.replace(`summary`)
        return
      }
      if (!validDAOData && info && metadataCarrierParams) {
        mutate({
          metadataParams: metadataCarrierParams,
          params: info
        })
      }
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (data && data.address) {
      dispatch({
        type: ActionTypes.CLEAR_CACHE
      })
    }
  }, [data, dispatch])

  return (
    <StyledContainer>
      <Grid container direction="row" justifyContent="center">
        {account ? (
          <>
            <Grid
              container
              direction="column"
              justifyContent="center"
              alignItems="center"
              style={{ height: "fit-content" }}
            >
              <Grid item>
                <RocketImg src={Rocket} alt="rocket" />
              </Grid>

              <Grid item container direction="row" justifyContent="center">
                <Typography variant="h4" color="textSecondary">
                  {finished ? "Deployed" : "Deploying"}
                </Typography>
                <CustomText color="secondary" variant="h4">
                  {" "}
                  {daoName}
                </CustomText>
                <Typography variant="h4" color="textSecondary">
                  {" "}
                  to the Tezos Network
                </Typography>
              </Grid>
              <DeploymentLoader states={states} activeStep={activeState} error={error} />
            </Grid>

            <Grid item xs={12} container justifyContent="center">
              <Box>
                {finished && data ? (
                  <CustomButton
                    color="secondary"
                    variant="outlined"
                    onClick={() => history.push("/explorer/dao/" + data.address)}
                  >
                    Go to my DAO
                  </CustomButton>
                ) : null}
              </Box>
            </Grid>

            {states[0].activeText !== "" && states[2].completedText === "" && error === null ? (
              data && data.address ? null : (
                <Grid container direction="row" style={{ marginTop: 40 }} justifyContent="center" alignContent="center">
                  <Typography color="secondary"> This may take several minutes, Do not close the tab </Typography>
                </Grid>
              )
            ) : null}
          </>
        ) : (
          <Box width={400} margin={"auto"} textAlign={"center"}>
            <Typography variant="subtitle2" color="textSecondary" style={{ marginBottom: 16 }}>
              In order to continue, you must be connected to a wallet
            </Typography>
            <ConnectWalletButton connect={connect} />
          </Box>
        )}
      </Grid>
    </StyledContainer>
  )
}
