# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

TypeScript SDK (`@txnlab/haystack-router`) for the Haystack Order Router, which does smart order routing and DEX aggregation on Algorand. This is a pnpm workspace with the SDK in `packages/haystack/` and example apps in `examples/` (react, react-query, node-cli), which consume the SDK via `workspace:*`. Peer dependency: `algosdk ^3`.

> Migrated from `@txnlab/deflex` (TxnLab/deflex-js). See [MIGRATION.md](../MIGRATION.md).

## Commands

Run from the repo root. `build`/`test`/`typecheck` are filtered to the SDK package. `lint`/`format` cover the whole repo.

```bash
pnpm install
pnpm build                # tsdown + publint --strict
pnpm test                 # vitest run (also: test:watch, test:coverage)
pnpm lint                 # eslint (import-x/order enforced, alphabetized)
pnpm format               # prettier --check (format:fix to write)
pnpm typecheck
pnpm run ci               # build, lint, format, typecheck, test

# Single test file / single test
pnpm --filter @txnlab/haystack-router exec vitest run tests/client.test.ts
pnpm --filter @txnlab/haystack-router exec vitest run -t "test name"

# CI also builds the examples (not part of `pnpm run ci`). Requires the SDK to be built first.
pnpm --filter "./examples/**" run build
```

## Architecture

The public API is whatever `src/index.ts` re-exports: client, composer, constants, middleware, types, utils. `logger.ts`, `debug.ts` and `launch.ts` are internal.

### Swap flow

1. `RouterClient.newQuote()` runs each middleware's `shouldApply`, then `adjustQuoteParams`, then calls `fetchQuote()` (GET `/fetchQuote`) and normalizes the result to a `SwapQuote` with bigint fields. Calling `fetchQuote()` directly **skips** `adjustQuoteParams`.
2. `RouterClient.newSwap()` POSTs the quote's encrypted `txnPayload` to `/fetchExecuteSwapTxns` and returns a `SwapComposer` built on algosdk's `AtomicTransactionComposer`.
3. `SwapComposer.addSwapTransactions()` builds the group in this order: user-added txns, then middleware `beforeSwap`, then app opt-ins for `quote.requiredAppOptIns` the account lacks, then API swap txns, then middleware `afterSwap`. It checks the 16-txn group limit. `sign()`/`submit()`/`execute()` call it automatically if it hasn't run yet.
4. `execute()` records the input and output txn IDs, reads the actual output amount for `getSummary()`, and on failure logs context through `debug.ts`. The output is read from the last swap app call. On ORDER_ROUTER v4 that's the route call, and the output is the `delivered` field of its ARC-28 `Swap` event (`readSwapEvent`, selector `6d221c27`; a contract change to the event must be mirrored there). v3 logs no event, so the output is its first inner transfer of the output asset to the user.

### Signing

- API swap txns with `signature: false` get the configured signer. The swap's input is the first user-signed asset transfer to the router app's address, else the first user-signed payment to it (falling back to the last user-signed txn). The router's address comes from its pre-signed app calls. The user can also pay the router for its opt-ins and fees: after the input on ORDER_ROUTER v3, before an ASA input on v4. The rule holds because an ASA input is the only asset transfer the user makes to the router, and no payment to the router precedes an ALGO input. Only that txn gets the optional `note`, and its group index is tracked for `getInputTransactionId()`. Launch swaps have several user-signed txns, and their two `gas()` calls differ only by note.
- Launch-token swaps (`quote.launch`): the user-signed HayLaunch curve call is found by ABI selector (`launchCurveSide()` in `composer.ts`). A buy's output is the curve call's ARC-4 uint64 return, not an inner transfer; a sell's input is the `tokensToSell` app arg.
- Every other API txn carries a logic-sig or secret-key `signature` and is re-signed locally by `createSwapSigner()`. The API's group ID is stripped and reassigned by the ATC.
- The user signer can be an `algosdk.TransactionSigner` or an ARC-1 `SignerFunction`. `defaultSigner` filters out the `null`s that ARC-1 wallets return.
- Falcon signers (`signerType: 'falcon'` on `newQuote()`, sent as the `signerType` query param): a Falcon signature costs 3 fee units, so `addSignerFees()` adds `FALCON_EXTRA_FEE` (2000n) to the input txn's fee for each txn sent from `address` whose extra fee the router's fees don't include, once, before the ATC builds the group (`buildGroup`/`sign`/`submit`/`execute`). The user pays every fee; the router includes the extra in the fees of the txns it builds, and says so in the execute response (`FetchSwapTxnsResponse.signerType === 'falcon'`, which `newSwap()` passes as `signerFeesIncluded`). Never decide that from the quote's echo: a router pod mid-rollout can quote with it and build without. Then only the composer's own txns are counted (`trackSignerFee` at each add: app opt-ins, middleware, `addTransaction`, `addMethodCall` and its txn args). Every new way of adding a txn must call `trackSignerFee`. `SwapQuote.signerType` only says the account is Falcon (requested, or copied from a raw echo); the composer defaults to it.

