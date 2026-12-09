# SolShield — Superteam Earn Submission Packet

This guide contains everything needed to push, deploy, upload the narrated demo video, and submit **SolShield** to the CoinGecko × Superteam **Long Tail Hackathon — Consumer Apps Track** (`https://superteam.fun/earn/listing/long-tail-consumer-apps-with-coingecko-data`) before **2026-12-15 23:59 UTC (2026-12-16 07:59 CST)**.

---

## Final Launch Checklist (Only Final Review & Submit Click Remain!)

1. **GitHub & Live Deployment (Already Live & Verified!):**
   - Public GitHub repo: `https://github.com/an2604789-jpg/solshield`
   - Live HTTPS App: `https://solshield-smoky.vercel.app`
   - Verified `/api/health` (`"mode": "live"`), `/actions.json`, `GET/POST /api/actions/shield`, `GET /api/shield/token/*`, and `GET /api/shield/wallet/*`.

2. **Demo Video Uploaded & Unlisted Link Verified!**
   - Uploaded `e:\muse\solshield\demo\solshield-demo.mp4` (`85.9s`, `1280x720`, H.264/AAC narrated walkthrough) to YouTube (**Unlisted**):
   - YouTube Demo URL: `https://youtu.be/pcHvxeCXsAM` (verified unauthenticated `oEmbed` HTTP 200).

3. **Submit on Superteam Earn:**
   - Open `https://superteam.fun/earn/listing/long-tail-consumer-apps-with-coingecko-data` (pre-filled draft already opened in browser), verify X handle / optional tweet link, check confirmation, and click **Submit**.

---

## Copy-Paste Answers for Superteam Earn Submission Modal

### 1. Link to Your Submission
```text
https://solshield-smoky.vercel.app
```

### 2. Tweet Link *(optional)*
*(Post on X first, then paste its status URL here)*

```text
Built SolShield for the @coingecko_api x @superteam Long Tail Hackathon (Consumer Apps).

- 3-second pre-swap token safety check with trade-size price impact
- Wallet 1-minute OHLCV slippage receipt (find hidden execution cost + deeper pools)
- Native Solana Actions / Blink SPL Memo v2 safety stamp

Live App: https://solshield-smoky.vercel.app
GitHub: https://github.com/an2604789-jpg/solshield
```

### 3. Public GitHub repository
```text
https://github.com/an2604789-jpg/solshield
```

### 4. Demo video, up to 3 minutes (YouTube, Loom or X), viewable by anyone with the link
```text
https://youtu.be/pcHvxeCXsAM
```

### 5. Project name and one-line pitch
```text
SolShield — Beginner-friendly Solana pre-swap token safety shield (web app + MV3 Chrome DEX companion), 1-minute OHLCV wallet slippage receipt, and SPL Memo Blink attestation powered by CoinGecko Onchain API.
```

### 6. What role does Coingecko API play in your project?
```text
CoinGecko Onchain Pro/Analyst API powers 100% of SolShield's token safety, pool depth, and wallet slippage calculations via a strict server-side proxy (COINGECKO_API_KEY never touches browser JS) with TTL caching and concurrency bounding:

1. Pre-Swap Token Shield & Search (6 endpoints):
   - /onchain/search/pools?query={q}&network=solana&include=base_token,quote_token (token name/symbol search and DEX pool link resolution)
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
- Beginner-friendly input supports token names/tickers (e.g. BONK, POPCAT), pasted DEX/explorer links (Jupiter, Raydium, DexScreener, Pump.fun, Birdeye, Solscan, GeckoTerminal), or raw Solana addresses, plus 1-click PNG share cards.
- Includes a zero-build Manifest V3 Chrome extension (extension/) that displays a pre-swap SolShield overlay directly on live Solana DEX tabs (calling the server proxy with zero client API keys).
- Includes automated unit & HTTP integration tests (npm test), explicit CoinGecko & GeckoTerminal footer/API attribution, and computed-estimate disclaimers.
- Also includes verified live CoinGecko preset responses in data/snapshots.json (captured via npm run capture) so preset tokens (BONK, JUP, WIF) and the sample trader wallet remain testable even before setting an env key, while live mode works immediately when COINGECKO_API_KEY is configured.
```
