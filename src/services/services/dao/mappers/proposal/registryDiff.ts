// Registry edits in a lambda DAO proposal: registry_diff is a list of (key, option value), both stored
// as hex text. Kept free of Taquito imports so it can be unit tested.

// One registry change of a proposal; a null value removes the key.
export interface RegistryChange {
  key: string
  value: string | null
}

const hexToText = (hex: string) => Buffer.from(hex, "hex").toString("utf8")

// Taquito returns the option as { Some: value }; reading it as a plain string threw, so these
// proposals showed no changes.
export const decodeRegistryDiff = (registryDiff: any[]): RegistryChange[] =>
  registryDiff.map(item => {
    const option = item[1]
    const raw = option && typeof option === "object" ? option.Some : option
    return {
      key: hexToText(item[0]),
      value: typeof raw === "string" ? hexToText(raw) : null
    }
  })
