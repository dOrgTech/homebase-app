import { Parser } from "@taquito/michel-codec"
import { PrefixV2, b58DecodeAndCheckPrefix, b58Encode } from "@taquito/utils"
import {
  Approval,
  CouncilAction,
  CouncilState,
  actionId,
  approvalPayload,
  councilFormErrors,
  councilOrigination,
  councilProblems,
  isValidApproval,
  keyAddress,
  mainArgument,
  memberInputError,
  memberKeys,
  pendingActions
} from ".."
import { multisigCode } from "../code"
import { approvalsFromHash, approvalsLink, mergeApprovals } from "../approvals"

// Keys and signatures of throwaway wallets (tz1, tz2, tz3). The payload bytes were packed by a Tezos node.
const CHAIN = "NetXdQprcVkpaWU"
const COUNCIL = "KT1Tf9sWqKBsrm8TMgxCDfHqDsoFYU3uGS9U"
const DAO = "KT1VQeVhy7tsaQmo1U4WXTYzPp3ywmPB8FC2"
const KEYS = [
  "edpkuhEcwoLysLvodRxQLzuM3AVZvCuT6koVkUahS53mNBdE8LbuGo",
  "sppk7ZtgF3p3Nh7YThLgknwxfsm8bWsy8AAy9ASFjkRUWnjnfdjRWAU",
  "p2pk65FQSML249QR9iNoeBMtyj3CHPbup26t24yUvKH92rYXMN8ppDQ"
]
const ADDRESSES = [
  "tz1c8PEDNfj6UxoQM2XCyfTHM5KbGGgoqDrH",
  "tz2UahS9YSVKUxvbsNGWcLnAG1P8MDBuk625",
  "tz3QYNjM8Tjyfzgn9McrTWDF7QYmNaAW6K1p"
]
const SIGNATURES = [
  "edsigtxtVnLRPSXNrfagS3XVTTe5RFUutZS7Sj2Bf13SweuN5BJeYFN2ypfihc8ShMTik8iW5sp2MdbMYL5oG3aHuuudL93FsVK",
  "spsig1XM8p8ye9m9JzSJdkbh1wVUAmqMgaPo21zSRZBBQQXktR9uypB5QNd5GKgeVHjKq1HamJTWMd5mVBUgnuDfCwRCLnGLK6r",
  "p2sigULHDVDzat7p15JJ9MottTX7aHjyXN9xiViHSS2LwuKD6XoDDebAaQfBnX28LHXqiEAQSL7chYhXrTj186msMEBG16jrm7"
]
const VETO_BYTES =
  "05070707070a000000047a06a7700a0000001601d13eac831b95a24689fc8cc3ba948d0546831b9b0007070007050502000000ec0320053d036d0743036e0a0000002301e4709483418e70cb780a9d44567b38449bb1a17d0064726f705f70726f706f73616c05550369072f0200000004034f032702000000000743036a0000074303690a00000020abababababababababababababababababababababababababababababababab034d031b0743036e0a0000002301e4709483418e70cb780a9d44567b38449bb1a17d0064726f705f70726f706f73616c05550369072f0200000004034f032702000000000743036a0000074303690a00000020cdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcd034d031b"
const MEMBERS_BYTES =
  "05070707070a000000047a06a7700a0000001601d13eac831b95a24689fc8cc3ba948d0546831b9b000707000705080707000202000000740a00000021008a88e3dd7409f195fd52db2d3cba5d72ca6709bf1d94121bf3748801b40f6f5c0a0000002201024d4b6cd1361032ca9bd2aeb9d900aa4d45d9ead80ac9423374c451a7254d07660a000000220202591ab771ebbcfd6d9cb9094d106528add1a69d44c2c1f627f089ec58b9c61adf"

const A = "ab".repeat(32)
const B = "cd".repeat(32)
const veto: CouncilAction = { type: "veto", dao: DAO, proposals: [B, A] }
const council: CouncilState = { address: COUNCIL, counter: 7, threshold: 2, keys: KEYS }
const approval = (i: number, over: Partial<Approval> = {}): Approval => ({
  counter: 7,
  action: veto,
  key: KEYS[i],
  signature: SIGNATURES[i],
  ...over
})

describe("approvalPayload", () => {
  it("matches the bytes a node packs, whatever order the proposals were picked in", () => {
    expect(approvalPayload(CHAIN, COUNCIL, 7, veto)).toBe(VETO_BYTES)
    expect(approvalPayload(CHAIN, COUNCIL, 7, { type: "veto", dao: DAO, proposals: [A, B, A] })).toBe(VETO_BYTES)
    expect(approvalPayload(CHAIN, COUNCIL, 7, { type: "members", threshold: 2, keys: KEYS })).toBe(MEMBERS_BYTES)
  })
})

describe("isValidApproval", () => {
  it("accepts tz1, tz2 and tz3 members", () => {
    expect([0, 1, 2].map(i => isValidApproval(CHAIN, council, approval(i)))).toEqual([true, true, true])
  })

  it("accepts signatures written with the generic prefix, as some wallets return them", () => {
    const [bytes] = b58DecodeAndCheckPrefix(SIGNATURES[1])
    const generic = b58Encode(bytes, PrefixV2.GenericSignature)
    expect(isValidApproval(CHAIN, council, approval(1, { signature: generic }))).toBe(true)
  })

  it("rejects a signature given for anything else", () => {
    const other = (over: Partial<Approval>) => isValidApproval(CHAIN, council, approval(0, over))
    expect(other({ counter: 8 })).toBe(false)
    expect(other({ action: { type: "veto", dao: DAO, proposals: [A] } })).toBe(false)
    expect(other({ action: { type: "veto", dao: COUNCIL, proposals: [A, B] } })).toBe(false)
    expect(other({ key: KEYS[1] })).toBe(false)
    expect(other({ signature: SIGNATURES[1] })).toBe(false)
    expect(other({ signature: "nonsense" })).toBe(false)
    expect(isValidApproval("NetXsqzbfFenSTS", council, approval(0))).toBe(false)
    expect(isValidApproval(CHAIN, { ...council, address: DAO }, approval(0))).toBe(false)
  })

  it("rejects someone who is not a member", () => {
    expect(isValidApproval(CHAIN, { ...council, keys: KEYS.slice(1) }, approval(0))).toBe(false)
  })
})

