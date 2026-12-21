import { TezosToolkit } from "@taquito/taquito"
import BigNumber from "bignumber.js"
import { MigrationParams } from "modules/creator/state/types"
import { Token } from "models/Token"
import { Network } from "services/beacon"
import { getNetworkHead, getNetworkStats } from "services/bakingBad/stats"
import { code as carrierCode } from "services/contracts/metadataCarrier/code"
import { setMetadataMap } from "services/contracts/metadataCarrier/deploy"
import { MetadataParams } from "services/contracts/metadataCarrier/types"
import fa2_single_asset_delegated from "services/contracts/token/assets/fa2_single_asset_delegated"
import { buildTokenStorage } from "services/contracts/token"
import { BaseDAO } from "./class"
import { getContract } from "./utils"
import { councilTzktUrl } from "services/services/dao/hooks/useGuardianCouncil"
import { BURN_ADDRESS } from "./addresses"
import {
  COUNCIL_DESCRIPTION_PREFIX,
  COUNCIL_PROPOSAL_STAKE,
  COUNCIL_SEAT_UNITS,
  COUNCIL_TOKEN_DECIMALS,
  councilQuorumPercent,
  councilTimings,
  seatsHandler,
  vetoHandler
} from "./guardianCouncil"

const KEY_NAME = "metadataKey"

