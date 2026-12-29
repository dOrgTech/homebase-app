// Same behaviour as Beacon: one client per page, which keeps the network it was created with until it is destroyed.
const mockBeacon = { client: undefined as any, account: undefined as any, sent: 0 }

jest.mock("@taquito/beacon-wallet", () => ({
  BeaconWallet: class {
    client: any
    constructor(options: any) {
      if (!mockBeacon.client || mockBeacon.client.destroyed) {
        const client: any = { network: options.network, destroyed: false }
        client.destroy = jest.fn(async () => {
          client.destroyed = true
        })
        client.getActiveAccount = async () => mockBeacon.account
        mockBeacon.client = client
      }
      this.client = mockBeacon.client
    }
    async sendOperations() {
      mockBeacon.sent++
      return "opHash"
    }
  }
}))
jest.mock("@taquito/taquito", () => ({}))
jest.mock("@taquito/tzip16", () => ({}))
jest.mock("notistack", () => ({ enqueueSnackbar: jest.fn() }))
jest.mock("services/config", () => ({ EnvKey: {}, getEnv: () => "" }))
jest.mock("../rpc", () => ({ createRpcClient: jest.fn() }))

import { NetworkType } from "@ecadlabs/beacon-types"
import { enqueueSnackbar } from "notistack"
import { createWallet, otherWalletNetwork } from "../utils"

const requested = (wallet: any) => wallet.client.network.type

describe("wallet network", () => {
  beforeEach(() => {
    mockBeacon.account = undefined
    mockBeacon.sent = 0
  })

  it("asks for the new network after a switch", async () => {
    expect(requested(await createWallet("mainnet"))).toBe("mainnet")
    expect(requested(await createWallet("shadownet"))).toBe("shadownet")
    expect(requested(await createWallet("mainnet"))).toBe("mainnet")
  })

  it("keeps the client while the network stays the same", async () => {
    const first = await createWallet("shadownet")
    expect(await createWallet("shadownet")).toBe(first)
    expect(first.client.destroy).not.toHaveBeenCalled()
  })

  it("ends on the last network when switches overlap", async () => {
    await Promise.all([createWallet("mainnet"), createWallet("shadownet"), createWallet("mainnet")])
    expect(mockBeacon.client.network.type).toBe("mainnet")
  })

  it("still switches when the old client cannot be cleaned up", async () => {
    const warn = jest.spyOn(console, "warn").mockImplementation(() => undefined)
    const old = await createWallet("mainnet")
    ;(old.client as any).destroy = async () => {
      ;(old.client as any).destroyed = true
      throw new Error("transport failed")
    }
    expect(requested(await createWallet("shadownet"))).toBe("shadownet")
    warn.mockRestore()
  })

  it("tells which other network an account belongs to", () => {
    const on = (type: NetworkType) => ({ network: { type } })
    expect(otherWalletNetwork(on(NetworkType.MAINNET), "shadownet")).toBe("mainnet")
    expect(otherWalletNetwork(on(NetworkType.SHADOWNET), "shadownet")).toBeUndefined()
    expect(otherWalletNetwork(on(NetworkType.CUSTOM), "shadownet")).toBeUndefined()
    expect(otherWalletNetwork(undefined, "shadownet")).toBeUndefined()
  })

  it("does not send an operation to a wallet on another network", async () => {
    const wallet = await createWallet("shadownet")
    mockBeacon.account = { network: { type: "mainnet" } }
    await expect(wallet.sendOperations([])).rejects.toThrow(
      "Your wallet is connected to Mainnet, but Homebase is on Shadownet"
    )
    expect(enqueueSnackbar).toHaveBeenCalledTimes(1)
    expect(mockBeacon.sent).toBe(0)

    mockBeacon.account = { network: { type: "shadownet" } }
    await expect(wallet.sendOperations([])).resolves.toBe("opHash")
  })
})
