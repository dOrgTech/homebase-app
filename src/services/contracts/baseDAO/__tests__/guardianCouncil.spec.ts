import fs from "fs"
import path from "path"
import {
  councilQuorumPercent,
  councilTimings,
  seatsHandler,
  vetoHandler,
  withExtraHandlers,
  VETO_HANDLER,
  SEATS_HANDLER
} from "../guardianCouncil"

// Storage as returned by the storage builder for a lambda DAO
const storage = fs.readFileSync(path.join(__dirname, "fixtures", "lambdaStorage.tz"), "utf8")

const handlerNames = (expr: unknown): string[] => {
  const names: string[] = []
  const walk = (n: any) => {
    if (Array.isArray(n)) {
      if (n.length && n.every(e => e.prim === "Elt") && n.some(e => e.args[0].string === "transfer_proposal")) {
        n.forEach(e => names.push(e.args[0].string))
        return
      }
      n.forEach(walk)
    } else if (n && n.args) n.args.forEach(walk)
  }
  walk(expr)
  return names
}

describe("withExtraHandlers", () => {
  it("adds the veto handler and keeps the handler map sorted", () => {
    const names = handlerNames(withExtraHandlers(storage, [vetoHandler]))
    expect(names).toContain(VETO_HANDLER)
    expect(names).toEqual([...names].sort())
    expect(names).toHaveLength(6)
  })

  it("adds the seats handler between the existing ones", () => {
    const names = handlerNames(withExtraHandlers(storage, [seatsHandler]))
    expect(names.indexOf(SEATS_HANDLER)).toBe(names.indexOf("configuration_proposal") + 1)
  })

  it("refuses a storage without a handler map", () => {
    expect(() => withExtraHandlers("(Pair 1 2)", [vetoHandler])).toThrow()
  })
})

describe("councilQuorumPercent", () => {
  it.each([
    [2, 3],
    [3, 5],
    [1, 1],
    [5, 5],
    [1, 4],
    [26, 50]
  ])("%i of %i members reach it and one fewer does not", (m, n) => {
    const q = councilQuorumPercent(m, n)
    const seat = 1_000_000
    const reach = (votes: number) => Math.floor((votes * 1_000_000) / (n * seat)) >= q * 10_000
    expect(reach(m * seat - 1)).toBe(true) // the proposer votes with one unit less
    expect(reach((m - 1) * seat)).toBe(false)
  })
})

describe("councilTimings", () => {
  it("turns minutes into blocks, with the execution delay over two periods", () => {
    expect(councilTimings(5, 6)).toEqual({ votingBlocks: 50, proposalFlushBlocks: 5, proposalExpiryBlocks: 50 })
  })
})
