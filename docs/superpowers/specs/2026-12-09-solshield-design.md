# SolShield — Pre-Swap Safety Shield & Wallet Slippage Receipt (Long Tail Hackathon Design)

## 1. Intent & Why It Wins

**Target Track:** Long Tail Hackathon — **Consumer Apps** (`long-tail-consumer-apps-with-coingecko-data`)
- **Problem:** Everyday Solana users face two silent losses: (1) buying tokens whose liquidity is too shallow, newly created, whale-dominated, or still has active Mint/Freeze authority, and (2) losing real money on past DEX swaps to hidden slippage and suboptimal pool routing without ever noticing it in a standard PnL tracker.
- **Why this stands out:** The official `consumer-wallet` recipe only displays a wallet's balances, basic PnL, and a single GT Score badge. **SolShield** delivers two genuinely new consumer tools in one calm, jargon-free interface:
  1. **3-Second Pre-Swap Shield:** Paste any Solana token mint (or pick from wallet holdings / curated presets), choose an intended USD trade size (`$100`–`$25,000`), and get a plain-English `SAFE` / `CAUTION` / `HIGH RISK` verdict backed by contract authorities, developer holdings, top-10 concentration, 7-day holder trajectory, recent buy/sell pressure, and pool-by-pool estimated price impact.
  2. **Wallet Slippage & Safety Receipt:** Connect Phantom/Solflare or paste any Solana address to audit recent swaps against exact-minute pool OHLCV benchmarks, quantify estimated execution slippage in USD and basis points (`bps`), check if deeper Solana pools existed for those trades, and flag any current holdings with active Mint/Freeze authority.
  3. **Native Solana Actions / Blinks:** Every token verdict exposes a spec-compliant Solana Action (`actions.json` + `/api/actions/shield`) that returns a real serialized SPL Memo v2 transaction (`base64`) recording an immutable pre-swap safety attestation on Solana mainnet, plus an interactive in-app Blink previewer.

## 2. Non-Goals & Anti-Goals

