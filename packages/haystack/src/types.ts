import type { Protocol } from './constants'
import type {
  ABIArgument,
  ABIMethod,
  Address,
  BoxReference,
  OnApplicationComplete,
  ResourceReference,
  SuggestedParams,
  TransactionSigner,
} from 'algosdk'

/**
 * Configuration parameters for initializing RouterClient
 */
export interface ConfigParams {
  /** API key for Haystack Router API (required) */
  readonly apiKey: string

  /** Base URL for the Haystack Router API (default: https://hayrouter.txnlab.dev) */
  readonly apiBaseUrl?: string

  /** Algod node URI (default: https://mainnet-api.4160.nodely.dev/) */
  readonly algodUri?: string

  /** Algod node token (can be empty string for public nodes) */
  readonly algodToken?: string

  /** Algod node port (default: 443) */
  readonly algodPort?: string | number

  /** Referrer address for fee sharing (receives 25% of swap fees) */
  readonly referrerAddress?: string

  /** Fee in basis points (default: 15 = 0.15%, max: 300 = 3.00%) */
  readonly feeBps?: number

  /** Automatically detect and add required opt-in transactions (default: false) */
  readonly autoOptIn?: boolean

  /**
   * Debug logging level (default: 'none')
   *
   * - 'none': No debug logging (default)
   * - 'info': High-level operations (quote fetched, swap created, submitted)
   * - 'debug': Detailed flow (middleware applied, validation, status transitions)
   * - 'trace': Everything including request/response payloads, transaction details
   */
  readonly debugLevel?: 'none' | 'info' | 'debug' | 'trace'
}

/**
 * Internal configuration with all required fields validated
 *
 * @internal
 */
export type Config = Omit<
  Required<ConfigParams>,
  'referrerAddress' | 'debugLevel'
> & {
  readonly referrerAddress: string | undefined
  readonly debugLevel: 'none' | 'info' | 'debug' | 'trace'
}

/**
 * Swap quote type determining which amount is fixed
 */
export type QuoteType = 'fixed-input' | 'fixed-output'

/**
 * The kind of key the swapping account signs with
 *
 * - `'ed25519'`: an ordinary Algorand account (the default)
 * - `'falcon'`: a Falcon-1024 (post-quantum) account, such as a passkey
 *   account or a Pera or Lute quantum account. Each transaction it signs costs
 *   3 fee units (0.003 ALGO) instead of 1, which the swap group's fees must
 *   cover.
 *
 * A rekeyed account signs with its auth address's key. With use-wallet, an
 * account is Falcon when `getSignatureType(account.emptySignature) === 'pqsig'`.
 */
export type SignerType = 'ed25519' | 'falcon'

/**
 * Parameters for requesting a swap quote from the Haystack Router API (raw API method)
 */
export interface FetchQuoteParams {
  /** Input asset ID */
  readonly fromASAID: bigint | number

  /** Output asset ID */
  readonly toASAID: bigint | number

  /** Amount to swap (in base units) */
  readonly amount: bigint | number

  /** Quote type (default: 'fixed-input') */
  readonly type?: QuoteType

  /** Protocols to exclude from routing (default: []) */
  readonly disabledProtocols?: readonly Protocol[]

  /** Maximum transaction group size (default: 16) */
  readonly maxGroupSize?: number

  /** Maximum depth of the route (default: 4) */
  readonly maxDepth?: number

  /** Whether to include asset opt-in transaction (overrides config.autoOptIn if set) */
  readonly optIn?: boolean

  /**
   * Address of the account that will perform the swap (required if autoOptIn is enabled)
   *
   * Sent with the quote request: a swap of a First Stage taxed token (MOOJ and
   * others) is quoted with its tax, and wrapped in First Stage's calls, only
   * when this account's holding is frozen. Without it, the swap isn't wrapped.
   */
  readonly address?: string | null

  /**
   * Slippage tolerance as a percentage (e.g., 1 for 1%), in [0, 100)
   *
   * Pass the same value you will pass to `newSwap()`. Quotes for pre-bonding
   * HayLaunch tokens use it to price the bonding curve on the amount the route
   * actually pays it; without it, those quotes overstate the output by about
   * the slippage. Other quotes ignore it.
   */
  readonly slippage?: number

