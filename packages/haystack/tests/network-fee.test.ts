import { describe, it, expect, beforeEach, vi } from 'vitest'
import { RouterClient } from '../src/client'
import { toSwapNetworkFee } from '../src/network-fee'
import type { FetchQuoteResponse } from '../src/types'

vi.mock('../src/utils', () => ({
  request: vi.fn(),
  HTTPError: class HTTPError extends Error {},
}))

describe('network fee on quotes', () => {
  let client: RouterClient
  let mockRequest: ReturnType<typeof vi.fn>

  const quoteResponse: Partial<FetchQuoteResponse> = {
    fromASAID: 0,
    toASAID: 31566704,
    quote: 5_000_000,
    type: 'fixed-input',
    route: [],
    txnPayload: { iv: 'test-iv', data: 'test-data' },
    requiredAppOptIns: [],
    networkFee: 128_000,
    networkFeeBreakdown: { fees: 18_000, funding: 10_000, optIns: 100_000 },
  }

  beforeEach(async () => {
    client = new RouterClient({ apiKey: 'test-api-key' })
    const requestModule = vi.mocked(await import('../src/utils'), {
      partial: true,
    })
    mockRequest = requestModule.request as ReturnType<typeof vi.fn>
    mockRequest.mockReset()
  })

  it('passes the raw network fee through fetchQuote', async () => {
    mockRequest.mockResolvedValue(quoteResponse)

    const raw = await client.fetchQuote({
      fromASAID: 0,
      toASAID: 31566704,
      amount: 1_000_000,
    })

    expect(raw.networkFee).toBe(128_000)
    expect(raw.networkFeeBreakdown).toEqual({
      fees: 18_000,
      funding: 10_000,
      optIns: 100_000,
    })
  })

  it('normalizes the network fee in newQuote', async () => {
    mockRequest.mockResolvedValue(quoteResponse)

    const quote = await client.newQuote({
      fromASAID: 0,
      toASAID: 31566704,
      amount: 1_000_000,
    })

    expect(quote.networkFee).toBe(128_000n)
    expect(quote.networkFeeBreakdown).toEqual({
      fees: 18_000n,
      funding: 10_000n,
      optIns: 100_000n,
    })
  })

  it('leaves the network fee undefined when the router omits it', async () => {
    mockRequest.mockResolvedValue({
      ...quoteResponse,
      networkFee: undefined,
      networkFeeBreakdown: undefined,
    })

    const quote = await client.newQuote({
      fromASAID: 0,
      toASAID: 31566704,
      amount: 1_000_000,
    })

    expect(quote.networkFee).toBeUndefined()
    expect(quote.networkFeeBreakdown).toBeUndefined()
  })

  it('normalizes a raw quote the composer hands its middleware', () => {
    expect(toSwapNetworkFee(quoteResponse)).toEqual({
      networkFee: 128_000n,
      networkFeeBreakdown: {
        fees: 18_000n,
        funding: 10_000n,
        optIns: 100_000n,
      },
    })
    expect(toSwapNetworkFee({})).toEqual({
      networkFee: undefined,
      networkFeeBreakdown: undefined,
    })
  })
})