- **Non-Goals:**
  - Not a 10-tab pro trading terminal or candlestick charting suite.
  - Not a live DEX execution router handling private keys or custodial funds (all wallet signing happens strictly client-side in the user's browser wallet or Blink client).
  - Not a clone or reskin of the official `consumer-wallet` recipe.
- **Anti-Goals:**
  - Never expose `COINGECKO_API_KEY` in client JS or commit `.env`.
  - Never fabricate live API responses when a key is absent; unverified/missing live endpoints must clearly report their status (`LIVE` vs `CACHED` vs `SNAPSHOT`, or prompt for `COINGECKO_API_KEY`).
  - Never present SolShield's computed verdicts or slippage estimates as CoinGecko official fields or financial advice (explicit disclaimer required in UI).

## 3. Architecture & Approaches Considered

- **Approach A (Chosen): Zero-bloat Node.js ESM Server + Vanilla ES Module Frontend + `@solana/web3.js`**
  - Backend: Native `node:http` server (`src/server.mjs`, Node 22+) serving static `public/` assets, cached CoinGecko Pro/Analyst API aggregation routes (`/api/shield/token/:mint`, `/api/shield/wallet/:address`), and Solana Actions endpoints (`/actions.json`, `/api/actions/shield`).
  - Frontend: Clean ES modules (`public/app.js`, `public/charts.js`, `public/blink.js`, `public/styles.css`) with custom crisp SVG visualizations, Phantom/Solflare browser wallet provider integration, and zero bundler fragility.
  - Dependencies: Only `@solana/web3.js` (for canonical Solana `Transaction`, `PublicKey`, `TransactionInstruction` wire serialization) — zero frontend bundler or runtime UI dependencies, plus `node:test` for unit & HTTP integration tests.
  - Deployability: Primarily targets clean local execution via `npm start` (`src/server.mjs`), plus an optional Vercel serverless handler (`api/index.mjs` + `vercel.json`). All `GET /api/shield/*` responses include HTTP cache headers (`Cache-Control: public, s-maxage=30, stale-while-revalidate=60`) alongside the in-memory TTL cache, request fan-out is bounded with concurrency limit `4` and `8s` upstream timeout, and `/api/actions/shield` resolves `icon` dynamically from `PUBLIC_BASE_URL` or `x-forwarded-proto`/`host` so deployed Blinks expose valid HTTPS asset URLs.
- **Approach B (Rejected): Next.js + Tailwind + full Solana Wallet Adapter React stack**
  - Rejected because heavy React/Webpack/Wallet-Adapter dependency trees frequently hit PeerDep/Node-24 bundling friction in a 7-day sprint without adding user-visible value.

## 4. Data Pipeline & Exact CoinGecko Endpoints

All upstream requests use `https://pro-api.coingecko.com/api/v3` with header `x-cg-pro-api-key: $COINGECKO_API_KEY`, wrapped in an in-memory TTL cache (`60s` for live token/trades, `5m` for OHLCV history) and rate limiter.

### 4.1 Token Pre-Swap Shield (`GET /api/shield/token/:mint?tradeUsd=500`)
Parallel / sequential calls:
1. `GET /onchain/networks/solana/tokens/{mint}/info`
   - Extracts: `name`, `symbol`, `decimals`, `image_url`, `coingecko_coin_id`, `gt_score`, `gt_score_details`, `gt_verified`, `mint_authority` (`"no"` vs `"yes"`), `freeze_authority`, `developer_holding_percentage`, `holders.count`, `holders.distribution_percentage`, `launchpad_details`.
2. `GET /onchain/networks/solana/tokens/{mint}?include=top_pools`
   - Extracts: `price_usd`, `fdv_usd`, `market_cap_usd`, `total_reserve_in_usd`, `volume_usd.h24`, and `included` pools (`address`, `name`, `pool_created_at`, `reserve_in_usd`, `base_token_liquidity_usd`, `quote_token_liquidity_usd`, `volume_usd.h24`, `transactions.h24`, `dex` relationship).
3. `GET /onchain/networks/solana/tokens/{mint}/top_holders?holders=20`
   - Extracts top holder concentrations (`rank`, `address`, `label`, `percentage`, `value`, `total_buy_count`, `total_sell_count`, `realized_pnl_usd`).
4. `GET /onchain/networks/solana/tokens/{mint}/holders_chart?days=7`
   - Extracts `token_holders_list` (`[isoDate, count][]`) to compute 7-day holder growth/shrinkage delta.
5. `GET /onchain/networks/solana/tokens/{mint}/trades`
   - Filters `is_anomalous === false`; computes recent buy vs sell count, buy vs sell USD volume, and net flow ratio.

**Pure Analytical Scoring (`src/engine/token-shield.mjs`):**
- Computes constant-product price-impact estimate per pool for `tradeUsd`: `impactPct = tradeUsd / (poolReserveUsd + tradeUsd) * 100` (using effective quote+base depth heuristic when reserve is split; clearly labeled as a constant-product estimate).
- Evaluates 5 plain-English risk checks (`Authority`, `Liquidity & Pool Age`, `Whale Concentration`, `Recent Flow Pressure`, `Holder Trend`) and outputs `verdict` (`SAFE` | `CAUTION` | `HIGH RISK`), `score` (`0–100`), `headline` (one plain sentence), `reasons[]`, and `bestPool` recommendation.

### 4.2 Wallet Slippage & Safety Receipt (`GET /api/shield/wallet/:address`)
1. `GET /onchain/wallets/{address}/balances?networks=solana`
   - Extracts portfolio total and top holdings (`address`, `symbol`, `name`, `value_usd`, `price_usd`, `total_reserve_in_usd`, `h24_price_change_percentage`).
2. `GET /onchain/wallets/{address}/pnl?networks=solana`
   - Extracts `total_realized_pnl_usd`, `total_unrealized_pnl_usd`, and `token_stats`.
3. `GET /onchain/networks/solana/wallets/{address}/trades?per_page=20`
   - Filters `is_anomalous === false`; selects up to 8 most recent unique `(pool_address, minuteBucket)` trades to keep API calls fast (`<= 8` OHLCV calls per wallet audit).
4. For each selected trade's `pool_address`:
   - `GET /onchain/networks/solana/pools/{pool_address}/ohlcv/minute?aggregate=1&limit=15&before_timestamp=<tradeEpoch + 120>`
   - Matches the 1-minute candle containing `tradeEpoch` (`candleTs <= tradeEpoch < candleTs + 60`, or nearest prior candle within 5 minutes; otherwise marks the trade `unpriced`), normalizes against `meta.base.address` / `meta.quote.address` to select the matching leg (`to_token_address === meta.base.address` => buy benchmark vs `price_to_in_usd`; `from_token_address === meta.base.address` => sell benchmark vs `price_from_in_usd`), and compares execution USD unit price against candle `open` (pre-impact minute baseline).
   - **Slippage & Total Cost Semantics:** Positive `slippageBps` measures adverse execution vs benchmark. `totalSlippageCostUsd` sums strictly **adverse** execution costs (`sum(max(0, costUsd))` where `costUsd = volume_in_usd * max(0, slippageBps) / 10_000`) so favorable market ticks never mask slippage losses as negative cost (`netExecutionDeltaUsd` is reported separately as secondary context).
5. Deeper-pool check (bounded budget):
   - Across the up-to-8 qualifying swaps, collect unique traded non-SOL/non-stablecoin token mints (capped at `<= 4` distinct tokens, reusing 60s cache first), fetch `GET /onchain/networks/solana/tokens/{mint}?include=top_pools`, and compare `executedPool` reserve against the deepest **current** Solana pool (`comparisonBasis: "current_top_pools"`, explicitly labeled in UI as `"Deeper pool exists today (current liquidity)"`). Total CoinGecko calls per cold wallet audit remain bounded (`<= 15`).
6. For top 5 non-stablecoin wallet holdings:
   - Fetches `/onchain/networks/solana/tokens/{mint}/info` (reusing cache) to surface any active `mint_authority` / `freeze_authority` hazards inside the wallet.

### 4.3 Solana Actions / Blinks (`GET /actions.json`, `GET/POST /api/actions/shield`)
- `GET /actions.json`: Maps `/shield/**` and `/api/actions/**` to `/api/actions/shield`.
- `GET /api/actions/shield?mint=<address>&tradeUsd=<n>`: Runs the token shield check, returns Action metadata (`type: "action"`, `title`, `description`, `icon`, `label`, `links.actions` with trade size buttons + custom amount input).
- `POST /api/actions/shield?mint=<address>&tradeUsd=<n>`: Accepts `{ account }`, validates Solana `PublicKey`, fetches latest mainnet blockhash (configurable RPC via `SOLANA_RPC_URL`, default `https://api.mainnet-beta.solana.com`), builds a zero-transfer SPL Memo v2 transaction (`MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr`) containing `solshield:v1|mint=...|verdict=...|score=...|tradeUsd=...`, serializes with `requireAllSignatures: false` to base64, and returns `{ type: "transaction", transaction, message }` with `X-Action-Version: 2.2`, `X-Blockchain-Ids: solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp`, and full CORS headers.

## 5. Snapshot Mode & No-Key Behavior

- **Live Mode (Analyst+ Tier Required):** Endpoints such as `/onchain/wallets/*/balances|pnl|trades`, `/tokens/*/top_holders`, and `/tokens/*/holders_chart` require **CoinGecko Pro Analyst tier or higher** (which hackathon participants claim via the Long Tail Analyst Key form). Whenever `COINGECKO_API_KEY` is set in `.env` / environment, all endpoints run live against CoinGecko Pro API with TTL caching.
- **Snapshot Mode (Verified Pre-Submission Cache):** Because CoinGecko keys must not be committed and reviewers may test presets offline, `scripts/capture-snapshots.mjs` captures real, timestamped CoinGecko responses for curated preset addresses into `data/snapshots.json` once the developer's Analyst key is configured. If `COINGECKO_API_KEY` is unset when the server boots, the UI displays a clear setup banner (`SETUP NEEDED — Add Analyst COINGECKO_API_KEY in .env for live lookups`) and only serves verified captured entries if `data/snapshots.json` exists; otherwise live endpoints return HTTP `503` with `{ error: "API_KEY_REQUIRED" }` (never fabricated fake data).

## 6. UI / Visual Design Direction

- **Aesthetic:** Crisp light-mode fintech / consumer safety card ("Warm Porcelain & Cobalt Signal" — off-white `#F7F8FA` surface, deep ink `#111827`, crisp 1px borders `#E5E7EB`, emerald `#059669` / amber `#D97706` / crimson `#DC2626` verdict pills, tabular monospace numbers for all USD/bps/addresses).
- **Layout:** Single-page calm hierarchy (no 10-tab clutter):
  1. Top bar: Brand mark (`SolShield`), live data mode badge (`LIVE` / `SETUP NEEDED`), Phantom/Solflare Connect button, and CoinGecko/GeckoTerminal attribution badge.
  2. Unified Search Hero: One input accepting any 32-byte Solana Base58 address with an inline segmented mode pill (`Auto` | `Token` | `Wallet`, default `Auto`), curated preset chips (`Token: BONK`, `Token: JUP`, etc.), and trade-size toggle (`$100`, `$500`, `$2,500`, `$10,000`). In `Auto` mode, `GET /api/shield/resolve/:address` inspects Solana RPC `getAccountInfo` (`Tokenkeg...`/`TokenzQd...` mint owner -> token) when RPC succeeds, falling back to a single CoinGecko `/tokens/{addr}/info` check (`200` -> `token`, `404` -> `wallet` with a one-click `"Switch to Token Check"` escape banner in case of unindexed brand-new mints; `401/403/429/503` errors are surfaced verbatim, never treated as `404`). Explicit `Token` or `Wallet` toggles bypass resolution completely.
  3. Primary Result Stage: Either **Pre-Swap Shield Card** (Verdict banner -> 5 plain-English checks -> Pool Depth Comparison -> Holder Trend SVG sparkline -> Interactive Solana Blink Stamp Card) OR **Wallet Slippage Receipt** (Total adverse hidden slippage cost headline -> Per-swap breakdown table with `"Deeper pool today"` hints -> Risky Authority Holdings alert).
  4. Persistent Footer: Clear `"Data provided by CoinGecko"` & `"On-chain data provided by GeckoTerminal"` links + non-advice disclaimer.

## 7. Verification Plan

1. **Automated Unit & Integration Tests (`node --test`):**
   - Pure unit tests for `validateSolanaAddress`, `analyzeTokenShield`, `estimatePoolPriceImpact`, `computeTradeSlippage`, `analyzeWalletReceipt`, and Solana Memo transaction construction (`PublicKey`, base64 round-trip deserialization).
   - HTTP API integration tests using an injected mock CoinGecko fetcher & mock Solana RPC to verify `/api/shield/resolve/:address`, `/api/shield/token/:mint`, `/api/shield/wallet/:address`, `/actions.json`, `OPTIONS` CORS headers, `GET/POST /api/actions/shield`, and `503 API_KEY_REQUIRED` without key.
2. **Real Browser & Visual Verification:**
   - Start `node src/server.mjs`, open in headless Chromium (`ego-browser`), verify honest keyless `503 API_KEY_REQUIRED` setup experience + interactive Blink previewer with real server, plus run an ephemeral fixture-backed browser QA server in Chromium (`test/` only, never shipped) to verify Token Shield card, Pool Depth Comparison, SVG Holder Trend chart, Wallet Slippage Receipt, mobile responsive layout, and zero console errors. Final `README.md` screenshots capture verified UI cleanly (or document re-capturing with live Analyst key once claimed).
