import { Network } from "services/beacon"
import { EnvKey, getEnv } from "services/config"
import { Approval, CouncilAction, CouncilState, PendingAction, actionId } from "."

// Where approvals are kept until there are enough of them. The backend shares them between members; this browser and
// a link that members can pass around work without it. None of these is trusted: every approval is checked against the
// member keys on chain before it counts.

const apiUrl = (network: Network, council: string) =>
  `${getEnv(EnvKey.REACT_APP_LITE_API_URL)}/council/${network}/${council}/approvals`

const storageKey = (network: Network, council: string) => `councilApprovals:${network}:${council}`

export const isApproval = (a: any): a is Approval =>
  !!a &&
  Number.isInteger(a.counter) &&
  typeof a.key === "string" &&
  typeof a.signature === "string" &&
  isAction(a.action)

const isAction = (a: any): a is CouncilAction =>
  !!a &&
  ((a.type === "veto" &&
    typeof a.dao === "string" &&
    Array.isArray(a.proposals) &&
    a.proposals.length > 0 &&
    a.proposals.every((p: any) => typeof p === "string" && /^[0-9a-f]+$/.test(p))) ||
    (a.type === "members" &&
      Number.isInteger(a.threshold) &&
      Array.isArray(a.keys) &&
      a.keys.every((k: any) => typeof k === "string")))

const approvalId = (a: Approval) => `${a.counter}:${a.key}:${actionId(a.action)}`

export const mergeApprovals = (...lists: Approval[][]): Approval[] => {
  const merged = new Map<string, Approval>()
  lists.flat().forEach(a => merged.set(approvalId(a), a))
  return Array.from(merged.values())
}

export const loadLocalApprovals = (network: Network, council: string): Approval[] => {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey(network, council)) || "[]")
    return Array.isArray(saved) ? saved.filter(isApproval) : []
  } catch {
    return []
  }
}

// Approvals of the previous action are kept too, so the page can say why they stopped counting.
export const saveLocalApprovals = (network: Network, council: CouncilState, approvals: Approval[]) => {
  const kept = mergeApprovals(loadLocalApprovals(network, council.address), approvals).filter(
    a => a.counter >= council.counter - 1
  )
  localStorage.setItem(storageKey(network, council.address), JSON.stringify(kept))
}

export const fetchApprovals = async (network: Network, council: string): Promise<Approval[]> => {
  const res = await fetch(apiUrl(network, council))
  if (!res.ok) {
    throw new Error(`Could not load the council's approvals (${res.status})`)
  }
  const body = await res.json()
  return Array.isArray(body?.approvals) ? body.approvals.filter(isApproval) : []
}

export const publishApproval = async (network: Network, council: string, approval: Approval) => {
  const res = await fetch(apiUrl(network, council), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(approval)
  })
  if (!res.ok) {
    throw new Error(`Could not share the approval (${res.status})`)
  }
}

const LINK_PARAM = "approvals"

const toBase64Url = (s: string) => btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
const fromBase64Url = (s: string) => atob(s.replace(/-/g, "+").replace(/_/g, "/"))

// The approvals travel after the #, which browsers do not send to any server.
export const approvalsLink = (pageUrl: string, counter: number, pending: PendingAction) =>
  `${pageUrl}#${LINK_PARAM}=${toBase64Url(
    JSON.stringify({ c: counter, a: pending.action, s: Array.from(pending.signatures.entries()) })
  )}`

export const approvalsFromHash = (hash: string): Approval[] => {
  const encoded = new URLSearchParams(hash.replace(/^#/, "")).get(LINK_PARAM)
  if (!encoded) {
    return []
  }
  try {
    const { c, a, s } = JSON.parse(fromBase64Url(encoded))
    return (Array.isArray(s) ? s : [])
      .map((entry: any) => ({ counter: c, action: a, key: entry?.[0], signature: entry?.[1] }))
      .filter(isApproval)
  } catch {
    return []
  }
}
