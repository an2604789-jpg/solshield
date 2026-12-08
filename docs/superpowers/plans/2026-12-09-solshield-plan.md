# SolShield Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build SolShield, an original Consumer App for the CoinGecko × Superteam Long Tail Hackathon providing 3-second Solana Pre-Swap Token Risk Shields, Minute-OHLCV Wallet Slippage Receipts, and spec-compliant Solana Actions SPL Memo attestations.

**Architecture:** Native Node 22+ ESM HTTP server (`src/server.mjs`) backed by pure analytical engines (`src/engine/`), a TTL-cached CoinGecko Pro Analyst+ API client (`src/coingecko-client.mjs`) with optional verified snapshot reader, and a zero-bundler vanilla ES Module frontend (`public/`). Everything runs locally via `npm start` and exports a Vercel handler (`api/index.mjs`).

**Tech Stack:** Node.js `>=22` ESM, `@solana/web3.js`, `node:http`, `node:test`, vanilla HTML/CSS/SVG/ES modules.

**Spec:** [2026-12-09-solshield-design.md](../specs/2026-12-09-solshield-design.md)

## Global Constraints

- Only runtime dependency: `@solana/web3.js` (zero frontend bundler or framework dependencies).
- All CoinGecko requests go through `https://pro-api.coingecko.com/api/v3` server-side with header `x-cg-pro-api-key` from `.env` / `process.env`; `COINGECKO_API_KEY` is never exposed to client code or committed.
- Never fabricate live CoinGecko responses; return HTTP `503 { error: "API_KEY_REQUIRED" }` when neither `COINGECKO_API_KEY` nor a matching entry in `data/snapshots.json` exists.
- UI renders `"Data provided by CoinGecko"` (`https://www.coingecko.com/en/api`), `"On-chain data provided by GeckoTerminal"` (`https://www.geckoterminal.com`), and an explicit non-advice / computed-estimate disclaimer.
- All token metadata strings (`name`, `symbol`, `label`, `tx_hash`) rendered in DOM must use `textContent` / safe DOM builders (no unsanitized `innerHTML`).

## Review Focus

- **Pool reserve split fields:** GeckoTerminal `/tokens/{mint}?include=top_pools` sometimes exposes `base_token_liquidity_usd` + `quote_token_liquidity_usd` without `reserve_in_usd`; `extractPoolReserveUsd` must sum split fields cleanly and avoid dividing by `0`.
- **OHLCV trade leg alignment & stale gaps:** `computeTradeSlippage` must align `trade.to_token_address` / `trade.from_token_address` against `ohlcvPayload.meta.base.address` (and `quote`), reject candles older than `300s` before `tradeTs`, and return `matched: false` rather than `NaN`.
- **Adverse-only slippage total:** `totalSlippageCostUsd` must sum strictly `Math.max(0, adverseCostUsd)` so lucky ticks never hide slippage as negative total cost (`netExecutionDeltaUsd` is returned separately).
- **Upstream auth/rate errors in `Auto` mode:** `resolveAddress` must only fall through on `404`, surfacing `401`/`403`/`429`/`503` directly instead of silently reclassifying an unindexed or errored address as a wallet.
- **XSS-safe rendering & Solana pubkey validation:** `validateSolanaAddress` rejects invalid Base58 / non-32-byte strings with `400`, and all dynamic strings in `public/*.js` use `textContent`.

---

### Task 1: Project Scaffold, Config & Solana Address Helpers

**Files:**
- Create: `package.json`, `.env.example`, `.gitignore`, `LICENSE`
- Create: `src/utils/solana-address.mjs`
- Create: `test/solana-address.test.mjs`

**Interfaces:**
- Produces:
  - `validateSolanaAddress(input: string): { valid: boolean, normalized: string | null, reason?: string }`
  - `parseTradeUsd(raw: unknown, fallback?: number): number`

- [ ] **Step 1: Write failing test `test/solana-address.test.mjs`**

