import { OriginateParams } from "../types"
import { DAOTemplate } from "../../../../modules/creator/state/types"
import { useState } from "react"
import { ContractAbstraction, ContractProvider, TezosToolkit, Wallet } from "@taquito/taquito"
import { useMutation, useQueryClient } from "@tanstack/react-query"

import { MetadataDeploymentResult, deployMetadataCarrier } from "services/contracts/metadataCarrier/deploy"
import { deployCarrierWithCouncil } from "services/contracts/multisig/deploy"
import { confirmApplied } from "services/contracts/utils"
import { useTezos } from "services/beacon/hooks/useTezos"
import { BaseDAO } from ".."
import { getDAO } from "services/services/dao/services"
import AnalyticsService from "services/services/analytics"
import { getSignature } from "services/lite/utils"
import { saveLiteCommunity } from "services/services/lite/lite-services"
import { Community } from "models/Community"

const INITIAL_STATES = [
  {
    activeText: "",
    completedText: ""
  },
  {
    activeText: "",
    completedText: ""
  },
  {
    activeText: "",
    completedText: ""
  },
  {
    activeText: "",
    completedText: ""
  },
  {
    activeText: "",
    completedText: ""
  },
  {
    activeText: "",
    completedText: ""
  }
]

const waitForIndexation = async (contractAddress: string) => {
  return new Promise(async (resolve, reject) => {
    let tries = 0

    const tryDAOIndexation = async () => {
      const response = await getDAO(contractAddress)

      if (response.daos.length > 0) {
        resolve(true)
      } else {
        if (tries > 12) {
          console.log(`DAO indexation timed out`)
          reject(false)
        }

        console.log(`Verifying DAO indexation, trial #${tries + 1}`)

        tries++

        setTimeout(async () => await tryDAOIndexation(), 10000)
      }
    }

    await tryDAOIndexation()
  })
}

