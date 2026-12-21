import React from "react"
import { Grid, Typography } from "@mui/material"
import Inventory2OutlinedIcon from "@mui/icons-material/Inventory2Outlined"

// One empty-list look for the DAO tabs: a muted box icon and a short line.
export const EmptyState: React.FC<{ message: string }> = ({ message }) => (
  <Grid
    container
    direction="column"
    alignItems="center"
    justifyContent="center"
    style={{ padding: "72px 0", gap: 16, opacity: 0.4 }}
  >
    <Inventory2OutlinedIcon style={{ fontSize: 64 }} color="inherit" />
    <Typography variant="h5" color="textPrimary" align="center">
      {message}
    </Typography>
  </Grid>
)
