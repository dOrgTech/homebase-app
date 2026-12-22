import { Expr, Parser, unpackDataBytes, MichelsonData, MichelsonType, packDataBytes } from "@taquito/michel-codec"
import { TezosToolkit } from "@taquito/taquito"
import { Schema } from "@taquito/michelson-encoder"
import { BaseDAO, BaseDAOData, getContract } from ".."
import { RegistryProposeArgs } from "./types"
import { stringToBytes } from "@taquito/utils"
import proposeCode from "./michelson/propose"
import { COUNCIL_SEAT_UNITS, SEATS_HANDLER, VETO_HANDLER, seatsHandler } from "../guardianCouncil"
import proposelambda from "./michelson/proposelambda"
import { LambdaExtraDTO, RegistryExtraDTO } from "services/services/types"
import { mapTransfersArgs } from "services/services/dao/mappers/proposal"
import { BigNumber } from "bignumber.js"
import { formatUnits } from "../../utils"
import { LambdaAddArgs, LambdaExecuteArgs, LambdaRemoveArgs } from "./types"

import transfer_arg_type_michelson from "./michelson/supported_lambda_types/transfer_proposal_type.json"
import transfer_proposal_type_before_fa12 from "./michelson/supported_lambda_types/transfer_proposal_type_before_fa1.2.json"
import update_contract_delegate_type_michelson from "./michelson/supported_lambda_types/update_contract_delegate_proposal.json"
import update_guardian_type_michelson from "./michelson/supported_lambda_types/update_guardian_proposal.json"
import { Community } from "models/Community"
import { HUMANITEZ_DAO } from "services/config"
import { hexStringToBytes } from "services/utils/utils"

const parser = new Parser()

export interface LambdaDAOData extends BaseDAOData {
  extra: LambdaExtraDTO
  liteDAO: Community | undefined
  etherlink?: any // TODO: Define type
  meta?: any
}

interface RegistryItemDTO {
  prim: "Pair"
  args: [{ string: string }, { string: string }]
}

interface RegistryAffectedDTO {
  prim: "Elt"
  args: [{ string: string }, { bytes: string }]
}

const mapStorageRegistryList = (
  listMichelsonString: string
): {
  key: string
  value: string
}[] => {
  const data = unpackDataBytes({
    bytes: listMichelsonString
  }) as RegistryItemDTO[]

  return data.map(item => ({
    key: hexStringToBytes(item.args[0].string),
    value: hexStringToBytes(item.args[1].string)
  }))
}

const mapStorageRegistryAffectedList = (
  listMichelsonString: string
): {
  key: string
  proposalId: string
}[] => {
  const data = unpackDataBytes({
    bytes: listMichelsonString
  }) as RegistryAffectedDTO[]

  return data.map(item => ({
    key: hexStringToBytes(item.args[0].string),
    proposalId: item.args[1].bytes
  }))
}

export class LambdaDAO extends BaseDAO {
  public etherlink?: any // TODO: Define type
  public liteDAOData: Community | undefined
  public decoded: {
    decodedRegistry: {
      key: string
      value: string
    }[]
    decodedRegistryAffected: {
      key: string
      proposalId: string
    }[]
  }

  public constructor(public data: LambdaDAOData) {
    super(data)

    this.decoded = {
      decodedRegistry: [],
      decodedRegistryAffected: []
    }

    if (this.data.extra?.registry) {
      this.decoded.decodedRegistry = mapStorageRegistryList(this.data.extra.registry)
      this.decoded.decodedRegistryAffected = mapStorageRegistryAffectedList(this.data.extra.registry_affected)
    }

    if (this.data.extra?.slash_scale_value) {
      this.data.extra.returnedPercentage = new BigNumber(100)
        .minus(new BigNumber(this.data.extra.slash_scale_value))
        .toString()
    }

    this.liteDAOData = data.liteDAO
  }

  private guardianChangeMetadata(newGuardianAddress: string) {
    const p = new Parser()

    const update_guardian_arg_schema = new Schema(update_guardian_type_michelson as MichelsonData)

    const packed_transfer_proposal_arg = packDataBytes(
      update_guardian_arg_schema.Encode(newGuardianAddress) // as MichelsonData
    )

    const proposal_meta_michelson_type = p.parseMichelineExpression(proposelambda) as MichelsonType
    const proposal_meta_schema = new Schema(proposal_meta_michelson_type)

    return packDataBytes(
      proposal_meta_schema.Encode({
        execute_handler: {
          handler_name: "update_guardian_proposal",
          packed_argument: packed_transfer_proposal_arg.bytes
        }
      }),
      proposal_meta_michelson_type
    ).bytes
  }

