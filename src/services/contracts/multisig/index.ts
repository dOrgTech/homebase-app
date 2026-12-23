import { TezosToolkit } from "@taquito/taquito"
import { Expr, MichelsonData, MichelsonType, packDataBytes } from "@taquito/michel-codec"
import { getPkhfromPk, validateKeyHash, validatePublicKey, verifySignature } from "@taquito/utils"
import { multisigCode } from "./code"

// A guardian council is the standard Tezos multisig: a counter, a threshold and the members' public keys. Members sign
// an action off chain; anyone can then submit it with enough signatures. Each action uses up the current counter, so a
// signature works once, for one council, on one chain.

// TzKT's hash of the contract code, the same on every network.
export const MULTISIG_CODE_HASH = 123627838

export const MAX_COUNCIL_MEMBERS = 50

// "veto": drop proposals of a DAO this council guards. "members": replace the member list and the threshold.
export type CouncilAction =
  | { type: "veto"; dao: string; proposals: string[] }
  | { type: "members"; threshold: number; keys: string[] }

export interface CouncilState {
  address: string
  counter: number
  threshold: number
  keys: string[]
}

export interface Approval {
  counter: number
  action: CouncilAction
  // Public key of the member who signed
  key: string
  signature: string
}

const VALID = 3

export const keyAddress = (key: string) => getPkhfromPk(key)

// Two members vetoing the same proposals must sign the same bytes, whatever order they picked them in.
export const canonicalAction = (action: CouncilAction): CouncilAction =>
  action.type === "veto"
    ? { type: "veto", dao: action.dao, proposals: Array.from(new Set(action.proposals)).sort() }
    : { type: "members", threshold: action.threshold, keys: [...action.keys] }

export const actionId = (action: CouncilAction) => JSON.stringify(canonicalAction(action))

const pair = (a: Expr, b: Expr): Expr => ({ prim: "Pair", args: [a, b] }) as Expr

const dropProposal = (dao: string, key: string): Expr[] =>
  [
    { prim: "PUSH", args: [{ prim: "address" }, { string: `${dao}%drop_proposal` }] },
    { prim: "CONTRACT", args: [{ prim: "bytes" }] },
    { prim: "IF_NONE", args: [[{ prim: "UNIT" }, { prim: "FAILWITH" }], []] },
    { prim: "PUSH", args: [{ prim: "mutez" }, { int: "0" }] },
    { prim: "PUSH", args: [{ prim: "bytes" }, { bytes: key }] },
    { prim: "TRANSFER_TOKENS" },
    { prim: "CONS" }
  ] as Expr[]

// The contract's :action type. A veto is a lambda returning one drop_proposal call for each proposal.
export const actionMicheline = (action: CouncilAction): Expr => {
  const a = canonicalAction(action)
  if (a.type === "members") {
    return {
      prim: "Right",
      args: [pair({ int: String(a.threshold) }, a.keys.map(k => ({ string: k })) as Expr)]
    } as Expr
  }
  return {
    prim: "Left",
    args: [
      [
        { prim: "DROP" },
        { prim: "NIL", args: [{ prim: "operation" }] },
        ...a.proposals.flatMap(key => dropProposal(a.dao, key))
      ]
    ]
  } as Expr
}

const PAYLOAD_TYPE = {
  prim: "pair",
  args: [
    { prim: "pair", args: [{ prim: "chain_id" }, { prim: "address" }] },
    {
      prim: "pair",
      args: [
        { prim: "nat" },
        {
          prim: "or",
          args: [
            { prim: "lambda", args: [{ prim: "unit" }, { prim: "list", args: [{ prim: "operation" }] }] },
            { prim: "pair", args: [{ prim: "nat" }, { prim: "list", args: [{ prim: "key" }] }] }
          ]
        }
      ]
    }
  ]
} as MichelsonType

// The bytes a member signs, the same ones the contract packs and checks.
export const approvalPayload = (chainId: string, council: string, counter: number, action: CouncilAction): string =>
  packDataBytes(
    pair(
      pair({ string: chainId }, { string: council }),
      pair({ int: String(counter) }, actionMicheline(action))
    ) as MichelsonData,
    PAYLOAD_TYPE
  ).bytes

export const isValidApproval = (chainId: string, council: CouncilState, approval: Approval): boolean => {
  if (!council.keys.includes(approval.key)) {
    return false
  }
  try {
    const payload = approvalPayload(chainId, council.address, approval.counter, approval.action)
    return verifySignature(payload, approval.key, approval.signature)
  } catch {
    return false
  }
}

export interface PendingAction {
  id: string
  action: CouncilAction
  // Member key -> signature
  signatures: Map<string, string>
  ready: boolean
}

// Groups approvals given for the council's current counter by the action they approve.
export const pendingActions = (council: CouncilState, approvals: Approval[]): PendingAction[] => {
  const byAction = new Map<string, PendingAction>()
  approvals
    .filter(a => a.counter === council.counter && council.keys.includes(a.key))
    .forEach(a => {
      const id = actionId(a.action)
      const entry = byAction.get(id) || {
        id,
        action: canonicalAction(a.action),
        signatures: new Map<string, string>(),
        ready: false
      }
      entry.signatures.set(a.key, a.signature)
      byAction.set(id, entry)
    })
  return Array.from(byAction.values()).map(p => ({ ...p, ready: p.signatures.size >= council.threshold }))
}