  /**
   * The kind of key the swapping account signs with (default: `'ed25519'`)
   *
   * Pass `'falcon'` for a Falcon (post-quantum) account. The router then
   * includes the extra fee of every transaction it builds for the account to
   * sign, and the SwapComposer adds it for the transactions it adds (app
   * opt-ins, middleware, `addTransaction()`, `addMethodCall()`), all in the
   * fee of the swap's input transfer, which the account pays. The router
   * can't tell from the address: an unused Falcon account looks like any
   * other.
   *
   * With `fetchQuote()`, pass it to `newSwap()` too: a response from a router
   * that doesn't support it doesn't say the quote was for a Falcon signer.
   */
  readonly signerType?: SignerType

  /**
   * Formerly re-enabled Tinyman v1, which produces non-composable swap groups.
   *
   * @deprecated The router no longer supports Tinyman v1, so every route is
   * composable and this option is ignored. It will be removed in the next
   * major version.
   * @internal
   */
  readonly _allowNonComposableSwaps?: boolean
}

/**
 * Asset information from the Haystack Router API
 */
export interface Asset {
  /** Asset ID */
  readonly id: number
  /** Number of decimal places */
  readonly decimals: number
  /** Unit name */
  readonly unit_name: string
  /** Full asset name */
  readonly name: string
  /** Price in ALGO */
  readonly price_algo: number
  /** Price in USD */
  readonly price_usd: number
}

/**
 * Profit information for a swap
 */
export interface Profit {
  /** Profit amount in base units */
  readonly amount: number
  /** The asset in which profit is denominated */
  readonly asa: Asset
}

/**
 * A single step in a swap route path
 */
export interface PathElement {
  /** Protocol name and fee tier */
  readonly name: string
  /** Protocol class identifier */
  readonly class: string[][]
  /** Input asset */
  readonly in: Asset
  /** Output asset */
  readonly out: Asset
}

/**
 * A route with its percentage of the total swap amount
 */
export interface Route {
  /** Percentage of total swap amount routed through this path */
  readonly percentage: number
  /** The sequence of swaps in this route */
  readonly path: PathElement[]
}

/**
 * Quote from a specific DEX protocol
 */
export interface DexQuote {
  /** Protocol name and fee tier */
  readonly name: string
  /** Protocol class */
  readonly class: string
  /** Quoted output value */
  readonly value: number
}

/**
 * Encrypted transaction payload from the quote
 */
export interface TxnPayload {
  /** Initialization vector for decryption */
  readonly iv: string
  /** Encrypted transaction data */
  readonly data: string
}

/**
 * Bonding-curve details for a quote that buys or sells a pre-bonding HayLaunch token
 *
 * Amounts are in base units of the bonding asset.
 */
export interface LaunchQuote {
  /** `'buy'` when the launch token is the output, `'sell'` when it is the input */
  readonly side: 'buy' | 'sell'
  /** HayLaunch token number */
  readonly tokenNum: number
  /** Asset the token is bonded in (0 for ALGO) */
  readonly bondingTokenId: number
  /** Bonding asset expected to be left in the wallet after the trade */
  readonly bondingSurplus: number
  /** Bonding asset refunded when a buy completes bonding (omitted otherwise) */
  readonly refund?: number
  /** Whether a buy completes bonding (omitted otherwise) */
  readonly graduates?: boolean
}

/**
 * Normalized bonding-curve details on a SwapQuote, with amounts coerced to bigint
 */
export type SwapLaunchQuote = Omit<
  LaunchQuote,
  'bondingSurplus' | 'refund' | 'graduates'
> & {
  /** Bonding asset expected to be left in the wallet after the trade */
  readonly bondingSurplus: bigint
  /** Bonding asset refunded when a buy completes bonding (0n otherwise) */
  readonly refund: bigint
  /** Whether a buy completes bonding */
  readonly graduates: boolean
}

/**
 * First Stage taxes of a quote that swaps a First Stage taxed token (MOOJ and
 * others) out of or into a frozen holding. The router adds First Stage's own
 * calls to the swap group; don't also use a First Stage middleware.
 *
 * Amounts are in base units of that side's asset.
 */
export interface FirstStageQuote {
  /** Sell tax on the input asset (0 when the input isn't wrapped or isn't taxed) */
  readonly fromTax: number
  /** Buy tax on the output asset (0 when the output isn't wrapped or isn't taxed) */
  readonly toTax: number
  /** The sides the swap wraps in First Stage's calls when their holding is frozen */
  readonly wrapped: ('from' | 'to')[]
}

