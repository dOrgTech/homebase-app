import {
  ContractAbstraction,
  ContractMethodObject,
  TezosToolkit,
  TransactionWalletOperation,
  Wallet
} from "@taquito/taquito"
import { DAOTemplate, MigrationParams } from "modules/creator/state"
import { Network } from "services/beacon"
import { ConfigProposalParams, fromStateToBaseStorage, getContract } from "."
import { MetadataDeploymentResult } from "../metadataCarrier/deploy"
import { generateStorageContract } from "services/baseDAODocker"
import baseDAOContractCode from "./michelson/baseDAO"
import lambdaDAOContractCode from "./michelson/lambdaDAO"
import { formatUnits, xtzToMutez } from "../utils"
import { BigNumber } from "bignumber.js"
import { Token } from "models/Token"
import { Ledger } from "services/services/types"
import { Expr, Parser, packDataBytes, MichelsonType, MichelsonData, emitMicheline } from "@taquito/michel-codec"
import { Schema } from "@taquito/michelson-encoder"

import configuration_type_michelson from "./lambdaDAO/michelson/supported_lambda_types/configuration_proposal_type.json"
import proposelambda from "./lambdaDAO/michelson/proposelambda"
import { getNetworkHead } from "services/bakingBad/stats"
import { BURN_ADDRESS } from "./addresses"
import { ExtraHandler, withExtraHandlers } from "./guardianCouncil"
import { storageLimitsWithMargin } from "./storageMargin"

interface DeployParams {
  params: MigrationParams
  metadata: Pick<MetadataDeploymentResult, "deployAddress" | "keyName">
  tezos: TezosToolkit
  network: Network
  // Handlers added to the DAO's initial handler map (guardian council veto, council seats)
  extraHandlers?: ExtraHandler[]
  // Token details when the governance token was created in the same flow
  tokenMetadata?: Token
}

export type CycleType = "voting" | "proposing"

export interface CycleInfo {
  blocksLeft: number
  currentCycle: number
  currentLevel: number
  timeEstimateForNextBlock: number
  type: CycleType
}

export interface BaseDAOData {
  id: number
  admin: string
  address: string
  dao_type?: {
    id: number
    name: string
  }
  frozen_token_id: number
  token: Token
  guardian: string
  ledger: Ledger[]
  // max_proposals: string;
  max_quorum_change: string
  max_quorum_threshold: string
  min_quorum_threshold: string
  period: string
  proposal_expired_level: string
  proposal_flush_level: string
  quorum_change: string
  fixed_proposal_fee_in_token: string
  last_updated_cycle: string
  quorum_threshold: BigNumber
  staked: string
  start_level: number
  name: string
  description: string
  type: DAOTemplate
  network: Network
  extra: {
    frozen_extra_value: string
  }
}

export abstract class BaseDAO {
  // Code and initial storage of a new DAO, ready to originate alone or in a batch.
  public static prepareOrigination = async (
    template: DAOTemplate,
    { params, metadata, tezos, network, extraHandlers, tokenMetadata }: DeployParams
  ) => {
    if (!metadata.deployAddress) {
      throw new Error("Error deploying DAO: the metadata carrier has no address")
    }
    const account = await tezos.wallet.pkh()
    const currentLevel = await getNetworkHead(network)
    const storageCode = await generateStorageContract({
      network,
      template,
      storage: fromStateToBaseStorage(params),
      originatorAddress: account,
      metadata,
      currentLevel,
      tokenMetadata
    })
    return {
      code: lambdaDAOContractCode,
      init: extraHandlers?.length ? withExtraHandlers(storageCode, extraHandlers) : storageCode
    }
  }

  public static baseDeploy = async (
    template: DAOTemplate,
    deployParams: DeployParams
  ): Promise<ContractAbstraction<Wallet>> => {
    const { tezos } = deployParams
    try {
      const origination = await BaseDAO.prepareOrigination(template, deployParams)
      const operation = await tezos.wallet.originate(origination).send()
      const { address } = await operation.contract()
      return await tezos.wallet.at(address)
    } catch (e) {
      console.log("error ", e)
      throw new Error("Error deploying DAO")
    }
  }