// Argument of the contract's `main` entrypoint. Signatures go in the order of the council's key list, with a gap for
// every member who did not sign.
export const mainArgument = (council: CouncilState, pending: PendingAction): Expr =>
  pair(
    pair({ int: String(council.counter) }, actionMicheline(pending.action)),
    council.keys.map(k => {
      const signature = pending.signatures.get(k)
      return signature ? { prim: "Some", args: [{ string: signature }] } : { prim: "None" }
    }) as Expr
  )

export const executeAction = (council: CouncilState, pending: PendingAction, tezos: TezosToolkit) =>
  tezos.wallet
    .transfer({
      to: council.address,
      amount: 0,
      parameter: { entrypoint: "main", value: mainArgument(council, pending) as any }
    })
    .send()

// Problems with a member list that would make a council unsafe or unusable. The contract itself accepts all of them.
export const councilProblems = ({ threshold, keys }: Pick<CouncilState, "threshold" | "keys">): string[] => {
  const problems: string[] = []
  if (keys.length === 0) {
    problems.push("The council has no members")
  }
  if (new Set(keys).size !== keys.length) {
    problems.push("A member is listed more than once, so their approval counts more than once")
  }
  if (threshold < 1) {
    problems.push("No approvals are needed, so anyone can veto")
  }
  if (threshold > keys.length) {
    problems.push("More approvals are needed than there are members, so the council can never act")
  }
  return problems
}

export const councilOrigination = ({ threshold, keys }: Pick<CouncilState, "threshold" | "keys">) => {
  const [problem] = councilProblems({ threshold, keys })
  if (problem) {
    throw new Error(problem)
  }
  return {
    code: multisigCode,
    storage: { stored_counter: 0, threshold, keys }
  }
}

export const readCouncil = async (address: string, tezos: TezosToolkit): Promise<CouncilState> => {
  const contract = await tezos.contract.at(address)
  const storage = await contract.storage<any>()
  return {
    address,
    counter: Number(storage.stored_counter),
    threshold: Number(storage.threshold),
    keys: storage.keys
  }
}

const isPublicKey = (value: string) => validatePublicKey(value) === VALID

// A member is entered as a wallet address or as its public key. tz4 keys are left out: wallets do not sign with them.
export const memberInputError = (value: string): string | undefined => {
  const input = value.trim()
  if (!input) {
    return "Required"
  }
  if (input.startsWith("KT1")) {
    return "Must be a wallet. A contract cannot sign approvals"
  }
  if (input.startsWith("tz4") || input.startsWith("BLpk")) {
    return "tz4 wallets are not supported"
  }
  if (isPublicKey(input) || validateKeyHash(input) === VALID) {
    return undefined
  }
  return "Invalid address"
}

export const memberInputAddress = (value: string) =>
  isPublicKey(value.trim()) ? keyAddress(value.trim()) : value.trim()

// The public key behind a member's address. It is on chain once the wallet has made a transaction.
export const memberKey = async (value: string, tezos: TezosToolkit): Promise<string | undefined> => {
  const input = value.trim()
  if (isPublicKey(input)) {
    return input
  }
  const managerKey = await tezos.rpc.getManagerKey(input)
  const key = typeof managerKey === "string" ? managerKey : managerKey?.key
  return key || undefined
}

export const NO_KEY_ERROR = "This wallet has not made a transaction yet. Ask them to make one, or enter its public key"

// Keys of all members, or an error for each member whose key cannot be found.
export const memberKeys = async (
  members: string[],
  tezos: TezosToolkit
): Promise<{ keys: string[]; errors?: undefined } | { keys?: undefined; errors: string[] }> => {
  const found = await Promise.all(members.map(m => memberKey(m, tezos)))
  if (found.every(Boolean)) {
    return { keys: found as string[] }
  }
  return { errors: found.map(k => (k ? "" : NO_KEY_ERROR)) }
}

export interface CouncilFormErrors {
  // One entry per member, empty when that member is fine
  members?: string[]
  memberList?: string
  approvals?: string
}

export const councilFormErrors = (values: { members: string[]; approvals: number }): CouncilFormErrors => {
  const errors: CouncilFormErrors = {}
  const addresses = values.members.map(m => (memberInputError(m) ? "" : memberInputAddress(m)))
  const members = values.members.map(
    (m, i) => memberInputError(m) || (addresses.indexOf(addresses[i]) !== i ? "Already in the list" : "")
  )
  if (members.some(Boolean)) {
    errors.members = members
  }
  if (values.members.length === 0) {
    errors.memberList = "Add at least one member"
  }
  if (values.members.length > MAX_COUNCIL_MEMBERS) {
    errors.memberList = `At most ${MAX_COUNCIL_MEMBERS} members`
  }
  const approvals = Number(values.approvals)
  if (!Number.isInteger(approvals) || approvals < 1 || approvals > values.members.length) {
    errors.approvals = `Between 1 and ${Math.max(values.members.length, 1)}`
  }
  return errors
}

// Worth knowing before settling on a number of approvals.
export const approvalsAdvice = (approvals: number, members: number): string | undefined => {
  if (members > 1 && approvals === 1) {
    return "Any single member can veto on their own."
  }
  if (members > 1 && approvals === members) {
    return "If one member loses their wallet, the council can no longer act."
  }
  return undefined
}