```js
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { validateSolanaAddress, parseTradeUsd } from '../src/utils/solana-address.mjs';

describe('solana-address helpers', () => {
  it('accepts valid 32-byte Base58 mints and wallets with trimming', () => {
    const bonk = validateSolanaAddress('  DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263  ');
    assert.deepEqual(bonk, {
      valid: true,
      normalized: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263'
    });
  });

  it('rejects invalid Base58 characters, wrong byte lengths, and empty strings', () => {
    assert.equal(validateSolanaAddress('').valid, false);
    assert.equal(validateSolanaAddress('0x1234567890abcdef').valid, false);
    assert.equal(validateSolanaAddress('DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB26O').valid, false); // O is invalid Base58
    assert.equal(validateSolanaAddress('11111').valid, false);
  });

  it('clamps and parses tradeUsd inputs safely', () => {
    assert.equal(parseTradeUsd('2500'), 2500);
    assert.equal(parseTradeUsd('not-a-number', 500), 500);
    assert.equal(parseTradeUsd(-10, 500), 500);
    assert.equal(parseTradeUsd(5_000_000, 500), 1_000_000);
  });
});
```

- [ ] **Step 2: Initialize `package.json`, `.env.example`, `.gitignore`, `LICENSE`, install `@solana/web3.js`, and run test to confirm RED**

Run: `npm install @solana/web3.js && node --test test/solana-address.test.mjs`
Expected: FAIL with `ERR_MODULE_NOT_FOUND` for `solana-address.mjs`.

- [ ] **Step 3: Implement `validateSolanaAddress` & `parseTradeUsd` in `src/utils/solana-address.mjs`**

Use `PublicKey` from `@solana/web3.js` inside `try/catch` to enforce canonical 32-byte Ed25519 Base58 addresses (`new PublicKey(trimmed).toBase58()` matches strict 32-byte length). Clamp `parseTradeUsd` to `(0, 1_000_000]`.

- [ ] **Step 4: Run test to verify GREEN**

Run: `node --test test/solana-address.test.mjs`
Expected: PASS (3/3).

---

### Task 2: CoinGecko Pro API Client, TTL Cache & Verified Snapshot Reader

**Files:**
- Create: `src/coingecko-client.mjs`
- Create: `test/coingecko-client.test.mjs`

**Interfaces:**
- Consumes: `@solana/web3.js` N/A (pure Node `fs`, `path`, `process`, injected `fetchImpl`)
- Produces:
  - `loadEnvFile(envPath?: string): Record<string, string>`
  - `createCoinGeckoClient(opts?: { apiKey?: string, baseUrl?: string, snapshotsPath?: string, fetchImpl?: Function, cacheTtlMs?: number, ohlcvCacheTtlMs?: number, timeoutMs?: number, maxConcurrent?: number })` -> `{ fetchJson(path, opts?), fetchMany(tasks), hasApiKey, hasSnapshots, getSnapshotPaths(), clearCache(), stats() }`
  - `CoinGeckoError` (`statusCode`, `code`, `upstreamStatus`)

- [ ] **Step 1: Write failing tests in `test/coingecko-client.test.mjs`**

Test cases:
1. Keyless without matching snapshot throws `CoinGeckoError` with `statusCode: 503` and `code: "API_KEY_REQUIRED"`.
2. Keyless with real-file temp `snapshots.json` returns `{ data, source: "snapshot", capturedAt }` without calling `fetchImpl`.
3. Live mode sends `x-cg-pro-api-key` header only to `https://pro-api.coingecko.com/api/v3`, caches second request (`source: "cache"`), uses `ohlcvCacheTtlMs` for `/ohlcv/` paths, and propagates `401`/`403`/`404`/`429` as `CoinGeckoError` with exact status.
4. `fetchMany` bounds concurrency (`<= maxConcurrent`) and reports per-task fulfillment/rejection cleanly.

- [ ] **Step 2: Run test to verify RED**

Run: `node --test test/coingecko-client.test.mjs`
Expected: FAIL (`ERR_MODULE_NOT_FOUND`).

