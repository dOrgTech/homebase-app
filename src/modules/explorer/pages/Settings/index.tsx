import React, { useState } from "react"
import { Grid, styled, Typography, useMediaQuery, useTheme } from "@mui/material"
import { ArrowBackIos } from "@mui/icons-material"
import { Link as RouterLink } from "react-router-dom"

import { useDAO } from "services/services/dao/hooks/useDAO"
import { useDAOID } from "../DAO/router"
import { ContentContainer } from "../../components/ContentContainer"
import { SmallButton } from "../../../common/SmallButton"
import { DaoInfoTables } from "../Config/components/DAOInfoTable"
import { SettingsDialog } from "../DAO/components/SettingsDialog"

const Panel = styled(ContentContainer)(({ theme }) => ({
  padding: 38,
  [theme.breakpoints.down("md")]: {
    padding: 24
  }
}))

const BackLink = styled(RouterLink)(({ theme }) => ({
  "display": "inline-flex",
  "alignItems": "center",
  "fontFamily": theme.typography.fontFamily,
  "fontSize": 16,
  "fontWeight": 300,
  "color": theme.palette.secondary.main,
  "textDecoration": "none",
  "&:hover": {
    textDecoration: "underline"
  }
}))

const Title = styled(Typography)({
  fontSize: 32,
  fontWeight: 600
})

export const Settings: React.FC = () => {
  const daoId = useDAOID()
  const { data } = useDAO(daoId)
  const theme = useTheme()
  const isExtraSmall = useMediaQuery(theme.breakpoints.down("md"))
  const [openChangeDialog, setOpenChangeDialog] = useState(false)

  return (
    <Grid container direction="column" style={{ gap: isExtraSmall ? 25 : 32 }}>
      <Panel item>
        <BackLink to={`/explorer/dao/${daoId}/overview`}>
          <ArrowBackIos style={{ fontSize: 14, color: theme.palette.secondary.main }} />
          {data?.data.name || "Home"}
        </BackLink>
        <Grid container justifyContent="space-between" alignItems="center" style={{ marginTop: 16, gap: 20 }}>
          <Title color="textPrimary">Settings</Title>
          <SmallButton onClick={() => setOpenChangeDialog(true)}>
            <Typography color="primary">Change Settings</Typography>
          </SmallButton>
        </Grid>
      </Panel>
      <Panel item>
        <DaoInfoTables />
      </Panel>
      <SettingsDialog open={openChangeDialog} handleClose={() => setOpenChangeDialog(false)} />
    </Grid>
  )
}
