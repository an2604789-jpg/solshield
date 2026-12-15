# SolShield

**Pre-swap Solana token safety shield, wallet 1-minute OHLCV slippage receipt, and native Solana Actions attestation.**  
Built for the **CoinGecko × Superteam Long Tail Hackathon — Consumer Apps Track**.

- **Live Demo:** https://solshield-smoky.vercel.app
- **Demo Video (1m 26s):** https://youtu.be/pcHvxeCXsAM
- **Solana Actions Manifest:** https://solshield-smoky.vercel.app/actions.json
- **Chrome DEX Companion:** [extension/](extension/) (`Load unpacked` in Chrome)

---

## 30-Second Judge Tour

No wallet or API key needed — everything below runs on the live demo:

1. **Pre-swap check (10s):** Open the [live demo](https://solshield-smoky.vercel.app) and click the **JUP token** preset. You get a plain-language verdict (`SAFE` / `CAUTION` / `HIGH RISK`, scored 0–100) for a $500 swap, backed by 5 checks: contract authorities, pool liquidity & price impact, whale/dev concentration, recent buy/sell flow, and 7-day holder trajectory. Switch the trade size to $10,000 to see the verdict react to size.
2. **Try it like a beginner (10s):** Type `BONK` or `POPCAT` into the search box — no mint address needed — or paste a Jupiter / DexScreener / Pump.fun link and SolShield resolves it to the token.
3. **Wallet slippage receipt (10s):** Click **Sample trader wallet**. SolShield replays the wallet's recent swaps against each pool's 1-minute OHLCV benchmark and reports what slippage actually cost, in USD and bps.

Also included: a Solana Actions / Blinks endpoint (`actions.json` + SPL Memo attestation) and a Chrome extension that shows the safety badge inline on DEX pages — see below.

---

## Why SolShield

Most consumer Solana tools show basic balances and PnL *after* a user has already stepped on a thin pool or toxic contract. SolShield focuses on two everyday protection workflows:

1. **3-Second Pre-Swap Safety Shield (`SAFE` / `CAUTION` / `HIGH RISK`):**
   - Beginner-friendly lookup: search by plain token name/ticker (`BONK`, `POPCAT`), paste a link from Jupiter, Raydium, DexScreener, Pump.fun, Birdeye, Solscan, or GeckoTerminal, or paste any Solana mint address.
   - Evaluates any Solana token mint at your intended USD trade size (`$100`, `$500`, `$2,500`, `$10,000`).
   - Breaks down 5 plain-language checks: **Contract Authorities** (Mint & Freeze), **Pool Liquidity & Estimated Price Impact**, **Whale & Dev Concentration**, **Outlier-Filtered Recent Buy/Sell Flow**, and **7-Day Holder Trajectory**.
   - Compares top Solana DEX pools side-by-side, estimates USD savings between the deepest and shallowest listed pools, and lets users export a **1-click PNG share card**.
2. **Wallet 1-Minute OHLCV Slippage Receipt:**
   - Connects Phantom / Solflare (or audits any pasted Solana wallet) by matching up to 8 recent clean swaps against each pool's 1-minute OHLCV opening benchmark.
   - Reports total **adverse slippage cost** (`USD` and `bps`), checks whether deeper Solana pools currently exist today (`comparisonBasis: "current_top_pools"`), flags held tokens with active Mint/Freeze authorities or dev/liquidity hazards, and exports a shareable PNG receipt card.
3. **Solana Actions / Blinks (`actions.json` + SPL Memo v2) & Chrome Companion (`extension/`):**
   - Exposes `GET /actions.json` and `OPTIONS/GET/POST /api/actions/shield` following Solana Actions `v2.2`.
   - Serializes a zero-transfer SPL Memo v2 transaction (`MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr`) encoding the verified safety stamp on Solana mainnet (`solshield:v1|mint=...|verdict=...|score=...|tradeUsd=...|ts=...`).
   - Includes a zero-build Manifest V3 Chrome extension ([extension/](extension/)) that auto-detects tokens on live DEX tabs and displays an inline safety badge without exposing any CoinGecko API keys.

---

## Setup & Local Run

Requires **Node.js >= 22** and a **CoinGecko Pro Analyst+** API key (`COINGECKO_API_KEY`).

```bash
npm install
cp .env.example .env
```

Edit `.env`:

```env
COINGECKO_API_KEY=your_analyst_or_pro_api_key
SOLANA_RPC_URL=https://api.mainnet-beta.solana.com
PORT=3000
```

Start the server:

```bash
npm start
# SolShield listening on http://localhost:3000
```

Or deploy directly to Vercel (set `COINGECKO_API_KEY` in project environment variables):

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fan2604789-jpg%2Fsolshield&env=COINGECKO_API_KEY)

Run automated unit and HTTP integration tests:

```bash
npm test
```

### Optional: Capture Real Preset Snapshots (`data/snapshots.json`)

To cache real timestamped CoinGecko responses for preset demo tokens (`BONK`, `JUP`, `WIF`) and an optional wallet so reviewers can preview curated presets even when no live key is configured locally:

```bash
npm run capture
# Or include a wallet audit snapshot:
node scripts/capture-snapshots.mjs <SOLANA_WALLET_ADDRESS>
```

When neither `COINGECKO_API_KEY` nor a matching entry in `data/snapshots.json` is present, live API routes return an explicit HTTP `503 API_KEY_REQUIRED` setup prompt—no fabricated data is ever served.

### Chrome Extension (DEX Companion)

Load [extension/](extension/) directly in Chrome without any build step:

