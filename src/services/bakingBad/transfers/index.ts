import { Network } from "services/beacon"
import { networkNameMap } from ".."
import { TransactionTzkt, TransferDTO, TransfersDTO, TransferTZKT } from "./types"

const ELEMENTS_PER_REQUEST = 20

export const getDAOTransfers = async (daoId: string, network: Network): Promise<TransferDTO[]> => {
  const urlTo = `https://api.${networkNameMap[network]}.tzkt.io/v1/tokens/transfers?to=${daoId}&limit=${ELEMENTS_PER_REQUEST}`
  const responseTo = await fetch(urlTo)
  if (!responseTo.ok) {
    throw new Error("Failed to fetch contract storage from BakingBad API")
  }
  const resultsTzktTo: TransferTZKT[] = await responseTo.json()

  const urlFrom = `https://api.${networkNameMap[network]}.tzkt.io/v1/tokens/transfers?from=${daoId}&limit=${ELEMENTS_PER_REQUEST}`
  const responseFrom = await fetch(urlFrom)
  if (!responseFrom.ok) {
    throw new Error("Failed to fetch contract storage from BakingBad API")
  }
  const resultsTzktFrom: TransferTZKT[] = await responseFrom.json()

  const resultsTzktAggregated = resultsTzktTo.concat(resultsTzktFrom)

  // One lookup for every transfer's operation: a request per transfer trips TzKT's rate limit (HTTP 429),
  // and a single failed lookup used to empty the whole list.
  const ids = Array.from(new Set(resultsTzktAggregated.map(r => r.transactionId).filter(Boolean)))
  const operations = new Map<number, Pick<TransactionTzkt, "id" | "hash" | "status" | "counter">>()
  if (ids.length > 0) {
    const urlOps = `https://api.${networkNameMap[network]}.tzkt.io/v1/operations/transactions?id.in=${ids.join(",")}&limit=${ids.length}&select=id,hash,status,counter`
    const responseOps = await fetch(urlOps)
    if (!responseOps.ok) {
      throw new Error("Failed to fetch the transfer operations from TzKT")
    }
    const ops: Pick<TransactionTzkt, "id" | "hash" | "status" | "counter">[] = await responseOps.json()
    ops.forEach(op => operations.set(op.id, op))
  }

  const transfers: TransferDTO[] = resultsTzktAggregated.map((result: TransferTZKT) => {
    const resultTzktTx = operations.get(result.transactionId) ?? {
      id: result.transactionId,
      hash: "",
      status: "applied",
      counter: 0
    }

    const transferDTO: TransferDTO = {
      indexed_time: resultTzktTx.id,
      network: network,
      contract: result.token.contract.address,
      initiator: "",
      hash: resultTzktTx.hash,
      status: resultTzktTx.status,
      timestamp: result.timestamp,
      level: result.level,
      from: result.from.address,
      to: result.to.address,
      token_id: parseInt(result.token.tokenId),
      amount: result.amount,
      counter: resultTzktTx.counter,
      token: {
        contract: result.token.contract.address,
        network: network,
        token_id: parseInt(result.token.tokenId),
        symbol: result.token.metadata?.symbol || "",
        name: result.token.metadata?.name || "",
        decimals: parseInt(result.token.metadata?.decimals || "0")
      },
      alias: result.token.metadata?.name || "",
      to_alias: ""
    }

    return transferDTO
  })

  const result: TransfersDTO = {
    transfers: transfers,
    total: transfers.length
  }

  return result.transfers
}
