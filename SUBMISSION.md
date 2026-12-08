# SolShield — Superteam Earn Submission Packet

This guide contains everything needed to push, deploy, upload the narrated demo video, and submit **SolShield** to the CoinGecko × Superteam **Long Tail Hackathon — Consumer Apps Track** (`https://superteam.fun/earn/listing/long-tail-consumer-apps-with-coingecko-data`) before **2026-12-15 23:59 UTC (2026-12-16 07:59 CST)**.

---

## Morning 3-Step Launch Checklist (~5 Minutes)

1. **Refresh GitHub write auth & push `main`:**
   The public repository `https://github.com/an2604789-jpg/solshield` is already created, and all project files (excluding `.env` and `demo/*.mp4`) are committed locally. Refresh your `gh` token with repository write access and push:
   ```powershell
   cd e:\muse\solshield
   gh auth login
   git push -u origin main
   ```

2. **Deploy live HTTPS URL (Vercel 1-click):**
   - Open: [Deploy SolShield to Vercel](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fan2604789-jpg%2Fsolshield&env=COINGECKO_API_KEY)
   - Authorize Vercel with GitHub, paste your `COINGECKO_API_KEY` from local `e:\muse\solshield\.env`, and deploy.
   - Verify:
     - `https://<your-vercel-app>.vercel.app/api/health` returns `{ "ok": true, "mode": "live" }`
     - `https://<your-vercel-app>.vercel.app/actions.json` returns the Solana Actions manifest JSON.

3. **Upload demo video & submit on Superteam Earn:**
   - Upload `e:\muse\solshield\demo\solshield-demo.mp4` (`85.9s`, `1280x720`, H.264/AAC narrated walkthrough with burned-in English captions) to YouTube (Unlisted) or Loom.
   - *(Optional)* Post the X tweet draft below tagging `@coingecko_api` and `@superteam`.
   - Open `https://superteam.fun/earn/listing/long-tail-consumer-apps-with-coingecko-data`, click **Submit Now**, paste the prepared fields below, check confirmation, and submit!

---

## Copy-Paste Answers for Superteam Earn Submission Modal

### 1. Link to Your Submission
> Paste your **deployed Vercel Live URL** (`https://<your-vercel-app>.vercel.app`) — preferred for judges — or `https://github.com/an2604789-jpg/solshield` if submitting repo-first.

### 2. Tweet Link *(optional)*
*(Post on X first, then paste its status URL here)*

```text
Built SolShield for the @coingecko_api x @superteam Long Tail Hackathon (Consumer Apps).

- 3-second pre-swap token safety check with trade-size price impact
- Wallet 1-minute OHLCV slippage receipt (find hidden execution cost + deeper pools)
- Native Solana Actions / Blink SPL Memo v2 safety stamp

GitHub: https://github.com/an2604789-jpg/solshield
```

### 3. Public GitHub repository
```text
https://github.com/an2604789-jpg/solshield
```

### 4. Demo video, up to 3 minutes (YouTube, Loom or X), viewable by anyone with the link
> Paste the YouTube (Unlisted) / Loom link after uploading `e:\muse\solshield\demo\solshield-demo.mp4` (`1m 26s`).

### 5. Project name and one-line pitch
```text
SolShield — Plain-English Solana pre-swap token safety shield, 1-minute OHLCV wallet slippage receipt, and SPL Memo Blink attestation powered by CoinGecko Onchain API.
```

### 6. What role does Coingecko API play in your project?
```text
CoinGecko Onchain Pro/Analyst API powers 100% of SolShield's token safety, pool depth, and wallet slippage calculations via a strict server-side proxy (COINGECKO_API_KEY never touches browser JS) with TTL caching and concurrency bounding:

1. Pre-Swap Token Shield (5 endpoints):
   - /onchain/networks/solana/tokens/{mint}/info (mint_authority, freeze_authority, dev holding %, GT Score, holder distribution)
   - /onchain/networks/solana/tokens/{mint}?include=top_pools (spot price, FDV, volume, and DEX pool liquidity)
   - /onchain/networks/solana/tokens/{mint}/top_holders?holders=20 (top wallet concentrations)
   - /onchain/networks/solana/tokens/{mint}/holders_chart?days=7 (7-day holder growth or contraction series)
   - /onchain/networks/solana/tokens/{mint}/trades (outlier-filtered recent buy/sell order flow via is_anomalous)

2. Wallet 1-Minute OHLCV Slippage Receipt (4+ endpoints):
   - /onchain/wallets/{address}/balances?networks=solana (Solana portfolio holdings)
   - /onchain/wallets/{address}/pnl?networks=solana (realized & unrealized PnL)
   - /onchain/networks/solana/wallets/{address}/trades?per_page=20 (clean historical swaps)
   - /onchain/networks/solana/pools/{pool}/ohlcv/minute?aggregate=1 (matches each swap's execution price and token direction against that minute's opening candle to quantify adverse slippage cost in USD and bps, alongside top_pools depth comparisons).
```

### 7. How does your project use Solana?
```text
SolShield uses Solana across three concrete layers:
1. Canonical Public Key Validation & RPC Inspection: Uses @solana/web3.js PublicKey validation and Solana RPC getAccountInfo (detecting SPL Token / Token-2022 mint accounts vs System Program wallets) in unified Auto search mode.
2. Client-Side Wallet Connection: Integrates browser wallet providers (Phantom / Solflare) strictly client-side with zero custodial key handling to audit a user's wallet or sign attestations.
3. Spec-Compliant Solana Actions / Blinks + SPL Memo v2: Exposes GET /actions.json and OPTIONS/GET/POST /api/actions/shield (v2.2 Action headers + CORS), fetching a finalized Solana mainnet blockhash and serializing an unsigned zero-transfer SPL Memo v2 transaction (MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr) encoding "solshield:v1|mint=...|verdict=...|score=...|tradeUsd=...".
```

### 8. Team members' X handles
> Enter your X handle (or `N/A — solo builder` if you do not wish to share one).

### 9. Any feedback on building with Coingecko API?
```text
The combination of Solana wallet trades (/onchain/networks/solana/wallets/{address}/trades), 1-minute pool OHLCV candles, mint/freeze authority metadata, and gt_score made building an end-to-end execution receipt straightforward without needing a separate DEX indexer.

Two concrete areas that could be even smoother for Solana builders:
1. In /tokens/{mint}?include=top_pools, some pools return reserve_in_usd directly while others split liquidity into base_token_liquidity_usd and quote_token_liquidity_usd without reserve_in_usd, requiring defensive parsing.
2. Adding historical pool reserve snapshots (or pool reserve_in_usd at trade timestamp) would let slippage audits compare exact historical alternative pool liquidity rather than only current top_pools depth.
```

### 10. Anything Else?
```text
- Original build with zero bundler bloat (Node 22+ native HTTP server + @solana/web3.js + vanilla ES modules).
- Includes 21 passing automated unit & HTTP integration tests (npm test), explicit CoinGecko & GeckoTerminal footer/API attribution, and computed-estimate disclaimers.
- Also includes verified live CoinGecko preset responses in data/snapshots.json (captured via npm run capture) so preset tokens (BONK, JUP, WIF) and the sample trader wallet remain testable even before setting an env key, while live mode works immediately when COINGECKO_API_KEY is configured.
```