- [ ] **Step 3: Implement `src/coingecko-client.mjs`**

Bounded FIFO/TTL `Map` (max `500` entries), concurrency semaphore (`maxConcurrent: 4`), `AbortSignal.timeout(timeoutMs)` (`8000ms`), and snapshot file map reader matching exact normalized API path (with query string fallback without volatile params).

- [ ] **Step 4: Run test to verify GREEN**

Run: `node --test test/coingecko-client.test.mjs`
Expected: PASS (4/4).

---

### Task 3: Token Pre-Swap Shield Pure Engine

**Files:**
- Create: `src/engine/token-shield.mjs`
- Create: `test/token-shield.test.mjs`

**Interfaces:**
- Produces:
  - `extractPoolReserveUsd(poolAttributes: object): number`
  - `estimatePoolPriceImpact(tradeUsd: number, poolReserveUsd: number): { tradeUsd: number, poolReserveUsd: number, impactPct: number, impactBps: number }`
  - `analyzeTokenShield({ mint, tradeUsd, infoPayload, tokenPoolsPayload, topHoldersPayload, holdersChartPayload, tradesPayload }): TokenShieldResult`

- [ ] **Step 1: Write failing tests in `test/token-shield.test.mjs`**

Test cases (using exact verified CoinGecko JSON shapes):
1. `extractPoolReserveUsd` reads `reserve_in_usd` when present, falls back to `base_token_liquidity_usd + quote_token_liquidity_usd`, and clamps negatives/NaN to `0`.
2. `estimatePoolPriceImpact(500, 10000)` calculates `500 / 10500 * 100 = 4.76%` (`476` bps), and returns `100%` (`10000` bps) when reserve is `0`.
3. `analyzeTokenShield` scores a mature liquid token (`mint_authority: "no"`, `freeze_authority: "no"`, dev holding `0%`, deep pool `$1.2M`, growing 7d holders, balanced buys/sells) as `SAFE` (`>= 75`) with positive `bestPool` selection and estimated savings vs shallowest pool.
4. `analyzeTokenShield` flags active `mint_authority` + `freeze_authority` OR `< $5,000` pool liquidity OR `>= 15%` price impact as `HIGH RISK` (`< 45`) with plain-English `reasons` and 5 structured `checks` (`Authority`, `Liquidity & Pool Age`, `Whale Concentration`, `Recent Flow Pressure`, `Holder Trend`).
5. Handles anomalous trades (`is_anomalous: true` excluded) and missing optional `holders_chart` / `top_holders` data gracefully (`status: "UNKNOWN"` check instead of crashing).

- [ ] **Step 2: Run test to verify RED**

Run: `node --test test/token-shield.test.mjs`
Expected: FAIL.

- [ ] **Step 3: Implement `src/engine/token-shield.mjs`**

Pure deterministic calculations with zero network calls; exact formula explanations preserved cleanly for UI rendering.

- [ ] **Step 4: Run test to verify GREEN**

Run: `node --test test/token-shield.test.mjs`
Expected: PASS (5/5).

---

### Task 4: Wallet Slippage & Safety Receipt Pure Engine

**Files:**
- Create: `src/engine/wallet-receipt.mjs`
- Create: `test/wallet-receipt.test.mjs`

**Interfaces:**
- Consumes: `extractPoolReserveUsd` from `src/engine/token-shield.mjs`
- Produces:
  - `selectAuditableTrades(tradesPayload, maxTrades = 8): NormalizedTrade[]`
  - `computeTradeSlippage({ trade, ohlcvPayload }): SlippageItem`
  - `analyzeWalletReceipt({ address, balancesPayload, pnlPayload, trades, ohlcvByPool, topPoolsByMint, tokenInfoByMint }): WalletReceiptResult`

- [ ] **Step 1: Write failing tests in `test/wallet-receipt.test.mjs`**