// The indexer skips a DAO whose governance token has no metadata in TzKT yet when it processes the DAO's
// origination, so the council DAO is only created once TzKT knows the new council token.
const waitForTokenMetadata = async (network: Network, token: string, timeoutMs = 300_000) => {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${councilTzktUrl(network)}/v1/tokens?contract=${token}&tokenId=0&select=metadata`)
      const [metadata] = await res.json()
      if (metadata?.symbol) {
        return
      }
    } catch (e) {
      console.warn("Waiting for the council token metadata", e)
    }
    await new Promise(resolve => setTimeout(resolve, 5000))
  }
  throw new Error("The council token was not indexed in time. Please try again later.")
}

type Progress = (step: number, activeText: string, completedText?: string) => void

interface Params {
  tezos: TezosToolkit
  network: Network
  params: MigrationParams
  mainMetadata: MetadataParams
  progress: Progress
}

// Creates a DAO together with its guardian council, in four signatures:
// 1. council token, council metadata and DAO metadata
// 2. council DAO (its own guardian is the burn address; it can veto the main DAO)
// 3. council hands admin to itself, and the main DAO is created with the council as guardian
// 4. main DAO hands admin to itself and becomes admin and minter of the council token
export const originateWithCouncil = async ({ tezos, network, params, mainMetadata, progress }: Params) => {
  const council = params.guardianCouncil
  if (!council || council.members.length === 0) {
    throw new Error("The guardian council has no members")
  }
  const account = await tezos.wallet.pkh()
  const name = params.orgSettings.name
  const symbol = `${params.orgSettings.symbol || "DAO"}C`
  const members = council.members

  progress(0, "Creating the council token and the metadata contracts")
  const currentBlock = await getNetworkHead(network)
  const tokenStorage = buildTokenStorage({
    tokenSettings: {
      name: `${name} Council`,
      symbol,
      decimals: COUNCIL_TOKEN_DECIMALS,
      totalSupply: members.length,
      description: `Council seats of ${name}. One token per member.`,
      icon: ""
    },
    tokenDistribution: { holders: members.map(m => ({ walletAddress: m, amount: 1 })) },
    account,
    currentBlock
  })
  const councilToken = { name: `${name} Council`, symbol, decimals: COUNCIL_TOKEN_DECIMALS }
  const councilMetadata: MetadataParams = {
    frozenToken: councilToken,
    unfrozenToken: councilToken,
    description: `${COUNCIL_DESCRIPTION_PREFIX}${name}`,
    authors: [account],
    template: "lambda"
  }
  const first = await tezos.wallet
    .batch()
    .withOrigination({ code: fa2_single_asset_delegated, storage: tokenStorage })
    .withOrigination({ code: carrierCode, storage: { metadata: setMetadataMap(KEY_NAME, councilMetadata) } })
    .withOrigination({ code: carrierCode, storage: { metadata: setMetadataMap(KEY_NAME, mainMetadata) } })
    .send()
  await first.confirmation(1)
  const [tokenAddress, councilCarrier, mainCarrier] = await first.getOriginatedContractAddresses()
  progress(0, "Waiting for the council token to be indexed")
  await waitForTokenMetadata(network, tokenAddress)
  progress(0, "", `Created the council token ${tokenAddress}`)

  progress(1, "Creating the guardian council")
  const blockTime = (await getNetworkStats(network)).constants.timeBetweenBlocks
  const quorum = councilQuorumPercent(council.approvals, members.length)
  const councilParams: MigrationParams = {
    template: "lambda",
    orgSettings: {
      guardianMode: "none",
      name: `${name} Council`,
      symbol,
      description: `${COUNCIL_DESCRIPTION_PREFIX}${name}`,
      administrator: account,
      guardian: BURN_ADDRESS,
      governanceToken: { address: tokenAddress, tokenId: "0" }
    },
    votingSettings: {
      ...councilTimings(council.periodMinutes, blockTime),
      proposeStakeRequired: COUNCIL_PROPOSAL_STAKE,
      returnedTokenPercentage: 100,
      minXtzAmount: 0,
      maxXtzAmount: 0
    },
    quorumSettings: {
      quorumThreshold: quorum,
      minQuorumAmount: quorum,
      maxQuorumAmount: quorum,
      quorumChange: 0,
      quorumMaxChange: 0
    }
  }
  const councilTokenMetadata = new Token({
    id: tokenAddress,
    contract: tokenAddress,
    token_id: 0,
    symbol,
    name: councilToken.name,
    decimals: COUNCIL_TOKEN_DECIMALS,
    network,
    supply: new BigNumber(members.length).times(COUNCIL_SEAT_UNITS).toFixed(),
    standard: "fa2"
  })
  const councilOrigination = await BaseDAO.prepareOrigination("lambda", {
    tezos,
    network,
    params: councilParams,
    metadata: { deployAddress: councilCarrier, keyName: KEY_NAME },
    extraHandlers: [vetoHandler],
    tokenMetadata: councilTokenMetadata
  })
  const councilOp = await tezos.wallet.originate(councilOrigination).send()
  const councilAddress = (await councilOp.contract()).address
  progress(1, "", `Created the guardian council ${councilAddress}`)

  progress(2, "Creating the DAO")
  const mainParams: MigrationParams = {
    ...params,
    orgSettings: { ...params.orgSettings, guardian: councilAddress }
  }
  const mainOrigination = await BaseDAO.prepareOrigination("lambda", {
    tezos,
    network,
    params: mainParams,
    metadata: { deployAddress: mainCarrier, keyName: KEY_NAME },
    extraHandlers: [seatsHandler]
  })
  const councilContract = await getContract(tezos, councilAddress)
  const third = await tezos.wallet
    .batch()
    .withContractCall(councilContract.methodsObject.transfer_ownership(BURN_ADDRESS))
    .withContractCall(councilContract.methodsObject.transfer_ownership(councilAddress))
    .withOrigination(mainOrigination)
    .send()
  await third.confirmation(1)
  const [mainAddress] = await third.getOriginatedContractAddresses()
  progress(2, "", `Created the DAO ${mainAddress}`)

  progress(3, "Giving the DAO its own admin role and control of the council")
  const tokenContract = await getContract(tezos, tokenAddress)
  const handOver = await BaseDAO.transferOwnershipToItself(mainAddress, tezos, [
    tokenContract.methodsObject.set_minter(mainAddress),
    tokenContract.methodsObject.set_admin(mainAddress)
  ])
  await handOver.confirmation(1)
  progress(3, "", "The DAO is its own admin and controls the council token")

  return { mainAddress, councilAddress, tokenAddress }
}
