import { OriginateParams } from "../types"
import { DAOTemplate } from "../../../../modules/creator/state/types"
import { useState } from "react"
import { ContractAbstraction, ContractProvider, TezosToolkit, Wallet } from "@taquito/taquito"
import { useMutation, useQueryClient } from "@tanstack/react-query"

import { deployMetadataCarrier } from "services/contracts/metadataCarrier/deploy"
import { useTezos } from "services/beacon/hooks/useTezos"
import { BaseDAO } from ".."
import { originateWithCouncil } from "../deployCouncil"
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
    mutationFn: async ({ metadataParams, params }) => {
      const withCouncil = template === "lambda" && (params.orgSettings.guardianMode || "council") === "council"
      // A DAO with a guardian council has four creation steps before indexing instead of three.
      const o = withCouncil ? 1 : 0
      const updatedStates = withCouncil
        ? Array.from({ length: INITIAL_STATES.length + 1 }, () => ({ activeText: "", completedText: "" }))
        : INITIAL_STATES

      if (network.startsWith("etherlink")) {
        console.log("Deploying on Etherlink")
      }
      let contract: ContractAbstraction<Wallet>
      if (withCouncil) {
        const progress = (step: number, activeText: string, completedText = "") => {
          updatedStates[step] = { activeText: activeText || updatedStates[step].activeText, completedText }
          setActiveState(step)
          setStates([...updatedStates])
        }
        AnalyticsService.track("Started DAO origination", {
          contract: "BaseDAO with guardian council",
          daoName: params.orgSettings.name
        })
        const { mainAddress } = await originateWithCouncil({
          tezos,
          network,
          params,
          mainMetadata: metadataParams.metadata,
          progress
        })
        contract = await tezos.wallet.at(mainAddress)
      } else {
        updatedStates[0] = {
          activeText: "Deploying Metadata Carrier Contract",
          completedText: ""
        }

        setActiveState(0)
        setStates(updatedStates)

        AnalyticsService.track("Started DAO origination", {
          contract: "MetadataCarrier",
          daoName: params.orgSettings.name,
          daoType: params.template
        })

        const metadata = await deployMetadataCarrier({
          ...metadataParams,
          tezos,
          connect
        })

        if (!metadata) {
          throw new Error(`Could not deploy ${template}DAO because MetadataCarrier contract deployment failed`)
        }

        updatedStates[0] = {
          ...updatedStates[0],
          completedText: `Deployed Metadata Carrier with address "${metadata.deployAddress}" and key "${metadata.keyName}"`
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

        const deployed = await BaseDAO.baseDeploy(template, {
          tezos,
          metadata,
          params,
          network
        })

        if (!deployed) {
          throw new Error(`Error deploying ${template}DAO`)
        }
        contract = deployed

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

        updatedStates[2] = {
          ...updatedStates[2],
          completedText: `Ownership of ${template} DAO transferred to the DAO "${contract.address}"`
        }
      }

      updatedStates[o + 3] = {
        activeText: `Waiting for DAO to be indexed`,
        completedText: ""
      }

      setActiveState(o + 3)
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

      updatedStates[o + 4] = {
        activeText: `Setting up the Lite DAO for off-chain polls`,
        completedText: ""
      }

      setActiveState(o + 4)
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

        updatedStates[o + 4] = { activeText: "", completedText: "Set up the Lite DAO" }
      } else {
        // Only without a browser wallet (local sandbox): the Lite DAO needs a wallet signature.
        updatedStates[o + 4] = { activeText: "", completedText: "Skipped the Lite DAO: no wallet to sign it" }
      }

      // The last step always completes, so the page only offers the DAO once every step is done.
      updatedStates[o + 5] = {
        activeText: "",
        completedText: indexed
          ? `Deployed ${metadataParams.metadata.unfrozenToken.name} successfully`
          : `Deployed ${metadataParams.metadata.unfrozenToken.name} successfully, but metadata has not been indexed yet. This usually takes a few minutes, your DAO page may not be available yet.`
      }

      setActiveState(o + 6)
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