describe("pendingActions", () => {
  it("counts each member once, and only approvals for the current counter", () => {
    const [one] = pendingActions(council, [approval(0), approval(0), approval(1, { counter: 6 })])
    expect(one.signatures.size).toBe(1)
    expect(one.ready).toBe(false)
    const [two] = pendingActions(council, [approval(0), approval(2)])
    expect(two.ready).toBe(true)
  })

  it("does not add up approvals of different actions", () => {
    const single: CouncilAction = { type: "veto", dao: DAO, proposals: [A] }
    const pending = pendingActions(council, [approval(0), approval(1, { action: single })])
    expect(pending.map(p => p.signatures.size)).toEqual([1, 1])
  })
})

describe("mainArgument", () => {
  it("puts signatures in the order of the council's keys, with gaps for the others", () => {
    const [pending] = pendingActions(council, [approval(2), approval(0)])
    const argument = mainArgument(council, pending) as any
    expect(argument.args[0].args[0]).toEqual({ int: "7" })
    expect(argument.args[1]).toEqual([
      { prim: "Some", args: [{ string: SIGNATURES[0] }] },
      { prim: "None" },
      { prim: "Some", args: [{ string: SIGNATURES[2] }] }
    ])
  })
})

describe("councils that must not be created", () => {
  it("names duplicate members and unusable thresholds, which the contract accepts", () => {
    expect(councilProblems({ threshold: 2, keys: KEYS })).toEqual([])
    expect(councilProblems({ threshold: 2, keys: [KEYS[0], KEYS[0]] })).toHaveLength(1)
    expect(councilProblems({ threshold: 0, keys: KEYS })).toHaveLength(1)
    expect(councilProblems({ threshold: 4, keys: KEYS })).toHaveLength(1)
    expect(() => councilOrigination({ threshold: 2, keys: [KEYS[0], KEYS[0]] })).toThrow("more than once")
  })

  it("catches the same member entered as an address and as a public key", () => {
    expect(councilFormErrors({ members: [ADDRESSES[0], KEYS[0]], approvals: 2 }).members).toEqual([
      "",
      "Already in the list"
    ])
    expect(councilFormErrors({ members: [ADDRESSES[0], ADDRESSES[1]], approvals: 3 }).approvals).toBeDefined()
    expect(councilFormErrors({ members: ADDRESSES, approvals: 2 })).toEqual({})
  })

  it("only takes wallets that can sign", () => {
    expect(KEYS.map(keyAddress)).toEqual(ADDRESSES)
    ;[...ADDRESSES, ...KEYS].forEach(m => expect(memberInputError(m)).toBeUndefined())
    ;["", DAO, "tz4HVR6aty9KwsQFHh81C1G7gBdhxT8kuytm", "tz1nope"].forEach(m =>
      expect(memberInputError(m)).toBeDefined()
    )
  })

  it("points at the members whose key is not on chain yet", async () => {
    const getManagerKey = async (address: string) => (address === ADDRESSES[0] ? KEYS[0] : null)
    const tezos = { rpc: { getManagerKey } } as any
    expect((await memberKeys([ADDRESSES[0], KEYS[1]], tezos)).keys).toEqual([KEYS[0], KEYS[1]])
    expect((await memberKeys([ADDRESSES[0], ADDRESSES[1]], tezos)).errors?.map(Boolean)).toEqual([false, true])
  })
})

describe("approval links", () => {
  it("carry the approvals to another browser", () => {
    const [pending] = pendingActions(council, [approval(0), approval(2)])
    const link = approvalsLink("https://example.org/guardian", 7, pending)
    const received = approvalsFromHash(link.slice(link.indexOf("#")))
    expect(received.map(a => a.key)).toEqual([KEYS[0], KEYS[2]])
    expect(received.every(a => isValidApproval(CHAIN, council, a))).toBe(true)
    expect(actionId(received[0].action)).toBe(actionId(veto))
  })

  it("ignore anything malformed", () => {
    const bad = (value: unknown) => approvalsFromHash(`#approvals=${btoa(JSON.stringify(value))}`)
    expect(approvalsFromHash("")).toEqual([])
    expect(approvalsFromHash("#approvals=%%%")).toEqual([])
    expect(bad(null)).toEqual([])
    expect(bad({ c: 7, a: { type: "veto", dao: DAO, proposals: ["<b>"] }, s: [[KEYS[0], "x"]] })).toEqual([])
    expect(bad({ c: 7, a: { type: "other" }, s: [[KEYS[0], "x"]] })).toEqual([])
  })

  it("merge without duplicates", () => {
    expect(mergeApprovals([approval(0)], [approval(0), approval(1)])).toHaveLength(2)
  })
})

describe("multisigCode", () => {
  it("is a complete contract", () => {
    expect(new Parser().parseScript(multisigCode)).toHaveLength(3)
  })
})
