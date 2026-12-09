import { CoinGeckoError } from '../coingecko-client.mjs';
import { analyzeTokenShield } from '../engine/token-shield.mjs';
import { IGNORED_AUDIT_MINTS, analyzeWalletReceipt, selectAuditableTrades } from '../engine/wallet-receipt.mjs';
import { parseTradeUsd, validateSolanaAddress } from '../utils/solana-address.mjs';

const SPL_TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const SPL_TOKEN_2022_PROGRAM = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
const SYSTEM_PROGRAM = '11111111111111111111111111111111';
const QUOTE_SEARCH_MINTS = new Set([
  'So11111111111111111111111111111111111111112',
  'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
  'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB'
]);
const PRESET_SEARCH_TOKENS = [
  {
    mint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
    symbol: 'BONK',
    name: 'Bonk',
    topDex: 'raydium'
  },
  {
    mint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
    symbol: 'JUP',
    name: 'Jupiter',
    topDex: 'orca'
  },
  {
    mint: 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm',
    symbol: 'WIF',
    name: 'dogwifhat',
    topDex: 'raydium'
  }
];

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

  async function searchTokens(rawQuery, { limit = 6 } = {}) {
    const cleanQuery = typeof rawQuery === 'string'
      ? rawQuery.trim().replace(/^\$+/, '').replace(/\s+/g, ' ').trim()
      : '';
    if (cleanQuery.length < 2 || cleanQuery.length > 64) {
      throw createValidationError('Search query must be between 2 and 64 characters.', 'INVALID_QUERY');
    }

    const safeLimit = Math.min(10, Math.max(1, Number(limit) || 6));
    let searchRes;
    try {
      searchRes = await cgClient.fetchJson(
        `/onchain/search/pools?query=${encodeURIComponent(cleanQuery)}&network=solana&include=base_token,quote_token`
      );
    } catch (err) {
      if (err instanceof CoinGeckoError && err.code === 'API_KEY_REQUIRED' && cgClient.hasSnapshots) {
        const needle = cleanQuery.toLowerCase();
        const presetMatches = PRESET_SEARCH_TOKENS
          .filter((item) =>
            item.symbol.toLowerCase().includes(needle) ||
            item.name.toLowerCase().includes(needle) ||
            item.mint === cleanQuery
          )
          .slice(0, safeLimit)
          .map((item) => ({
            mint: item.mint,
            symbol: item.symbol,
            name: item.name,
            imageUrl: null,
            priceUsd: null,
            topReserveUsd: 0,
            volume24hUsd: 0,
            topDex: item.topDex,
            poolAddress: null,
            poolName: `${item.symbol} / SOL`,
            poolCount: 1
          }));
        if (presetMatches.length > 0) {
          return {
            query: cleanQuery,
            results: presetMatches,
            dataSource: 'snapshot',
            capturedAt: cgClient.getSnapshotMeta()?.capturedAt || null,
            fetchedAt: new Date().toISOString()
          };
        }
      }
      throw err;
    }

    const payload = searchRes.data || {};
    const includedMap = new Map();
    for (const item of payload.included || []) {
      if (item?.type === 'token' && item.id) {
        includedMap.set(item.id, item.attributes || {});
      }
    }

    const allowQuoteMatch = ['SOL', 'WSOL', 'USDC', 'USDT'].includes(cleanQuery.toUpperCase());
    const byMint = new Map();
    let poolOrder = 0;

    for (const pool of payload.data || []) {
      const currentOrder = poolOrder++;
      const attrs = pool?.attributes || {};
      const baseTokenId = pool?.relationships?.base_token?.data?.id || null;
      const tokenAttr = (baseTokenId && includedMap.get(baseTokenId)) || {};
      const inferredAddr = tokenAttr.address ||
        (typeof baseTokenId === 'string' && baseTokenId.startsWith('solana_')
          ? baseTokenId.slice('solana_'.length)
          : null);
      const check = validateSolanaAddress(inferredAddr || '');
      if (!check.valid) continue;

      const mint = check.normalized;
      if (!allowQuoteMatch && QUOTE_SEARCH_MINTS.has(mint)) continue;

      const reserveUsd = Number(attrs.reserve_in_usd) || 0;
      const volume24hUsd = Number(attrs.volume_usd?.h24) || 0;
      const rawPrice = Number(attrs.base_token_price_usd);
      const priceUsd = Number.isFinite(rawPrice) && rawPrice > 0 ? rawPrice : null;
      const dex = pool?.relationships?.dex?.data?.id || 'solana-dex';
      const poolAddress = attrs.address || null;
      const poolName = attrs.name || '';
      const fallbackName = poolName.split('/')[0]?.trim() || mint.slice(0, 6);
      const name = tokenAttr.name || fallbackName;
      const symbol = tokenAttr.symbol || name;
      const imageUrl = tokenAttr.image_url || null;
      const coingeckoCoinId = tokenAttr.coingecko_coin_id || null;

      const existing = byMint.get(mint);
      if (!existing) {
        byMint.set(mint, {
          mint,
          symbol,
          name,
          imageUrl,
          coingeckoCoinId,
          priceUsd,
          topReserveUsd: reserveUsd,
          volume24hUsd,
          topDex: dex,
          poolAddress,
          poolName,
          poolCount: 1,
          upstreamOrder: currentOrder
        });
      } else {
        existing.poolCount += 1;
        if (reserveUsd > existing.topReserveUsd) {
          existing.topReserveUsd = reserveUsd;
          existing.topDex = dex;
          existing.poolAddress = poolAddress;
          existing.poolName = poolName;
          if (priceUsd !== null) existing.priceUsd = priceUsd;
        }
        if (volume24hUsd > existing.volume24hUsd) {
          existing.volume24hUsd = volume24hUsd;
        }
        if (!existing.imageUrl && imageUrl) existing.imageUrl = imageUrl;
        if (!existing.coingeckoCoinId && coingeckoCoinId) existing.coingeckoCoinId = coingeckoCoinId;
      }
    }

    const queryUpper = cleanQuery.toUpperCase();
    const cleanSym = (s) => String(s || '').trim().replace(/^\$+/, '').toUpperCase();
    const results = [...byMint.values()]
      .sort((a, b) => {
        const aExactMatch = cleanSym(a.symbol) === queryUpper || a.name.toUpperCase() === queryUpper;
        const bExactMatch = cleanSym(b.symbol) === queryUpper || b.name.toUpperCase() === queryUpper;

        const aExactCg = a.coingeckoCoinId && aExactMatch && a.volume24hUsd >= 1_000 ? 1 : 0;
        const bExactCg = b.coingeckoCoinId && bExactMatch && b.volume24hUsd >= 1_000 ? 1 : 0;
        if (bExactCg !== aExactCg) return bExactCg - aExactCg;

        const aActiveCg = a.coingeckoCoinId && a.volume24hUsd >= 1_000 ? 1 : 0;
        const bActiveCg = b.coingeckoCoinId && b.volume24hUsd >= 1_000 ? 1 : 0;
        if (bActiveCg !== aActiveCg) return bActiveCg - aActiveCg;

        const aExactActive = cleanSym(a.symbol) === queryUpper && a.volume24hUsd >= 1_000 ? 1 : 0;
        const bExactActive = cleanSym(b.symbol) === queryUpper && b.volume24hUsd >= 1_000 ? 1 : 0;
        if (bExactActive !== aExactActive) return bExactActive - aExactActive;

        if (b.volume24hUsd !== a.volume24hUsd) return b.volume24hUsd - a.volume24hUsd;
        if (b.topReserveUsd !== a.topReserveUsd) return b.topReserveUsd - a.topReserveUsd;
        return a.upstreamOrder - b.upstreamOrder;
      })
      .map(({ upstreamOrder: _ignored, ...rest }) => rest)
      .slice(0, safeLimit);

    return {
      query: cleanQuery,
      results,
      dataSource: searchRes.source,
      capturedAt: searchRes.capturedAt || null,
      fetchedAt: new Date().toISOString()
    };
  }

  return {
    resolveAddress,
    searchTokens,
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
