import { extractPoolReserveUsd, toFiniteNumber } from './token-shield.mjs';

export const IGNORED_AUDIT_MINTS = new Set([
  '11111111111111111111111111111111',
  'So11111111111111111111111111111111111111112',
  'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', // USDC
  'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB' // USDT
]);

const INACTIVE_AUTHORITY_VALUES = new Set(['no', 'none', 'disabled', 'false', '']);

function isAuthorityActive(val) {
  if (val === undefined || val === null) return false;
  return !INACTIVE_AUTHORITY_VALUES.has(String(val).trim().toLowerCase());
}

/**
 * Selects up to maxTrades non-anomalous swaps deduplicated by (pool_address, minuteBucket), newest first.
 */
export function selectAuditableTrades(tradesPayload, maxTrades = 8) {
  const rows = Array.isArray(tradesPayload?.data) ? tradesPayload.data : [];
  const normalized = [];
  for (const row of rows) {
    const a = row?.attributes;
    if (!a || a.is_anomalous === true) continue;
    const epochMs = Date.parse(a.block_timestamp);
    const vol = toFiniteNumber(a.volume_in_usd, 0);
    if (!a.pool_address || !Number.isFinite(epochMs) || vol <= 0) continue;
    normalized.push({
      id: row.id || a.tx_hash,
      txHash: a.tx_hash || row.id,
      poolAddress: a.pool_address,
      poolDex: a.pool_dex || 'solana-dex',
      blockTimestamp: a.block_timestamp,
      epochSec: Math.floor(epochMs / 1000),
      kind: a.kind || 'swap',
      fromTokenAddress: a.from_token_address,
      toTokenAddress: a.to_token_address,
      fromTokenAmount: toFiniteNumber(a.from_token_amount, 0),
      toTokenAmount: toFiniteNumber(a.to_token_amount, 0),
      priceFromInUsd: a.price_from_in_usd,
      priceToInUsd: a.price_to_in_usd,
      volumeUsd: Math.round(vol * 100) / 100
    });
  }

  normalized.sort((a, b) => b.epochSec - a.epochSec);
  const seen = new Set();
  const selected = [];
  for (const trade of normalized) {
    const minuteBucket = Math.floor(trade.epochSec / 60);
    const dedupeKey = `${trade.poolAddress}:${minuteBucket}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    selected.push(trade);
    if (selected.length >= maxTrades) break;
  }
  return selected;
}

/**
 * Compares a single swap against its pool's 1-minute OHLCV candle open baseline.
 * Returns positive slippageBps for adverse execution, and strict adverseCostUsd >= 0.
 */
export function computeTradeSlippage({ trade, ohlcvPayload }) {
  const baseInfo = {
    txHash: trade.txHash,
    poolAddress: trade.poolAddress,
    poolDex: trade.poolDex,
    blockTimestamp: trade.blockTimestamp,
    kind: trade.kind,
    fromTokenAddress: trade.fromTokenAddress,
    toTokenAddress: trade.toTokenAddress,
    volumeUsd: trade.volumeUsd
  };

  const candles = ohlcvPayload?.data?.attributes?.ohlcv_list;
  const baseAddr = ohlcvPayload?.meta?.base?.address;
  const baseSymbol = ohlcvPayload?.meta?.base?.symbol || 'TOKEN';
  const quoteSymbol = ohlcvPayload?.meta?.quote?.symbol || 'QUOTE';

  if (!Array.isArray(candles) || candles.length === 0 || !baseAddr) {
    return {
      ...baseInfo,
      pairLabel: `${baseSymbol} / ${quoteSymbol}`,
      matched: false,
      reason: 'ohlcv_unavailable',
      execPriceUsd: null,
      benchmarkUsd: null,
      slippageBps: null,
      adverseCostUsd: 0,
      netDeltaUsd: 0
    };
  }

  const tradeEpoch = trade.epochSec ?? Math.floor(Date.parse(trade.blockTimestamp) / 1000);
  const candidates = candles
    .map((c) => ({ ts: toFiniteNumber(c[0], 0), open: toFiniteNumber(c[1], 0) }))
    .filter((c) => c.ts > 0 && c.open > 0 && c.ts <= tradeEpoch && tradeEpoch - c.ts <= 300)
    .sort((a, b) => b.ts - a.ts);

  const exact = candidates.find((c) => c.ts <= tradeEpoch && tradeEpoch < c.ts + 60);
  const candle = exact || candidates[0];
  if (!candle) {
    return {
      ...baseInfo,
      pairLabel: `${baseSymbol} / ${quoteSymbol}`,
      matched: false,
      reason: 'candle_stale_or_missing',
      execPriceUsd: null,
      benchmarkUsd: null,
      slippageBps: null,
      adverseCostUsd: 0,
      netDeltaUsd: 0
    };
  }

  const benchmarkUsd = candle.open;
  let execPriceUsd = NaN;
  let signedDeltaRatio = 0;

  if (trade.toTokenAddress === baseAddr) {
    execPriceUsd = toFiniteNumber(trade.priceToInUsd, NaN);
    signedDeltaRatio = Number.isFinite(execPriceUsd) ? (execPriceUsd - benchmarkUsd) / benchmarkUsd : NaN;
  } else if (trade.fromTokenAddress === baseAddr) {
    execPriceUsd = toFiniteNumber(trade.priceFromInUsd, NaN);
    signedDeltaRatio = Number.isFinite(execPriceUsd) ? (benchmarkUsd - execPriceUsd) / benchmarkUsd : NaN;
  } else {
    return {
      ...baseInfo,
      pairLabel: `${baseSymbol} / ${quoteSymbol}`,
      matched: false,
      reason: 'pair_mismatch',
      execPriceUsd: null,
      benchmarkUsd,
      slippageBps: null,
      adverseCostUsd: 0,
      netDeltaUsd: 0
    };
  }

  if (!Number.isFinite(execPriceUsd) || execPriceUsd <= 0 || !Number.isFinite(signedDeltaRatio)) {
    return {
      ...baseInfo,
      pairLabel: `${baseSymbol} / ${quoteSymbol}`,
      matched: false,
      reason: 'invalid_exec_price',
      execPriceUsd: null,
      benchmarkUsd,
      slippageBps: null,
      adverseCostUsd: 0,
      netDeltaUsd: 0
    };
  }

  const slippageBps = Math.round(signedDeltaRatio * 10_000);
  const rawCostUsd = trade.volumeUsd * (slippageBps / 10_000);
  return {
    ...baseInfo,
    targetMint: baseAddr,
    targetSymbol: baseSymbol,
    pairLabel: `${baseSymbol} / ${quoteSymbol}`,
    matched: true,
    matchKind: exact ? 'exact_minute' : 'prior_5m_candle',
    execPriceUsd,
    benchmarkUsd,
    slippageBps,
    adverseCostUsd: Math.round(Math.max(0, rawCostUsd) * 100) / 100,
    netDeltaUsd: Math.round(rawCostUsd * 100) / 100
  };
}

/**
 * Combines wallet balances, PnL, selected recent trades + 1m OHLCV benchmarks,
 * current pool comparisons, and token authority metadata into a Wallet Slippage & Safety Receipt.
 */
export function analyzeWalletReceipt({
  address,
  balancesPayload,
  pnlPayload = null,
  trades = [],
  ohlcvByPool = {},
  topPoolsByMint = {},
  tokenInfoByMint = {}
}) {
  const bAttr = balancesPayload?.data?.attributes || {};
  const pAttr = pnlPayload?.data?.attributes || {};
  const rawBalances = Array.isArray(bAttr.balances) ? bAttr.balances : [];

  const swaps = trades.map((trade) => {
    const ohlcv = ohlcvByPool[trade.poolAddress] || null;
    const item = computeTradeSlippage({ trade, ohlcvPayload: ohlcv });

    const mintCandidate =
      !IGNORED_AUDIT_MINTS.has(item.targetMint) ? item.targetMint :
      !IGNORED_AUDIT_MINTS.has(trade.toTokenAddress) ? trade.toTokenAddress :
      !IGNORED_AUDIT_MINTS.has(trade.fromTokenAddress) ? trade.fromTokenAddress : null;

    let deeperPool = null;
    if (mintCandidate && topPoolsByMint[mintCandidate]?.included) {
      const pools = topPoolsByMint[mintCandidate].included
        .filter((p) => p?.attributes)
        .map((p) => ({
          address: p.attributes.address || p.id,
          name: p.attributes.name || 'Solana Pool',
          dex: p.relationships?.dex?.data?.id || 'solana-dex',
          reserveUsd: extractPoolReserveUsd(p.attributes)
        }))
        .sort((a, b) => b.reserveUsd - a.reserveUsd);

      const currentBest = pools[0] || null;
      const executedPool = pools.find((p) => p.address === trade.poolAddress);
      const executedReserve = executedPool ? executedPool.reserveUsd : 0;
      if (
        currentBest &&
        currentBest.address !== trade.poolAddress &&
        currentBest.reserveUsd > Math.max(executedReserve * 1.25, executedReserve + 10_000)
      ) {
        deeperPool = {
          address: currentBest.address,
          name: currentBest.name,
          dex: currentBest.dex,
          currentReserveUsd: currentBest.reserveUsd,
          executedPoolCurrentReserveUsd: executedPool ? executedPool.reserveUsd : null
        };
      }
    }

    return {
      ...item,
      inspectMint: mintCandidate,
      deeperPool
    };
  });

  const totalSlippageCostUsd = Math.round(
    swaps.reduce((acc, s) => acc + Math.max(0, toFiniteNumber(s.adverseCostUsd, 0)), 0) * 100
  ) / 100;
  const netExecutionDeltaUsd = Math.round(
    swaps.reduce((acc, s) => acc + toFiniteNumber(s.netDeltaUsd, 0), 0) * 100
  ) / 100;
  const deeperPoolCount = swaps.filter((s) => Boolean(s.deeperPool)).length;

  const holdings = rawBalances.map((b) => {
    const infoAttr = tokenInfoByMint[b.address]?.data?.attributes || null;
    const mintAuthorityActive = infoAttr ? isAuthorityActive(infoAttr.mint_authority) : false;
    const freezeAuthorityActive = infoAttr ? isAuthorityActive(infoAttr.freeze_authority) : false;
    const devHoldingPct = infoAttr ? toFiniteNumber(infoAttr.developer_holding_percentage, 0) : 0;
    const liquidityUsd = toFiniteNumber(b.total_reserve_in_usd, 0);
    const hasHazard =
      mintAuthorityActive ||
      freezeAuthorityActive ||
      devHoldingPct >= 10 ||
      (!IGNORED_AUDIT_MINTS.has(b.address) && liquidityUsd > 0 && liquidityUsd < 5_000);

    return {
      address: b.address,
      symbol: b.symbol || infoAttr?.symbol || 'TOKEN',
      name: b.name || infoAttr?.name || 'Unknown',
      valueUsd: Math.round(toFiniteNumber(b.value_usd, 0) * 100) / 100,
      priceUsd: toFiniteNumber(b.price_usd, null),
      h24ChangePct: toFiniteNumber(b.h24_price_change_percentage, null),
      liquidityUsd,
      mintAuthorityActive,
      freezeAuthorityActive,
      devHoldingPct,
      hasHazard
    };
  });

  const riskyHoldings = holdings.filter((h) => h.hasHazard);

  return {
    address,
    totalValueUsd: Math.round(toFiniteNumber(bAttr.total_value_usd, 0) * 100) / 100,
    totalHoldings: toFiniteNumber(bAttr.total_holdings, rawBalances.length),
    realizedPnlUsd: toFiniteNumber(pAttr.total_realized_pnl_usd, null),
    unrealizedPnlUsd: toFiniteNumber(pAttr.total_unrealized_pnl_usd, null),
    auditedSwapsCount: swaps.length,
    matchedSwapsCount: swaps.filter((s) => s.matched).length,
    totalSlippageCostUsd,
    netExecutionDeltaUsd,
    comparisonBasis: 'current_top_pools',
    deeperPoolCount,
    swaps,
    holdings: holdings.slice(0, 12),
    riskyHoldings
  };
}
