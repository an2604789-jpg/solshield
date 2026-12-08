const INACTIVE_AUTHORITY_VALUES = new Set(['no', 'none', 'disabled', 'false', '']);

export function toFiniteNumber(value, fallback = 0) {
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
}

function isAuthorityActive(val) {
  if (val === undefined || val === null) return null;
  return !INACTIVE_AUTHORITY_VALUES.has(String(val).trim().toLowerCase());
}

/**
 * Extracts USD liquidity reserve from GeckoTerminal/CoinGecko pool attributes,
 * falling back cleanly to split base + quote liquidity fields when reserve_in_usd is omitted.
 */
export function extractPoolReserveUsd(poolAttr = {}) {
  const direct = toFiniteNumber(poolAttr?.reserve_in_usd, NaN);
  if (Number.isFinite(direct) && direct >= 0) {
    return direct;
  }
  const baseLiq = Math.max(0, toFiniteNumber(poolAttr?.base_token_liquidity_usd, 0));
  const quoteLiq = Math.max(0, toFiniteNumber(poolAttr?.quote_token_liquidity_usd, 0));
  return Math.round((baseLiq + quoteLiq) * 100) / 100;
}

/**
 * Estimates constant-product price impact (%) and basis points for a swap of tradeUsd
 * inside a pool with poolReserveUsd depth. Clearly framed as a structural liquidity estimate.
 */
export function estimatePoolPriceImpact(tradeUsd, poolReserveUsd) {
  const safeTrade = Math.max(0, toFiniteNumber(tradeUsd, 0));
  const safeReserve = Math.max(0, toFiniteNumber(poolReserveUsd, 0));
  if (safeReserve <= 0) {
    return {
      tradeUsd: safeTrade,
      poolReserveUsd: 0,
      impactPct: safeTrade > 0 ? 100 : 0,
      impactBps: safeTrade > 0 ? 10000 : 0
    };
  }
  const impactPct = (safeTrade / (safeReserve + safeTrade)) * 100;
  return {
    tradeUsd: safeTrade,
    poolReserveUsd: safeReserve,
    impactPct: Math.round(impactPct * 1000) / 1000,
    impactBps: Math.round(impactPct * 100)
  };
}

function computeAgeDays(createdAt) {
  if (!createdAt) return null;
  const ms = Date.now() - Date.parse(createdAt);
  if (!Number.isFinite(ms) || ms < 0) return null;
  return Math.round((ms / 86_400_000) * 10) / 10;
}

function formatUsdCompact(n) {
  if (!Number.isFinite(n)) return '$0';
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `$${(n / 1_000).toFixed(1)}K`;
  return `$${n.toFixed(0)}`;
}

function buildAuthorityCheck(attr) {
  const mintActive = isAuthorityActive(attr.mint_authority);
  const freezeActive = isAuthorityActive(attr.freeze_authority);
  if (mintActive === null && freezeActive === null) {
    return {
      check: {
        id: 'authority',
        title: 'Contract Authorities',
        status: 'UNKNOWN',
        summary: 'Mint & freeze authority status unavailable',
        detail: 'CoinGecko metadata omitted mint_authority / freeze_authority fields.'
      },
      points: 10,
      hardCap: 100,
      mintActive: null,
      freezeActive: null
    };
  }
  if (mintActive && freezeActive) {
    return {
      check: {
        id: 'authority',
        title: 'Contract Authorities',
        status: 'FAIL',
        summary: 'Both Mint & Freeze authorities are still active',
        detail: 'The token issuer can mint extra supply or freeze holder accounts.'
      },
      points: 0,
      hardCap: 38,
      mintActive,
      freezeActive
    };
  }
  if (mintActive || freezeActive) {
    const which = mintActive ? 'Mint authority' : 'Freeze authority';
    return {
      check: {
        id: 'authority',
        title: 'Contract Authorities',
        status: 'WARN',
        summary: `${which} remains active`,
        detail: `${which} is not renounced, creating supply or transfer control risk.`
      },
      points: 8,
      hardCap: 68,
      mintActive,
      freezeActive
    };
  }
  return {
    check: {
      id: 'authority',
      title: 'Contract Authorities',
      status: 'PASS',
      summary: 'Mint & Freeze authorities renounced',
      detail: 'No account can mint new supply or freeze holder wallets.'
    },
    points: 25,
    hardCap: 100,
    mintActive: false,
    freezeActive: false
  };
}