Test cases:
1. `selectAuditableTrades` excludes `is_anomalous === true`, deduplicates by `(pool_address, minuteBucket)`, sorts newest-first, and caps at `8`.
2. `computeTradeSlippage` aligns `to_token_address === meta.base.address` (buy at `price_to_in_usd` vs candle `open`) AND `from_token_address === meta.base.address` (sell at `price_from_in_usd` vs candle `open`), computing positive adverse `slippageBps` and `adverseCostUsd`.
3. `computeTradeSlippage` marks missing/stale OHLCV (>300s gap) as `matched: false` without emitting `NaN`.
4. `analyzeWalletReceipt` aggregates `totalSlippageCostUsd` strictly over `Math.max(0, adverseCostUsd)` (favorable trade execution yields `netExecutionDeltaUsd` separately without subtracting from adverse slippage cost!), detects deeper *current* Solana pool (`comparisonBasis: "current_top_pools"`), and flags wallet holdings with active `mint_authority` / `freeze_authority`.

- [ ] **Step 2: Run test to verify RED**

Run: `node --test test/wallet-receipt.test.mjs`
Expected: FAIL.

- [ ] **Step 3: Implement `src/engine/wallet-receipt.mjs`**

Implement exact directional pair normalization, bounded candle lookback (`[ts, ts+60)` or nearest prior candle `<= 300s`), adverse-only slippage aggregation, current deeper-pool delta summary, and active-authority holdings risk scan.

- [ ] **Step 4: Run test to verify GREEN**

Run: `node --test test/wallet-receipt.test.mjs`
Expected: PASS (4/4).

---

### Task 5: Solana Actions / Blink Memo Builder & Service Layer

**Files:**
- Create: `src/actions/blink.mjs`
- Create: `src/service/shield-service.mjs`
- Create: `test/blink.test.mjs`

**Interfaces:**
- Consumes: `validateSolanaAddress`, `parseTradeUsd`, `createCoinGeckoClient`, `analyzeTokenShield`, `selectAuditableTrades`, `analyzeWalletReceipt`, `@solana/web3.js`
- Produces:
  - `ACTION_HEADERS`, `SOLSHIELD_MEMO_PROGRAM_ID`
  - `buildActionsManifest()`, `buildShieldActionMetadata({ mint, tradeUsd, shield, baseUrl })`
  - `buildShieldMemoTransaction({ account, mint, tradeUsd, shield, rpcUrl, fetchImpl })`
  - `createShieldService({ cgClient, rpcUrl, rpcFetchImpl })` -> `{ resolveAddress(address, { mode }), getTokenShield(mint, { tradeUsd }), getWalletReceipt(address), status() }`

- [ ] **Step 1: Write failing tests in `test/blink.test.mjs`**

Test cases:
1. `buildActionsManifest` returns valid `actions.json` rules mapping `/shield/**` and `/api/actions/**`.
2. `buildShieldActionMetadata` constructs valid Solana Action v2.2 metadata with dynamic HTTPS `icon` derived from `baseUrl` and `$100` / `$500` / `$2500` + custom input actions.
3. `buildShieldMemoTransaction` builds a serialized base64 `Transaction` containing exactly 1 instruction (`MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr`) whose decoded UTF-8 memo starts with `solshield:v1|mint=...` and feePayer equals `account` (`Transaction.from(Buffer.from(tx, 'base64'))` round-trips cleanly!).
4. `createShieldService.resolveAddress`: in `auto` mode uses Solana `getAccountInfo` (`Tokenkeg...` mint -> `token`); if RPC fails, probes `/tokens/{addr}/info` where `404` -> `wallet` with `fallbackNotice: true`, while `401`/`403`/`503` rethrows instead of misclassifying as wallet.
5. `createShieldService.getWalletReceipt`: deduplicates unique non-SOL/non-USDC traded mints (`<= 4` top_pools requests) + top 5 holdings info checks cleanly.

- [ ] **Step 2: Run test to verify RED**

Run: `node --test test/blink.test.mjs`
Expected: FAIL.

