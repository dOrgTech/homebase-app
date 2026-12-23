import React from "react"
import { Box, Typography, styled } from "@mui/material"

const Title = styled(Typography)({
  fontSize: 24,
  fontWeight: 600
})

const Subtitle = styled(Typography)({
  fontSize: 16,
  fontWeight: 300,
  color: "#bfc5ca",
  marginTop: 4
})

// The title (and optional one-line explainer) of a page section. It sits close to the content it
// introduces; the gap between sections is left to the page, and is wider.
export const SectionHeader: React.FC<{ title: string; subtitle?: string }> = ({ title, subtitle }) => (
  <Box style={{ marginBottom: 16 }}>
    <Title color="textPrimary">{title}</Title>
    {subtitle ? <Subtitle>{subtitle}</Subtitle> : null}
  </Box>
)
