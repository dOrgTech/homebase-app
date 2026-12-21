import { ContractMethodObject, OpKind, Signer, TezosToolkit, Wallet } from "@taquito/taquito"

// Wallets estimate an operation by simulating it at the current head block, but it is included in a later block.
// The governance token Homebase deploys adds a voting-power record for each block in which a balance changes, so a
// deposit or withdrawal estimated at the block that holds another one into the same DAO comes out about 80 bytes
// short and fails with storage_exhausted. These limits add a margin to our own estimate. Only storage actually used
// is paid; the limit is a ceiling. If the estimate fails, the wallet estimates as before.
export const STORAGE_MARGIN = 200

const readOnlySigner = (pkh: string, publicKey: string): Signer => ({
  publicKeyHash: async () => pkh,
  publicKey: async () => publicKey,
  secretKey: async () => undefined,
  sign: async () => {
    throw new Error("Read-only signer used for estimates only")
  }
})

export const storageLimitsWithMargin = async (
  tezos: TezosToolkit,
  calls: ContractMethodObject<Wallet>[]
): Promise<number[] | undefined> => {
  try {
    const pkh = await tezos.wallet.pkh()
    const managerKey = await tezos.rpc.getManagerKey(pkh)
    const publicKey = typeof managerKey === "string" ? managerKey : managerKey?.key
    if (!publicKey) {
      return undefined
    }
    const estimator = new TezosToolkit(tezos.rpc)
    estimator.setSignerProvider(readOnlySigner(pkh, publicKey))
    const estimates = await estimator.estimate.batch(
      calls.map(call => ({ kind: OpKind.TRANSACTION, ...call.toTransferParams() }))
    )
    return estimates.slice(estimates.length - calls.length).map(e => e.storageLimit + STORAGE_MARGIN)
  } catch (e) {
    console.warn("Storage estimate failed, leaving it to the wallet", e)
    return undefined
  }
}