### Middleware (`middleware.ts`, docs in `packages/haystack/MIDDLEWARE.md`)

`SwapMiddleware` has `name`, `version`, `shouldApply(QuoteContext)`, and optional `adjustQuoteParams`, `beforeSwap(SwapContext)`, `afterSwap(SwapContext)`. `shouldApply` is called in both the quote and swap phases. Middleware that adds txns must lower `maxGroupSize` in `adjustQuoteParams`. Built-in: `AutoOptOutMiddleware`, which appends an asset close-out when a fixed-input swap spends the full balance.

### Invariants and gotchas

- **Tinyman v1 is gone.** The router dropped it and routes through Humble again, so the SDK disables no protocols by default. `DEPRECATED_PROTOCOLS` and `FetchQuoteParams._allowNonComposableSwaps` are kept as deprecated no-ops so removing them isn't breaking. Delete both in the next major.
- `SwapComposerStatus` is cast directly from the ATC status, so its member order must match algosdk's `AtomicTransactionComposerStatus`.
- `Logger` is a static singleton. Each `RouterClient`/`SwapComposer` constructor overwrites the global level. Its `sanitize()` redacts `apiKey`, `algodToken`, signature values and `txnPayload`. Keep that redaction when you add log calls.
- Asset and app IDs, and amounts, are `bigint` in `QuoteContext`/`SwapContext`/`SwapQuote`. The raw API response uses numbers and strings.
- All HTTP goes through `utils.request()`, which throws `HTTPError`. The router's error bodies are plain text; it names why it refused in the `X-Hayrouter-Error` header, which `HTTPError.code` carries (`ROUTER_ERROR_CODES`, `isAssetNotTradableError`). Match on `code`, never on body text. A new router code gets a `ROUTER_ERROR_CODES` entry. Tests mock `../src/utils` or stub `algodClient.<method>().do()`. No network calls in tests.
- `request()` retries once a `503` carrying a `Retry-After` of at most 5 s (the router's quote gate sheds a quote it's too busy for with `Retry-After: 1`). It waits that long and reads the first body to its end; aborting `options.signal` ends the wait. A `429`, a `503` without the header or with a longer or HTTP-date one, and a second busy `503` are thrown as `HTTPError`. Tests use fake timers for it.

## Commits and releases

- Conventional commits with a **lowercase** subject after the colon, e.g. `fix(client): handle timeout`. Renovate's capitalized `chore(deps): Update…` commits are the exception. Scopes: `client`, `composer`, `middleware`, `types`, `deps`, `examples`, `docs`.
- semantic-release runs on push to `main`. It derives the version from commit types (`feat`, `fix`, `refactor`, `perf` appear in release notes) and writes `packages/haystack/CHANGELOG.md` and the package version. Never edit either by hand.
- Mark a breaking change with a `BREAKING CHANGE:` footer only, never `feat!:`. The `angular` preset doesn't parse `!`, so the commit drops out of its release-notes section. PRs are squash-merged and semantic-release reads only the squash commit, so the footer must be in the squash message; trim GitHub's default squash body so footers from branch commits aren't repeated.