  // Adds the council seats handler, which a DAO created before guardian councils does not have.
  private seatsHandlerMetadata() {
    const p = new Parser()
    const type = p.parseMichelineExpression(proposelambda) as MichelsonType
    const data = p.parseMichelineExpression(
      `Left (Left (Pair (Pair ${seatsHandler.code} ${seatsHandler.check}) "${SEATS_HANDLER}"))`
    ) as MichelsonData
    return packDataBytes(data, type).bytes
  }

  private async proposeCalls(metadata: string[], tezos: TezosToolkit) {
    const contract = await getContract(tezos, this.data.address)
    const from = await tezos.wallet.pkh()
    const frozen_token = formatUnits(new BigNumber(this.data.extra.frozen_extra_value), this.data.token.decimals)
    return metadata.map(proposal_metadata => contract.methodsObject.propose({ from, frozen_token, proposal_metadata }))
  }

  private async proposeMany(metadata: string[], tezos: TezosToolkit) {
    const batch = tezos.wallet.batch()
    ;(await this.proposeCalls(metadata, tezos)).forEach(call => batch.withContractCall(call))
    return await batch.send()
  }

  public async proposeGuardianChange(newGuardianAddress: string, tezos: TezosToolkit) {
    const [call] = await this.proposeCalls([this.guardianChangeMetadata(newGuardianAddress)], tezos)
    return await call.send()
  }

  // Existing DAO adopting a guardian council: make it the guardian and, optionally in the same signature,
  // add the handler that lets the DAO give out council seats later.
  public async proposeCouncilAdoption(councilAddress: string, withSeatsHandler: boolean, tezos: TezosToolkit) {
    const metadata = [this.guardianChangeMetadata(councilAddress)]
    if (withSeatsHandler) {
      metadata.push(this.seatsHandlerMetadata())
    }
    return this.proposeMany(metadata, tezos)
  }

  public async proposeSeatsHandler(tezos: TezosToolkit) {
    return this.proposeMany([this.seatsHandlerMetadata()], tezos)
  }

  // Runs one of the handlers this DAO was created with (veto_proposal on a guardian council,
  // guardian_seats_proposal on a DAO with a council) with an argument packed as `type`.
  private async proposeHandler(handlerName: string, argument: MichelsonData, type: MichelsonType, tezos: TezosToolkit) {
    const contract = await getContract(tezos, this.data.address)
    const p = new Parser()
    const proposal_meta_michelson_type = p.parseMichelineExpression(proposelambda) as MichelsonType
    const proposal_meta_schema = new Schema(proposal_meta_michelson_type)
    const proposalMetadata = packDataBytes(
      proposal_meta_schema.Encode({
        execute_handler: {
          handler_name: handlerName,
          packed_argument: packDataBytes(argument, type).bytes
        }
      }),
      proposal_meta_michelson_type
    )
    return await contract.methodsObject
      .propose({
        from: await tezos.wallet.pkh(),
        frozen_token: formatUnits(new BigNumber(this.data.extra.frozen_extra_value), this.data.token.decimals),
        proposal_metadata: proposalMetadata.bytes
      })
      .send()
  }

  // Council only: propose dropping `proposalKey` in the DAO this council guards.
  public async proposeVeto(targetDao: string, proposalKey: string, tezos: TezosToolkit) {
    return this.proposeHandler(
      VETO_HANDLER,
      { prim: "Pair", args: [{ string: targetDao }, { bytes: proposalKey }] },
      { prim: "pair", args: [{ prim: "address" }, { prim: "bytes" }] },
      tezos
    )
  }

  // DAO with a council: propose minting council seats (one token each) to new members.
  public async proposeCouncilSeats(councilToken: string, members: string[], tezos: TezosToolkit) {
    return this.proposeHandler(
      SEATS_HANDLER,
      {
        prim: "Pair",
        args: [
          { string: councilToken },
          members.map(m => ({ prim: "Pair", args: [{ string: m }, { int: String(COUNCIL_SEAT_UNITS) }] }))
        ]
      },
      {
        prim: "pair",
        args: [
          { prim: "address" },
          { prim: "list", args: [{ prim: "pair", args: [{ prim: "address" }, { prim: "nat" }] }] }
        ]
      },
      tezos
    )
  }

