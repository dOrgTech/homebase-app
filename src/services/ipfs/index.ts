// ipfs.io and dweb.link no longer serve files (HTTP 429, "switching to a service worker gateway only").
// Media tries these in order and moves to the next one when a file fails to load.
export const IPFS_GATEWAYS = ["https://ipfs.filebase.io/ipfs", "https://gateway.pinata.cloud/ipfs"]

export const IPFS_GATEWAY_URI = IPFS_GATEWAYS[0]
