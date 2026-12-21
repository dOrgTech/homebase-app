import { validateContractAddress } from "@taquito/utils"
import { BURN_ADDRESS } from "./addresses"

// The contract only lets the guardian drop a proposal when the guardian is a contract
// (SENDER must differ from SOURCE), so a wallet guardian can never drop anything.
// A DAO that wants no veto gets the burn address as guardian.
export const NO_GUARDIAN_ADDRESS = BURN_ADDRESS

export const isNoGuardian = (address?: string) => address === NO_GUARDIAN_ADDRESS

export const isContractAddress = (address?: string) => !!address && validateContractAddress(address) === 3

export const guardianAddressError = (address?: string) => {
  if (isNoGuardian(address)) {
    return undefined
  }
  if (!address) {
    return "Enter a guardian contract, or choose No guardian"
  }
  if (!isContractAddress(address)) {
    return "Must be a contract address (KT1...). A wallet cannot drop proposals"
  }
  return undefined
}
