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
import { tzktApiUrl } from "services/bakingBad"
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
      const res = await fetch(`${tzktApiUrl(network)}/v1/tokens?contract=${token}&tokenId=0&select=metadata`)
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

interface CouncilSpec {
  // Name and token symbol of the DAO the council guards
  name: string
  symbol: string
  members: string[]
  approvals: number
  periodMinutes: number
}

const councilToken = ({ name, symbol }: CouncilSpec) => ({
  name: `${name} Council`,
  symbol: `${symbol || "DAO"}C`,
  decimals: COUNCIL_TOKEN_DECIMALS
})

// The council token, one seat minted to each member. `admin` becomes the token's admin and minter.
const councilTokenOrigination = async (network: Network, spec: CouncilSpec, admin: string) => {
  const token = councilToken(spec)
  const currentBlock = await getNetworkHead(network)
  const storage = buildTokenStorage({
    tokenSettings: {
      name: token.name,
      symbol: token.symbol,
      decimals: COUNCIL_TOKEN_DECIMALS,
      totalSupply: spec.members.length,
      description: `Council seats of ${spec.name}. One token per member.`,
      icon: ""
    },
    tokenDistribution: { holders: spec.members.map(m => ({ walletAddress: m, amount: 1 })) },
    account: admin,
    currentBlock
  })
  return { code: fa2_single_asset_delegated, storage }
}

const councilCarrierOrigination = (spec: CouncilSpec, account: string) => {
  const token = councilToken(spec)
  const metadata: MetadataParams = {
    frozenToken: token,
    unfrozenToken: token,
    description: `${COUNCIL_DESCRIPTION_PREFIX}${spec.name}`,
    authors: [account],
    template: "lambda"
  }
  return { code: carrierCode, storage: { metadata: setMetadataMap(KEY_NAME, metadata) } }
}

// The council DAO: the veto handler built in, its own guardian the burn address, fixed quorum for M of N.
const councilDaoOrigination = async (
  tezos: TezosToolkit,
  network: Network,
  spec: CouncilSpec,
  account: string,
  tokenAddress: string,
  carrier: string
) => {
  const token = councilToken(spec)
  const blockTime = (await getNetworkStats(network)).constants.timeBetweenBlocks
  const quorum = councilQuorumPercent(spec.approvals, spec.members.length)
  const councilParams: MigrationParams = {
    template: "lambda",
    orgSettings: {
      guardianMode: "none",
      name: token.name,
      symbol: token.symbol,
      description: `${COUNCIL_DESCRIPTION_PREFIX}${spec.name}`,
      administrator: account,
      guardian: BURN_ADDRESS,
      governanceToken: { address: tokenAddress, tokenId: "0" }
    },
    votingSettings: {
      ...councilTimings(spec.periodMinutes, blockTime),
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
  const tokenMetadata = new Token({
    id: tokenAddress,
    contract: tokenAddress,
    token_id: 0,
    symbol: token.symbol,
    name: token.name,
    decimals: COUNCIL_TOKEN_DECIMALS,
    network,
    supply: new BigNumber(spec.members.length).times(COUNCIL_SEAT_UNITS).toFixed(),
    standard: "fa2"
  })
  return BaseDAO.prepareOrigination("lambda", {
    tezos,
    network,
    params: councilParams,
    metadata: { deployAddress: carrier, keyName: KEY_NAME },
    extraHandlers: [vetoHandler],
    tokenMetadata
  })
}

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
  const spec: CouncilSpec = {
    name: params.orgSettings.name,
    symbol: params.orgSettings.symbol,
    members: council.members,
    approvals: council.approvals,
    periodMinutes: council.periodMinutes
  }

  progress(0, "Creating the council token and the metadata contracts")
  const first = await tezos.wallet
    .batch()
    .withOrigination(await councilTokenOrigination(network, spec, account))
    .withOrigination(councilCarrierOrigination(spec, account))
    .withOrigination({ code: carrierCode, storage: { metadata: setMetadataMap(KEY_NAME, mainMetadata) } })
    .send()
  await first.confirmation(1)
  const [tokenAddress, councilCarrier, mainCarrier] = await first.getOriginatedContractAddresses()
  progress(0, "Waiting for the council token to be indexed")
  await waitForTokenMetadata(network, tokenAddress)
  progress(0, "", `Created the council token ${tokenAddress}`)

  progress(1, "Creating the guardian council")
  const councilOrigination = await councilDaoOrigination(tezos, network, spec, account, tokenAddress, councilCarrier)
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

// What is already on chain of a council being set up for an existing DAO, so an interrupted setup can resume.
export interface CouncilSetupState {
  tokenAddress?: string
  carrier?: string
  councilAddress?: string
  ownershipDone?: boolean
}

interface ExistingDaoParams {
  tezos: TezosToolkit
  network: Network
  dao: { address: string; name: string; symbol: string }
  council: { members: string[]; approvals: number; periodMinutes: number }
  state: CouncilSetupState
  save: (state: CouncilSetupState) => void
  progress: (step: number, text: string) => void
}

// Sets up a guardian council for a DAO that already exists, in three signatures:
// 1. council token and council metadata; the DAO is the token's admin and minter from the start,
//    so the person setting it up never controls the seats
// 2. council DAO
// 3. council hands admin to itself
// The DAO then makes the council its guardian with an ordinary Change Guardian proposal.
export const deployCouncilForDao = async ({
  tezos,
  network,
  dao,
  council,
  state,
  save,
  progress
}: ExistingDaoParams): Promise<Required<CouncilSetupState>> => {
  if (council.members.length === 0) {
    throw new Error("The guardian council has no members")
  }
  const account = await tezos.wallet.pkh()
  const spec: CouncilSpec = { name: dao.name, symbol: dao.symbol, ...council }
  let current = { ...state }
  const update = (next: CouncilSetupState) => {
    current = { ...current, ...next }
    save(current)
  }

  if (!current.tokenAddress || !current.carrier) {
    progress(0, "Creating the council token")
    const op = await tezos.wallet
      .batch()
      .withOrigination(await councilTokenOrigination(network, spec, dao.address))
      .withOrigination(councilCarrierOrigination(spec, account))
      .send()
    await op.confirmation(1)
    const [tokenAddress, carrier] = await op.getOriginatedContractAddresses()
    update({ tokenAddress, carrier })
  }
  const tokenAddress = current.tokenAddress as string
  const carrier = current.carrier as string

  if (!current.councilAddress) {
    progress(0, "Waiting for the council token to be indexed")
    await waitForTokenMetadata(network, tokenAddress)
    progress(1, "Creating the guardian council")
    const origination = await councilDaoOrigination(tezos, network, spec, account, tokenAddress, carrier)
    const op = await tezos.wallet.originate(origination).send()
    update({ councilAddress: (await op.contract()).address })
  }
  const councilAddress = current.councilAddress as string

  if (!current.ownershipDone) {
    progress(2, "Handing the council its own admin role")
    const op = await BaseDAO.transferOwnershipToItself(councilAddress, tezos)
    await op.confirmation(1)
    update({ ownershipDone: true })
  }

  return { tokenAddress, carrier, councilAddress, ownershipDone: true }
}