function buildLiquidityCheck(pools, tradeUsd) {
  const best = pools[0] || null;
  if (!best || best.reserveUsd <= 0) {
    return {
      check: {
        id: 'liquidity',
        title: 'Liquidity & Pool Depth',
        status: 'FAIL',
        summary: 'No liquid Solana pool detected',
        detail: `A $${tradeUsd.toLocaleString()} swap would face severe execution risk.`
      },
      points: 0,
      hardCap: 35
    };
  }
  const { impactPct } = best.impact;
  const ageLabel = best.ageDays === null ? 'unknown age' : `${best.ageDays}d old`;
  if (best.reserveUsd < 5_000 || impactPct >= 15) {
    return {
      check: {
        id: 'liquidity',
        title: 'Liquidity & Pool Depth',
        status: 'FAIL',
        summary: `Shallow deepest pool (${formatUsdCompact(best.reserveUsd)})`,
        detail: `Estimated ${impactPct.toFixed(2)}% price impact for $${tradeUsd} on ${best.dex} (${ageLabel}).`
      },
      points: 2,
      hardCap: 38
    };
  }
  if (best.reserveUsd < 50_000 || impactPct >= 3 || (best.ageDays !== null && best.ageDays < 3)) {
    return {
      check: {
        id: 'liquidity',
        title: 'Liquidity & Pool Depth',
        status: 'WARN',
        summary: `Moderate liquidity (${formatUsdCompact(best.reserveUsd)} on ${best.dex})`,
        detail: `Estimated ${impactPct.toFixed(2)}% price impact for $${tradeUsd}; pool is ${ageLabel}.`
      },
      points: 14,
      hardCap: 100
    };
  }
  return {
    check: {
      id: 'liquidity',
      title: 'Liquidity & Pool Depth',
      status: 'PASS',
      summary: `Deep liquidity (${formatUsdCompact(best.reserveUsd)} on ${best.dex})`,
      detail: `Only ~${impactPct.toFixed(2)}% estimated price impact for a $${tradeUsd} trade (${ageLabel}).`
    },
    points: 25,
    hardCap: 100
  };
}

function buildConcentrationCheck(attr) {
  const devPct = toFiniteNumber(attr.developer_holding_percentage, NaN);
  const top10Pct = toFiniteNumber(attr.holders?.distribution_percentage?.top_10, NaN);
  if (!Number.isFinite(devPct) && !Number.isFinite(top10Pct)) {
    return {
      check: {
        id: 'concentration',
        title: 'Whale & Dev Concentration',
        status: 'UNKNOWN',
        summary: 'Holder distribution data unavailable',
        detail: 'Top-10 holder share and developer holdings were not returned.'
      },
      points: 10
    };
  }
  const safeDev = Number.isFinite(devPct) ? devPct : 0;
  const safeTop10 = Number.isFinite(top10Pct) ? top10Pct : 0;
  if (safeDev >= 10 || safeTop10 >= 65) {
    return {
      check: {
        id: 'concentration',
        title: 'Whale & Dev Concentration',
        status: 'FAIL',
        summary: `High concentration (Top-10: ${safeTop10.toFixed(1)}%, Dev: ${safeDev.toFixed(1)}%)`,
        detail: 'A small cluster of wallets controls enough supply to dump the pool.'
      },
      points: 2
    };
  }
  if (safeDev >= 3 || safeTop10 >= 35) {
    return {
      check: {
        id: 'concentration',
        title: 'Whale & Dev Concentration',
        status: 'WARN',
        summary: `Elevated concentration (Top-10: ${safeTop10.toFixed(1)}%, Dev: ${safeDev.toFixed(1)}%)`,
        detail: 'Large holders control a meaningful portion of circulating supply.'
      },
      points: 11
    };
  }
  return {
    check: {
      id: 'concentration',
      title: 'Whale & Dev Concentration',
      status: 'PASS',
      summary: `Well-distributed supply (Top-10: ${safeTop10.toFixed(1)}%, Dev: ${safeDev.toFixed(1)}%)`,
      detail: 'Developer and top-10 wallet share sit within healthy consumer thresholds.'
    },
    points: 20
  };
}