  // transfer_ownership(DAO itself) makes the DAO admin at once but leaves pending_owner as it was,
  // which is the creator after origination, and the pending owner can take admin back at any time
  // with accept_ownership. Pointing pending_owner at the burn address first, in the same batch,
  // leaves nobody able to accept.
  public static transferOwnershipToItself = async (
    address: string,
    tezos: TezosToolkit,
    // Further calls signed in the same batch, such as handing the council token to the new DAO
    extraCalls: ContractMethodObject<Wallet>[] = []
  ) => {
    const contract = await getContract(tezos, address)

    const batch = tezos.wallet
      .batch()
      .withContractCall(contract.methodsObject.transfer_ownership(BURN_ADDRESS))
      .withContractCall(contract.methodsObject.transfer_ownership(address))
    extraCalls.forEach(call => batch.withContractCall(call))
    return await batch.send()
  }

  protected constructor(public data: BaseDAOData) {}

  public flush = async (numerOfProposalsToFlush: number, expiredProposalIds: string[], tezos: TezosToolkit) => {
    const daoContract = await getContract(tezos, this.data.address)
    const initialBatch = await tezos.wallet.batch()

    const batch = expiredProposalIds.reduce((prev, current) => {
      return prev.withContractCall(daoContract.methodsObject.drop_proposal(current))
    }, initialBatch)

    batch.withContractCall(daoContract.methodsObject.flush(numerOfProposalsToFlush))

    return await batch.send()
  }

  public dropProposal = async (proposalId: string, tezos: TezosToolkit) => {
    const contract = await getContract(tezos, this.data.address)

    return await contract.methodsObject.drop_proposal(proposalId).send()
  }

  public dropAllExpired = async (expiredProposalIds: string[], tezos: TezosToolkit) => {
    const daoContract = await getContract(tezos, this.data.address)
    const initialBatch = await tezos.wallet.batch()

    const batch = expiredProposalIds.reduce((prev, current) => {
      return prev.withContractCall(daoContract.methodsObject.drop_proposal(current))
    }, initialBatch)

    return await batch.send()
  }

  public unstakeFromAllProposals = async (proposals: string[], account: string, tezos: TezosToolkit) => {
    const daoContract = await getContract(tezos, this.data.address)
    const initialBatch = await tezos.wallet.batch()

    const batch = proposals.reduce((prev, current) => {
      return prev.withContractCall(daoContract.methodsObject.unstake_vote([current]))
    }, initialBatch)

    return await batch.send()
  }

  public sendXtz = async (xtzAmount: BigNumber, tezos: TezosToolkit) => {
    const contract = await getContract(tezos, this.data.address)

    return await contract.methodsObject
      .callCustom({
        0: "receive_xtz",
        1: ""
      })
      .send({
        amount: xtzToMutez(xtzAmount).toNumber(),
        mutez: true
      })
  }

  public vote = async ({
    proposalKey,
    amount,
    support,
    tezos
  }: {
    proposalKey: string
    amount: BigNumber
    support: boolean
    tezos: TezosToolkit
  }) => {
    const contract = await getContract(tezos, this.data.address)
    return await contract.methodsObject
      .vote([
        {
          argument: {
            from: await tezos.wallet.pkh(),
            proposal_key: proposalKey,
            vote_type: support,
            vote_amount: formatUnits(amount, this.data.token.decimals).toString()
          }
        }
      ])
      .send()
  }

  public freeze = async (amount: BigNumber, tezos: TezosToolkit) => {
    const daoContract = await getContract(tezos, this.data.address)
    const govTokenContract = await getContract(tezos, this.data.token.contract)
    const owner = await tezos.wallet.pkh()
    const operator = { owner, operator: this.data.address, token_id: this.data.token.token_id }
    const calls = [
      govTokenContract.methodsObject.update_operators([{ add_operator: operator }]),
      daoContract.methodsObject.freeze(formatUnits(amount, this.data.token.decimals).toString()),
      govTokenContract.methodsObject.update_operators([{ remove_operator: operator }])
    ]
    const limits = await storageLimitsWithMargin(tezos, calls)
    const batch = tezos.wallet.batch()
    calls.forEach((call, i) => batch.withContractCall(call, limits ? { storageLimit: limits[i] } : undefined))
    return await batch.send()
  }

