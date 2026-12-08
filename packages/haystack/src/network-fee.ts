/**
 * Helpers for a quote's network fee
 * @internal
 */

import type { FetchQuoteResponse, SwapNetworkFeeBreakdown } from './types'

/**
 * Normalize a quote's raw network fee and its breakdown, coercing amounts to
 * bigint (both undefined when the router doesn't report them). Both keys are
 * always set, so spread over a raw quote they replace its numbers.
 */
export function toSwapNetworkFee(
  quote: Pick<FetchQuoteResponse, 'networkFee' | 'networkFeeBreakdown'>,
): {
  networkFee: bigint | undefined
  networkFeeBreakdown: SwapNetworkFeeBreakdown | undefined
} {
  const { networkFee, networkFeeBreakdown } = quote
  return {
    networkFee: networkFee === undefined ? undefined : BigInt(networkFee),
    networkFeeBreakdown: networkFeeBreakdown && {
      fees: BigInt(networkFeeBreakdown.fees),
      funding: BigInt(networkFeeBreakdown.funding),
      optIns: BigInt(networkFeeBreakdown.optIns),
    },
  }
}