function buildFlowCheck(tradesPayload) {
  const rows = Array.isArray(tradesPayload?.data) ? tradesPayload.data : [];
  const clean = rows.filter((t) => t?.attributes && t.attributes.is_anomalous !== true);
  let buyCount = 0;
  let sellCount = 0;
  let buyVolumeUsd = 0;
  let sellVolumeUsd = 0;

  for (const t of clean) {
    const vol = Math.max(0, toFiniteNumber(t.attributes.volume_in_usd, 0));
    if (t.attributes.kind === 'buy') {
      buyCount += 1;
      buyVolumeUsd += vol;
    } else if (t.attributes.kind === 'sell') {
      sellCount += 1;
      sellVolumeUsd += vol;
    }
  }

  const totalVol = buyVolumeUsd + sellVolumeUsd;
  const sellSharePct = totalVol > 0 ? Math.round((sellVolumeUsd / totalVol) * 1000) / 10 : null;
  const flowSummary = {
    sampleCount: clean.length,
    anomalousFiltered: rows.length - clean.length,
    buyCount,
    sellCount,
    buyVolumeUsd: Math.round(buyVolumeUsd * 100) / 100,
    sellVolumeUsd: Math.round(sellVolumeUsd * 100) / 100,
    netFlowUsd: Math.round((buyVolumeUsd - sellVolumeUsd) * 100) / 100,
    sellSharePct
  };

  if (clean.length === 0 || totalVol <= 0) {
    return {
      flowSummary,
      check: {
        id: 'flow_pressure',
        title: 'Recent Flow Pressure',
        status: 'UNKNOWN',
        summary: 'No clean recent swap sample returned',
        detail: 'Insufficient non-anomalous trades to assess buy/sell imbalance.'
      },
      points: 8
    };
  }
  if (sellSharePct >= 75 && sellCount >= 3) {
    return {
      flowSummary,
      check: {
        id: 'flow_pressure',
        title: 'Recent Flow Pressure',
        status: 'FAIL',
        summary: `Heavy sell pressure (${sellSharePct}% sell volume)`,
        detail: `${sellCount} sells ($${sellVolumeUsd.toFixed(0)}) vs ${buyCount} buys ($${buyVolumeUsd.toFixed(0)}) after filtering outliers.`
      },
      points: 3
    };
  }
  if (sellSharePct >= 60) {
    return {
      flowSummary,
      check: {
        id: 'flow_pressure',
        title: 'Recent Flow Pressure',
        status: 'WARN',
        summary: `Net selling lean (${sellSharePct}% sell volume)`,
        detail: `${sellCount} sells vs ${buyCount} buys in recent clean trades.`
      },
      points: 9
    };
  }
  return {
    flowSummary,
    check: {
      id: 'flow_pressure',
      title: 'Recent Flow Pressure',
      status: 'PASS',
      summary: `Balanced or net-buy order flow (${(100 - sellSharePct).toFixed(1)}% buys)`,
      detail: `${buyCount} clean buys ($${buyVolumeUsd.toFixed(0)}) vs ${sellCount} sells ($${sellVolumeUsd.toFixed(0)}).`
    },
    points: 15
  };
}