  public unfreeze = async (amount: BigNumber, tezos: TezosToolkit) => {
    const contract = await getContract(tezos, this.data.address)
    const call = contract.methodsObject.unfreeze(formatUnits(amount, this.data.token.decimals).toString())
    const limits = await storageLimitsWithMargin(tezos, [call])
    return await call.send(limits ? { storageLimit: limits[0] } : undefined)
  }

  public unstakeVotes = async (proposalId: string, tezos: TezosToolkit) => {
    const contract = await getContract(tezos, this.data.address)

    return await contract.methodsObject.unstake_vote([proposalId]).send()
  }

  static async encodeProposalMetadata(dataToEncode: any, michelsonSchemaString: string, tezos: TezosToolkit) {
    const parser = new Parser()

    const michelsonType = parser.parseData(michelsonSchemaString)
    const schema = new Schema(michelsonType as Expr)
    const data = schema.Encode(dataToEncode)

    const { packed } = await tezos.rpc.packData({
      data,
      type: michelsonType as Expr
    })

    return packed
  }

  static async encodeLambdaAddMetadata(dataToEncode: any, michelsonSchemaString: string, tezos: TezosToolkit) {
    console.log("michelsonSchemaString: ", michelsonSchemaString)
    console.log("dataToEncode: ", dataToEncode)
    const parser = new Parser()

    const dataJSON = parser.parseMichelineExpression(dataToEncode) as MichelsonData
    const typeJSON = parser.parseMichelineExpression(michelsonSchemaString) as MichelsonType

    const packed = packDataBytes(
      dataJSON, // as MichelsonData
      typeJSON // as MichelsonType
    )

    return packed
  }

  // TODO: To be Implemented
  public async proposeAciExecution(tezos: TezosToolkit, micheline_type: any) {
    const contract = await getContract(tezos, this.data.address)
    const p = new Parser()

    const type = emitMicheline(p.parseJSON(micheline_type), {
      indent: "",
      newline: ""
    })

    // const lambda_schema = p.parseMichelineExpression(aciLambda) as MichelsonType
    // const lambda_schema = new Schema(lambda_schema)
  }

  public async proposeConfigChange(configParams: ConfigProposalParams, tezos: TezosToolkit) {
    const contract = await getContract(tezos, this.data.address)
    const p = new Parser()
    const configuration_arg_schema = new Schema(configuration_type_michelson as MichelsonData)

    let formatted_frozen_extra_value: string | undefined

    if (configParams.frozen_extra_value) {
      formatted_frozen_extra_value = formatUnits(
        new BigNumber(configParams.frozen_extra_value.toString()),
        this.data.token.decimals
      ).toString()
    }

    const configuration_proposal_args = {
      frozen_extra_value: formatted_frozen_extra_value,
      slash_scale_value: configParams.slash_scale_value
    }

    console.log("configuration_proposal_args: ", configuration_proposal_args)

    const packed_configuration_proposal_arg = packDataBytes(
      configuration_arg_schema.Encode(configuration_proposal_args) // as MichelsonData
    )

    const proposal_meta_michelson_type = p.parseMichelineExpression(proposelambda) as MichelsonType
    const proposal_meta_schema = new Schema(proposal_meta_michelson_type)
    const proposalMetadata = packDataBytes(
      proposal_meta_schema.Encode({
        execute_handler: {
          handler_name: "configuration_proposal",
          packed_argument: packed_configuration_proposal_arg.bytes
        }
      }),
      proposal_meta_michelson_type
    )

    const contractMethod = contract.methodsObject.propose({
      from: await tezos.wallet.pkh(),
      frozen_token: formatUnits(new BigNumber(this.data.extra.frozen_extra_value), this.data.token.decimals),
      proposal_metadata: proposalMetadata.bytes
    })

    return await contractMethod.send()
  }

  public abstract proposeGuardianChange(
    newGuardianAddress: string,
    tezos: TezosToolkit
  ): Promise<TransactionWalletOperation>
  public abstract proposeDelegationChange(
    newGuardianAddress: string,
    tezos: TezosToolkit
  ): Promise<TransactionWalletOperation>
  public abstract propose(...args: any[]): Promise<TransactionWalletOperation>
}
