import { Grid, Link, styled, Typography } from "@mui/material"
import React, { useEffect, useState } from "react"
import { IPFS_GATEWAYS } from "services/ipfs"
import { NFTMediaType } from "../../../models/Token"

const StyledLink = styled(Link)({
  display: "block",
  height: "100%"
})

const NFTImg = styled("img")({
  maxHeight: "100%",
  maxWidth: "100%",
  width: "auto",
  display: "block"
})

const NFTVideo = styled("video")({
  maxHeight: "100%",
  maxWidth: "100%",
  width: "auto",
  margin: "auto",
  display: "block"
})

const NFTAudio = styled("audio")({
  maxHeight: "100%",
  maxWidth: "100%",
  width: "256px",
  margin: "auto",
  display: "block"
})

interface Props {
  qmHash: string
  name: string
  mediaType: NFTMediaType
}

const NFTContainerGrid = styled(Grid)({
  height: "100%"
})

const NFTContainer: React.FC = ({ children }) => (
  <NFTContainerGrid container direction={"column"} justifyContent={"center"} alignItems={"center"}>
    <Grid item>{children}</Grid>
  </NFTContainerGrid>
)

export const NFT: React.FC<Props> = ({ qmHash, name, mediaType }) => {
  const [gateway, setGateway] = useState(0)
  useEffect(() => setGateway(0), [qmHash])
  const src = `${IPFS_GATEWAYS[gateway]}/${qmHash}`
  const tryNextGateway = () => setGateway(g => (g + 1 < IPFS_GATEWAYS.length ? g + 1 : g))

  return (
    <StyledLink
      href={src}
      rel="noopener"
      target="_blank"
      style={{ height: "100%", display: "block" }}
      onClick={e => {
        e.stopPropagation()
      }}
    >
      {mediaType === "image" ? (
        <NFTImg src={src} alt={`${name}-thumbnail`} onError={tryNextGateway} />
      ) : mediaType === "audio" ? (
        <NFTContainer>
          <NFTAudio src={src} controls onError={tryNextGateway} />
        </NFTContainer>
      ) : mediaType === "video" ? (
        <NFTVideo src={src} controls autoPlay muted onError={tryNextGateway} />
      ) : (
        <NFTContainer>
          <Typography variant={"body1"} color={"textPrimary"}>
            No Media Available
          </Typography>
        </NFTContainer>
      )}
    </StyledLink>
  )
}