/**
 * Normalized First Stage taxes on a SwapQuote, with amounts coerced to bigint
 */
export type SwapFirstStageQuote = Omit<FirstStageQuote, 'fromTax' | 'toTax'> & {
  readonly fromTax: bigint
  readonly toTax: bigint
}

/**
 * What a quote's Order Router group costs the swapper in ALGO besides the
 * input, by what it pays for, in microAlgos. Its sum is the quote's
 * `networkFee`.
 */
export interface NetworkFeeBreakdown {
  /**
   * The group's transaction fees, which the input transfer carries, with a
   * Falcon signer's extra fee on each transaction of the group it signs
   */
  readonly fees: number
  /**
   * ALGO the group sends for pool app calls that charge their own fee
   * (AlgoFi nanoswap pools); what a skipped call doesn't use comes back
   */
  readonly funding: number
  /**
   * 0.1 ALGO for each of the route's assets the Order Router isn't opted
   * into yet, which stays with the router: a one-off cost of the first swap
   * through that asset
   */
  readonly optIns: number
}

/**
 * Normalized network fee breakdown on a SwapQuote, with amounts coerced to bigint
 */
export type SwapNetworkFeeBreakdown = {
  readonly [K in keyof NetworkFeeBreakdown]: bigint
}

/**
 * Quote response from the Haystack Router API
 */
export interface FetchQuoteResponse {
  /** The quoted output amount or input amount (depending on quote type) */
  readonly quote: string | number
  /** Profit information for the swap */
  readonly profit: Profit
  /** Baseline price without fees */
  readonly priceBaseline: number
  /** Price impact for the user */
  readonly userPriceImpact?: number
  /** Overall market price impact */
  readonly marketPriceImpact?: number
  /** USD value of input amount */
  readonly usdIn: number
  /** USD value of output amount */
  readonly usdOut: number
  /** The routing path(s) for the swap */
  readonly route: Route[]
  /** Flattened view of routing percentages by protocol */
  readonly flattenedRoute: Record<string, number>
  /** Individual quotes from each DEX */
  readonly quotes: DexQuote[]
  /** App IDs that require opt-in for this swap */
  readonly requiredAppOptIns: number[]
  /** Encrypted transaction payload for generating swap transactions */
  readonly txnPayload: TxnPayload | null
  /** Fees charged by each protocol */
  readonly protocolFees: Record<string, number>
  /** Input asset ID */
  readonly fromASAID: number
  /** Output asset ID */
  readonly toASAID: number
  /** Quote type */
  readonly type: string
  /** Performance timing data */
  readonly timing?: unknown
  /**
   * Bonding-curve details, present only when one side is a pre-bonding HayLaunch token.
   * For a buy, `quote` is launch tokens out; for a sell, it is the output asset.
   */
  readonly launch?: LaunchQuote
  /**
   * First Stage taxes, present only when the swap wraps a First Stage taxed
   * token's frozen holding. `quote` is already net of them: what the output
   * holding keeps (fixed-input), or all the input holding sends (fixed-output).
   */
  readonly firstStage?: FirstStageQuote
  /**
   * `'falcon'` when the quote was requested for a Falcon signer and the
   * router supports it. Absent otherwise, including from a router that
   * doesn't support Falcon signers yet. Whether the swap's transactions
   * include the extra fees is the execute response's `signerType`
   * ({@link FetchSwapTxnsResponse}), which `newSwap()` reads.
   */
  readonly signerType?: 'falcon'
  /**
   * What the swap's Order Router group costs the swapper in ALGO besides the
   * input, in microAlgos: the sum of `networkFeeBreakdown`. For the group
   * the router builds from this quote (its `signerType`, referrer and
   * `maxGroupSize`), without a fixed-output headroom leg; it leaves out the
   * transactions outside that group (the output and escrow opt-ins, a
   * HayLaunch curve call, a First Stage wrap). Network fees only: the
   * Haystack fee is in `quote`. Absent without a route (no quote, a
   * pre-bonding HayLaunch token traded directly for its bonding asset) and
   * from a router that doesn't report it yet.
   */
  readonly networkFee?: number
  /** `networkFee` by what it pays for */
  readonly networkFeeBreakdown?: NetworkFeeBreakdown
}

/**
 * Enhanced quote result returned by RouterClient.newQuote()
 *
 * Extends the raw API response with additional metadata and type normalization.
 */