1. Open `chrome://extensions`, enable **Developer mode**, and click **Load unpacked**.
2. Select `solshield/extension`.
3. Visit any token or swap page on `jup.ag`, `raydium.io`, `dexscreener.com/solana/*`, `pump.fun`, `birdeye.so/token/*`, `solscan.io/token/*`, or `geckoterminal.com/solana/*` to see the floating **SolShield** pre-swap badge, or click the toolbar icon to search tokens by name, URL, or mint. The extension proxies requests exclusively through `https://solshield-smoky.vercel.app` and never ships any API key.

---

## Screenshots

All screenshots below were captured from a live local server querying CoinGecko Onchain Pro API (`LIVE · CoinGecko Pro`) and Solana mainnet RPC:

| Live Home & Presets | Live Token Pre-Swap Shield (`JUP`) |
| --- | --- |
| ![Live Home](screenshots/01-live-landing.png) | ![Live Token Shield](screenshots/02-token-shield.png) |

| Pool Impact & SPL Memo Blink (`JUP`) | Wallet 1m OHLCV Slippage Receipt |
| --- | --- |
| ![Pools & Blink](screenshots/02b-token-pools-blink.png) | ![Wallet Receipt](screenshots/03-wallet-receipt.png) |

Also verified at `390px` mobile width: [Mobile Shield (`BONK` Caution View)](screenshots/04-mobile-shield.png).

---

## How Coingecko API is used

All CoinGecko requests originate strictly from the server (`src/coingecko-client.mjs`) targeting `https://pro-api.coingecko.com/api/v3` with header `x-cg-pro-api-key` (`COINGECKO_API_KEY` is never bundled into client JavaScript or committed):

- **Pre-Swap Token Shield (`GET /api/shield/token/:mint?tradeUsd=<n>`):**
  1. `/onchain/networks/solana/tokens/{address}/info` — authorities (`mint_authority`, `freeze_authority`), developer holding %, GT Score, holder distribution (`top_10`, `11_20`, `21_40`, `rest`).
  2. `/onchain/networks/solana/tokens/{address}?include=top_pools` — spot USD price, FDV, volume, and top Solana DEX pools (`reserve_in_usd` / split `base_token_liquidity_usd + quote_token_liquidity_usd`).
  3. `/onchain/networks/solana/tokens/{address}/top_holders?holders=20` — top wallet breakdown (`Analyst+` tier).
  4. `/onchain/networks/solana/tokens/{address}/holders_chart?days=7` — 7-day holder count trajectory (`Analyst+` tier).
  5. `/onchain/networks/solana/tokens/{address}/trades` — recent swap stream with `is_anomalous` outlier filtering.
- **Wallet Slippage Receipt (`GET /api/shield/wallet/:address`):**
  6. `/onchain/wallets/{address}/balances?networks=solana` — Solana portfolio holdings (`Analyst+` tier).
  7. `/onchain/wallets/{address}/pnl?networks=solana` — realized and unrealized PnL (`Analyst+` tier).
  8. `/onchain/networks/solana/wallets/{address}/trades?per_page=20` — recent swaps across Solana pools (`Analyst+` tier).
  9. `/onchain/networks/solana/pools/{pool_address}/ohlcv/minute?aggregate=1&limit=15&before_timestamp={unix}` — 1-minute candle open benchmark matched to each swap's execution direction (`meta.base` / `meta.quote`), plus capped (`<= 4`) `/tokens/{mint}?include=top_pools` checks for current pool depth comparison.

- **Newbie Search & DEX URL Resolution (`GET /api/shield/search?q=...`):**
  10. `/onchain/search/pools?query={q}&network=solana&include=base_token,quote_token` — powers plain-English token name/ticker search and resolves DEX pool URLs (such as DexScreener or GeckoTerminal links) to canonical Solana token mints.

Requests use a bounded concurrency queue (`max 4`), `8s` timeouts, in-memory TTL caching (`60s` token/wallet/search, `300s` OHLCV), public CORS headers on read routes, and `Cache-Control: public, s-maxage=30, stale-while-revalidate=60` headers for Vercel serverless deployment (`src/server.mjs`, `vercel.json`).

---

## How Solana is used

- **Address Validation & Mint Inspection:** `@solana/web3.js` `PublicKey` validates 32-byte Base58 keys (`src/utils/solana-address.mjs`). In `Auto` search mode, `GET /api/shield/resolve/:address` inspects Solana RPC `getAccountInfo` (`Tokenkeg...` / `TokenzQd...` mint owner vs System Program wallet) before falling back safely.
- **Client-Side Wallet Connection:** Connects directly to user-installed Phantom or Solflare browser providers (`public/blink.js`) without ever handling private keys.
- **Solana Actions / Blinks (`src/actions/blink.mjs`):**
  - `GET /actions.json` maps `/shield/**` and `/api/actions/**` to `/api/actions/shield`.
  - `OPTIONS`, `GET`, and `POST /api/actions/shield` return Solana Action `v2.2` CORS headers (`X-Action-Version: 2.2`, `X-Blockchain-Ids: solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp`).
  - `POST /api/actions/shield` fetches a finalized blockhash via `SOLANA_RPC_URL` and constructs a base64-encoded unsigned **SPL Memo v2** (`MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr`) transaction recording the token verdict on-chain.

---

## Attribution & Disclaimer

- [Data provided by CoinGecko](https://www.coingecko.com/en/api)
- [On-chain data provided by GeckoTerminal](https://www.geckoterminal.com)

> **Disclaimer:** SolShield verdicts (`SAFE` / `CAUTION` / `HIGH RISK`), numerical scores (`0–100`), constant-product price-impact estimates, and OHLCV slippage cost calculations are independent analytical estimates derived from on-chain market data. They are **not** official CoinGecko ratings, guarantees against rug pulls or smart-contract exploits, or financial advice. Always verify transactions independently before signing.
