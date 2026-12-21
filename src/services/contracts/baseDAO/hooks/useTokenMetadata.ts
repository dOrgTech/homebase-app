import { NFT, Token } from "models/Token"
import { useQuery } from "@tanstack/react-query"
import { getTokenMetadata } from "services/bakingBad/tokenBalances"

import { useTezos } from "services/beacon/hooks/useTezos"

// TzKT lists a new token before it has fetched its metadata; until then the token comes back with no
// name or symbol and 0 decimals. Callers that opt in wait for the metadata instead of taking that.
export class MetadataPendingError extends Error {
  constructor() {
    super("The token's metadata is not indexed yet")
  }
}

const METADATA_RETRIES = 40 // about two minutes at the delay below
const METADATA_RETRY_DELAY_MS = 3000

export const useTokenMetadata = (address?: string, tokenId?: string, options?: { waitForMetadata?: boolean }) => {
  const { tezos, network } = useTezos()
  const waitForMetadata = !!options?.waitForMetadata && !network.startsWith("etherlink")

  const result = useQuery<Token, Error>({
    queryKey: ["tokenMetadata", address, tokenId, waitForMetadata],
    queryFn: async () => {
      const token = await getTokenMetadata(address as string, network, tokenId as string)
      if (waitForMetadata && !(token instanceof NFT) && !token.symbol) {
        throw new MetadataPendingError()
      }
      return token
    },
    enabled: !!tezos && !!address,
    retry: (failures, error) => (error instanceof MetadataPendingError ? failures < METADATA_RETRIES : failures < 3),
    retryDelay: (failures, error) =>
      error instanceof MetadataPendingError ? METADATA_RETRY_DELAY_MS : Math.min(1000 * 2 ** failures, 30000)
  })

  return result
}