export type SwapQuote = Omit<
  FetchQuoteResponse,
  | 'quote'
  | 'launch'
  | 'firstStage'
  | 'signerType'
  | 'networkFee'
  | 'networkFeeBreakdown'
> & {
  /**
   * The quoted output amount or input amount (coerced to bigint)
   *
   * For fixed-input swaps: This is the output amount you'll receive
   * For fixed-output swaps: This is the input amount you'll need to provide
   */
  readonly quote: bigint

  /** The original amount from the quote request (in base units) */
  readonly amount: bigint

  /** The address parameter from the quote request (if provided) */
  readonly address?: string

  /** The slippage sent with the quote request (if provided) */
  readonly slippage?: number

  /** Bonding-curve details, present only when one side is a pre-bonding HayLaunch token */
  readonly launch?: SwapLaunchQuote

  /** First Stage taxes, present only when the swap wraps a First Stage taxed token's frozen holding */
  readonly firstStage?: SwapFirstStageQuote

  /**
   * The kind of key the quote's account signs with: what `newQuote()` was
   * asked for (`'ed25519'` when nothing was), or `'falcon'` copied from a
   * `fetchQuote()` response that echoes it
   */
  readonly signerType?: SignerType

  /**
   * What the swap's Order Router group costs the swapper in ALGO besides the
   * input, in microAlgos (coerced to bigint); see
   * {@link FetchQuoteResponse.networkFee}
   */
  readonly networkFee?: bigint

  /** `networkFee` by what it pays for, in microAlgos (coerced to bigint) */
  readonly networkFeeBreakdown?: SwapNetworkFeeBreakdown

  /** Timestamp when the quote was created (in milliseconds) */
  readonly createdAt: number
}

/**
 * Transaction signature from the Haystack Router API
 */
export interface Signature {
  /** Signature type */
  readonly type: 'logic_signature' | 'secret_key'
  /** Signature data */
  readonly value: unknown
}

/**
 * Transaction data from the Haystack Router API
 */
export interface SwapTransaction {
  /** Base64-encoded transaction data */
  readonly data: string
  /** Group ID for the transaction */
  readonly group: string
  /** Logic signature blob (if applicable) */
  readonly logicSigBlob: unknown | false
  /** Signature data (false if user must sign) */
  readonly signature: Signature | false
}

/**
 * Parameters for fetching executable swap transactions
 */
export interface FetchSwapTxnsParams {
  /** Quote response from fetchQuote() or newQuote() */
  readonly quote: FetchQuoteResponse | SwapQuote

  /** Algorand address that will sign the transactions */
  readonly address: string

  /** Slippage tolerance as a percentage (e.g., 1 for 1%) */
  readonly slippage: number
}

/**
 * Request body for fetching swap transactions
 *
 * @internal
 */
export interface FetchSwapTxnsBody {
  /** Address of the account that will sign the transactions */
  readonly address: string
  /** Encrypted transaction payload from the quote */
  readonly txnPayloadJSON: TxnPayload | null
  /** Slippage tolerance as a percentage */
  readonly slippage: number
}

/**
 * Response from fetching swap transactions
 */
export interface FetchSwapTxnsResponse {
  /** Array of transaction data */
  readonly txns: SwapTransaction[]
  /**
   * `'falcon'` when the transactions' fees include a Falcon signer's extra
   * fees for every transaction the account signs. Absent otherwise, even when
   * the quote echoed `signerType` (a router mid-update can build without
   * them): a Falcon signer's group then needs them all added.
   */
  readonly signerType?: 'falcon'
}

/**
 * Bonding-curve leg of an executed pre-bonding HayLaunch swap
 */
export interface LaunchSummary {
  /** `'buy'` when the launch token was the output, `'sell'` when it was the input */
  side: 'buy' | 'sell'
  /** HayLaunch token number */
  tokenNum: bigint
  /** Transaction ID of the curve buy or sell call */
  curveTxnId: string
  /**
   * Bonding asset that went through the curve, in base units: the payment into
   * the curve on a buy, or the curve's payout on a sell. Undefined if it
   * couldn't be determined.
   */
  bondingAmount?: bigint
  /** Bonding asset refunded by a buy that completed bonding (0n otherwise) */
  refund: bigint
}

