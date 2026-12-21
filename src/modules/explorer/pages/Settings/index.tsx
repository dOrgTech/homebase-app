import React from "react"
import { Grid, styled, useMediaQuery, useTheme } from "@mui/material"
import { ArrowBackIos } from "@mui/icons-material"
import { Link as RouterLink } from "react-router-dom"

import { useDAO } from "services/services/dao/hooks/useDAO"
import { useDAOID } from "../DAO/router"
import { ContentContainer } from "../../components/ContentContainer"
import { DaoInfoTables } from "../Config/components/DAOInfoTable"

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

export const Settings: React.FC = () => {
  const daoId = useDAOID()
  const { data } = useDAO(daoId)
  const theme = useTheme()
  const isExtraSmall = useMediaQuery(theme.breakpoints.down("md"))

  return (
    <Grid container direction="column" style={{ gap: isExtraSmall ? 20 : 24 }}>
      <Grid item>
        <BackLink to={`/explorer/dao/${daoId}/overview`}>
          <ArrowBackIos style={{ fontSize: 14, color: theme.palette.secondary.main }} />
          {data?.data.name || "Overview"}
        </BackLink>
      </Grid>
      <Panel item>
        <DaoInfoTables />
      </Panel>
    </Grid>
  )
}
