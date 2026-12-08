import { CoinGeckoError } from '../coingecko-client.mjs';
import { analyzeTokenShield } from '../engine/token-shield.mjs';
import { IGNORED_AUDIT_MINTS, analyzeWalletReceipt, selectAuditableTrades } from '../engine/wallet-receipt.mjs';
import { parseTradeUsd, validateSolanaAddress } from '../utils/solana-address.mjs';

const SPL_TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const SPL_TOKEN_2022_PROGRAM = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
const SYSTEM_PROGRAM = '11111111111111111111111111111111';

function createValidationError(message, code = 'INVALID_ADDRESS') {
  return Object.assign(new Error(message), { statusCode: 400, code });
}

function summarizeSource(results) {
  const sources = results.filter(Boolean).map((r) => r.source);
  if (sources.includes('snapshot') && !sources.includes('live')) return 'snapshot';
  if (sources.every((s) => s === 'cache')) return 'cache';
  return 'live';
}

async function probeAccountKindViaRpc(address, rpcUrl, rpcFetchImpl) {
  if (!rpcUrl || !rpcFetchImpl) return null;
  try {
    const res = await rpcFetchImpl(rpcUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'getAccountInfo',
        params: [address, { encoding: 'jsonParsed' }]
      }),
      signal: AbortSignal.timeout(3_000)
    });
    if (!res.ok) return null;
    const json = await res.json();
    const value = json?.result?.value;
    if (!value) return null;
    const owner = value.owner;
    if (
      (owner === SPL_TOKEN_PROGRAM || owner === SPL_TOKEN_2022_PROGRAM) &&
      value.data?.parsed?.type === 'mint'
    ) {
      return 'token';
    }
    if (owner === SYSTEM_PROGRAM) {
      return 'wallet';
    }
    return null;
  } catch {
    return null;
  }
}