/**
 * Summary of a swap transaction group after execution
 *
 * Contains the exact input/output amounts and total transaction fees.
 * Only available after calling execute() on a SwapComposer instance.
 */
export interface SwapSummary {
  /** Input asset ID (0 for ALGO) */
  inputAssetId: bigint
  /** Output asset ID (0 for ALGO) */
  outputAssetId: bigint
  /**
   * Exact input amount in base units, from the user-signed transaction.
   * For a launch sell, the launch tokens sold. On ORDER_ROUTER v4 an ALGO
   * input also carries the ALGO that funds the router's opt-ins and pool-call
   * fees (v3, and an ASA input on v4, fund them in a separate payment).
   */
  inputAmount: bigint
  /**
   * Exact output amount received in base units: on ORDER_ROUTER v4 the
   * `delivered` field of the route call's Swap event, on v3 the inner
   * transaction. For a launch buy, the launch tokens credited by the curve.
   */
  outputAmount: bigint
  /** Quote type */
  type: QuoteType
  /** Total ALGO transaction fees in microAlgos */
  totalFees: bigint
  /** Number of transactions in the group */
  transactionCount: number
  /**
   * Transaction ID of the user-signed input transaction (payment/asset transfer).
   * For a launch sell, the curve sell call.
   */
  inputTxnId: string
  /**
   * Transaction ID of the app call containing the output transfer as an inner transaction.
   * For a launch buy, the curve buy call.
   */
  outputTxnId: string
  /** Address that sent the input asset (the user) */
  inputSender: string
  /** Address that sent the output asset to the user (the HayLaunch app on a launch buy) */
  outputSender: string
  /** Bonding-curve details, present only for a pre-bonding HayLaunch swap */
  launch?: LaunchSummary
}

/**
 * Method call to be executed as part of the swap
 */
export interface MethodCall {
  /** The ID of the smart contract to call. Set this to 0 to indicate an application creation call. */
  appID: number | bigint
  /** The method to call on the smart contract */
  method: ABIMethod
  /** The arguments to include in the method call. If omitted, no arguments will be passed to the method. */
  methodArgs?: ABIArgument[]
  /** The address of the sender of this application call */
  sender: string | Address
  /** Transactions params to use for this application call */
  suggestedParams: SuggestedParams
  /** The OnComplete action to take for this application call. If omitted, OnApplicationComplete.NoOpOC will be used. */
  onComplete?: OnApplicationComplete
  /** The approval program for this application call. Only set this if this is an application creation call, or if onComplete is OnApplicationComplete.UpdateApplicationOC */
  approvalProgram?: Uint8Array
  /** The clear program for this application call. Only set this if this is an application creation call, or if onComplete is OnApplicationComplete.UpdateApplicationOC */
  clearProgram?: Uint8Array
  /** The global integer schema size. Only set this if this is an application creation call. */
  numGlobalInts?: number
  /** The global byte slice schema size. Only set this if this is an application creation call. */
  numGlobalByteSlices?: number
  /** The local integer schema size. Only set this if this is an application creation call. */
  numLocalInts?: number
  /** The local byte slice schema size. Only set this if this is an application creation call. */
  numLocalByteSlices?: number
  /** The number of extra pages to allocate for the application's programs. Only set this if this is an application creation call. If omitted, defaults to 0. */
  extraPages?: number
  /** Array of Address strings that represent external accounts supplied to this application. If accounts are provided here, the accounts specified in the method args will appear after these. */
  appAccounts?: Array<string | Address>
  /** Array of App ID numbers that represent external apps supplied to this application. If apps are provided here, the apps specified in the method args will appear after these. */
  appForeignApps?: Array<number | bigint>
  /** Array of Asset ID numbers that represent external assets supplied to this application. If assets are provided here, the assets specified in the method args will appear after these. */
  appForeignAssets?: Array<number | bigint>
  /** The box references for this application call */
  boxes?: BoxReference[]
  /** The resource references for this application call */
  access?: ResourceReference[]
  /** The note value for this application call */
  note?: Uint8Array
  /** The lease value for this application call */
  lease?: Uint8Array
  /** If provided, the address that the sender will be rekeyed to at the conclusion of this application call */
  rekeyTo?: string | Address
  /** The lowest application version for which this transaction should immediately fail. 0 indicates that no version check should be performed. */
  rejectVersion?: number | bigint
  /** A transaction signer that can authorize this application call from sender */
  signer?: TransactionSigner
}
