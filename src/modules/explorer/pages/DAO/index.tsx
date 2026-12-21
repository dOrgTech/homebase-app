import React from "react"
import { Link as RouterLink } from "react-router-dom"
import { Grid, styled, Typography, useTheme, useMediaQuery, Avatar } from "@mui/material"

import { useDAO } from "services/services/dao/hooks/useDAO"
import { useDAOID } from "./router"

import { ContentContainer } from "../../components/ContentContainer"
import { DAOStatsRow } from "../../components/DAOStatsRow"
import { DAOEmailAlerts } from "../../components/DAOEmailAlerts"
import { Treasury } from "../Treasury"
import { PendingVotesBanner } from "../../components/PendingVotesBanner"
import { useAlertsOutcomeToast } from "modules/explorer/hooks/useAlertsOutcomeToast"

import SettingsIcon from "@mui/icons-material/Settings"
import { IconButton } from "@mui/material"
import { FileCopyOutlined } from "@mui/icons-material"

export const StyledAvatar = styled(Avatar)({
  height: 50,
  width: 50
})

const HeroContainer = styled(ContentContainer)(({ theme }) => ({
  padding: 38,
  [theme.breakpoints.down("lg")]: {
    width: "inherit"
  }
}))

const TitleText = styled(Typography)(({ theme }) => ({
  fontSize: 36,
  fontWeight: 600,
  lineHeight: 0.8,

  ["@media (max-width:642px)"]: {
    fontSize: 35
  },

  ["@media (max-width:583px)"]: {
    fontSize: 30
  },

  ["@media (max-width:533px)"]: {
    fontSize: 25
  },

  ["@media (max-width:462px)"]: {
    fontSize: 22
  }
}))

// Settings and Guardian sit behind one icon button next to the DAO name.
const SettingsButton = styled(RouterLink)({
  "display": "inline-flex",
  "alignItems": "center",
  "justifyContent": "center",
  "flexShrink": 0,
  "width": 40,
  "height": 40,
  "boxSizing": "border-box",
  "border": "1px solid #fff",
  "borderRadius": 8,
  "transition": "background-color .15s ease-out",
  "&:hover": {
    backgroundColor: "rgba(255, 255, 255, 0.08)"
  }
})

const SubtitleText = styled(Typography)(({ theme }) => ({
  fontSize: 18,
  color: theme.palette.primary.light,
  width: "875px",
  fontWeight: 300,
  maxHeight: "200px",
  overflowY: "scroll",

  ["@media (max-width:1166px)"]: {
    width: "75.3vw"
  },

  ["@media (max-width:1138px)"]: {
    width: "100%"
  },

  ["@media (max-width:599.98px)"]: {
    width: "100%",
    margin: "-15px auto 0 auto"
  }
}))

export const DAOOverview: React.FC = () => {
  const daoId = useDAOID()
  const { data } = useDAO(daoId)
  console.log("dataDAO", data)
  const theme = useTheme()
  const isExtraSmall = useMediaQuery(theme.breakpoints.down("md"))

  const name = data?.data?.name
  const description = data?.data?.description

  useAlertsOutcomeToast()

  return (
    <Grid container direction="column" style={{ gap: isExtraSmall ? 25 : 32 }}>
      <PendingVotesBanner />
      <HeroContainer item>
        <Grid container direction="column" style={{ gap: isExtraSmall ? 40 : 20 }}>
          <Grid item>
            <Grid container alignItems="center" wrap="nowrap" style={{ gap: 16 }}>
              <TitleText color="textPrimary">{name}</TitleText>
              <SettingsButton
                to={`/explorer/dao/${daoId}/settings`}
                aria-label="Settings and guardian"
                title="Settings and guardian"
              >
                <SettingsIcon style={{ fontSize: 24, color: theme.palette.secondary.main }} />
              </SettingsButton>
            </Grid>
          </Grid>
          <Grid item>
            {data?.data.network?.startsWith("etherlink") ? (
              <>
                <Grid container spacing={2}>
                  <Grid item xs={12} sm={3}>
                    <Typography
                      variant="h6"
                      style={{ color: theme.palette.primary.light, fontSize: 16, fontWeight: 300 }}
                    >
                      DAO Contract
                    </Typography>
                    <Typography
                      variant="h6"
                      style={{
                        display: "flex",
                        fontSize: 16,
                        alignItems: "center",
                        color: theme.palette.primary.light
                      }}
                    >
                      {data?.data.address || "-"}
                      <IconButton
                        onClick={() => {
                          if (data?.data.address) {
                            navigator.clipboard.writeText(data.data.address)
                          }
                        }}
                        size="small"
                        style={{ marginLeft: "8px", color: theme.palette.primary.light }}
                      >
                        <FileCopyOutlined fontSize="inherit" />
                      </IconButton>
                    </Typography>
                  </Grid>
                  <Grid item xs={12} sm={3}>
                    <Typography
                      variant="h6"
                      style={{ color: theme.palette.primary.light, fontSize: 16, fontWeight: 300 }}
                    >
                      Governance Token
                    </Typography>
                    <Typography
                      variant="h6"
                      style={{
                        display: "flex",
                        fontSize: 16,
                        alignItems: "center",
                        color: theme.palette.primary.light
                      }}
                    >
                      {data?.data.token.symbol || "-"}
                      <IconButton
                        onClick={() => {
                          if (data?.data.token.symbol) {
                            navigator.clipboard.writeText(data.data.token.symbol)
                          }
                        }}
                        size="small"
                        style={{ marginLeft: "8px" }}
                      >
                        <FileCopyOutlined fontSize="inherit" />
                      </IconButton>
                    </Typography>
                  </Grid>
                  <Grid item xs={12} sm={6}>
                    <SubtitleText>{description}</SubtitleText>
                  </Grid>
                </Grid>
                <br />
              </>
            ) : (
              <SubtitleText>{description}</SubtitleText>
            )}
          </Grid>
        </Grid>
      </HeroContainer>
      <DAOStatsRow />

      {data?.data.network?.startsWith("etherlink") ? null : <Treasury />}

      {data?.data.address && !data?.data.network?.startsWith("etherlink") ? (
        <DAOEmailAlerts daoAddress={data.data.address} daoName={data.data.name} />
      ) : null}
    </Grid>
  )
}
