import { decodeRegistryDiff } from "../registryDiff"

// Taken from a registry proposal made in the app (key "dd43543245", value "gregwee55").
describe("decodeRegistryDiff", () => {
  it("reads a set, with the value wrapped in Some", () => {
    expect(decodeRegistryDiff([["64643433353433323435", { Some: "677265677765653535" }]])).toEqual([
      { key: "dd43543245", value: "gregwee55" }
    ])
  })

  it("reads a removal as a null value", () => {
    expect(decodeRegistryDiff([["64643433353433323435", null]])).toEqual([{ key: "dd43543245", value: null }])
  })
})
