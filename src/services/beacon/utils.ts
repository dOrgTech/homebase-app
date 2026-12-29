import { NetworkType } from "@ecadlabs/beacon-types"
import { capitalize } from "@mui/material"
import { BeaconWallet } from "@taquito/beacon-wallet"
import { MichelCodecPacker, TezosToolkit } from "@taquito/taquito"
import { Tzip16Module } from "@taquito/tzip16"
import { enqueueSnackbar } from "notistack"
import { EnvKey, getEnv } from "services/config"
import { createRpcClient } from "./rpc"

export type Network = "mainnet" | "shadownet" | "etherlink_shadownet" | "etherlink_mainnet"

export const rpcNodes: Record<Network, string> = {
  mainnet: getEnv(EnvKey.REACT_APP_RPC_NETWORK_MAINNET) || "https://tcinfra.net/rpc/tezos/mainnet",
  shadownet: getEnv(EnvKey.REACT_APP_RPC_NETWORK_SHADOWNET) || "https://rpc.shadownet.teztnets.com",
  etherlink_shadownet: "https://node.shadownet.etherlink.com",
  etherlink_mainnet: "https://node.mainnet.etherlink.com"
}

// Tried in order after the node above when it is down or its head has stopped moving.
const rpcFallbacks: Partial<Record<Network, string[]>> = {
  mainnet: ["https://rpc.tzkt.io/mainnet", "https://rpc.tzbeta.net", "https://mainnet.smartpy.io"],
  shadownet: ["https://rpc.tzkt.io/shadownet"]
}

export const createTezosRpc = (network: Network) =>
  createRpcClient([rpcNodes[network], ...(rpcFallbacks[network] ?? []).filter(url => url !== rpcNodes[network])])

export const networkDotColorMap: Record<Network, string> = {
  mainnet: "#9EEE5D",
  shadownet: "#291F79",
  etherlink_mainnet: "#9EEE5D",
  etherlink_shadownet: "#291F79"
}

// Infer the initial network from URL when no user selection exists yet
const inferInitialNetworkFromPath = (): Network | undefined => {
  try {
    const path = window?.location?.pathname || ""
    if (path.startsWith("/explorer/etherlink")) return "etherlink_mainnet"
  } catch (e) {
    // noop — window may be undefined in some build contexts
  }
  return undefined
}

export const getTezosNetwork = (): Network => {
  const storageNetwork = window.localStorage.getItem("homebase:network")

  if (storageNetwork) {
    return storageNetwork as Network
  }

  // If no stored selection, prefer Etherlink mainnet for Etherlink deep links
  const urlInferred = inferInitialNetworkFromPath()
  if (urlInferred) {
    window.localStorage.setItem("homebase:network", urlInferred)
    return urlInferred
  }

  const envNetwork = getEnv(EnvKey.REACT_APP_NETWORK).toString().toLowerCase() as Network

  if (!envNetwork) {
    throw new Error("No Network ENV set")
  }

  window.localStorage.setItem("homebase:network", envNetwork)

  return envNetwork
}

// The network an account was approved for, when it is not the one the app is on. A custom network only carries an RPC
// address, so it cannot be compared.
export const otherWalletNetwork = (
  account: { network?: { type: NetworkType } } | undefined,
  network: Network
): NetworkType | undefined => {
  const type = account?.network?.type
  return type && type !== NetworkType.CUSTOM && type !== getNetworkTypeByEnvNetwork(network) ? type : undefined
}

// Wallets run an operation on the network their account was approved for, whatever the app is showing.
class NetworkCheckedWallet extends BeaconWallet {
  constructor(
    options: ConstructorParameters<typeof BeaconWallet>[0],
    private readonly appNetwork: Network
  ) {
    super(options)
  }

  async sendOperations(params: Parameters<BeaconWallet["sendOperations"]>[0]) {
    const other = otherWalletNetwork(await this.client.getActiveAccount(), this.appNetwork)
    if (other) {
      const message = `Your wallet is connected to ${capitalize(other)}, but Homebase is on ${capitalize(
        getNetworkTypeByEnvNetwork(this.appNetwork)
      )}. Disconnect your wallet and connect it again.`
      // Shown here because the callers replace the error with a general message.
      enqueueSnackbar(message, { variant: "warning", autoHideDuration: 15000 })
      throw new Error(message)
    }
    return super.sendOperations(params)
  }
}

let current: Promise<{ type: NetworkType; wallet: BeaconWallet } | undefined> = Promise.resolve(undefined)

// Beacon keeps one client per page and ignores the network of any later one, so the client is replaced when the network
// changes. Destroying it also forgets the account approved for the previous network.
export const createWallet = async (network: Network): Promise<BeaconWallet> => {
  const type = getNetworkTypeByEnvNetwork(network)
  const next = current.then(async previous => {
    if (previous?.type === type) {
      return previous
    }
    try {
      await previous?.wallet.client.destroy()
    } catch (e) {
      console.warn("Could not clean up the previous wallet connection", e)
    }
    return { type, wallet: newWallet(network) }
  })
  current = next.catch(() => undefined)
  return (await next).wallet
}

const newWallet = (network: Network) => {
  const networkType = getNetworkTypeByEnvNetwork(network)

  // For Shadownet, include the RPC URL so wallets know exactly which network to connect to
  const networkConfig =
    network === "shadownet"
      ? {
          type: networkType,
          rpcUrl: rpcNodes.shadownet
        }
      : { type: networkType }

  const options = {
    name: "Homebase",
    iconUrl: "https://tezostaquito.io/img/favicon.png",
    network: networkConfig,
    walletConnectOptions: {
      projectId: "1641355e825aeaa926e843dd38b04f6f", // Project ID can be customised
      relayUrl: "wss://relay.walletconnect.com" // WC2 relayUrl can be customised
    }
  }
  return new NetworkCheckedWallet(options, network)
}

export const createTezos = (network: Network) => {
  const tezos = new TezosToolkit(createTezosRpc(network))
  tezos.setPackerProvider(new MichelCodecPacker())
  tezos.addExtension(new Tzip16Module())
  return tezos
}

export const getNetworkTypeByEnvNetwork = (envNetwork: Network): NetworkType => {
  switch (envNetwork) {
    case "shadownet":
      return NetworkType.SHADOWNET

    case "mainnet":
      return NetworkType.MAINNET

    default:
      return NetworkType.MAINNET
  }
}

export const connectWithBeacon = async (
  envNetwork: Network
): Promise<{
  network: Network
  wallet: BeaconWallet
}> => {
  const wallet = await createWallet(envNetwork)

  // Network is already configured in createWallet via DAppClientOptions.network
  // In Beacon SDK 4.7.0+, requestPermissions only accepts scopes, not network
  await wallet.requestPermissions()

  // Read the network from the account just approved. Beacon's stored account list keeps earlier
  // sessions after a disconnect, so its first entry is not necessarily this one.
  const activeAccount = await wallet.client.getActiveAccount()
  const network = (activeAccount?.network?.type ?? envNetwork) as Network

  return {
    network,
    wallet
  }
}

export function getNetworkDisplayName(networkSlug: string) {
  if (networkSlug.includes("_")) {
    return networkSlug
      .split("_")
      .map(x => capitalize(x))
      .join(" ")
  }
  if (!networkSlug.startsWith("etherlink")) {
    return capitalize(`Tezos ${networkSlug}`)
  }
  return capitalize(networkSlug)
}
