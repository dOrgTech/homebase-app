import { Parser, Expr } from "@taquito/michel-codec"

// A guardian council is a second DAO of the same contract, one token per member, short cycles. It is the main DAO's
// guardian, so it can drop any main-DAO proposal by passing a veto. The main DAO is admin and minter of the council
// token and adds members by proposal.

export const VETO_HANDLER = "veto_proposal"
// Start of every council's description; with being another DAO's guardian, it marks a DAO as a council.
export const COUNCIL_DESCRIPTION_PREFIX = "Guardian council of "
export const SEATS_HANDLER = "guardian_seats_proposal"

// Council token: 6 decimals, exactly one token per member.
export const COUNCIL_TOKEN_DECIMALS = 6
export const COUNCIL_SEAT_UNITS = 1_000_000
// Proposing a veto stakes the smallest unit, so the proposer still votes with the rest of their seat.
export const COUNCIL_PROPOSAL_STAKE = "0.000001"

export interface ExtraHandler {
  name: string
  code: string
  check: string
}

// Argument: pack (pair address bytes) = (DAO to act on, key of the proposal to drop).
// Emits <DAO>%drop_proposal(key). The council DAO is the sender, so the guardian check in the main DAO passes.
export const vetoHandler: ExtraHandler = {
  name: VETO_HANDLER,
  code: `{ UNPAIR ; SWAP ; DROP ; UNPAIR ; SWAP ; UNPACK (pair address bytes) ;
           IF_NONE { PUSH string "BAD_VETO_ARG" ; FAILWITH } {} ;
           UNPAIR ; CONTRACT %drop_proposal bytes ; IF_NONE { PUSH string "NOT_A_DAO" ; FAILWITH } {} ;
           PUSH mutez 0 ; DIG 2 ; TRANSFER_TOKENS ; NIL operation ; SWAP ; CONS ;
           SWAP ; NONE address ; PAIR ; PAIR }`,
  check: `{ CAR ; UNPACK (pair address bytes) ; IF_NONE { PUSH string "BAD_VETO_ARG" ; FAILWITH } { DROP } ; UNIT }`
}

// Argument: pack (pair address (list (pair address nat))) = (council token, [(new member, amount)]).
// Emits <token>%mint_tokens. Works once the main DAO is the token's minter.
export const seatsHandler: ExtraHandler = {
  name: SEATS_HANDLER,
  code: `{ UNPAIR ; SWAP ; DROP ; UNPAIR ; SWAP ; UNPACK (pair address (list (pair address nat))) ;
           IF_NONE { PUSH string "BAD_SEATS_ARG" ; FAILWITH } {} ;
           UNPAIR ; CONTRACT %mint_tokens (list (pair address nat)) ; IF_NONE { PUSH string "NOT_A_TOKEN" ; FAILWITH } {} ;
           PUSH mutez 0 ; DIG 2 ; TRANSFER_TOKENS ; NIL operation ; SWAP ; CONS ;
           SWAP ; NONE address ; PAIR ; PAIR }`,
  check: `{ CAR ; UNPACK (pair address (list (pair address nat))) ; IF_NONE { PUSH string "BAD_SEATS_ARG" ; FAILWITH } { DROP } ; UNIT }`
}

interface MichelineNode {
  prim?: string
  args?: Micheline[]
  string?: string
}
type Micheline = MichelineNode | Micheline[]

const keyOf = (n: Micheline) =>
  Array.isArray(n) ? "" : n.args?.[0] && !Array.isArray(n.args[0]) ? (n.args[0].string ?? "") : ""

const isHandlerMap = (n: Micheline[]) =>
  n.length > 0 && n.every(e => !Array.isArray(e) && e.prim === "Elt") && n.some(e => keyOf(e) === "transfer_proposal")

// Adds handlers to the handler map of a storage produced by the storage builder. Map literals must stay sorted by key.
export const withExtraHandlers = (storage: string, handlers: ExtraHandler[]): Expr => {
  const parser = new Parser()
  const parse = (s: string) => parser.parseMichelineExpression(s) as unknown as Micheline
  const parsed = parse(storage)
  if (!parsed) {
    throw new Error("Could not parse the DAO storage")
  }
  let found = false
  const walk = (n: Micheline): Micheline => {
    if (Array.isArray(n)) {
      if (!isHandlerMap(n)) {
        return n.map(walk)
      }
      found = true
      const added: Micheline[] = handlers.map(h => ({
        prim: "Elt",
        args: [
          { string: h.name },
          { prim: "Pair", args: [{ prim: "Pair", args: [parse(h.code), parse(h.check)] }, { prim: "True" }] }
        ]
      }))
      return [...n, ...added].sort((a, b) => (keyOf(a) < keyOf(b) ? -1 : 1))
    }
    return n.args ? { ...n, args: n.args.map(walk) } : n
  }
  const result = walk(parsed)
  if (!found) {
    throw new Error("Could not find the handler map in the DAO storage")
  }
  return result as unknown as Expr
}

// Quorum (percent of deposited tokens) that M of N seats reach and M - 1 do not. The proposer votes with one unit less.
export const councilQuorumPercent = (approvals: number, members: number) => {
  const seat = COUNCIL_SEAT_UNITS
  const withM = (approvals * seat - 1) / (members * seat)
  return Math.floor(withM * 100)
}

export const MAX_COUNCIL_MEMBERS = 50

// TzKT code hashes, the same on every network: the DAO contract the app deploys (every Homebase DAO on mainnet runs it)
// and the token contract it deploys for council seats. A council on other code could hide a way around these checks.
export const DAO_CODE_HASH = -817002492
export const COUNCIL_TOKEN_CODE_HASH = 2085366291

// The contract needs the execution delay to be longer than two periods; a short margin keeps a veto fast.
export const councilTimings = (periodMinutes: number, blockTimeSeconds: number) => {
  const period = Math.max(1, Math.round((periodMinutes * 60) / blockTimeSeconds))
  const margin = Math.max(1, Math.round(period / 10))
  return {
    votingBlocks: period,
    proposalFlushBlocks: margin,
    proposalExpiryBlocks: period
  }
}