export function createShieldService({
  cgClient,
  rpcUrl = 'https://api.mainnet-beta.solana.com',
  rpcFetchImpl = globalThis.fetch
}) {
  async function resolveAddress(rawAddress, { mode = 'auto' } = {}) {
    const check = validateSolanaAddress(rawAddress);
    if (!check.valid) {
      throw createValidationError(check.reason || 'Invalid Solana address');
    }
    const address = check.normalized;
    const cleanMode = ['auto', 'token', 'wallet'].includes(mode) ? mode : 'auto';
    if (cleanMode === 'token' || cleanMode === 'wallet') {
      return {
        address,
        kind: cleanMode,
        resolvedBy: 'explicit_mode',
        fallbackNotice: false
      };
    }

    if (!cgClient.hasApiKey && !cgClient.hasSnapshots) {
      throw new CoinGeckoError(
        'COINGECKO_API_KEY is not configured and no verified snapshot covers this address.',
        { statusCode: 503, code: 'API_KEY_REQUIRED' }
      );
    }

    const rpcKind = await probeAccountKindViaRpc(address, rpcUrl, rpcFetchImpl);
    if (rpcKind) {
      return {
        address,
        kind: rpcKind,
        resolvedBy: 'solana_rpc',
        fallbackNotice: false
      };
    }

    try {
      await cgClient.fetchJson(`/onchain/networks/solana/tokens/${address}/info`);
      return {
        address,
        kind: 'token',
        resolvedBy: 'coingecko_probe',
        fallbackNotice: false
      };
    } catch (err) {
      if (err instanceof CoinGeckoError && err.statusCode === 404) {
        return {
          address,
          kind: 'wallet',
          resolvedBy: 'coingecko_404_fallback',
          fallbackNotice: true
        };
      }
      throw err;
    }
  }

  async function getTokenShield(rawMint, { tradeUsd = 500 } = {}) {
    const check = validateSolanaAddress(rawMint);
    if (!check.valid) {
      throw createValidationError(check.reason || 'Invalid Solana token mint', 'INVALID_MINT');
    }
    const mint = check.normalized;
    const safeTradeUsd = parseTradeUsd(tradeUsd, 500);

    const paths = [
      `/onchain/networks/solana/tokens/${mint}/info`,
      `/onchain/networks/solana/tokens/${mint}?include=top_pools`,
      `/onchain/networks/solana/tokens/${mint}/top_holders?holders=20`,
      `/onchain/networks/solana/tokens/${mint}/holders_chart?days=7`,
      `/onchain/networks/solana/tokens/${mint}/trades`
    ];

    const settled = await cgClient.fetchMany(paths);
    const [infoRes, poolsRes, holdersRes, chartRes, tradesRes] = settled;

    if (infoRes.status === 'rejected' && poolsRes.status === 'rejected') {
      throw infoRes.reason;
    }
    if (infoRes.status === 'rejected') {
      throw infoRes.reason;
    }
    if (poolsRes.status === 'rejected') {
      throw poolsRes.reason;
    }

    const fulfilled = [infoRes.value, poolsRes.value];
    const optionalPayload = (res) => {
      if (res.status === 'fulfilled') {
        fulfilled.push(res.value);
        return res.value.data;
      }
      return null;
    };

    const result = analyzeTokenShield({
      mint,
      tradeUsd: safeTradeUsd,
      infoPayload: infoRes.value.data,
      tokenPoolsPayload: poolsRes.value.data,
      topHoldersPayload: optionalPayload(holdersRes),
      holdersChartPayload: optionalPayload(chartRes),
      tradesPayload: optionalPayload(tradesRes)
    });

    const capturedAt = fulfilled.find((r) => r.capturedAt)?.capturedAt || null;
    return {
      ...result,
      dataSource: summarizeSource(fulfilled),
      capturedAt,
      fetchedAt: new Date().toISOString()
    };
  }

  async function getWalletReceipt(rawAddress) {
    const check = validateSolanaAddress(rawAddress);
    if (!check.valid) {
      throw createValidationError(check.reason || 'Invalid Solana wallet address', 'INVALID_WALLET');
    }
    const address = check.normalized;

    const corePaths = [
      `/onchain/wallets/${address}/balances?networks=solana`,
      `/onchain/wallets/${address}/pnl?networks=solana`,
      `/onchain/networks/solana/wallets/${address}/trades?per_page=20`
    ];
    const [balRes, pnlRes, tradesRes] = await cgClient.fetchMany(corePaths);

    if (balRes.status === 'rejected') throw balRes.reason;
    const fulfilled = [balRes.value];
    const pnlPayload = pnlRes.status === 'fulfilled' ? (fulfilled.push(pnlRes.value), pnlRes.value.data) : null;
    const tradesPayload = tradesRes.status === 'fulfilled' ? (fulfilled.push(tradesRes.value), tradesRes.value.data) : null;

    const trades = selectAuditableTrades(tradesPayload, 8);

    // Fetch 1-minute OHLCV per trade's pool/timestamp window cleanly
    const ohlcvTasks = trades.map((t) => ({
      poolAddress: t.poolAddress,
      path: `/onchain/networks/solana/pools/${t.poolAddress}/ohlcv/minute?aggregate=1&limit=15&before_timestamp=${t.epochSec + 120}`
    }));

    // Deduplicate traded target mints (cap <= 4) for deeper current pool comparison
    const tradedMintSet = new Set();
    for (const t of trades) {
      for (const candidate of [t.toTokenAddress, t.fromTokenAddress]) {
        if (candidate && !IGNORED_AUDIT_MINTS.has(candidate)) {
          tradedMintSet.add(candidate);
          if (tradedMintSet.size >= 4) break;
        }
      }
      if (tradedMintSet.size >= 4) break;
    }
    const tradedMints = [...tradedMintSet];

    // Inspect top 5 non-stablecoin holdings for active Mint/Freeze authority risks
    const rawBalances = balRes.value.data?.data?.attributes?.balances || [];
    const holdingMints = rawBalances
      .map((b) => b.address)
      .filter((addr) => addr && !IGNORED_AUDIT_MINTS.has(addr))
      .slice(0, 5);

    const secondaryPaths = [
      ...ohlcvTasks.map((t) => t.path),
      ...tradedMints.map((m) => `/onchain/networks/solana/tokens/${m}?include=top_pools`),
      ...holdingMints.map((m) => `/onchain/networks/solana/tokens/${m}/info`)
    ];
    const secondaryResults = secondaryPaths.length > 0 ? await cgClient.fetchMany(secondaryPaths) : [];

    const ohlcvByPool = {};
    let offset = 0;
    for (const task of ohlcvTasks) {
      const r = secondaryResults[offset++];
      if (r?.status === 'fulfilled') {
        fulfilled.push(r.value);
        // Merge multiple OHLCV windows if same pool appears at different times
        if (!ohlcvByPool[task.poolAddress]) {
          ohlcvByPool[task.poolAddress] = r.value.data;
        } else {
          const existingList = ohlcvByPool[task.poolAddress]?.data?.attributes?.ohlcv_list || [];
          const nextList = r.value.data?.data?.attributes?.ohlcv_list || [];
          ohlcvByPool[task.poolAddress] = {
            ...ohlcvByPool[task.poolAddress],
            data: {
              attributes: {
                ohlcv_list: [...existingList, ...nextList]
              }
            }
          };
        }
      }
    }

    const topPoolsByMint = {};
    for (const mint of tradedMints) {
      const r = secondaryResults[offset++];
      if (r?.status === 'fulfilled') {
        fulfilled.push(r.value);
        topPoolsByMint[mint] = r.value.data;
      }
    }

    const tokenInfoByMint = {};
    for (const mint of holdingMints) {
      const r = secondaryResults[offset++];
      if (r?.status === 'fulfilled') {
        fulfilled.push(r.value);
        tokenInfoByMint[mint] = r.value.data;
      }
    }

    const receipt = analyzeWalletReceipt({
      address,
      balancesPayload: balRes.value.data,
      pnlPayload,
      trades,
      ohlcvByPool,
      topPoolsByMint,
      tokenInfoByMint
    });

    const capturedAt = fulfilled.find((r) => r.capturedAt)?.capturedAt || null;
    return {
      ...receipt,
      dataSource: summarizeSource(fulfilled),
      capturedAt,
      fetchedAt: new Date().toISOString()
    };
  }

  return {
    resolveAddress,
    getTokenShield,
    getWalletReceipt,
    status: () => ({
      mode: cgClient.hasApiKey ? 'live' : cgClient.hasSnapshots ? 'snapshot' : 'setup_required',
      hasApiKey: cgClient.hasApiKey,
      hasSnapshots: cgClient.hasSnapshots,
      snapshotMeta: cgClient.getSnapshotMeta(),
      rpcConfigured: Boolean(rpcUrl)
    })
  };
}