- [ ] **Step 3: Implement `src/actions/blink.mjs` and `src/service/shield-service.mjs`**

Follow `@solana/web3.js` `Transaction` (`recentBlockhash`, `feePayer`, `add(new TransactionInstruction({ keys: [{ pubkey, isSigner: true, isWritable: false }], programId: MEMO_PROGRAM_ID, data: Buffer.from(memoText, 'utf8') }))`), and deterministic service orchestration.

- [ ] **Step 4: Run test to verify GREEN**

Run: `node --test test/blink.test.mjs`
Expected: PASS (5/5).

---

### Task 6: HTTP Server, Vercel Serverless Adapter & Snapshot Capture CLI

**Files:**
- Create: `src/server.mjs`
- Create: `api/index.mjs`
- Create: `vercel.json`
- Create: `scripts/capture-snapshots.mjs`
- Create: `test/server.test.mjs`

**Interfaces:**
- Consumes: `createCoinGeckoClient`, `createShieldService`, `ACTION_HEADERS`, `buildActionsManifest`, `buildShieldActionMetadata`, `buildShieldMemoTransaction`
- Produces:
  - `createApp({ env?, fetchImpl?, rpcFetchImpl?, publicDir?, snapshotsPath? })` -> async Node `(req, res)` handler

- [ ] **Step 1: Write failing HTTP integration tests in `test/server.test.mjs`**

Test cases:
1. `GET /api/health` returns `200` with `{ ok: true, mode: "live" | "snapshot" | "setup_required", rpcConfigured }` and never leaks `COINGECKO_API_KEY`.
2. `GET /api/shield/token/:mint` with invalid mint returns `400`; without API key returns `503 API_KEY_REQUIRED`; with mocked Analyst fetcher returns `200` + `Cache-Control: public, s-maxage=30, stale-while-revalidate=60` and full verdict payload.
3. `GET /api/shield/wallet/:address` with mocked Analyst fetcher returns `200` with `totalSlippageCostUsd >= 0`, `comparisonBasis: "current_top_pools"`, swaps breakdown, and authority alerts.
4. `OPTIONS /api/actions/shield` returns `204` with `Access-Control-Allow-Origin: *`, `X-Action-Version: 2.2`, `X-Blockchain-Ids`.
5. `GET /actions.json`, `GET /api/actions/shield`, `POST /api/actions/shield` end-to-end return valid Blink manifest, metadata with `baseUrl` icon, and round-trip serializable Memo transaction (`400` on invalid `account`).

- [ ] **Step 2: Run test to verify RED**

Run: `node --test test/server.test.mjs`
Expected: FAIL.

- [ ] **Step 3: Implement `src/server.mjs`, `api/index.mjs`, `vercel.json`, `scripts/capture-snapshots.mjs`**

Include path-traversal guard on static `public/` file resolution, request body size limit (`64KB`), clean JSON error responses, and `scripts/capture-snapshots.mjs` for capturing real CoinGecko preset snapshots once `COINGECKO_API_KEY` is present.

- [ ] **Step 4: Run full Node test suite to verify GREEN**

Run: `node --test test/*.test.mjs`
Expected: PASS (all backend unit + integration tests).

---

### Task 7: Frontend UI, SVG Visualizations & Browser Wallet / Blink Signer

**Files:**
- Create: `public/index.html`
- Create: `public/styles.css`
- Create: `public/charts.js`
- Create: `public/blink.js`
- Create: `public/app.js`
- Create: `public/assets/shield-icon.svg` and `public/assets/shield-icon.png` (generated cleanly via crisp PNG generator script so Blinks have valid PNG icon)

