import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCoinGeckoClient, loadEnvFile } from '../src/coingecko-client.mjs';
import { selectAuditableTrades, IGNORED_AUDIT_MINTS } from '../src/engine/wallet-receipt.mjs';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
loadEnvFile(path.join(ROOT_DIR, '.env'), process.env);

const DEFAULT_WALLET = '2Z4H42c3fvSuhW6qzxxjdq3RwwQTKe2aEPj7JLviq5jq';
const PRESET_TOKENS = [
  { symbol: 'BONK', mint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263' },
  { symbol: 'JUP', mint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN' },
  { symbol: 'WIF', mint: 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm' }
];

async function main() {
  const apiKey = process.env.COINGECKO_API_KEY?.trim();
  if (!apiKey) {
    console.error('Error: COINGECKO_API_KEY is required in .env or environment to capture real snapshots.');
    process.exit(1);
  }

  const cg = createCoinGeckoClient({ apiKey });
  const responses = {};

  async function capturePath(reqPath) {
    try {
      const { data } = await cg.fetchJson(reqPath, { bypassCache: true });
      responses[reqPath] = data;
      console.log(`  OK  ${reqPath}`);
      return data;
    } catch (err) {
      console.warn(`  WARN ${reqPath} -> ${err.statusCode || ''} ${err.message}`);
      return null;
    }
  }

  for (const token of PRESET_TOKENS) {
    console.log(`Capturing token ${token.symbol} (${token.mint})...`);
    await capturePath(`/onchain/networks/solana/tokens/${token.mint}/info`);
    await capturePath(`/onchain/networks/solana/tokens/${token.mint}?include=top_pools`);
    await capturePath(`/onchain/networks/solana/tokens/${token.mint}/top_holders?holders=20`);
    await capturePath(`/onchain/networks/solana/tokens/${token.mint}/holders_chart?days=7`);
    await capturePath(`/onchain/networks/solana/tokens/${token.mint}/trades`);
  }

  const walletAddr = process.env.CAPTURE_WALLET_ADDRESS?.trim() || process.argv[2] || DEFAULT_WALLET;
  if (walletAddr) {
    console.log(`Capturing wallet ${walletAddr}...`);
    const bal = await capturePath(`/onchain/wallets/${walletAddr}/balances?networks=solana`);
    await capturePath(`/onchain/wallets/${walletAddr}/pnl?networks=solana`);
    const tradesPayload = await capturePath(`/onchain/networks/solana/wallets/${walletAddr}/trades?per_page=20`);
    const selected = selectAuditableTrades(tradesPayload, 8);
    const tradedMints = new Set();
    for (const t of selected) {
      await capturePath(
        `/onchain/networks/solana/pools/${t.poolAddress}/ohlcv/minute?aggregate=1&limit=15&before_timestamp=${t.epochSec + 120}`
      );
      for (const c of [t.toTokenAddress, t.fromTokenAddress]) {
        if (c && !IGNORED_AUDIT_MINTS.has(c) && tradedMints.size < 4) tradedMints.add(c);
      }
    }
    for (const m of tradedMints) {
      await capturePath(`/onchain/networks/solana/tokens/${m}?include=top_pools`);
    }
    const rawBalances = bal?.data?.attributes?.balances || [];
    for (const b of rawBalances.filter((x) => x.address && !IGNORED_AUDIT_MINTS.has(x.address)).slice(0, 5)) {
      await capturePath(`/onchain/networks/solana/tokens/${b.address}/info`);
    }
  }

  const outPath = path.join(ROOT_DIR, 'data', 'snapshots.json');
  await fs.mkdir(path.dirname(outPath), { recursive: true });
  await fs.writeFile(
    outPath,
    JSON.stringify(
      {
        capturedAt: new Date().toISOString(),
        presets: {
          tokens: PRESET_TOKENS,
          wallet: walletAddr || null
        },
        responses
      },
      null,
      2
    ),
    'utf8'
  );
  console.log(`Saved ${Object.keys(responses).length} real CoinGecko responses to ${outPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
