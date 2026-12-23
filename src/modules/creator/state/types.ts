import { Token } from "models/Token"

// "council": a guardian council (multisig) is created with the DAO. "contract": an existing contract. "none": no veto.
export type GuardianMode = "council" | "contract" | "none"

export type GuardianCouncilSettings = {
  // Wallet addresses or public keys
  members: string[]
  approvals: number
}

export type OrgSettings = {
  guardianMode?: GuardianMode
  name: string
  symbol: string
  description: string
  administrator: string
  guardian: string
  governanceToken: {
    address: string
    tokenId: string
    tokenMetadata?: Token
  }
}

export type QuorumSettings = {
  quorumThreshold: number
  minQuorumAmount: number
  maxQuorumAmount: number
  quorumChange: number
  quorumMaxChange: number
}

export type VotingSettings = {
  proposeStakeRequired: string
  returnedTokenPercentage: number
  minXtzAmount: number
  maxXtzAmount: number

  votingBlocks: number
  proposalFlushBlocks: number
  proposalExpiryBlocks: number

  votingBlocksDay?: number
  votingBlocksHours?: number
  votingBlocksMinutes?: number

  proposalFlushBlocksDay?: number
  proposalFlushBlocksHours?: number
  proposalFlushBlocksMinutes?: number

  proposalExpiryBlocksDay?: number
  proposalExpiryBlocksHours?: number
  proposalExpiryBlocksMinutes?: number
}

export interface MigrationParams {
  template: DAOTemplate
  guardianCouncil?: GuardianCouncilSettings
  orgSettings: OrgSettings
  votingSettings: VotingSettings
  quorumSettings: QuorumSettings
}

export type Settings = OrgSettings | VotingSettings | QuorumSettings

export type ErrorValues<T> = Partial<Record<keyof T, string>>

export interface NavigationBarProps {
  back?: {
    text: string
    handler: () => void
  }
  next?: {
    text: string
    disabled?: boolean
    handler: () => void
  }
}

export type DAOTemplate = "lambda" | "lite" | "lambda-etherlink"

type DeploymentStatus = {
  deploying: boolean
  successful: boolean
  contract?: string
}

export type CreatorState = {
  data: MigrationParams
  deploymentStatus: DeploymentStatus
} & NavigationBarProps

export enum StepperIndex {
  SELECT_TEMPLATE,
  CONFIGURE_TEMPLATE,
  REVIEW_INFORMATION,
  LAUNCH_ORGANIZATION
}

export interface StepInfo {
  title: string
  index: number
  path: string
}

function updateNavigationBar(props: NavigationBarProps) {
  return <const>{
    type: ActionTypes.UPDATE_NAVIGATION_BAR,
    ...props
  }
}

function updateOrgSettings(org: OrgSettings) {
  return <const>{
    type: ActionTypes.UPDATE_ORGANIZATION_SETTINGS,
    org
  }
}

function updateVotingSettings(voting: VotingSettings) {
  return <const>{
    type: ActionTypes.UPDATE_VOTING_SETTINGS,
    voting
  }
}

function updateTemplate(template: DAOTemplate) {
  return <const>{
    type: ActionTypes.UPDATE_TEMPLATE,
    template
  }
}

function updateQuorumSettings(quorum: QuorumSettings) {
  return <const>{
    type: ActionTypes.UPDATE_QUORUM_SETTINGS,
    quorum
  }
}

function updateDeploymentStatus({ deploying, contract }: DeploymentStatus) {
  return <const>{
    type: ActionTypes.UPDATE_DEPLOYMENT_STATUS,
    status: { deploying, contract }
  }
}

function updateGuardianCouncil(council: GuardianCouncilSettings) {
  return <const>{
    type: ActionTypes.UPDATE_GUARDIAN_COUNCIL,
    council
  }
}

function clearCache() {
  return <const>{
    type: ActionTypes.CLEAR_CACHE
  }
}

export type CreatorAction = ReturnType<
  | typeof updateNavigationBar
  | typeof updateOrgSettings
  | typeof updateVotingSettings
  | typeof updateQuorumSettings
  | typeof updateDeploymentStatus
  | typeof clearCache
  | typeof updateTemplate
  | typeof updateGuardianCouncil
>

export enum ActionTypes {
  UPDATE_NAVIGATION_BAR = "UPDATE_NAVIGATION_BAR",
  UPDATE_VOTING_SETTINGS = "UPDATE_VOTING_SETTINGS",
  UPDATE_TEMPLATE = "UPDATE_TEMPLATE",
  UPDATE_QUORUM_SETTINGS = "UPDATE_QUORUM_SETTINGS",
  UPDATE_ORGANIZATION_SETTINGS = "UPDATE_ORGANIZATION_SETTINGS",
  UPDATE_DEPLOYMENT_STATUS = "UPDATE_DEPLOYMENT_STATUS",
  UPDATE_GUARDIAN_COUNCIL = "UPDATE_GUARDIAN_COUNCIL",
  CLEAR_CACHE = "CLEAR_CACHE"
}
export interface TokenHolder {
  address: string
  balance: number
  name?: string
}