export const useOriginate = (template: DAOTemplate) => {
  const queryClient = useQueryClient()
  const [states, setStates] = useState(INITIAL_STATES)

  const [activeState, setActiveState] = useState<number>()
  const { tezos, connect, network, account, wallet, etherlink } = useTezos()
  const provider = etherlink.provider
  const signer = etherlink.signer

  const result = useMutation<ContractAbstraction<ContractProvider | Wallet>, Error, OriginateParams>({
    mutationFn: async ({ metadataParams, params: creatorParams }) => {
      let params = creatorParams
      const withCouncil = template === "lambda" && (params.orgSettings.guardianMode || "council") === "council"
      const updatedStates = INITIAL_STATES

      if (network.startsWith("etherlink")) {
        console.log("Deploying on Etherlink")
      }
      updatedStates[0] = {
        activeText: withCouncil ? "Creating the guardian council" : "Deploying Metadata Carrier Contract",
        completedText: ""
      }

      setActiveState(0)
      setStates(updatedStates)

      AnalyticsService.track("Started DAO origination", {
        contract: "MetadataCarrier",
        daoName: params.orgSettings.name,
        daoType: params.template
      })

      let metadata: MetadataDeploymentResult | undefined
      if (withCouncil) {
        // The council is created first, together with the metadata contract, so the DAO starts with it as guardian.
        const { members, approvals } = params.guardianCouncil || { members: [], approvals: 0 }
        const { carrier, councilAddress } = await deployCarrierWithCouncil(
          metadataParams,
          { members, approvals },
          tezos
        )
        metadata = carrier
        params = { ...params, orgSettings: { ...params.orgSettings, guardian: councilAddress } }
      } else {
        metadata = await deployMetadataCarrier({
          ...metadataParams,
          tezos,
          connect
        })
      }

      if (!metadata) {
        throw new Error(`Could not deploy ${template}DAO because MetadataCarrier contract deployment failed`)
      }

      updatedStates[0] = {
        ...updatedStates[0],
        completedText: withCouncil
          ? `Created the guardian council ${params.orgSettings.guardian}`
          : `Deployed Metadata Carrier with address "${metadata.deployAddress}" and key "${metadata.keyName}"`
      }

      updatedStates[1] = {
        activeText: `Deploying ${template} DAO Contract`,
        completedText: ""
      }

      setActiveState(1)
      setStates(updatedStates)

      AnalyticsService.track("Started DAO origination", {
        contract: "BaseDAO",
        daoName: params.orgSettings.name
      })

      const contract = await BaseDAO.baseDeploy(template, {
        tezos,
        metadata,
        params,
        network
      })

      if (!contract) {
        throw new Error(`Error deploying ${template}DAO`)
      }

      updatedStates[1] = {
        ...updatedStates[1],
        completedText: `Deployed ${template} DAO contract with address "${contract.address}"`
      }

      updatedStates[2] = {
        activeText: `Waiting for DAO ownership to be transferred`,
        completedText: ""
      }

      setActiveState(2)
      setStates(updatedStates)

      const tx = await BaseDAO.transferOwnershipToItself(contract.address, tezos)

      if (!tx) {
        throw new Error(`Error transferring ownership of ${template}DAO to itself`)
      }
      await confirmApplied(tx)

      updatedStates[2] = {
        ...updatedStates[2],
        completedText: `Ownership of ${template} DAO transferred to the DAO "${contract.address}"`
      }

      updatedStates[3] = {
        activeText: `Waiting for DAO to be indexed`,
        completedText: ""
      }

      setActiveState(3)
      setStates(updatedStates)

      AnalyticsService.track("Completed DAO creation", {
        daoName: params.orgSettings.name,
        daoType: params.template
      })

      console.log("This is the contract deployed", contract)

      AnalyticsService.track("Waiting for DAO indexation", {
        daoName: params.orgSettings.name,
        daoType: params.template
      })

      const indexed = await waitForIndexation(contract.address)

      updatedStates[4] = {
        activeText: `Setting up the Lite DAO for off-chain polls`,
        completedText: ""
      }

      setActiveState(4)
      setStates([...updatedStates])

      if (wallet) {
        const values = {
          name: params.orgSettings.name,
          description: params.orgSettings.description,
          linkToTerms: contract.address,
          picUri: "",
          members: [account],
          polls: [],
          tokenAddress: params.orgSettings.governanceToken.address,
          tokenType: "FA2",
          requiredTokenOwnership: true,
          allowPublicAccess: true,
          network: network,
          daoContract: contract.address,
          tokenID: params.orgSettings.governanceToken.tokenId
        }
        const { signature, payloadBytes } = await getSignature(account, wallet, JSON.stringify(values))
        const publicKey = (await wallet?.client.getActiveAccount())?.publicKey

        const resp = await saveLiteCommunity(signature, publicKey, payloadBytes, network)
        const data = await resp.json()
        if (!resp.ok) {
          console.log("Error: ", data.message)
          throw new Error(data.message)
        }

        updatedStates[4] = { activeText: "", completedText: "Set up the Lite DAO" }
      } else {
        // Only without a browser wallet (local sandbox): the Lite DAO needs a wallet signature.
        updatedStates[4] = { activeText: "", completedText: "Skipped the Lite DAO: no wallet to sign it" }
      }

      // The last step always completes, so the page only offers the DAO once every step is done.
      updatedStates[5] = {
        activeText: "",
        completedText: indexed
          ? `Deployed ${metadataParams.metadata.unfrozenToken.name} successfully`
          : `Deployed ${metadataParams.metadata.unfrozenToken.name} successfully, but metadata has not been indexed yet. This usually takes a few minutes, your DAO page may not be available yet.`
      }

      setActiveState(6)
      setStates([...updatedStates])

      AnalyticsService.track("Completed DAO indexation", {
        daoName: params.orgSettings.name,
        daoType: params.template
      })

      return contract
    },
    onSuccess: () => {
      queryClient.resetQueries()
    }
  })

  return { mutation: result, states, activeState }
}