**Design & Copy Requirements:**
- Warm Porcelain & Cobalt Signal aesthetic (`#F7F8FA` surface, `#FFFFFF` elevated cards, `1px solid #E5E7EB`, `#1D4ED8` cobalt interactive accents, `#059669`/`#D97706`/`#DC2626` semantic verdict badges, tabular numerals via `font-variant-numeric: tabular-nums`).
- **Typography:** Clean geometric sans + monospace (`Plus Jakarta Sans` + `JetBrains Mono` via Google Fonts with immediate system fallback `system-ui, -apple-system, sans-serif` / `ui-monospace, monospace` so offline/slow networks stay sharp).
- **Interactive Flows:**
  1. Unified Search Hero with `Auto | Token | Wallet` pill toggle, preset chips (`Token: BONK`, `Token: JUP`, `Token: WIF`), USD trade size buttons (`$100`, `$500`, `$2,500`, `$10,000`), and Phantom/Solflare wallet connect button (`Connect Wallet`).
  2. Honest status banner when `mode === "setup_required"` (`503 API_KEY_REQUIRED`) showing step-by-step instructions to claim/add `COINGECKO_API_KEY`, OR `DEMO SNAPSHOT MODE` notice when viewing real snapshots without a live key.
  3. **Token Shield Stage:** Plain-English verdict card (`SAFE` / `CAUTION` / `HIGH RISK` score bar + 5 check rows), Pool Depth Comparison table/bars showing price impact across top Solana pools, crisp 7-day Holder Trend SVG area chart (`charts.js`), top-20 whale distribution bar, and Interactive Solana Blink Card (`blink.js`) that fetches real `GET /api/actions/shield`, previews Blink buttons, and lets connected Phantom/Solflare sign/submit the real SPL Memo v2 transaction on-chain (or copy `dial.to` Blink action URL).
  4. **Wallet Slippage Receipt Stage:** Headline `Total adverse slippage cost` (`+$...` secondary net delta), swap-by-swap receipt rows (`Pool / Time / Exec vs 1m Open / Slippage bps / Cost`), `"Deeper pool exists today"` alert badge + quick `"Inspect Token"` drilldown links, and Wallet Holdings Authority Risk list.
  5. Persistent footer with required CoinGecko (`https://www.coingecko.com/en/api`) & GeckoTerminal (`https://www.geckoterminal.com`) attribution links and computed-estimate disclaimer.

- [ ] **Step 1: Generate crisp `public/assets/shield-icon.svg` and `public/assets/shield-icon.png`**
- [ ] **Step 2: Build `public/index.html`, `public/styles.css`, `public/charts.js`, `public/blink.js`, `public/app.js`** using `textContent` / `createElement` for all dynamic strings.
- [ ] **Step 3: Verify static assets served cleanly by `node --test test/*.test.mjs`** (add assertion that `GET /` returns `200` HTML).

---

### Task 8: Browser QA, Screenshots & Final Documentation (`README.md`)

**Files:**
- Create: `test/qa-fixture-server.mjs` (test-only helper for Chromium visual verification — never invoked by `src/server.mjs` or `npm start`)
- Create: `README.md`
- Create: `screenshots/*.png` (verified browser screenshots)

- [ ] **Step 1: Verify real `src/server.mjs` in Chromium via `ego-browser`** confirming `SETUP NEEDED` honest keyless experience (`503 API_KEY_REQUIRED`), Blink card UI, responsive mobile viewport (`390x844`) & desktop (`1280x800`), and `0` console/page errors.
- [ ] **Step 2: Run ephemeral `test/qa-fixture-server.mjs` in Chromium** to visually verify full Token Shield card, Pool Depth bars, Holder Trend SVG chart, Wallet Slippage Receipt table, and interactive Blink preview using realistic CoinGecko doc schemas; inspect screenshots with a read-only subagent for visual polish and fix any CSS/layout defect.
- [ ] **Step 3: Run full `node --test test/*.test.mjs` after final edit** to confirm 100% pass.
- [ ] **Step 4: Write `README.md`** containing project overview, setup steps (`.env.example`), `npm run capture` guide, `"How Coingecko API is used"` (exact 9 endpoints & Analyst tier notes), `"How Solana is used"` (`@solana/web3.js`, `getAccountInfo`, Actions v2.2 `actions.json`, SPL Memo v2), disclaimer + attribution, and verified screenshots.