  public async proposeDelegationChange(newDelegationAddress: string, tezos: TezosToolkit) {
    const contract = await getContract(tezos, this.data.address)
    const p = new Parser()

    const transfer_arg_schema = new Schema(update_contract_delegate_type_michelson as MichelsonData)

    const packed_transfer_proposal_arg = packDataBytes(
      transfer_arg_schema.Encode(newDelegationAddress) // as MichelsonData
    )

    const proposal_meta_michelson_type = p.parseMichelineExpression(proposelambda) as MichelsonType
    const proposal_meta_schema = new Schema(proposal_meta_michelson_type)
    const proposalMetadata = packDataBytes(
      proposal_meta_schema.Encode({
        execute_handler: {
          handler_name: "update_contract_delegate_proposal",
          packed_argument: packed_transfer_proposal_arg.bytes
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

  public propose = async ({ agoraPostId, transfer_proposal }: RegistryProposeArgs, tezos: TezosToolkit) => {
    const contract = await getContract(tezos, this.data.address)
    const p = new Parser()

    const transfer_michelson =
      this.data.address === HUMANITEZ_DAO ? transfer_proposal_type_before_fa12 : transfer_arg_type_michelson

    const transfer_arg_schema = new Schema(transfer_michelson as MichelsonData)
    const transfer_proposal_args = {
      transfers: mapTransfersArgs(transfer_proposal.transfers, this.data.address),
      registry_diff: transfer_proposal.registry_diff.map(item => [stringToBytes(item.key), stringToBytes(item.value)]),
      agora_post_id: agoraPostId
    }

    const packed_transfer_proposal_arg = packDataBytes(
      transfer_arg_schema.Encode(transfer_proposal_args) // as MichelsonData
    )

    const proposal_meta_michelson_type = p.parseMichelineExpression(proposelambda) as MichelsonType
    const proposal_meta_schema = new Schema(proposal_meta_michelson_type)
    const proposalMetadata = packDataBytes(
      proposal_meta_schema.Encode({
        execute_handler: {
          handler_name: "transfer_proposal",
          packed_argument: packed_transfer_proposal_arg.bytes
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

  /**
   * This function sets of lambda in proposal to be executed
   * @param param0
   * @param tezos
   * @returns any
   *
   */
  public async proposeLambdaExecute(
    { handler_name, agoraPostId, handler_code, handler_params, lambda_arguments }: LambdaExecuteArgs,
    tezos: TezosToolkit
  ) {
    const contract = await getContract(tezos, this.data.address)
    const p = new Parser()
    const transfer_arg_type = JSON.parse(lambda_arguments)
    const transfer_arg_schema = new Schema(transfer_arg_type as MichelsonData)

    const handler_params_object = JSON.parse(handler_params)

    const packed_transfer_proposal_arg = packDataBytes(
      transfer_arg_schema.Encode(handler_params_object) // as MichelsonData
    )

    const proposal_meta_michelson_type = p.parseMichelineExpression(proposelambda) as MichelsonType
    const proposal_meta_schema = new Schema(proposal_meta_michelson_type)
    const proposalMetadata = packDataBytes(
      proposal_meta_schema.Encode({
        execute_handler: {
          handler_name,
          packed_argument: packed_transfer_proposal_arg.bytes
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

  public async proposeLambdaAdd({ data }: LambdaAddArgs, tezos: TezosToolkit) {
    const contract = await getContract(tezos, this.data.address)

    const proposalMetadata = await BaseDAO.encodeLambdaAddMetadata(data, proposelambda, tezos)

    const contractMethod = contract.methodsObject.propose({
      from: await tezos.wallet.pkh(),
      frozen_token: formatUnits(new BigNumber(this.data.extra.frozen_extra_value), this.data.token.decimals),
      proposal_metadata: proposalMetadata.bytes
    })

    return await contractMethod.send()
  }

  public async proposeLambdaRemove({ handler_name }: LambdaRemoveArgs, tezos: TezosToolkit) {
    const contract = await getContract(tezos, this.data.address)

    const michelsonType = parser.parseData(proposelambda)
    const schema = new Schema(michelsonType as Expr)

    const dataToEncode = {
      remove_handler: handler_name
    }

    const data = schema.Encode(dataToEncode)

    const { packed: proposalMetadata } = await tezos.rpc.packData({
      data,
      type: michelsonType as Expr
    })

    const contractMethod = contract.methodsObject.propose({
      from: await tezos.wallet.pkh(),
      // frozen_extra_value is 0 for lambda remove
      frozen_token: formatUnits(new BigNumber(this.data.extra.frozen_extra_value), this.data.token.decimals),
      proposal_metadata: proposalMetadata
    })

    return await contractMethod.send()
  }
}
