import { Network } from "services/beacon"
import { DAOTemplate } from "modules/creator/state"
import { BaseStorageParams } from "services/contracts/baseDAO"
import { MetadataDeploymentResult } from "services/contracts/metadataCarrier/deploy"
import { storageParamsToBaseDAODockerArgs } from "./mappers"
import { GeneratorArgs, BaseDAODockerContractsDTO } from "./types"
import { getTokenMetadata } from "services/bakingBad/tokenBalances"
import { EnvKey, getEnv } from "services/config"
import { Token } from "models/Token"

export const API_URL = getEnv(EnvKey.REACT_APP_BASEDAO_DOCKERISED_URL)

interface BaseDAODockerParams {
  template: DAOTemplate
  // Known token details, for a token created in the same flow that the indexer may not have seen yet
  tokenMetadata?: Token
  storage: BaseStorageParams
  originatorAddress: string
  metadata: Pick<MetadataDeploymentResult, "deployAddress" | "keyName">
  network: Network
  currentLevel: number
}

export const generateStorageContract = async ({
  storage,
  template,
  originatorAddress,
  metadata,
  network,
  currentLevel,
  tokenMetadata: knownToken
}: BaseDAODockerParams): Promise<string> => {
  const tokenMetadata =
    knownToken ?? (await getTokenMetadata(storage.governanceToken.address, network, storage.governanceToken.tokenId))
  const args = storageParamsToBaseDAODockerArgs(storage, metadata, tokenMetadata, currentLevel)

  const url = `${API_URL}/${originatorAddress}/${template}?${Object.keys(args)
    .map(key => `${key}=${args[key as keyof GeneratorArgs]}`)
    .join("&")}`

  const response = await fetch(url)

  if (!response.ok) {
    throw new Error("Failed to make DAO Storage contract from BaseDAO-Dockerized API")
  }

  const result: BaseDAODockerContractsDTO = await response.json()

  return result.storage
}