function buildHolderTrendCheck(holdersChartPayload) {
  const rawList = holdersChartPayload?.data?.attributes?.token_holders_list;
  if (!Array.isArray(rawList) || rawList.length < 2) {
    return {
      holderTrend: { points: [], change7d: null, changePct: null },
      check: {
        id: 'holder_trend',
        title: '7-Day Holder Trend',
        status: 'UNKNOWN',
        summary: '7-day holder chart unavailable',
        detail: 'Historical holder count series was not available for this token.'
      },
      points: 8
    };
  }

  const points = rawList
    .map((item) => ({ date: String(item[0]), count: toFiniteNumber(item[1], NaN) }))
    .filter((p) => Number.isFinite(p.count));

  if (points.length < 2) {
    return {
      holderTrend: { points: [], change7d: null, changePct: null },
      check: {
        id: 'holder_trend',
        title: '7-Day Holder Trend',
        status: 'UNKNOWN',
        summary: '7-day holder chart incomplete',
        detail: 'Need at least two historical data points to measure holder trajectory.'
      },
      points: 8
    };
  }

  const first = points[0].count;
  const last = points[points.length - 1].count;
  const change7d = Math.round(last - first);
  const rawPct = first > 0 ? ((last - first) / first) * 100 : 0;
  const changePct = Math.abs(rawPct) > 0 && Math.abs(rawPct) < 0.1
    ? Math.round(rawPct * 100) / 100
    : Math.round(rawPct * 10) / 10;
  const holderTrend = { points, change7d, changePct, latestCount: last };

  if (changePct <= -10) {
    return {
      holderTrend,
      check: {
        id: 'holder_trend',
        title: '7-Day Holder Trend',
        status: 'FAIL',
        summary: `Holders shrank by ${Math.abs(changePct)}% in 7d`,
        detail: `Wallets fell from ${first.toLocaleString()} to ${last.toLocaleString()}.`
      },
      points: 3
    };
  }
  if (change7d < 0) {
    return {
      holderTrend,
      check: {
        id: 'holder_trend',
        title: '7-Day Holder Trend',
        status: 'WARN',
        summary: `Slight 7-day holder dip (${change7d.toLocaleString()} / ${changePct}%)`,
        detail: `Holders shifted from ${first.toLocaleString()} to ${last.toLocaleString()} over 7 days.`
      },
      points: 9
    };
  }
  return {
    holderTrend,
    check: {
      id: 'holder_trend',
      title: '7-Day Holder Trend',
      status: 'PASS',
      summary: change7d === 0 ? 'Steady holder base (unchanged in 7d)' : `Growing holder base (+${changePct}% in 7d)`,
      detail: `Added ${change7d.toLocaleString()} holders (${first.toLocaleString()} to ${last.toLocaleString()}).`
    },
    points: 15
  };
}

/**
 * Pure Token Pre-Swap Shield analyzer consuming verified CoinGecko Onchain API payloads.
 */
