import React from "react"
import { styled } from "@mui/material"
import { TezosToolkit } from "@taquito/taquito"
import { SmallButton } from "./SmallButton"

// The toolbar button stays neutral: the accent color is kept for the one action of each view.
const NeutralButton = styled(SmallButton)({
  "fontSize": "14px",
  "backgroundColor": "#E1E4E8",
  "color": "#1c1f23",
  "&:hover": {
    backgroundColor: "#C9CED4"
  }
})

export const ConnectWalletButton = ({
  connect,
  variant = ""
}: {
  connect: () => Promise<TezosToolkit | string>
  variant?: string
}) => {
  if (variant === "header" || variant === "explorer") {
    return (
      <NeutralButton variant="contained" onClick={() => connect()}>
        Connect Wallet
      </NeutralButton>
    )
  }
  return (
    <SmallButton variant="outlined" onClick={() => connect()}>
      Connect Wallet
    </SmallButton>
  )
}
