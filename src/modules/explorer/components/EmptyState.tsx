import React from "react"
import { Grid, Typography } from "@mui/material"
import Inventory2OutlinedIcon from "@mui/icons-material/Inventory2Outlined"

// One empty-list look for the DAO tabs: a muted box icon and a short line.
// `small` fits a longer line, such as the message for filters that match nothing.
export const EmptyState: React.FC<{ message: string; small?: boolean }> = ({ message, small }) => (
  <Grid
    container
    direction="column"
    alignItems="center"
    justifyContent="center"
    style={{ padding: "72px 0", gap: 16, opacity: 0.4 }}
  >
    <Inventory2OutlinedIcon style={{ fontSize: 64 }} color="inherit" />
    <Typography variant="h5" color="textPrimary" align="center" style={small ? { fontSize: 22 } : undefined}>
      {message}
    </Typography>
  </Grid>
)
