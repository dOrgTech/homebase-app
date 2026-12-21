import React from "react"
import { Grid, styled, useMediaQuery, useTheme } from "@mui/material"
import { ArrowBackIos } from "@mui/icons-material"
import SettingsIcon from "@mui/icons-material/Settings"
import ShieldIcon from "@mui/icons-material/Shield"
import { Link as RouterLink, useHistory, useLocation } from "react-router-dom"

import { useDAOID } from "../DAO/router"
import { ContentContainer } from "../../components/ContentContainer"
import { SwitchTab } from "../../components/SwitchTab"
import { DaoInfoTables } from "../Config/components/DAOInfoTable"
import { Guardian } from "../Guardian"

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

const TABS = [
  { path: "", label: "Settings", Icon: SettingsIcon },
  { path: "/guardian", label: "Guardian", Icon: ShieldIcon }
]

export const Settings: React.FC = () => {
  const daoId = useDAOID()
  const theme = useTheme()
  const isExtraSmall = useMediaQuery(theme.breakpoints.down("md"))
  const history = useHistory()
  const { pathname } = useLocation()
  const base = `/explorer/dao/${daoId}/settings`
  const onGuardian = pathname.replace(/\/$/, "").endsWith("/guardian")

  return (
    <Grid container direction="column" style={{ gap: isExtraSmall ? 20 : 24 }}>
      <Grid item container justifyContent="space-between" alignItems="center" style={{ gap: 16 }}>
        <BackLink to={`/explorer/dao/${daoId}/overview`}>
          <ArrowBackIos style={{ fontSize: 14, color: theme.palette.secondary.main }} />
          Back
        </BackLink>
        <Grid item>
          <Grid container style={{ gap: 16 }}>
            {TABS.map(({ path, label, Icon }) => {
              const selected = path === "/guardian" ? onGuardian : !onGuardian
              return (
                <SwitchTab
                  key={label}
                  startIcon={<Icon style={{ color: "inherit" }} />}
                  variant="contained"
                  disableElevation={true}
                  isSelected={selected}
                  onClick={() => history.push(base + path)}
                >
                  {label}
                </SwitchTab>
              )
            })}
          </Grid>
        </Grid>
      </Grid>
      {onGuardian ? (
        <Grid item>
          <Guardian />
        </Grid>
      ) : (
        <Panel item>
          <DaoInfoTables />
        </Panel>
      )}
    </Grid>
  )
}
