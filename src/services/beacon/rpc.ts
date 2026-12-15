import {
  HttpBackend,
  HttpRequestFailed,
  HttpResponseError,
  HttpTimeoutError,
  HttpRequestOptions
} from "@taquito/http-utils"
import { RpcClient, RpcClientCache } from "@taquito/rpc"

// A node can keep answering while its head stops moving, so a head older than this counts as down.
const MAX_HEAD_AGE_MS = 5 * 60 * 1000
const RECHECK_INTERVAL_MS = 60 * 1000
const HEALTH_TIMEOUT_MS = 5000

const isUnreachable = (error: unknown) =>
  error instanceof HttpRequestFailed ||
  error instanceof HttpTimeoutError ||
  (error instanceof HttpResponseError && [502, 503, 504].includes(error.status))

// Sends every request to the first node in the list whose head is current. Requests are written
// against the first URL and rewritten to the active one; a node that fails to answer is skipped
// for the rest of that request.
export class FailoverHttpBackend extends HttpBackend {
  private active = 0
  private checkedAt = 0
  private check?: Promise<void>

  constructor(private readonly urls: string[]) {
    super()
  }

  get activeUrl() {
    return this.urls[this.active]
  }

  private async headAge(url: string) {
    const header = await super.createRequest<{ timestamp: string }>({
      url: `${url}/chains/main/blocks/head/header`,
      method: "GET",
      timeout: HEALTH_TIMEOUT_MS
    })
    return Date.now() - new Date(header.timestamp).getTime()
  }

  private async selectNode() {
    const ages = await Promise.all(this.urls.map(url => this.headAge(url).catch(() => Infinity)))
    const current = ages.findIndex(age => age < MAX_HEAD_AGE_MS)
    if (current !== -1) {
      this.active = current
    } else if (Number.isFinite(Math.min(...ages))) {
      this.active = ages.indexOf(Math.min(...ages))
    }
    this.checkedAt = Date.now()
  }

  // The first request waits for the check; later checks run in the background.
  private async ensureChecked() {
    if (Date.now() - this.checkedAt < RECHECK_INTERVAL_MS) return
    if (!this.check) {
      this.check = this.selectNode().finally(() => (this.check = undefined))
    }
    if (this.checkedAt === 0) await this.check
  }

  private async withFailover<T>(options: HttpRequestOptions, send: (options: HttpRequestOptions) => Promise<T>) {
    await this.ensureChecked()
    const base = this.urls[0]
    const path = options.url.startsWith(base) ? options.url.slice(base.length) : undefined
    if (path === undefined) return send(options)

    const order = [this.active, ...this.urls.keys()].filter((index, position, all) => all.indexOf(index) === position)
    let lastError: unknown
    for (const index of order) {
      try {
        const result = await send({ ...options, url: this.urls[index] + path })
        this.active = index
        return result
      } catch (error) {
        if (options.signal?.aborted || !isUnreachable(error)) throw error
        lastError = error
      }
    }
    throw lastError
  }

  createRequest<T>(options: HttpRequestOptions, data?: object | string): Promise<T> {
    return this.withFailover(options, request => super.createRequest<T>(request, data))
  }

  createRequestBytes(options: HttpRequestOptions, maxResponseBytes: number): Promise<Uint8Array> {
    return this.withFailover(options, request => super.createRequestBytes(request, maxResponseBytes))
  }
}

const clients = new Map<string, RpcClientCache>()

// One client per node list, so every toolkit for a network shares the same health state and cache.
export const createRpcClient = (urls: string[]) => {
  const key = urls.join(" ")
  let client = clients.get(key)
  if (!client) {
    client = new RpcClientCache(new RpcClient(urls[0], "main", new FailoverHttpBackend(urls)))
    clients.set(key, client)
  }
  return client
}
