import { TezosToolkit } from "@taquito/taquito"
import { code as carrierCode } from "services/contracts/metadataCarrier/code"
import { MetadataDeploymentResult, setMetadataMap } from "services/contracts/metadataCarrier/deploy"
import { MetadataCarrierParameters } from "services/contracts/metadataCarrier/types"
import { confirmApplied } from "services/contracts/utils"
import { councilOrigination, memberKeys } from "."

export interface CouncilSpec {
  // Wallet addresses or public keys
  members: string[]
  approvals: number
}

const origination = async ({ members, approvals }: CouncilSpec, tezos: TezosToolkit) => {
  const { keys, errors } = await memberKeys(members, tezos)
  if (!keys) {
    const index = errors.findIndex(Boolean)
    throw new Error(`${members[index]}: ${errors[index]}`)
  }
  return councilOrigination({ threshold: approvals, keys })
}

// A council on its own, for a DAO that already exists.
export const deployCouncil = async (council: CouncilSpec, tezos: TezosToolkit): Promise<string> => {
  const op = await tezos.wallet.originate(await origination(council, tezos)).send()
  await confirmApplied(op)
  return (await op.contract()).address
}

// A new DAO's metadata contract and its council, in one signature.
export const deployCarrierWithCouncil = async (
  { keyName, metadata }: MetadataCarrierParameters,
  council: CouncilSpec,
  tezos: TezosToolkit
): Promise<{ carrier: MetadataDeploymentResult; councilAddress: string }> => {
  const op = await tezos.wallet
    .batch()
    .withOrigination({ code: carrierCode, storage: { metadata: setMetadataMap(keyName, metadata) } })
    .withOrigination(await origination(council, tezos))
    .send()
  await confirmApplied(op)
  const [deployAddress, councilAddress] = await op.getOriginatedContractAddresses()
  return {
    carrier: { contract: await tezos.wallet.at(deployAddress), keyName, deployAddress },
    councilAddress
  }
}