export function analyzeTokenShield({
  mint,
  tradeUsd = 500,
  infoPayload,
  tokenPoolsPayload,
  topHoldersPayload = null,
  holdersChartPayload = null,
  tradesPayload = null
}) {
  const attr = infoPayload?.data?.attributes || {};
  const tokenAttr = tokenPoolsPayload?.data?.attributes || {};
  const rawPools = Array.isArray(tokenPoolsPayload?.included) ? tokenPoolsPayload.included : [];

  const pools = rawPools
    .filter((item) => item?.type === 'pool' && item.attributes)
    .map((item) => {
      const pAttr = item.attributes;
      const reserveUsd = extractPoolReserveUsd(pAttr);
      return {
        address: pAttr.address || item.id,
        name: pAttr.name || 'Solana Pool',
        dex: item.relationships?.dex?.data?.id || 'solana-dex',
        createdAt: pAttr.pool_created_at || null,
        ageDays: computeAgeDays(pAttr.pool_created_at),
        reserveUsd,
        volume24hUsd: toFiniteNumber(pAttr.volume_usd?.h24, 0),
        buys24h: toFiniteNumber(pAttr.transactions?.h24?.buys, 0),
        sells24h: toFiniteNumber(pAttr.transactions?.h24?.sells, 0),
        impact: estimatePoolPriceImpact(tradeUsd, reserveUsd)
      };
    })
    .sort((a, b) => b.reserveUsd - a.reserveUsd);

  const auth = buildAuthorityCheck(attr);
  const liq = buildLiquidityCheck(pools, tradeUsd);
  const conc = buildConcentrationCheck(attr);
  const flow = buildFlowCheck(tradesPayload);
  const trend = buildHolderTrendCheck(holdersChartPayload);

  const rawScore = auth.points + liq.points + conc.points + flow.points + trend.points;
  const hardCap = Math.min(auth.hardCap, liq.hardCap);
  const score = Math.max(0, Math.min(100, Math.round(rawScore), hardCap));
  const verdict = score >= 75 ? 'SAFE' : score >= 45 ? 'CAUTION' : 'HIGH RISK';

  const checks = [auth.check, liq.check, conc.check, flow.check, trend.check];
  const reasons = checks.filter((c) => c.status === 'FAIL' || c.status === 'WARN').map((c) => c.summary);
  const bestPool = pools[0] || null;

  const liquidPools = pools.filter((p) => p.reserveUsd > 0);
  let poolSavingsUsd = 0;
  if (liquidPools.length >= 2) {
    const worst = liquidPools[liquidPools.length - 1];
    const diffPct = Math.max(0, worst.impact.impactPct - bestPool.impact.impactPct);
    poolSavingsUsd = Math.round(((diffPct / 100) * tradeUsd) * 100) / 100;
  }

  const headline =
    verdict === 'SAFE'
      ? `Clean safety profile for a $${tradeUsd.toLocaleString()} swap — ${bestPool ? `use ${bestPool.dex} (~${bestPool.impact.impactPct.toFixed(2)}% est. impact)` : 'healthy on-chain checks'}.`
      : verdict === 'CAUTION'
        ? `Trade with caution: ${reasons[0] || 'mixed liquidity or concentration signals'}.`
        : `High risk warning: ${reasons[0] || 'severe authority or liquidity hazard detected'}.`;

  const topHoldersRaw = Array.isArray(topHoldersPayload?.data?.attributes?.holders)
    ? topHoldersPayload.data.attributes.holders
    : [];

  return {
    mint,
    tradeUsd,
    name: attr.name || 'Unknown Token',
    symbol: attr.symbol || 'UNKNOWN',
    decimals: toFiniteNumber(attr.decimals, null),
    imageUrl: attr.image_url || null,
    coingeckoCoinId: attr.coingecko_coin_id || null,
    priceUsd: toFiniteNumber(tokenAttr.price_usd, null),
    fdvUsd: toFiniteNumber(tokenAttr.fdv_usd, null),
    marketCapUsd: toFiniteNumber(tokenAttr.market_cap_usd, null),
    totalReserveUsd: toFiniteNumber(tokenAttr.total_reserve_in_usd, bestPool?.reserveUsd || 0),
    volume24hUsd: toFiniteNumber(tokenAttr.volume_usd?.h24, 0),
    gtScore: Number.isFinite(toFiniteNumber(attr.gt_score, NaN))
      ? Math.round(toFiniteNumber(attr.gt_score, 0) * 10) / 10
      : null,
    gtVerified: Boolean(attr.gt_verified),
    verdict,
    score,
    headline,
    reasons,
    checks,
    authorities: {
      mintActive: auth.mintActive,
      freezeActive: auth.freezeActive,
      mintRaw: attr.mint_authority ?? null,
      freezeRaw: attr.freeze_authority ?? null
    },
    concentration: {
      holdersCount: toFiniteNumber(attr.holders?.count, null),
      devHoldingPct: toFiniteNumber(attr.developer_holding_percentage, null),
      distribution: attr.holders?.distribution_percentage || null,
      topHolders: topHoldersRaw.slice(0, 10).map((h) => ({
        rank: h.rank,
        address: h.address,
        label: h.label || null,
        percentage: toFiniteNumber(h.percentage, 0),
        valueUsd: toFiniteNumber(h.value, 0),
        buys: toFiniteNumber(h.total_buy_count, 0),
        sells: toFiniteNumber(h.total_sell_count, 0)
      }))
    },
    launchpad: attr.launchpad_details || null,
    bestPool,
    pools: pools.slice(0, 6),
    poolSavingsUsd,
    recentFlow: flow.flowSummary,
    holderTrend: trend.holderTrend
  };
}
